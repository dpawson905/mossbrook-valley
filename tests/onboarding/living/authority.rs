use super::*;
use app::jobs::AdvanceHomesteads;

#[laravel::test]
async fn furniture_stays_with_its_household_and_respects_other_yards_and_shared_space(app: Application) {
    app::testing::sunny_start(&app);
    let host = register(&app).await;
    prepared(&app, &host).await;
    let player = account(&app, "Sage").await;
    let member = join(&app, &host, &player, "grove").await;
    let make = "/game/furniture/make";
    let put = "/game/furniture/place";
    let store = "/game/furniture/pack";
    let bench = json!({"kind":"bench"});
    let site = place("bench", &json!({"x":105,"z":79}));
    let station = item(&member.json()["objects"], "workbench")["id"].clone();
    for (path, input) in [
        (make, bench.clone()),
        (put, site.clone()),
        (store, json!({"id":station})),
    ] {
        on_island(&app, &member, path, input)
            .await
            .assert_unprocessable()
            .assert_invalid(&["opening"]);
    }
    let equipped = resident_bench(&app, &member).await;
    fund(&app, &member, &equipped).await;
    let events = laravel::broadcast::fake();
    let made = act(&app, &member, make, bench.clone()).await;
    assert_eq!(amount(&made, "decor_bench"), 1);
    let shared = home(&app, &host).await.json();
    assert_eq!(item(&shared["merchant"]["offers"], "decor_bench")["buy"], 24);
    let mut private_check = shared.clone();
    private_check.as_object_mut().unwrap().remove("merchant");
    assert!(!private_check.to_string().contains("decor_bench"));
    on_island(&app, &host, put, site.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["inventory"]);
    on_island(&app, &member, put, place("bench", &json!({"x":28,"z":11})))
        .await
        .assert_unprocessable()
        .assert_invalid(&["position"]);
    let room = &made["social"]["room"];
    on_island(
        &app,
        &member,
        BIN,
        json!({
            "room":room,"direction":"give","kind":"decor_bench","quantity":1,"expected":1,"revision":0
        }),
    )
    .await
    .assert_unprocessable()
    .assert_invalid(&["kind"]);
    assert_eq!(home(&app, &member).await.json()["inventory"], made["inventory"]);
    events.assert_nothing_broadcasted();
    let placed = act(&app, &member, put, site.clone()).await;
    let seat = mine(&placed, "objects", "bench");
    let inspect = home(&app, &host).await.json();
    let view = at(&inspect["objects"], &site);
    assert_eq!(view["id"], seat["id"]);
    assert!(view.get("refund").is_none());
    assert_eq!(view["movable"], false);
    let selected = json!({"id":seat["id"]});
    on_island(&app, &host, store, selected.clone()).await.assert_not_found();
    let packed = act(&app, &member, store, selected.clone()).await;
    assert_eq!(packed["inventory"], made["inventory"]);
    let changes = events.broadcast_named("world.changed");
    assert_eq!(changes.len(), 2);
    assert!(
        changes
            .iter()
            .all(|e| e.channels == [presence(&shared)] && e.payload == json!({}))
    );
    let receipt = act(
        &app,
        &member,
        BIN,
        json!({
            "room":room,"direction":"give","kind":"wood","quantity":1,
            "expected":amount(&packed, "wood"),"revision":packed["bin"]["revision"]
        }),
    )
    .await;
    assert_eq!(item(&receipt["inventory"], "decor_bench")["name"], "Garden bench");
    assert!(!receipt["bin"].to_string().contains("decor_bench"));
    let deposit = json!({"kind":"decor_bench","quantity":1,"expected":1,"direction":"deposit"});
    let chest = act(&app, &member, "/game/storage", deposit.clone()).await;
    on_island(&app, &host, "/game/storage", deposit)
        .await
        .assert_unprocessable()
        .assert_invalid(&["kind"]);
    assert!(
        home(&app, &host).await.json()["storage"]["chest"]
            .as_array()
            .unwrap()
            .is_empty()
    );
    let left = on_island(&app, &member, PACK, pack(room, &member)).await;
    left.assert_ok();
    for (path, body) in [(make, bench), (put, site), (store, selected)] {
        on_island(&app, &member, path, body).await.assert_conflict();
    }
    let returned = join(&app, &host, &left, "heights").await;
    returned
        .assert_json_path("inventory", &chest["inventory"])
        .assert_json_path("storage", &chest["storage"]);
}

#[laravel::test]
async fn shared_wild_harvest_private_builds_and_personal_yards_use_the_same_collision_map(app: Application) {
    app::testing::sunny_start(&app);
    let host = register(&app).await;
    let own = prepared(&app, &host).await;
    let player = account(&app, "Beau").await;
    let guest = join(&app, &host, &player, "grove").await;
    let events = laravel::broadcast::fake();
    let equipped = resident_bench(&app, &guest).await;
    let changes = events.broadcast_named("world.changed");
    assert_eq!(changes.len(), 2);
    assert!(changes.iter().all(|m| m.channels == [presence(&equipped)]));
    fund(&app, &host, &own).await;
    fund(&app, &guest, &equipped).await;
    let garden = act(&app, &guest, "/game/place", place("bed", &json!({"x":57,"z":8}))).await;
    let plots = home(&app, &host).await.json();
    for (actor, x, z) in [(&host, 57, 9), (&host, 34, 12), (&guest, 28, 11), (&guest, 5, 12)] {
        let destination = json!({"x":x,"z":z});
        let state = home(&app, actor).await.json();
        assert!(state["world"]["reserved"].as_array().unwrap().contains(&destination));
        on_island(&app, actor, "/game/place", place("bed", &destination))
            .await
            .assert_unprocessable();
        on_island(&app, actor, "/game/till", destination)
            .await
            .assert_unprocessable();
    }
    let bed = mine(&garden, "objects", "bed");
    let bench = mine(&equipped, "objects", "workbench");
    for (route, body) in [
        ("/game/remove", json!({"id":bed["id"]})),
        ("/game/relocate", json!({"id":bench["id"],"x":108,"z":82,"rotation":1})),
        ("/game/workshop", json!({"kind":"satchel","workbench_id":bench["id"]})),
    ] {
        on_island(&app, &host, route, body).await.assert_not_found();
    }
    on_island(&app, &host, "/game/plant", json!({"x":57,"z":8,"kind":"pumpkin"}))
        .await
        .assert_unprocessable();
    let planted = act(&app, &guest, "/game/plant", json!({"x":57,"z":8,"kind":"carrot"})).await;
    let carrot = mine(&planted, "crops", "carrot");
    on_island(
        &app,
        &host,
        "/game/transplant",
        json!({"id":carrot["id"],"from_x":57,"from_z":8,"x":106,"z":80}),
    )
    .await
    .assert_not_found();
    let raised = act(&app, &guest, "/game/place", place("well", &json!({"x":105,"z":79}))).await;
    on_island(&app, &host, "/game/place", place("bed", &json!({"x":106,"z":80})))
        .await
        .assert_unprocessable();
    assert_eq!(home(&app, &host).await.json()["inventory"], plots["inventory"]);
    let bush = act(
        &app,
        &guest,
        "/game/place",
        place("berry_bush", &json!({"x":108,"z":82})),
    )
    .await;
    let berry = mine(&bush, "objects", "berry_bush");
    on_island(&app, &host, "/game/gather", json!({"id":berry["id"]}))
        .await
        .assert_not_found();
    let tree = item(&raised["objects"], "fir");
    assert!(tree["owner_id"].is_null());
    let pick = json!({"id":tree["id"]});
    let (a, b) = tokio::join!(
        on_island(&app, &host, "/game/gather", pick.clone()),
        on_island(&app, &guest, "/game/gather", pick)
    );
    let (picked, too_late) = if a.status().is_success() { (a, b) } else { (b, a) };
    picked.assert_ok();
    too_late.assert_not_found();
    let mine_after = home(&app, &host).await.json();
    let theirs_after = home(&app, &guest).await.json();
    assert_eq!(
        amount(&plots, "wood") + amount(&bush, "wood") + 16,
        amount(&mine_after, "wood") + amount(&theirs_after, "wood")
    );
    for state in [mine_after, theirs_after] {
        assert!(
            !state["objects"]
                .as_array()
                .unwrap()
                .iter()
                .any(|item| item["id"] == tree["id"])
        );
    }
}

#[laravel::test]
async fn founder_authority_private_rooms_and_a_shared_visitor_projection(app: Application) {
    app::testing::sunny_start(&app);
    let founder = register(&app).await;
    prepared(&app, &founder).await;
    let player = account(&app, "Lark").await;
    let other = support::legacy(&app).await;
    let member = join(&app, &founder, &player, "grove").await;
    let private = member.json();
    let channel = presence(&private);
    let inbox = format!("private-{}", founder.json()["social"]["inbox"].as_str().unwrap());
    subscribe(&app, &member, &channel).await.assert_ok();
    subscribe(&app, &member, &inbox).await.assert_forbidden();
    subscribe(&app, &other, &channel).await.assert_forbidden();
    get(&app, &member, "/game/guestbook").await.assert_forbidden();
    get(&app, &member, INVITES).await.assert_forbidden();
    for (path, body) in [
        (INVITES, json!({})),
        ("/game/profile", json!({"display_name":"Bad","farm_name":"Taken"})),
        ("/game/privacy", json!({"privacy":"public"})),
        ("/game/invite/rotate", json!({})),
        ("/game/residents/invitations/revoke", json!({"id":1})),
        (PACK, pack(&private["social"]["room"], &founder)),
    ] {
        on_island(&app, &member, path, body).await.assert_forbidden();
    }
    let events = laravel::broadcast::fake();
    let changed = act(&app, &member, "/game/profile", json!({"display_name":"Juniper"})).await;
    assert_eq!(changed["community"]["members"][1]["player"]["display_name"], "Juniper");
    let messages = events.broadcast_named("appearance.changed");
    assert!(
        messages
            .iter()
            .any(|m| m.channels == [channel.as_str()] && m.payload["player"]["id"] == id(&member))
    );
    let room = &private["social"]["room"];
    act(
        &app,
        &member,
        "/game/pose",
        json!({"room":room,"x":0,"z":39,"moving":true,"yaw":0}),
    )
    .await;
    act(&app, &member, "/game/emote", json!({"room":room,"emote":"clap"})).await;
    assert_eq!(
        events.broadcast_named("player.pose")[0].payload["player_id"],
        id(&member)
    );
    assert_eq!(events.broadcast_named("player.emote")[0].channels, [channel.as_str()]);

    let code = act(&app, &founder, "/game/privacy", json!({"privacy":"code"})).await;
    let refreshed = home(&app, &member).await.json();
    assert!(refreshed["social"]["invite_code"].is_null());
    assert_eq!(refreshed["social"]["room"], code["social"]["room"]);
    subscribe(&app, &member, &channel).await.assert_forbidden();
    subscribe(&app, &member, &presence(&code)).await.assert_ok();
    let shared = act(&app, &founder, "/game/privacy", json!({"privacy":"public"})).await;
    let renamed = act(&app, &founder, "/game/profile", json!({"farm_name":"Seashell"})).await;
    home(&app, &member).await.assert_json_path("world.name", "Seashell");
    let current = &renamed["social"]["room"];
    let card = get(&app, &other, "/game/directory").await;
    card.assert_ok()
        .assert_json_count_at("farms", 1)
        .assert_json_path("farms.0.name", "Seashell");
    get(&app, &member, "/game/directory")
        .await
        .assert_json_count_at("farms", 0);
    on_island(&app, &member, "/game/visit", json!({"room":current}))
        .await
        .assert_not_found();
    let entered = act(&app, &other, "/game/visit", json!({"room":current})).await;
    assert_eq!(entered["community"]["members"], shared["community"]["members"]);
    assert_eq!(entered["community"]["role"], "visitor");
    assert_eq!(
        entered["objects"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|o| o["kind"] == "tent")
            .count(),
        2
    );
    let serialized = entered.to_string();
    for forbidden in [
        "water_due_at",
        "inventory",
        "invite_code",
        "fishing",
        "guest_key",
        "interior",
        "two_factor",
        "refund",
        "packed",
        private["world"]["code"].as_str().unwrap(),
        founder.json()["world"]["code"].as_str().unwrap(),
    ] {
        assert!(!serialized.contains(forbidden));
    }
    act(
        &app,
        &other,
        "/game/visit/note",
        json!({"room":current,"message":"Love the little tents!"}),
    )
    .await;
    get(&app, &founder, "/game/guestbook")
        .await
        .assert_json_count_at("entries", 1);
    let personal = home(&app, &member).await.json();
    assert!(personal["social"]["latest_note_id"].is_null());
    let back = on_island(&app, &member, SELECT, json!({"slot":1})).await;
    back.assert_ok();
    subscribe(&app, &back, &presence(&renamed)).await.assert_forbidden();
    on_island(&app, &back, "/game/visit", json!({"room":current}))
        .await
        .assert_not_found();
    get(&app, &back, "/game/directory")
        .await
        .assert_json_count_at("farms", 0);
}

#[laravel::test]
async fn residents_and_visitors_share_one_boost_and_only_the_planter_can_reap(app: Application) {
    app::testing::sunny_start(&app);
    let mut settings = profile("Gale");
    settings["crop_rate"] = json!(4);
    let founder = app.post("/game/register").json(settings).await;
    prepared(&app, &founder).await;
    let member = join(&app, &founder, &account(&app, "Leaf").await, "grove").await;
    resident_bench(&app, &member).await;
    let shown = act(&app, &founder, "/game/privacy", json!({"privacy":"public"})).await;
    let guest = support::legacy(&app).await;
    let room = &shown["social"]["room"];
    act(&app, &guest, "/game/visit", json!({"room":room})).await;
    let planted = act(
        &app,
        &member,
        "/game/plant",
        json!({"kind":"carrot","till":true,"x":57,"z":8}),
    )
    .await;
    let start = planted["server_time"].as_i64().unwrap();
    let carrot = mine(&planted, "crops", "carrot");
    let pick = json!({"id":carrot["id"]});
    let request = json!({"room":room,"x":57,"z":8,"id":carrot["id"]});
    on_island(&app, &member, "/game/residents/water", request.clone())
        .await
        .assert_not_found();
    on_island(&app, &founder, "/game/water", pick.clone())
        .await
        .assert_not_found();
    let events = laravel::broadcast::fake();
    let boosted = act(&app, &founder, "/game/residents/water", request.clone()).await;
    let other = &boosted["crops"][0];
    assert_eq!(other["ready_at"], start + 66 * 3600 / 4);
    assert!(other.get("water_due_at").is_none() && other.get("rain_watered").is_none());
    assert_eq!(events.broadcast_named("crop.helped")[0].channels, [presence(&shown)]);
    on_island(&app, &guest, "/game/visit/water", request)
        .await
        .assert_unprocessable();
    let fresh = act(
        &app,
        &member,
        "/game/plant",
        json!({"kind":"turnip","till":true,"x":58,"z":8}),
    )
    .await;
    let turnip = mine(&fresh, "crops", "turnip");
    let watered = act(
        &app,
        &guest,
        "/game/visit/water",
        json!({"id":turnip["id"],"x":58,"z":8,"room":room}),
    )
    .await;
    assert_eq!(watered["crops"][1]["visitor_boosted"], true);
    assert_eq!(watered["crops"][0]["owner_id"], id(&member));
    get(&app, &guest, "/game/directory")
        .await
        .assert_json_path("farms.0.crops", 2);
    app.travel(40.minutes());
    app.job(AdvanceHomesteads).await.assert_succeeded();
    let deadline = start + 54 * 3600 / 4;
    let after = home(&app, &founder).await.json();
    assert_eq!(after["crops"][0]["ready_at"], deadline);
    app.travel((deadline - start - 2400).seconds());
    home(&app, &founder).await.assert_json_path("crops.0.ripe", true);
    on_island(&app, &founder, "/game/harvest", pick.clone())
        .await
        .assert_not_found();
    act(&app, &member, "/game/harvest", pick).await;
    let farmer = home(&app, &member).await.json();
    assert!(amount(&farmer, "carrot") > 0);
    let retained = home(&app, &founder).await.json();
    assert_eq!(retained["inventory"], shown["inventory"]);
    assert_eq!(retained["crops"].as_array().unwrap().len(), 1);
}

#[laravel::test]
async fn only_the_shared_wild_bush_can_be_picked_by_different_households(app: Application) {
    app::testing::sunny_start(&app);
    let host = register(&app).await;
    let initial = prepared(&app, &host).await;
    fund(&app, &host, &initial).await;
    let garden = act(
        &app,
        &host,
        "/game/place",
        place("berry_bush", &json!({"x":105,"z":79})),
    )
    .await;
    let planted = mine(&garden, "objects", "berry_bush");
    let wild = garden["objects"]
        .as_array()
        .unwrap()
        .iter()
        .find(|o| o["kind"] == "berry_bush" && o["owner_id"].is_null())
        .unwrap();
    let guest = account(&app, "Lily").await;
    let member = join(&app, &host, &guest, "cove").await;
    resident_bench(&app, &member).await;
    let pick_wild = json!({"id":wild["id"]});
    let pick_own = json!({"id":planted["id"]});
    let picked = act(&app, &member, "/game/gather", pick_wild.clone()).await;
    assert_eq!(amount(&picked, "berry"), 6);
    let seen = home(&app, &host).await.json();
    let waiting = at(&seen["objects"], wild);
    assert_eq!(waiting["id"], wild["id"]);
    assert_eq!(waiting["berries_ready_at"], planted["berries_ready_at"]);
    assert!(waiting["gather"].is_null());
    on_island(&app, &host, "/game/gather", pick_wild.clone())
        .await
        .assert_unprocessable();
    let events = laravel::broadcast::fake();
    app.travel(72.hours());
    app.job(AdvanceHomesteads).await.assert_succeeded();
    let messages = events.broadcast_named("world.changed");
    assert_eq!(messages.len(), 1);
    assert_eq!(messages[0].channels, [presence(&picked)]);
    let fruit = home(&app, &member).await.json();
    assert_eq!(at(&fruit["objects"], wild)["gather"]["quantity"], 6);
    let private = at(&fruit["objects"], planted);
    assert_eq!(private["owner_id"], id(&host));
    assert!(private["gather"].is_null() && private.get("refund").is_none());
    on_island(&app, &member, "/game/gather", pick_own.clone())
        .await
        .assert_not_found();
    on_island(&app, &member, "/game/remove", pick_own.clone())
        .await
        .assert_not_found();
    on_island(
        &app,
        &member,
        "/game/relocate",
        json!({"id":planted["id"],"x":108,"z":82,"rotation":0}),
    )
    .await
    .assert_not_found();
    act(&app, &host, "/game/gather", pick_own).await;
    let next = act(&app, &host, "/game/gather", pick_wild).await;
    assert_eq!(amount(&next, "berry"), 12);
    assert_eq!(amount(&home(&app, &member).await.json(), "berry"), 6);
}
