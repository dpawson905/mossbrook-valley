use super::*;

const REVOKE: &str = "/game/residents/invitations/revoke";

#[laravel::test]
async fn only_registered_accounts_can_use_a_short_lived_move_in_key(app: Application) {
    app::testing::sunny_start(&app);
    let owner = register(&app).await;
    pitch(&app, &owner, "heights").await;
    let player = account(&app, "Jules").await;
    let guest = support::legacy(&app).await;
    let demo = app.post("/game/session").json(json!({})).await;
    let invite = issue(&app, &owner).await;
    let token = invite["token"].as_str().unwrap();
    assert_eq!(token.len(), 43);
    assert_eq!(invite["expires_at"], laravel::now().timestamp().as_second() + 7 * 86400);
    let request = board(&invite, "pond");
    for path in [INVITES, PREVIEW, JOIN, REVOKE, PACK, RESTORE] {
        app.post(path).json(json!({})).await.assert_unauthorized();
    }
    for save in [&guest, &demo] {
        for (path, input) in [(INVITES, json!({})), (PREVIEW, key(&invite)), (JOIN, request.clone())] {
            on_island(&app, save, path, input).await.assert_forbidden();
        }
        get(&app, save, INVITES).await.assert_forbidden();
    }
    let history = get(&app, &owner, INVITES).await.json();
    assert_eq!(history["invitations"][0].as_object().unwrap().len(), 5);
    assert_eq!(history["invitations"][0]["id"], invite["id"]);
    assert!(!history.to_string().contains(token));
    assert!(!home(&app, &owner).await.json().to_string().contains(token));
    let token_hash = laravel::db::query!("SELECT token_hash FROM resident_invitations")
        .select_one_as::<Vec<u8>>()
        .await
        .unwrap()
        .unwrap();
    assert_eq!(token_hash.len(), 32);
    on_island(&app, &owner, JOIN, request.clone()).await.assert_forbidden();
    let mut other = profile("Invalid");
    other["invitation"] = invite["token"].clone();
    app.post("/game/register")
        .json(other)
        .await
        .assert_unprocessable()
        .assert_invalid(&["invitation"]);
    on_island(&app, &player, PREVIEW, json!({"token":owner.json()["world"]["code"]}))
        .await
        .assert_unprocessable();
    on_island(&app, &player, JOIN, json!({"site":"grove","token":token,"coins":400}))
        .await
        .assert_unprocessable();
    on_island(&app, &player, JOIN, json!({"site":"unknown","token":token}))
        .await
        .assert_unprocessable();
    pitch(&app, &player, "cove").await;
    on_island(&app, &player, REVOKE, json!({"id":invite["id"]}))
        .await
        .assert_unprocessable();
    act(&app, &owner, REVOKE, json!({"id":invite["id"]})).await;
    on_island(&app, &player, PREVIEW, key(&invite))
        .await
        .assert_unprocessable();
    on_island(&app, &player, JOIN, request).await.assert_unprocessable();
    let pending = issue(&app, &owner).await;
    app.travel((7_i64 * 86400 - 1).seconds());
    act(&app, &player, PREVIEW, key(&pending)).await;
    app.travel(1.second());
    on_island(&app, &player, PREVIEW, key(&pending))
        .await
        .assert_unprocessable();
    on_island(&app, &player, JOIN, board(&pending, "willow"))
        .await
        .assert_unprocessable();
    let history = get(&app, &owner, INVITES).await.json();
    assert!(history["invitations"][0]["used_at"].is_null());
    assert!(history["invitations"][1]["revoked_at"].is_number());
    app.assert_database_count("homesteads", 4).await;
}

#[laravel::test]
async fn one_invite_allows_one_camp_even_with_two_players_boarding_together(app: Application) {
    let owner = register(&app).await;
    pitch(&app, &owner, "summit").await;
    let a = account(&app, "Terry").await;
    let b = account(&app, "Pat").await;
    let invite = issue(&app, &owner).await;
    let (first, second) = tokio::join!(
        on_island(&app, &a, JOIN, board(&invite, "grove")),
        on_island(&app, &b, JOIN, board(&invite, "willow"))
    );
    let (won, lost) = if first.status().is_success() {
        (first, second)
    } else {
        (second, first)
    };
    won.assert_ok().assert_json_count_at("community.members", 2);
    lost.assert_unprocessable().assert_invalid(&["token"]);
    let links = get(&app, &owner, INVITES).await.json();
    assert!(links["invitations"][0]["used_at"].is_number());
    on_island(&app, &owner, REVOKE, json!({"id":invite["id"]}))
        .await
        .assert_unprocessable();
    let spare = issue(&app, &owner).await;
    on_island(&app, &won, JOIN, board(&spare, "pond"))
        .await
        .assert_unprocessable();
    app.assert_database_count("homesteads", 4).await;
    app.assert_database_count("inventory_items", 14).await;
}

#[laravel::test]
async fn legacy_islands_accommodate_five_residents_without_replanting_or_displacing_farms(app: Application) {
    app::testing::sunny_start(&app);
    let legacy = support::legacy(&app).await;
    let first = legacy.json();
    let host = on_island(
        &app,
        &legacy,
        "/game/claim",
        json!({"email":"former@example.test","password":format!("Z1{}",laravel::str::random(25))}),
    )
    .await;
    host.assert_ok();
    let initial = issue(&app, &host).await;
    let mut tickets = vec![initial];
    for _ in 1..5 {
        tickets.push(issue(&app, &host).await);
    }
    on_island(&app, &host, INVITES, json!({})).await.assert_unprocessable();
    for (index, site) in ["grove", "heights", "pond", "summit", "cove"].iter().enumerate() {
        let player = account(&app, &format!("P{index}")).await;
        let preview = act(&app, &player, PREVIEW, key(&tickets[index])).await;
        assert_eq!(preview["sites"].as_array().unwrap().len(), 5 - index);
        let boarded = on_island(&app, &player, JOIN, board(&tickets[index], site)).await;
        boarded.assert_ok().assert_json_count_at("community.members", index + 2);
        assert_eq!(boarded.json()["animal_catalog"][0]["owned"], 0);
        assert_eq!(boarded.json()["animal_catalog"][0]["capacity"], 0);
        assert!(boarded.json()["animals"][0].get("available").is_none());
    }
    let state = home(&app, &host).await.json();
    assert_eq!(state["community"]["members"].as_array().unwrap().len(), 6);
    assert_eq!(
        state["objects"].as_array().unwrap().len(),
        first["objects"].as_array().unwrap().len() + 10
    );
    for k in [
        "inventory",
        "animals",
        "crops",
        "orchard",
        "interior",
        "storage",
        "fishing",
    ] {
        assert_eq!(first[k], state[k], "{k}");
    }
    for original in first["objects"].as_array().unwrap() {
        let kept = state["objects"]
            .as_array()
            .unwrap()
            .iter()
            .find(|o| o["id"] == original["id"])
            .unwrap();
        assert_eq!(kept["kind"], original["kind"]);
        if !original["owner_id"].is_null() {
            assert_eq!(original, kept);
        }
    }
    let mut occupied = std::collections::HashSet::new();
    for item in state["objects"].as_array().unwrap() {
        for dx in 0..item["width"].as_i64().unwrap() {
            for dz in 0..item["depth"].as_i64().unwrap() {
                assert!(occupied.insert((item["x"].as_i64().unwrap() + dx, item["z"].as_i64().unwrap() + dz)));
            }
        }
    }
    on_island(&app, &host, INVITES, json!({})).await.assert_unprocessable();
    app.assert_database_count("homesteads", 11).await;
}

#[laravel::test]
async fn a_house_or_a_garden_claimed_since_preview_cannot_be_overwritten(app: Application) {
    app::testing::sunny_start(&app);
    let host = register(&app).await;
    let initial = prepared(&app, &host).await;
    let neighbor = account(&app, "Ari").await;
    let invite = issue(&app, &host).await;
    let preview = act(&app, &neighbor, PREVIEW, key(&invite)).await;
    assert_eq!(preview["sites"].as_array().unwrap().len(), 5);
    let timber = at(&initial["objects"], &json!({"x":32,"z":6}));
    act(&app, &host, "/game/gather", json!({"id":timber["id"]})).await;
    let arbor = act(&app, &host, "/game/place", place("workbench", &json!({"x":38,"z":6}))).await;
    let growing = act(
        &app,
        &host,
        "/game/plant",
        json!({"x":96,"z":6,"kind":"carrot","till":true}),
    )
    .await;
    for site in ["grove", "heights", "willow"] {
        on_island(&app, &neighbor, JOIN, board(&invite, site))
            .await
            .assert_unprocessable()
            .assert_invalid(&["site"]);
    }
    let updated = act(&app, &neighbor, PREVIEW, key(&invite)).await;
    assert_eq!(updated["sites"].as_array().unwrap().len(), 3);
    let joined = on_island(&app, &neighbor, JOIN, board(&invite, "pond")).await;
    joined.assert_ok();
    let saved = home(&app, &host).await.json();
    assert_eq!(saved["crops"], growing["crops"]);
    for state in [&arbor, &saved] {
        assert_eq!(at(&state["objects"], &json!({"x":38,"z":6}))["kind"], "workbench");
    }
    assert_eq!(saved["inventory"], growing["inventory"]);
}

#[laravel::test]
async fn several_shared_islands_remain_distinct_after_login_and_do_not_use_owned_slots(app: Application) {
    let host = register(&app).await;
    let second = account(&app, "Ren").await;
    pitch(&app, &host, "summit").await;
    pitch(&app, &second, "heights").await;
    let credentials = profile("Kai");
    let owner = app.post("/game/register").json(&credentials).await;
    let first = join(&app, &host, &owner, "grove").await;
    resident_bench(&app, &first).await;
    let next = join(&app, &second, &first, "grove").await;
    assert_eq!(next.json()["world"]["slot"], 5);
    assert_eq!(next.json()["workshop"]["has_workbench"], false);
    let restores = app
        .post("/game/login")
        .json(json!({"email":credentials["email"],"password":credentials["password"]}))
        .await;
    restores
        .assert_ok()
        .assert_json_path("world.slot", 1)
        .assert_json_path("shared_count", 2)
        .assert_json_path("island_count", 1)
        .assert_json_count_at("inventory", 0);
    let list = get(&app, &restores, "/game/islands").await;
    list.assert_ok()
        .assert_json_count_at("shared", 2)
        .assert_json_count_at("islands", 1)
        .assert_json_path("shared.0.phase", "free")
        .assert_json_path("shared.1.phase", "workbench");
    let original = on_island(&app, &restores, SELECT, json!({"slot":4})).await;
    original
        .assert_ok()
        .assert_json_path("world.code", &first.json()["world"]["code"]);
    on_island(&app, &original, SELECT, json!({"slot":6}))
        .await
        .assert_unprocessable();
    on_island(&app, &original, "/game/islands", json!({"slot":4,"name":"No"}))
        .await
        .assert_unprocessable();
    on_island(&app, &original, "/game/islands", json!({"slot":3,"name":"Open"}))
        .await
        .assert_ok()
        .assert_json_path("island_count", 2);
}

#[laravel::test]
async fn all_six_castaway_sites_remain_walkable_and_missing_timber_points_to_real_wood(app: Application) {
    app::testing::sunny_start(&app);
    let host = register(&app).await;
    let state = prepared(&app, &host).await;
    let taken = at(&state["objects"], &state["opening"]["sites"][1]["wood"]);
    act(&app, &host, "/game/gather", json!({"id":taken["id"]})).await;
    for (n, site) in ["grove", "heights", "pond", "summit", "cove"].iter().enumerate() {
        let guest = account(&app, &format!("S{n}")).await;
        let member = join(&app, &host, &guest, site).await;
        let current = member.json();
        let point = &current["opening"]["sites"][n + 1];
        let source = at(&current["objects"], &point["wood"]);
        assert_eq!(source["gather"]["kind"], "wood");
        assert!(source["owner_id"].is_null());
        assert_ne!(source["id"], taken["id"]);
        act(&app, &member, "/game/gather", json!({"id":source["id"]})).await;
        let built = act(&app, &member, "/game/place", place("workbench", &point["bench"])).await;
        assert_eq!(built["opening"]["phase"], "free");
        assert_eq!(mine(&built, "objects", "workbench")["x"], point["bench"]["x"]);
    }
    let full = home(&app, &host).await.json();
    super::super::sites::clear_paths(&full);
    assert_eq!(full["community"]["members"].as_array().unwrap().len(), 6);
    on_island(&app, &host, INVITES, json!({})).await.assert_unprocessable();
    for kind in ["workbench", "chest", "tent"] {
        assert_eq!(
            full["objects"]
                .as_array()
                .unwrap()
                .iter()
                .filter(|o| o["kind"] == kind)
                .count(),
            6
        );
    }
}

#[laravel::test]
async fn the_same_player_cannot_keep_an_old_visit_to_the_island_they_joined(app: Application) {
    app::testing::sunny_start(&app);
    let founder = register(&app).await;
    prepared(&app, &founder).await;
    let public = act(&app, &founder, "/game/privacy", json!({"privacy":"public"})).await;
    let room = &public["social"]["room"];
    let credentials = profile("Hope");
    let visitor = app.post("/game/register").json(&credentials).await;
    let supplies = pitch(&app, &visitor, "cove").await;
    act(&app, &visitor, "/game/visit", json!({"room":room})).await;
    let invite = issue(&app, &founder).await;
    on_island(&app, &visitor, PREVIEW, key(&invite))
        .await
        .assert_forbidden();
    on_island(&app, &visitor, JOIN, board(&invite, "grove"))
        .await
        .assert_forbidden();
    let current = app
        .post("/game/login")
        .json(json!({"email":credentials["email"],"password":credentials["password"]}))
        .await;
    let member = on_island(&app, &current, JOIN, board(&invite, "grove")).await;
    member.assert_ok();
    subscribe(&app, &visitor, &presence(&public)).await.assert_forbidden();
    on_island(&app, &visitor, "/game/visit/refresh", json!({"room":room}))
        .await
        .assert_not_found();
    on_island(
        &app,
        &visitor,
        BIN,
        json!({"room":room,"direction":"give","kind":"carrot_seed","quantity":1,"expected":6,"revision":0}),
    )
    .await
    .assert_forbidden();
    assert_eq!(home(&app, &visitor).await.json()["inventory"], supplies["inventory"]);
    app.assert_database_count("visit_grants", 0).await;
}

#[laravel::test]
async fn competing_claims_for_one_site_keep_the_other_invitation_usable(app: Application) {
    app::testing::sunny_start(&app);
    let host = register(&app).await;
    pitch(&app, &host, "pond").await;
    let one = account(&app, "Forest").await;
    let two = account(&app, "Cloud").await;
    let first = issue(&app, &host).await;
    let second = issue(&app, &host).await;
    let (a, b) = tokio::join!(
        on_island(&app, &one, JOIN, board(&first, "summit")),
        on_island(&app, &two, JOIN, board(&second, "summit"))
    );
    let (winner, loser, player, unused) = if a.status().is_success() {
        (a, b, &two, &second)
    } else {
        (b, a, &one, &first)
    };
    winner.assert_ok().assert_json_path("opening.site", "summit");
    loser.assert_unprocessable().assert_invalid(&["site"]);
    let remaining = act(&app, player, PREVIEW, key(unused)).await;
    assert_eq!(remaining["returning"], false);
    assert!(
        remaining["sites"]
            .as_array()
            .unwrap()
            .iter()
            .all(|s| s["id"] != "summit")
    );
    let last = on_island(&app, player, JOIN, board(unused, "heights")).await;
    last.assert_ok().assert_json_count_at("community.members", 3);
    let state = home(&app, &host).await.json();
    assert_eq!(
        state["objects"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|o| o["kind"] == "tent")
            .count(),
        3
    );
    app.assert_database_count("homesteads", 5).await;
}
