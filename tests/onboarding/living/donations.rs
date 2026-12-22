use super::*;
use app::models::InventoryItem;
use laravel::model::update;

fn transfer(room: &Value, rev: i64, direction: &str, kind: &str, amount: i64, expected: i64) -> Value {
    json!({"room":room,"revision":rev,"direction":direction,"kind":kind,"quantity":amount,"expected":expected})
}

#[laravel::test]
async fn a_donated_radish_seed_can_be_banked_grown_and_shared_as_produce(app: Application) {
    app::testing::sunny_start(&app);
    let host = support::legacy(&app).await;
    let guest = support::legacy(&app).await;
    let shared = act(&app, &host, "/game/privacy", json!({"privacy":"public"})).await;
    let room = &shared["social"]["room"];
    act(&app, &guest, "/game/visit", json!({"room":room})).await;
    act(&app, &guest, BIN, transfer(room, 0, "give", "radish_seed", 1, 12)).await;
    let received = act(&app, &host, BIN, transfer(room, 1, "take", "radish_seed", 1, 12)).await;
    assert_eq!(amount(&received, "radish_seed"), 13);
    let stored = act(
        &app,
        &host,
        "/game/storage",
        json!({
            "kind":"radish_seed","quantity":12,"expected":13,"direction":"deposit"
        }),
    )
    .await;
    assert_eq!(amount(&stored, "radish_seed"), 1);
    let plant = json!({"kind":"radish","x":16,"z":8});
    let planted = act(&app, &host, "/game/plant", plant).await;
    let radish = item(&planted["crops"], "radish");
    let harvest = json!({"id":radish["id"]});
    let start = planted["server_time"].as_i64().unwrap();
    assert_eq!(radish["ready_at"], start + 12 * 3600);
    act(&app, &host, "/game/water", harvest.clone()).await;
    app.travel((10 * 3600 - 1).seconds());
    on_island(&app, &host, "/game/harvest", harvest.clone())
        .await
        .assert_unprocessable();
    app.travel(1.second());
    let picked = act(&app, &host, "/game/harvest", harvest).await;
    assert_eq!(picked["harvested_crops"], json!({"radish":1}));
    assert_eq!(picked["world"]["coins"], planted["world"]["coins"]);
    assert_eq!(amount(&picked, "radish"), 2);
    assert_eq!(amount(&picked, "radish_seed"), 0);
    assert_eq!(picked["storage"]["chest"], stored["storage"]["chest"]);
    act(&app, &host, BIN, transfer(room, 2, "give", "radish", 2, 2)).await;
    let thank_you = act(&app, &guest, BIN, transfer(room, 3, "take", "radish", 2, 0)).await;
    assert_eq!(amount(&thank_you, "radish"), 2);
    assert_eq!(amount(&thank_you, "radish_seed"), 11);
    assert_eq!(thank_you["bin"]["items"], json!([]));
    assert_eq!(home(&app, &guest).await.json()["harvested_crops"], json!({}));
    assert_eq!(home(&app, &host).await.json()["harvested_crops"], json!({"radish":1}));
}

#[laravel::test]
async fn the_bin_uses_live_grants_and_only_the_selected_visitors_bag(app: Application) {
    app::testing::sunny_start(&app);
    let host = support::legacy(&app).await;
    let guest = support::legacy(&app).await;
    let farm = act(&app, &host, "/game/privacy", json!({"privacy":"code"})).await;
    let room = &farm["social"]["room"];
    let give = transfer(room, 0, "give", "wood", 100, 120);
    on_island(&app, &guest, BIN, give.clone()).await.assert_forbidden();
    let visit = act(
        &app,
        &guest,
        "/game/visit",
        json!({"code":farm["social"]["invite_code"]}),
    )
    .await;
    assert_eq!(visit["bin"], json!({"revision":0,"items":[]}));
    assert_eq!(visit["community"]["role"], "visitor");
    let own_room = &guest.json()["social"]["room"];
    on_island(&app, &guest, BIN, transfer(own_room, 0, "give", "wood", 1, 120))
        .await
        .assert_forbidden();
    let events = laravel::broadcast::fake();
    let given = act(&app, &guest, BIN, give.clone()).await;
    assert_eq!(given.as_object().unwrap().len(), 4);
    assert_eq!(amount(&given, "wood"), 20);
    assert_eq!(
        given["bin"],
        json!({"revision":1,"items":[{"kind":"wood","quantity":100}]})
    );
    let sent = events.broadcast_named("world.changed");
    assert_eq!(sent.len(), 1);
    assert_eq!(
        sent[0].channels,
        [format!("presence-{}", farm["social"]["channel"].as_str().unwrap())]
    );
    assert_eq!(sent[0].payload, json!({}));
    on_island(&app, &guest, BIN, give).await.assert_conflict();
    on_island(&app, &guest, BIN, transfer(room, 1, "take", "wood", 5, 120))
        .await
        .assert_conflict();
    let after = home(&app, &host).await.json();
    assert_eq!(after["bin"], given["bin"]);
    assert_eq!(after["inventory"], farm["inventory"]);
    let taken = act(&app, &host, BIN, transfer(room, 1, "take", "wood", 37, 120)).await;
    assert_eq!(amount(&taken, "wood"), 157);
    let shown = act(&app, &guest, "/game/visit/refresh", json!({"room":room})).await;
    assert_eq!(shown["bin"], taken["bin"]);
    for private in ["inventory", "storage", "world.code", "packed", "interior", "opening"] {
        assert!(shown.get(private).is_none());
    }
    let take = transfer(room, 2, "take", "wood", 63, 20);
    act(&app, &guest, "/game/visit/leave", json!({"room":room})).await;
    on_island(&app, &guest, BIN, take.clone()).await.assert_forbidden();
    act(
        &app,
        &guest,
        "/game/visit",
        json!({"code":farm["social"]["invite_code"]}),
    )
    .await;
    let rotated = act(&app, &host, "/game/invite/rotate", json!({})).await;
    on_island(&app, &guest, BIN, take.clone()).await.assert_forbidden();
    let visited = act(
        &app,
        &guest,
        "/game/visit",
        json!({"code":rotated["social"]["invite_code"]}),
    )
    .await;
    let new_room = &visited["social"]["room"];
    assert_ne!(room, new_room);
    let new_take = transfer(new_room, 2, "take", "wood", 63, 20);
    act(&app, &host, "/game/privacy", json!({"privacy":"private"})).await;
    on_island(&app, &guest, BIN, new_take).await.assert_forbidden();
    let saved = home(&app, &guest).await.json();
    assert_eq!(amount(&saved, "wood"), 20);
    assert_eq!(saved["bin"]["revision"], 0);
    assert_eq!(home(&app, &host).await.json()["bin"], taken["bin"]);
}

#[laravel::test]
async fn a_race_for_the_last_stack_cannot_duplicate_or_destroy_it(app: Application) {
    app::testing::sunny_start(&app);
    let owner = support::legacy(&app).await;
    let neighbor = support::legacy(&app).await;
    let farm = act(&app, &owner, "/game/privacy", json!({"privacy":"public"})).await;
    let room = &farm["social"]["room"];
    act(&app, &neighbor, "/game/visit", json!({"room":room})).await;
    let request = transfer(room, 0, "give", "wood", 120, 120);
    let (one, two) = tokio::join!(
        on_island(&app, &owner, BIN, request.clone()),
        on_island(&app, &owner, BIN, request)
    );
    let (placed, retry) = if one.status().is_success() {
        (one, two)
    } else {
        (two, one)
    };
    placed.assert_ok().assert_json_path("bin.revision", 1);
    retry.assert_conflict();
    let (a, b) = tokio::join!(
        on_island(&app, &owner, BIN, transfer(room, 1, "take", "wood", 120, 0)),
        on_island(&app, &neighbor, BIN, transfer(room, 1, "take", "wood", 120, 120))
    );
    let (received, late) = if a.status().is_success() { (a, b) } else { (b, a) };
    received
        .assert_ok()
        .assert_json_path("bin", json!({"revision":2,"items":[]}));
    late.assert_conflict();
    let first = home(&app, &owner).await.json();
    let second = home(&app, &neighbor).await.json();
    assert_eq!(amount(&first, "wood") + amount(&second, "wood"), 240);
    assert_eq!(first["storage"]["chest"], json!([]));
    assert_eq!(second["storage"]["chest"], json!([]));
}

#[laravel::test]
async fn donation_validation_capacity_and_forged_homes_fail_without_any_debit(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let owner = support::legacy(&app).await;
    let room = &owner.json()["social"]["room"];
    let give = transfer(room, 0, "give", "wood", 1, 120);
    app.post(BIN).json(&give).await.assert_unauthorized();
    let demo = app.post("/game/session").json(json!({})).await;
    assert!(demo.json().get("bin").is_none() && demo.json().get("community").is_none());
    on_island(&app, &demo, BIN, give.clone()).await.assert_forbidden();
    for (key, value) in [
        ("kind", json!("blueprint")),
        ("kind", json!("seasonal")),
        ("kind", json!("axe")),
        ("kind", json!("coins")),
        ("kind", json!("unknown")),
        ("direction", json!("deposit")),
        ("expected", json!(-1)),
        ("quantity", json!("1")),
        ("quantity", json!(1.8)),
        ("quantity", json!(-2)),
        ("quantity", json!(0)),
        ("quantity", json!(121)),
        ("quantity", json!(10000)),
        ("revision", json!(-1)),
        ("user_id", json!(id(&demo))),
        ("homestead_id", json!(44)),
        ("revision", json!("0")),
    ] {
        let mut input = give.clone();
        input[key] = value;
        on_island(&app, &owner, BIN, input).await.assert_unprocessable();
    }
    let start = home(&app, &owner).await.json();
    assert_eq!(start["bin"]["revision"], 0);
    assert_eq!(amount(&start, "wood"), 120);
    let island = Homestead::query()
        .filter(Homestead::owner_id.eq(id(&owner)))
        .first_or_fail()
        .await?;
    // Even an overfull legacy bag must be able to deposit without losing its remainder.
    let wood =
        InventoryItem::query().filter(InventoryItem::homestead_id.eq(island.id) & InventoryItem::kind.eq("wood"));
    update!(wood { quantity: 15000 }).await?;
    let full = act(&app, &owner, BIN, transfer(room, 0, "give", "wood", 9999, 15000)).await;
    assert_eq!(amount(&full, "wood"), 5001);
    on_island(&app, &owner, BIN, transfer(room, 1, "give", "wood", 1, 5001))
        .await
        .assert_unprocessable();
    on_island(&app, &owner, BIN, transfer(room, 1, "take", "wood", 9999, 5001))
        .await
        .assert_unprocessable();
    on_island(&app, &owner, BIN, transfer(room, 1, "take", "egg", 1, 0))
        .await
        .assert_unprocessable();
    let saved = home(&app, &owner).await.json();
    assert_eq!(saved["bin"], full["bin"]);
    assert_eq!(saved["inventory"], full["inventory"]);
    assert_eq!(saved["storage"], full["storage"]);
    Ok(())
}

#[laravel::test]
async fn a_resident_visits_another_island_and_carries_only_donated_seeds_across_rates(app: Application) {
    app::testing::sunny_start(&app);
    let founder = register(&app).await;
    pitch(&app, &founder, "grove").await;
    let player = account(&app, "Lou").await;
    let resident = join(&app, &founder, &player, "cove").await;
    let shared = &resident.json()["social"]["room"];
    let first = act(&app, &resident, BIN, transfer(shared, 0, "give", "carrot_seed", 5, 6)).await;
    assert_eq!(amount(&first, "carrot_seed"), 1);
    assert_eq!(home(&app, &founder).await.json()["bin"], first["bin"]);
    let mut profile = profile("Del");
    profile["crop_rate"] = json!(4);
    let other = app.post("/game/register").json(profile).await;
    let shared_fast = act(&app, &other, "/game/privacy", json!({"privacy":"public"})).await;
    let room = &shared_fast["social"]["room"];
    on_island(&app, &other, BIN, transfer(room, 0, "give", "wood", 1, 0))
        .await
        .assert_unprocessable();
    pitch(&app, &other, "heights").await;
    act(&app, &other, BIN, transfer(room, 0, "give", "pumpkin_seed", 2, 2)).await;
    act(&app, &resident, "/game/visit", json!({"room":room})).await;
    let input = transfer(room, 1, "take", "pumpkin_seed", 2, 2);
    post(&app, &resident, BIN, input.clone()).await.assert_conflict();
    on_island(&app, &player, BIN, input.clone()).await.assert_conflict();
    let received = act(&app, &resident, BIN, input).await;
    assert_eq!(amount(&received, "pumpkin_seed"), 4);
    act(&app, &resident, "/game/visit/leave", json!({"room":room})).await;
    let empty = on_island(&app, &resident, SELECT, json!({"slot":1})).await;
    empty.assert_ok().assert_json_count_at("inventory", 0);
    let back = on_island(&app, &empty, SELECT, json!({"slot":4})).await;
    assert_eq!(back.assert_ok().json()["inventory"], received["inventory"]);
    assert_eq!(home(&app, &other).await.json()["bin"], received["bin"]);
}

#[laravel::test]
async fn packing_while_away_retires_the_grant_and_cannot_redirect_a_transfer_to_a_personal_bag(app: Application) {
    app::testing::sunny_start(&app);
    let founder = register(&app).await;
    pitch(&app, &founder, "willow").await;
    let other = account(&app, "Cedar").await;
    pitch(&app, &other, "heights").await;
    let public = act(&app, &other, "/game/privacy", json!({"privacy":"public"})).await;
    let room = &public["social"]["room"];
    let original = account(&app, "Cass").await;
    let supplies = pitch(&app, &original, "pond").await;
    let member = join(&app, &founder, &original, "grove").await;
    act(&app, &member, "/game/visit", json!({"room":room})).await;
    subscribe(&app, &member, &presence(&public)).await.assert_ok();
    get(&app, &member, "/game/session")
        .await
        .assert_json_path("visit_room", room);
    let confirm = pack(&member.json()["social"]["room"], &member);
    on_island(&app, &member, PACK, confirm.clone()).await.assert_forbidden();
    act(&app, &founder, PACK, confirm).await;
    app.assert_database_count("visit_grants", 0).await;
    assert!(
        get(&app, &member, "/game/session")
            .await
            .json()
            .get("visit_room")
            .is_none()
    );
    let donation = transfer(room, 0, "give", "carrot_seed", 1, 6);
    on_island(&app, &member, BIN, donation.clone()).await.assert_conflict();
    subscribe(&app, &member, &presence(&public)).await.assert_forbidden();
    let fallback = home(&app, &member).await;
    fallback.assert_json_path("world.slot", 1);
    assert!(
        get(&app, &fallback, "/game/session")
            .await
            .json()
            .get("visit_room")
            .is_none()
    );
    post(
        &app,
        &fallback,
        "/game/storage",
        json!({"kind":"carrot_seed","direction":"deposit","quantity":1,"expected":6}),
    )
    .await
    .assert_conflict()
    .assert_header("x-hearthstead-session", "changed");
    on_island(&app, &fallback, BIN, donation.clone())
        .await
        .assert_forbidden();
    assert_eq!(home(&app, &fallback).await.json()["inventory"], supplies["inventory"]);
    let back = join(&app, &founder, &fallback, "cove").await;
    on_island(&app, &back, BIN, donation).await.assert_forbidden();
    assert_eq!(home(&app, &back).await.json()["inventory"], member.json()["inventory"]);
    assert_eq!(home(&app, &other).await.json()["bin"], public["bin"]);
}

#[laravel::test]
async fn reciprocal_visits_move_only_each_donors_own_stack_into_the_opposite_bin(app: Application) {
    app::testing::sunny_start(&app);
    let first = register(&app).await;
    let second = account(&app, "Marlowe").await;
    pitch(&app, &first, "heights").await;
    pitch(&app, &second, "grove").await;
    let a = act(&app, &first, "/game/privacy", json!({"privacy":"public"})).await;
    let b = act(&app, &second, "/game/privacy", json!({"privacy":"code"})).await;
    let a_room = &a["social"]["room"];
    let b_room = &b["social"]["room"];
    act(&app, &first, "/game/visit", json!({"code":b["social"]["invite_code"]})).await;
    act(&app, &second, "/game/visit", json!({"room":a_room})).await;
    let (sent, received) = tokio::join!(
        on_island(&app, &first, BIN, transfer(b_room, 0, "give", "turnip_seed", 3, 4)),
        on_island(&app, &second, BIN, transfer(a_room, 0, "give", "carrot_seed", 2, 6))
    );
    let first_receipt = sent.assert_ok().json();
    let second_receipt = received.assert_ok().json();
    let first_home = home(&app, &first).await.json();
    let second_home = home(&app, &second).await.json();
    assert_eq!(first_home["bin"], second_receipt["bin"]);
    assert_eq!(second_home["bin"], first_receipt["bin"]);
    assert_eq!(first_home["bin"]["items"], json!([{"kind":"carrot_seed","quantity":2}]));
    assert_eq!(
        second_home["bin"]["items"],
        json!([{"kind":"turnip_seed","quantity":3}])
    );
    assert_eq!(amount(&first_home, "turnip_seed"), 1);
    assert_eq!(amount(&first_home, "carrot_seed"), 6);
    assert_eq!(amount(&second_home, "turnip_seed"), 4);
    assert_eq!(amount(&second_home, "carrot_seed"), 4);
    for (before, after) in [(a, first_home), (b, second_home)] {
        assert_eq!(before["storage"]["chest"], after["storage"]["chest"]);
        assert_eq!(before["world"]["coins"], after["world"]["coins"]);
    }
}
