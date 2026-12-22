use super::*;
use app::mail::Welcome;
use laravel::model::update;
use laravel::{http::client, mail};

const LIST: &str = "/game/invitations";
const REVOKE: &str = "/game/invitations/revoke";
const WEEK: i64 = 7 * 86_400;

fn gated() -> Application {
    app::testing::configure()
        .with_env("HEARTHSTEAD_INVITE_REQUIRED", "true")
        .create()
}

fn gated_mail() -> Application {
    registration::mail_settings()
        .with_env("HEARTHSTEAD_INVITE_REQUIRED", "true")
        .create()
}

fn credentials() -> Value {
    json!({"email":"operator@example.test","password":format!("P2{}",laravel::str::random(24))})
}

async fn operator(app: &Application) -> TestResponse {
    let old = support::legacy(app).await;
    let claimed = on_island(app, &old, "/game/claim", credentials()).await;
    claimed
        .assert_ok()
        .assert_json_path("player.can_invite", false)
        .assert_json_path("world.code", &old.json()["world"]["code"]);
    // The local appointment itself is exercised in the invitation action tests.
    update!(User::query().filter(User::id.eq(id(&claimed))) { can_invite: true })
        .await
        .unwrap();
    let owner = home(app, &claimed).await;
    owner.assert_json_path("player.can_invite", true);
    owner
}

async fn issue(app: &Application, owner: &TestResponse) -> Value {
    let response = on_island(app, owner, LIST, json!({})).await;
    let result = response
        .assert_ok()
        .assert_header_contains("cache-control", "no-store")
        .assert_exact_json_structure(json!(["id", "token", "expires_at"]))
        .json();
    let token = result["token"].as_str().unwrap();
    assert!(
        token.len() == 43
            && token
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
    );
    result
}

fn entry(link: &Value) -> Value {
    let mut input = signup();
    input["invitation"] = link["token"].clone();
    input
}

#[laravel::test(app = gated_mail)]
async fn invited_registration_from_demo_pays_nothing_consumes_once_and_never_mails_a_token(app: Application) {
    let http = client::fake();
    let mail = mail::fake();
    app::testing::sunny_start(&app);
    let now = laravel::now().timestamp().as_second();
    app.get("/game/session")
        .await
        .assert_ok()
        .assert_json_path("invite_required", true);
    app.post("/game/register")
        .json(signup())
        .await
        .assert_unprocessable()
        .assert_invalid(&["invitation"]);
    app.assert_database_count("users", 0).await;
    let owner = operator(&app).await;
    let demo = app.post("/game/session").json(json!({})).await;
    demo.assert_ok().assert_json_path("player.demo_expires_at", now + 1800);
    post(&app, &demo, "/game/register", signup())
        .await
        .assert_unprocessable()
        .assert_invalid(&["invitation"]);
    let link = issue(&app, &owner).await;
    assert_eq!(link["expires_at"], now + WEEK);
    mail.assert_queued_times::<Welcome>(1); // Only the earlier legacy claim.
    let mut duplicate = entry(&link);
    duplicate["email"] = credentials()["email"].clone();
    post(&app, &demo, "/game/register", duplicate)
        .await
        .assert_unprocessable()
        .assert_invalid(&["email"]);
    let mut forged = entry(&link);
    forged["can_invite"] = json!(true);
    post(&app, &demo, "/game/register", forged).await.assert_unprocessable();
    app.get(LIST)
        .with_cookies_from(&owner)
        .await
        .assert_ok()
        .assert_exact_json(json!({
            "invitations":[{"id":link["id"],"created_at":now,"expires_at":now+WEEK,"used_at":null,"revoked_at":null}],
            "page":1,"has_more":false
        }));
    app.travel(10.seconds());
    let account = post(&app, &demo, "/game/register", entry(&link)).await;
    account
        .assert_ok()
        .assert_json_path("player.can_invite", false)
        .assert_json_path("player.is_guest", false)
        .assert_json_path("opening.phase", "cinematic")
        .assert_json_path("world.coins", 0);
    assert_ne!(id(&account), id(&demo));
    let secret = link["token"].as_str().unwrap();
    assert!(!account.text().contains(secret));
    let replay = app.post("/game/register").json(entry(&link)).await;
    replay.assert_unprocessable().assert_invalid(&["invitation"]);
    assert!(!replay.text().contains(secret));
    on_island(&app, &owner, REVOKE, json!({"id":link["id"]}))
        .await
        .assert_unprocessable();
    let audit = app.get(LIST).with_cookies_from(&owner).await;
    audit.assert_json_path("invitations.0.used_at", now + 10);
    assert!(!audit.text().contains(secret));
    app.assert_database_count("users", 3).await;
    app.assert_database_count("homesteads", 3).await;
    mail.assert_queued_times::<Welcome>(2);
    mail.assert_queued_to::<Welcome>("willow@example.test");
    mail.assert_queued_where::<Welcome>(|message| {
        message
            .text()
            .is_some_and(|body| body.contains("wreck") && !body.contains(secret))
            && message.html().is_some_and(|body| !body.contains(secret))
    });
    mail.assert_sent_times::<Welcome>(0);
    http.assert_nothing_sent();
}

#[laravel::test(app = gated)]
async fn revocation_and_expiry_apply_to_both_signup_and_an_optional_legacy_claim(app: Application) {
    app.freeze_second();
    let owner = operator(&app).await;
    let old = support::legacy(&app).await;
    let canceled = issue(&app, &owner).await;
    let expires = issue(&app, &owner).await;
    let last = issue(&app, &owner).await;
    let body = json!({"id":canceled["id"]});
    on_island(&app, &owner, REVOKE, body.clone())
        .await
        .assert_exact_json(json!({"ok":true}));
    on_island(&app, &owner, REVOKE, body).await.assert_unprocessable();
    let now = laravel::now().timestamp().as_second();
    app.get(LIST)
        .with_cookies_from(&owner)
        .await
        .assert_ok()
        .assert_json_path("invitations.2.revoked_at", now);
    let claim = |invitation: &Value| {
        let mut input = entry(invitation);
        input["email"] = json!("legacy@example.test");
        input.as_object_mut().unwrap().remove("name");
        input
    };
    app.post("/game/register")
        .json(entry(&canceled))
        .await
        .assert_unprocessable()
        .assert_invalid(&["invitation"]);
    on_island(&app, &old, "/game/claim", claim(&canceled))
        .await
        .assert_unprocessable()
        .assert_invalid(&["invitation"]);
    home(&app, &old).await.assert_exact_json(old.json());
    app.travel((WEEK - 1).seconds());
    app.post("/game/register")
        .json(entry(&last))
        .await
        .assert_ok()
        .assert_json_path("player.can_invite", false);
    app.travel(1.second());
    let mut input = entry(&expires);
    input["email"] = json!("expired@example.test");
    app.post("/game/register")
        .json(input)
        .await
        .assert_unprocessable()
        .assert_invalid(&["invitation"]);
    on_island(&app, &old, "/game/claim", claim(&expires))
        .await
        .assert_unprocessable()
        .assert_invalid(&["invitation"]);
    home(&app, &old).await.assert_json_path("player.is_guest", true);
    let valid = issue(&app, &owner).await;
    let claimed = on_island(&app, &old, "/game/claim", claim(&valid)).await;
    claimed
        .assert_ok()
        .assert_json_path("player.can_invite", false)
        .assert_json_path("player.id", id(&old))
        .assert_json_path("world.code", &old.json()["world"]["code"]);
    app.get(LIST)
        .with_cookies_from(&owner)
        .await
        .assert_json_path("invitations.0.used_at", now + WEEK);
}

#[laravel::test(app = gated)]
async fn web_management_rejects_guests_other_players_stale_tabs_and_forged_roles(app: Application) {
    app.freeze_second();
    let owner = operator(&app).await;
    let demo = app.post("/game/session").json(json!({})).await;
    let guest = support::legacy(&app).await;
    let invited = issue(&app, &owner).await;
    let friend = app.post("/game/register").json(entry(&invited)).await;
    friend.assert_ok();
    app.get(LIST).await.assert_unauthorized();
    for outsider in [&demo, &guest, &friend] {
        app.get(LIST).with_cookies_from(outsider).await.assert_forbidden();
        on_island(&app, outsider, LIST, json!({})).await.assert_forbidden();
        on_island(&app, outsider, REVOKE, json!({"id":invited["id"]}))
            .await
            .assert_forbidden();
        on_island(
            &app,
            outsider,
            "/game/profile",
            json!({"can_invite":true,"display_name":"Visitor"}),
        )
        .await
        .assert_ok()
        .assert_json_path("player.can_invite", false);
    }
    for path in [LIST, REVOKE] {
        app.post(path).json(json!({})).await.assert_unauthorized();
        app.post(path)
            .with_cookies_from(&owner)
            .header("sec-fetch-site", "cross-site")
            .json(json!({}))
            .await
            .assert_forbidden()
            .assert_header("x-csrf-error", "token-mismatch");
        app.post(path)
            .with_cookies_from(&owner)
            .header("X-Hearthstead-Player", id(&friend).to_string())
            .json(json!({}))
            .await
            .assert_conflict()
            .assert_header("x-hearthstead-session", "changed");
        app.post(path)
            .with_cookies_from(&owner)
            .header("X-Hearthstead-Island", friend.json()["world"]["code"].as_str().unwrap())
            .json(json!({}))
            .await
            .assert_conflict();
    }
    for input in [
        json!({"issuer_id":null}),
        json!({"operator":true}),
        json!({"expires_at":0}),
    ] {
        on_island(&app, &owner, LIST, input).await.assert_unprocessable();
    }
    for input in [
        json!({"id":0}),
        json!({"id":"1"}),
        json!({"id":invited["id"],"used_at":null}),
    ] {
        on_island(&app, &owner, REVOKE, input).await.assert_unprocessable();
    }
    app.assert_database_count("account_invitations", 1).await;
}

#[laravel::test(app = gated)]
async fn issuance_is_throttled_and_paging_preserves_history_without_tokens(app: Application) {
    app.freeze_second();
    let owner = operator(&app).await;
    let mut ids = Vec::new();
    for i in 0..26 {
        if i > 0 && i % 6 == 0 {
            on_island(&app, &owner, LIST, json!({}))
                .await
                .assert_too_many_requests();
            app.travel(61.seconds());
        }
        let link = issue(&app, &owner).await;
        ids.push(link["id"].clone());
    }
    ids.reverse();
    for (page, expected) in [(1, &ids[..25]), (2, &ids[25..])] {
        let list = app.get(format!("{LIST}?page={page}")).with_cookies_from(&owner).await;
        list.assert_ok()
            .assert_json_path("page", page)
            .assert_json_path("has_more", page == 1);
        let records = list.json();
        let rows = records["invitations"].as_array().unwrap();
        assert_eq!(rows.len(), expected.len());
        for (row, id) in rows.iter().zip(expected) {
            assert_eq!(&row["id"], id);
            assert_eq!(row.as_object().unwrap().len(), 5);
            assert!(!row.to_string().contains("token"));
        }
    }
}

#[laravel::test]
async fn local_registration_opt_out_does_not_apply_to_a_served_host(app: Application) {
    app.get("/game/session")
        .await
        .assert_json_path("invite_required", false);
    app.get("/game/session")
        .header("host", "island.example.test")
        .await
        .assert_json_path("invite_required", true);
    app.post("/game/register")
        .header("host", "island.example.test")
        .json(signup())
        .await
        .assert_unprocessable()
        .assert_invalid(&["invitation"]);
    let mut wrong = signup();
    wrong["invitation"] = json!(laravel::str::random(43));
    app.post("/game/register")
        .json(wrong)
        .await
        .assert_unprocessable()
        .assert_invalid(&["invitation"]);
    app.assert_database_count("users", 0).await;
}

#[laravel::test(app = gated_mail)]
async fn invited_manager_signup_leaves_the_demo_behind_and_queues_one_ferry_welcome(app: Application) {
    let http = client::fake();
    let mail = mail::fake();
    app::testing::sunny_start(&app);
    let owner = operator(&app).await;
    let link = issue(&app, &owner).await;
    let demo = app.post("/game/session").json(json!({})).await;
    let request = || {
        app.post("/game/register")
            .with_cookies_from(&demo)
            .header("x-hearthstead-player", id(&demo).to_string())
            .header("sec-fetch-site", "none")
            .header("x-csrf-token", demo.header("x-csrf-token").unwrap())
            .header(valley::HEADER, "valley")
            .header(manager::ENTRY, "manager")
    };
    request()
        .json(signup())
        .await
        .assert_unprocessable()
        .assert_invalid(&["invitation"]);
    let mut early = entry(&link);
    early["island_name"] = json!("Early");
    request()
        .json(early)
        .await
        .assert_unprocessable()
        .assert_invalid(&["entry"]);
    mail.assert_queued_times::<Welcome>(1); // Operator claim only.
    let account = request().json(entry(&link)).await;
    account
        .assert_ok()
        .assert_exact_json_structure(json!(["waiting_player"]))
        .assert_cookie_present("remember_web");
    assert!(account.header("x-csrf-token") != demo.header("x-csrf-token"));
    let player = account.json()["waiting_player"]["id"].as_u64().unwrap();
    assert_ne!(player, id(&demo));
    app.assert_database_count("homesteads", 2).await;
    app.get("/game/islands")
        .with_cookies_from(&account)
        .await
        .assert_exact_json(json!({"islands":[]}));
    app.post("/game/register")
        .header(valley::HEADER, "valley")
        .header(manager::ENTRY, "manager")
        .json(entry(&link))
        .await
        .assert_unprocessable()
        .assert_invalid(&["invitation"]);
    let fresh = app
        .post("/game/islands")
        .with_cookies_from(&account)
        .header("x-hearthstead-player", player.to_string())
        .header("sec-fetch-site", "none")
        .header("x-csrf-token", account.header("x-csrf-token").unwrap())
        .header(valley::HEADER, "valley")
        .header(manager::ENTRY, "manager")
        .json(json!({"slot":1,"name":"New Beach"}))
        .await;
    fresh
        .assert_ok()
        .assert_json_path("player.id", player)
        .assert_json_path("player.is_guest", false)
        .assert_json_path("opening.character_pending", true);
    valley::assert_landing(&fresh.json());
    app.assert_database_count("homesteads", 3).await;
    let token = link["token"].as_str().unwrap();
    mail.assert_queued_times::<Welcome>(2);
    mail.assert_queued_where::<Welcome>(|message| {
        [message.text(), message.html()].into_iter().all(|part| {
            part.is_some_and(|body| body.contains("world manager") && body.contains("ferry") && !body.contains(token))
        })
    });
    mail.assert_sent_times::<Welcome>(0);
    http.assert_nothing_sent();
}
