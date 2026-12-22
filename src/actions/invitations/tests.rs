use super::*;
use laravel::testing::prelude::*;
use serde_json::Value;

fn gated() -> Application {
    crate::testing::configure()
        .with_env("HEARTHSTEAD_INVITE_REQUIRED", "true")
        .create()
}

async fn initial_invitation() -> laravel::Result<Issued> {
    let Bootstrap::Link(issued) = bootstrap(None).await? else {
        panic!("Expected an unclaimed installation");
    };
    Ok(issued)
}

fn signup(token: &str) -> Value {
    json!({
        "name":"Cedar",
        "email":"cedar@example.test",
        "password":format!("F5{}", laravel::str::random(20)),
        "invitation":token
    })
}

#[laravel::test(app = gated)]
async fn replacing_a_bootstrap_only_leaves_one_way_to_register_the_operator(app: Application) -> laravel::Result<()> {
    app.freeze_second();
    let old = initial_invitation().await?;
    let fresh = initial_invitation().await?;
    assert!(AccountInvitation::find_or_fail(old.id).await?.revoked_at.is_some());
    app.post("/game/register")
        .json(signup(&old.token))
        .await
        .assert_unprocessable()
        .assert_invalid(&["invitation"]);
    app.assert_database_count("users", 0).await;
    let mut second = signup(&fresh.token);
    second["email"] = json!("other@example.test");
    let (a, b) = tokio::join!(
        app.post("/game/register").json(signup(&fresh.token)),
        app.post("/game/register").json(second),
    );
    let (winner, replay) = if a.status().is_success() { (a, b) } else { (b, a) };
    winner.assert_ok().assert_json_path("player.can_invite", true);
    replay.assert_unprocessable().assert_invalid(&["invitation"]);
    let account = AccountInvitation::find_or_fail(fresh.id).await?;
    assert!(account.token_hash == Sha256::digest(fresh.token.as_bytes()).to_vec());
    assert!(account.issuer_id.is_none() && account.used_at.is_some());
    assert_eq!(account.used_by, winner.json()["player"]["id"].as_u64());
    assert!(matches!(bootstrap(None).await?, Bootstrap::AlreadyAssigned));
    assert!(matches!(bootstrap(account.used_by).await?, Bootstrap::AlreadyAssigned));
    app.get("/game/invitations")
        .with_cookies_from(&winner)
        .await
        .assert_exact_json(json!({"page":1,"invitations":[],"has_more":false}));
    app.assert_database_count("users", 1).await;
    app.assert_database_count("homesteads", 1).await;
    Ok(())
}

#[laravel::test(app = gated)]
async fn a_failed_island_insert_rolls_back_both_account_and_redemption(app: Application) -> laravel::Result<()> {
    use crate::actions::islands::NewIsland;

    let issued = initial_invitation().await?;
    let token: Password = serde_json::from_value(json!(issued.token))?;
    let failed = db::transaction(async |_| {
        let admission = Admission::check(Some(&token), true).await?;
        let mut user = User::factory().create().await?;
        update!(user {
            can_invite: admission.operator()
        })
        .await?;
        admission.redeem(user.id).await?;
        NewIsland {
            layout: crate::models::Layout::Classic,
            character_pending: false,
            name: "Test island".to_owned(),
            construction_rate: 2, // Invalid even when bypassing the form validator.
            crop_rate: 1,
            animal_rate: 1,
        }
        .create(&user, 1)
        .await
    })
    .await;
    assert!(db::is_check_violation(&failed.unwrap_err()));
    app.assert_database_count("users", 0).await;
    app.assert_database_count("homesteads", 0).await;
    let row = AccountInvitation::find_or_fail(issued.id).await?;
    assert!(row.used_by.is_none() && row.used_at.is_none());
    app.post("/game/register")
        .json(signup(&issued.token))
        .await
        .assert_ok()
        .assert_json_path("player.can_invite", true);
    Ok(())
}

#[laravel::test(app = gated)]
async fn an_operator_can_claim_their_existing_guest_farm_but_never_a_demo(app: Application) -> laravel::Result<()> {
    crate::testing::sunny_start(&app);
    let page = app.get("/").await;
    let key: laravel::str::Uuid = serde_json::from_value(page.session("new_player_key").unwrap().clone())?;
    let legacy = create!(User {
        name: "Harbor",
        guest_key: key,
        ..
    })
    .await?;
    let guest = app.post("/game/session").with_cookies_from(&page).json(json!({})).await;
    guest.assert_ok().assert_json_path("player.id", legacy.id);
    let demo = app.post("/game/session").json(json!({})).await;
    let issued = initial_invitation().await?;
    let mut input = signup(&issued.token);
    input.as_object_mut().unwrap().remove("name");
    app.post("/game/claim")
        .with_cookies_from(&demo)
        .json(&input)
        .await
        .assert_forbidden();
    app.post("/game/claim")
        .with_cookies_from(&guest)
        .header("x-hearthstead-player", demo.json()["player"]["id"].to_string())
        .json(&input)
        .await
        .assert_conflict();
    app.post("/game/register")
        .with_cookies_from(&guest)
        .json(signup(&issued.token))
        .await
        .assert_conflict();
    assert!(AccountInvitation::find_or_fail(issued.id).await?.used_at.is_none());
    let mut expected = guest.json();
    expected["player"]["is_guest"] = json!(false);
    expected["player"]["can_invite"] = json!(true);
    let claim = app
        .post("/game/claim")
        .with_cookies_from(&guest)
        .header("X-Hearthstead-Player", legacy.id.to_string())
        .header("X-Hearthstead-Island", expected["world"]["code"].as_str().unwrap())
        .json(&input)
        .await;
    claim.assert_ok().assert_exact_json(&expected);
    assert_eq!(
        AccountInvitation::find_or_fail(issued.id).await?.used_by,
        Some(legacy.id)
    );
    app.post("/game/logout")
        .with_cookies_from(&claim)
        .json(json!({}))
        .await
        .assert_ok();
    input.as_object_mut().unwrap().remove("invitation");
    app.post("/game/login")
        .json(input)
        .await
        .assert_ok()
        .assert_exact_json(&expected);
    app.post("/game/register")
        .json(signup(&issued.token))
        .await
        .assert_unprocessable()
        .assert_invalid(&["invitation"]);
    app.assert_database_count("users", 2).await;
    app.assert_database_count("homesteads", 2).await;
    Ok(())
}

#[laravel::test(app = crate::testing::create)]
async fn local_appointment_requires_a_registered_player_with_a_save_and_closes_bootstrap(
    app: Application,
) -> laravel::Result<()> {
    let pending = initial_invitation().await?;
    let demo = app.post("/game/session").json(json!({})).await;
    let player = User::factory().create().await?;
    for id in [Some(0), demo.json()["player"]["id"].as_u64(), Some(player.id)] {
        assert!(matches!(bootstrap(id).await?, Bootstrap::NotRegistered));
    }
    assert!(AccountInvitation::find_or_fail(pending.id).await?.revoked_at.is_none());
    app.post("/game/session")
        .acting_as(&player)
        .json(json!({}))
        .await
        .assert_ok()
        .assert_json_path("player.can_invite", false);
    assert!(matches!(bootstrap(Some(player.id)).await?, Bootstrap::Assigned));
    assert!(AccountInvitation::find_or_fail(pending.id).await?.revoked_at.is_some());
    let operator = User::find_or_fail(player.id).await?;
    assert!(operator.can_invite);
    assert!(matches!(bootstrap(None).await?, Bootstrap::AlreadyAssigned));
    let other = User::factory().create().await?;
    let duplicate =
        db::transaction(async |_| update!(User::query().filter(User::id.eq(other.id)) {can_invite:true}).await).await;
    assert!(db::is_unique_violation(&duplicate.unwrap_err()));
    Ok(())
}
