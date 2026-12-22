use super::*;
use app::jobs::AdvanceHomesteads;
use app::models::InventoryItem;
use laravel::model::update;

#[laravel::test]
async fn packing_retires_access_for_every_session_even_after_the_same_player_returns(app: Application) {
    app::testing::sunny_start(&app);
    let host = register(&app).await;
    prepared(&app, &host).await;
    let credentials = profile("Iris");
    let first = app.post("/game/register").json(&credentials).await;
    let second = on_island(&app, &first, "/game/islands", json!({"slot":2,"name":"Shell"})).await;
    second.assert_ok();
    let resident = join(&app, &host, &second, "grove").await;
    let state = resident.json();
    let room = &state["social"]["room"];
    let channel = presence(&state);
    let another = app
        .post("/game/login")
        .json(json!({"email":credentials["email"],"password":credentials["password"]}))
        .await;
    let tab = on_island(&app, &another, SELECT, json!({"slot":4})).await;
    tab.assert_ok();
    subscribe(&app, &tab, &channel).await.assert_ok();
    let spare = issue(&app, &host).await;
    let input = pack(room, &resident);
    for value in [json!(false), json!("true"), json!(1), Value::Null] {
        let mut bad = input.clone();
        bad["confirm"] = value;
        on_island(&app, &host, PACK, bad).await.assert_unprocessable();
    }
    on_island(&app, &host, PACK, pack(room, &host)).await.assert_not_found();
    let events = laravel::broadcast::fake();
    let left = on_island(&app, &host, PACK, input.clone()).await;
    left.assert_ok().assert_json_count_at("community.members", 1);
    assert_ne!(left.json()["social"]["room"], *room);
    let retired = events.broadcast_named("visit.revoked");
    assert_eq!(retired.len(), 1);
    assert_eq!(retired[0].channels, [channel.as_str()]);
    assert_eq!(retired[0].payload, json!({}));
    on_island(&app, &host, PACK, input).await.assert_forbidden();
    for old in [&tab, &resident] {
        subscribe(&app, old, &channel).await.assert_forbidden();
        subscribe(&app, old, &presence(&left.json())).await.assert_forbidden();
        on_island(&app, old, "/game/emote", json!({"room":room,"emote":"heart"}))
            .await
            .assert_conflict()
            .assert_header("x-hearthstead-session", "changed");
        on_island(
            &app,
            old,
            "/game/gather",
            json!({"id":item(&state["objects"],"stone")["id"]}),
        )
        .await
        .assert_conflict();
        get(&app, old, "/game/home").await.assert_conflict();
    }
    let personal = home(&app, &resident).await;
    personal
        .assert_json_path("world.slot", 2)
        .assert_json_path("world.name", "Shell");
    let saves = get(&app, &personal, "/game/islands").await.json();
    assert!(saves.get("shared").is_none());
    on_island(&app, &personal, SELECT, json!({"slot":4}))
        .await
        .assert_unprocessable();
    on_island(&app, &personal, PREVIEW, key(&spare))
        .await
        .assert_unprocessable();
    let returned = join(&app, &host, &personal, "heights").await;
    returned.assert_json_path("world.slot", 5);
    assert_ne!(returned.json()["world"]["code"], state["world"]["code"]);
    on_island(&app, &tab, "/game/fishing/cast", json!({"x":0,"z":16}))
        .await
        .assert_conflict();
    subscribe(&app, &tab, &presence(&returned.json()))
        .await
        .assert_forbidden();
    home(&app, &tab).await.assert_json_path("world.slot", 1);
    let departed = on_island(
        &app,
        &returned,
        PACK,
        pack(&returned.json()["social"]["room"], &returned),
    )
    .await;
    departed.assert_ok().assert_json_path("world.slot", 2);
    app.assert_database_count("homesteads", 4).await;
}

fn restore(entry: &Value, x: i64, z: i64) -> Value {
    json!({"id":entry["id"],"type":entry["type"],"x":x,"z":z})
}

#[laravel::test]
async fn packed_construction_keeps_its_deadline_and_displaced_crops_follow_their_original_support(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let host = register(&app).await;
    let first = prepared(&app, &host).await;
    fund(&app, &host, &first).await;
    let player = account(&app, "Wren").await;
    let member = join(&app, &host, &player, "grove").await;
    let free = resident_bench(&app, &member).await;
    fund(&app, &member, &free).await;
    super::super::construction::buy(&app, &member, &free, "apple_sapling", 1).await;
    let location = json!({"x":107,"z":79});
    act(&app, &member, "/game/place", place("bed", &location)).await;
    act(&app, &member, "/game/plant", json!({"x":107,"z":79,"kind":"carrot"})).await;
    act(&app, &member, "/game/plant", json!({"x":106,"z":81,"kind":"apple"})).await;
    act(
        &app,
        &member,
        "/game/place",
        json!({"kind":"bench","rotation":1,"x":105,"z":79}),
    )
    .await;
    let built = act(&app, &member, CABIN, json!({})).await;
    let end = built["opening"]["construction_ready_at"].as_i64().unwrap();
    assert_eq!(end - built["server_time"].as_i64().unwrap(), 72_000);
    let cabin_id = mine(&built, "objects", "tent")["id"].clone();
    let room = &built["social"]["room"];
    let donation = act(
        &app,
        &member,
        BIN,
        json!({"room":room,"direction":"give","kind":"turnip_seed","quantity":1,"expected":4,"revision":0}),
    )
    .await;
    act(
        &app,
        &member,
        "/game/storage",
        json!({"kind":"turnip_seed","direction":"deposit","quantity":2,"expected":3}),
    )
    .await;
    let id = Homestead::query()
        .filter(Homestead::owner_id.eq(id(&member)) & Homestead::slot.eq(4))
        .value(Homestead::id)
        .await?
        .unwrap();
    update!(InventoryItem::query().filter(InventoryItem::homestead_id.eq(id) & InventoryItem::kind.eq("wood")) {quantity:3000}).await?;
    let before = home(&app, &member).await.json();
    let returning = on_island(&app, &member, PACK, pack(room, &member)).await;
    returning
        .assert_ok()
        .assert_json_path("world.code", &player.json()["world"]["code"]);
    let empty = home(&app, &host).await.json();
    assert_eq!(
        empty["community"]["members"],
        json!([before["community"]["members"][0]])
    );
    assert_eq!(empty["bin"], donation["bin"]);
    assert_eq!(empty["crops"], json!([]));
    for tile in [json!({"x":106,"z":79}), location, json!({"x":106,"z":81})] {
        act(&app, &host, "/game/place", place("path", &tile)).await;
    }
    let events = laravel::broadcast::fake();
    app.travel(20.hours());
    for _ in 0..2 {
        app.job(AdvanceHomesteads).await.assert_succeeded();
    }
    events.assert_nothing_broadcasted();
    let invite = issue(&app, &host).await;
    let preview = act(&app, &returning, PREVIEW, key(&invite)).await;
    assert_eq!(preview["returning"], true);
    let landed = on_island(&app, &returning, JOIN, board(&invite, "heights")).await;
    let current = landed
        .assert_ok()
        .assert_json_count_at("packed", 3)
        .assert_json_path("opening.phase", "settled")
        .assert_json_path("opening.construction_ready_at", end)
        .assert_json_missing_path("community.members.1.cabin_started_at")
        .assert_json_missing_path("community.members.1.cabin_ready_at")
        .assert_json_count_at("crops", 0)
        .assert_json_count_at("orchard", 0)
        .json();
    for k in ["inventory", "storage", "bin", "progression"] {
        assert_eq!(current[k], before[k], "{k}");
    }
    assert_eq!(current["world"]["coins"], before["world"]["coins"]);
    assert_eq!(current["world"]["goals"], before["world"]["goals"]);
    assert_eq!(mine(&current, "objects", "cabin")["id"], cabin_id);
    assert_eq!(mine(&current, "objects", "cabin")["x"], 74);
    assert_eq!(mine(&current, "objects", "mailbox")["x"], 78);
    assert_eq!(
        mine(&current, "objects", "chest")["id"],
        mine(&before, "objects", "chest")["id"]
    );
    assert_eq!(
        mine(&current, "objects", "workbench"),
        mine(&before, "objects", "workbench")
    );
    assert!(home(&app, &host).await.json().get("packed").is_none());
    let bed = item(&current["packed"], "bed");
    let tree = item(&current["packed"], "apple_tree");
    let bench = item(&current["packed"], "bench");
    assert_eq!(bed["crop"], "carrot");
    assert_eq!(tree["crop"], "apple");
    assert_eq!(bench["rotation"], 1);
    assert_eq!(bench["width"], 2);
    let crop = mine(&before, "crops", "carrot");
    on_island(&app, &landed, "/game/harvest", json!({"id":crop["id"]}))
        .await
        .assert_not_found();
    on_island(&app, &landed, "/game/remove", json!({"id":bench["id"]}))
        .await
        .assert_not_found();
    on_island(&app, &landed, "/game/furniture/pack", json!({"id":bench["id"]}))
        .await
        .assert_not_found();
    on_island(&app, &landed, RESTORE, restore(bench, 105, 79))
        .await
        .assert_unprocessable();
    on_island(&app, &landed, RESTORE, restore(bench, 111, 91))
        .await
        .assert_unprocessable();
    on_island(&app, &landed, RESTORE, restore(bed, 10, 13))
        .await
        .assert_unprocessable();
    on_island(&app, &host, RESTORE, restore(tree, 108, 82))
        .await
        .assert_unprocessable();
    let restored = act(&app, &landed, RESTORE, restore(bed, 108, 81)).await;
    let moved = mine(&restored, "crops", "carrot");
    assert_eq!(moved["id"], crop["id"]);
    assert_eq!(moved["planted_at"], crop["planted_at"]);
    assert_eq!(moved["watered"], true);
    assert_eq!(moved["ready_at"], crop["planted_at"].as_i64().unwrap() + 60 * 3600);
    assert_eq!(mine(&restored, "objects", "bed")["id"], bed["id"]);
    assert_eq!(moved["x"], 108);
    on_island(&app, &landed, RESTORE, restore(bed, 105, 82))
        .await
        .assert_not_found();
    act(&app, &landed, RESTORE, restore(tree, 108, 82)).await;
    let finished = act(&app, &landed, RESTORE, restore(bench, 105, 82)).await;
    assert!(finished.get("packed").is_none());
    assert_eq!(
        mine(&finished, "orchard", "apple")["id"],
        mine(&before, "orchard", "apple")["id"]
    );
    assert_eq!(
        mine(&finished, "objects", "bench")["refund"],
        mine(&before, "objects", "bench")["refund"]
    );
    assert_eq!(finished["inventory"], before["inventory"]);
    assert_eq!(finished["storage"], before["storage"]);
    assert_eq!(finished["world"]["coins"], before["world"]["coins"]);
    Ok(())
}

#[laravel::test]
async fn a_residents_clock_kit_livestock_and_interior_remain_personal_across_moves(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let mut signup = profile("Bee");
    signup["animal_rate"] = json!(4);
    signup["construction_rate"] = json!(4);
    let host = app.post("/game/register").json(signup).await;
    let own = prepared(&app, &host).await;
    fund(&app, &host, &own).await;
    let player = account(&app, "Elm").await;
    let member = join(&app, &host, &player, "grove").await;
    let equipped = resident_bench(&app, &member).await;
    fund(&app, &member, &equipped).await;
    let start = act(&app, &member, CABIN, json!({})).await;
    let room = &start["social"]["room"];
    assert_eq!(start["opening"]["construction_seconds"], 18_000);
    let resident = &start["community"]["members"][1];
    assert_eq!(resident["player"]["id"], id(&member));
    assert_eq!(
        resident["cabin_started_at"],
        start["opening"]["construction_started_at"]
    );
    assert_eq!(resident["cabin_ready_at"], start["opening"]["construction_ready_at"]);
    home(&app, &host)
        .await
        .assert_json_path("community.members.1.building", true)
        .assert_json_path("community.members", &start["community"]["members"])
        .assert_json_missing_path("community.members.0.cabin_started_at")
        .assert_json_missing_path("community.members.0.cabin_ready_at");
    app.travel(17_999.seconds());
    home(&app, &member).await.assert_json_path("opening.phase", "building");
    app.travel(1.second());
    let events = laravel::broadcast::fake();
    app.job(AdvanceHomesteads).await.assert_succeeded();
    let notices = events.broadcast_named("world.changed");
    assert!(
        notices
            .iter()
            .any(|n| n.channels == [presence(&start)] && n.payload == json!({}))
    );
    let completed = home(&app, &member).await.json();
    let inhabited = home(&app, &host).await.json();
    assert_eq!(inhabited["community"]["members"][1]["cabin_level"], 1);
    assert_eq!(inhabited["community"]["members"], completed["community"]["members"]);
    let settled = &inhabited["community"]["members"][1];
    assert_eq!(settled["building"], false);
    assert!(settled.get("cabin_started_at").is_none() && settled.get("cabin_ready_at").is_none());
    assert_eq!(inhabited["world"]["cabin_level"], 0);
    assert!(inhabited["interior"].is_null());
    assert_eq!(completed["social"]["room"], *room);
    let furnishing = completed["interior"]["pieces"][0]["id"].clone();
    let furnished = act(
        &app,
        &member,
        "/game/interior/store",
        json!({"id":furnishing,"revision":0}),
    )
    .await;
    assert_eq!(furnished["social"]["room"], *room);
    let shelter = act(&app, &member, "/game/place", place("coop", &json!({"x":105,"z":79}))).await;
    let coop = mine(&shelter, "objects", "coop");
    app.travel(1.hour());
    let adopted = act(
        &app,
        &member,
        "/game/animals/adopt",
        json!({"kind":"chicken","name":"Penny"}),
    )
    .await;
    let hen = mine(&adopted, "animals", "chicken");
    assert_eq!(
        hen["next_drop_at"].as_i64().unwrap() - adopted["server_time"].as_i64().unwrap(),
        21600
    );
    let (x, z) = (hen["x"].as_i64().unwrap(), hen["z"].as_i64().unwrap());
    let occupied = home(&app, &host).await.json();
    assert_eq!(occupied["animal_catalog"][0]["owned"], 0);
    assert_eq!(occupied["animal_catalog"][0]["capacity"], 0);
    for private in ["mode", "available", "next_drop_at"] {
        assert!(occupied["animals"][0].get(private).is_none());
    }
    for (path, request) in [
        ("/game/animals/eggs", json!({"id":coop["id"]})),
        ("/game/animals/collect", json!({"id":hen["id"]})),
        ("/game/animals/name", json!({"id":hen["id"],"name":"Wrong"})),
        ("/game/animals/mode", json!({"id":hen["id"],"mode":"follow"})),
        ("/game/remove", json!({"id":coop["id"]})),
    ] {
        on_island(&app, &host, path, request).await.assert_not_found();
    }
    let petted = act(&app, &host, "/game/residents/pet", json!({"room":room,"id":hen["id"]})).await;
    assert_eq!(petted["animals"][0]["petted_at"], petted["server_time"]);
    assert_eq!(events.broadcast_named("animal.petted")[0].channels, [presence(&start)]);
    let shared = act(&app, &host, "/game/privacy", json!({"privacy":"public"})).await;
    let room = &shared["social"]["room"];
    let visitor = support::legacy(&app).await;
    act(&app, &visitor, "/game/visit", json!({"room":room})).await;
    let visit = act(&app, &visitor, "/game/visit/pet", json!({"room":room,"id":hen["id"]})).await;
    assert_eq!(visit["animals"][0]["owner_id"], id(&member));
    assert!(visit["animals"][0].get("next_drop_at").is_none());
    let home_id = Homestead::query()
        .filter(Homestead::owner_id.eq(id(&member)) & Homestead::slot.eq(4))
        .value(Homestead::id)
        .await?
        .unwrap();
    update!(Homestead::query().filter(Homestead::id.eq(home_id)){kit_hired_at:laravel::now().timestamp(),kit_collect:true}).await?;
    let cast = act(&app, &member, "/game/fishing/cast", json!({"x":4,"z":95})).await;
    let left = on_island(&app, &member, PACK, pack(room, &member)).await;
    left.assert_ok();
    on_island(&app, &visitor, "/game/visit/refresh", json!({"room":room}))
        .await
        .assert_not_found();
    let replacement = act(&app, &host, "/game/place", place("path", &json!({"x":x,"z":z}))).await;
    assert!(replacement["animals"].as_array().unwrap().is_empty());
    app.travel(25.hours());
    app.job(AdvanceHomesteads).await.assert_succeeded();
    let back = join(&app, &host, &left, "cove").await;
    let current = back.json();
    assert_eq!(amount(&current, "egg"), 4);
    assert_eq!(current["helper"]["eggs"], 4);
    assert_eq!(current["interior"], furnished["interior"]);
    assert_eq!(current["fishing"], escaped(&cast["fishing"]));
    assert_eq!(current["world"]["coins"], cast["world"]["coins"]);
    assert_eq!(current["animal_catalog"][0]["owned"], 1);
    let packed = item(&current["packed"], "chicken");
    assert_eq!(packed["type"], "animal");
    assert_eq!(packed["id"], hen["id"]);
    on_island(&app, &back, "/game/remove", json!({"id":coop["id"]}))
        .await
        .assert_unprocessable();
    on_island(&app, &back, RESTORE, restore(packed, x, z))
        .await
        .assert_unprocessable();
    let animal = act(&app, &back, RESTORE, restore(packed, 108, 82)).await;
    let restored = mine(&animal, "animals", "chicken");
    assert_eq!(restored["name"], "Penny");
    assert_eq!(restored["id"], hen["id"]);
    assert_eq!(
        restored["next_drop_at"].as_i64().unwrap() - animal["server_time"].as_i64().unwrap(),
        18000
    );
    on_island(&app, &back, RESTORE, restore(packed, 107, 82))
        .await
        .assert_not_found();
    let later = home(&app, &host).await.json();
    assert_eq!(later["inventory"], replacement["inventory"]);
    assert_eq!(later["helper"]["eggs"], 0);
    assert!(later["fishing"]["cast"].is_null());
    Ok(())
}

#[laravel::test]
async fn repeated_moves_preserve_two_distinct_plantings_from_the_same_tile(app: Application) {
    app::testing::sunny_start(&app);
    let founder = register(&app).await;
    let start = prepared(&app, &founder).await;
    fund(&app, &founder, &start).await;
    let owner = account(&app, "Rue").await;
    let mut resident = join(&app, &founder, &owner, "grove").await;
    resident_bench(&app, &resident).await;
    let tile = json!({"x":105,"z":79});
    let mut plantings = vec![];
    for (i, kind) in ["carrot", "turnip"].into_iter().enumerate() {
        let grown = act(
            &app,
            &resident,
            "/game/plant",
            json!({"x":105,"z":79,"kind":kind,"till":true}),
        )
        .await;
        let crop = at(&grown["crops"], &tile);
        let soil = at(&grown["objects"], &tile);
        plantings.push((kind, crop["id"].clone(), soil["id"].clone(), crop["planted_at"].clone()));
        let own = on_island(&app, &resident, PACK, pack(&grown["social"]["room"], &resident)).await;
        own.assert_ok();
        let built = act(&app, &founder, "/game/place", place("path", &tile)).await;
        resident = join(&app, &founder, &own, "grove").await;
        resident
            .assert_json_count_at("packed", i + 1)
            .assert_json_count_at("crops", 0);
        let path = at(&built["objects"], &tile);
        act(&app, &founder, "/game/remove", json!({"id":path["id"]})).await;
    }
    let events = laravel::broadcast::fake();
    app.travel(90.days());
    app.job(AdvanceHomesteads).await.assert_succeeded();
    events.assert_nothing_broadcasted();
    let state = home(&app, &resident).await.json();
    assert_eq!(state["packed"].as_array().unwrap().len(), 2);
    for (i, (kind, crop_id, soil_id, planted)) in plantings.into_iter().enumerate() {
        let piece = state["packed"]
            .as_array()
            .unwrap()
            .iter()
            .find(|e| e["id"] == soil_id)
            .unwrap();
        assert_eq!(piece["crop"], kind);
        let dest_x = 106 + i as i64;
        let body = restore(piece, dest_x, 79);
        let (first, second) = tokio::join!(
            on_island(&app, &resident, RESTORE, body.clone()),
            on_island(&app, &resident, RESTORE, body)
        );
        let (moved, retry) = if first.status().is_success() {
            (first, second)
        } else {
            (second, first)
        };
        retry.assert_not_found();
        let moved = moved.assert_ok().json();
        let dest = json!({"x":dest_x,"z":79});
        let planted_again = at(&moved["crops"], &dest);
        assert_eq!(planted_again["kind"], kind);
        assert_eq!(planted_again["id"], crop_id);
        assert_eq!(planted_again["planted_at"], planted);
        assert!(planted_again["ready_at"].as_i64().unwrap() < moved["server_time"].as_i64().unwrap());
        assert_eq!(at(&moved["objects"], &dest)["id"], soil_id);
        assert_eq!(moved["inventory"], state["inventory"]);
    }
    assert!(home(&app, &resident).await.json().get("packed").is_none());
    home(&app, &founder).await.assert_json_count_at("crops", 2);
}
