use super::*;
use app::models::{CabinLayout, Homestead};
use laravel::model::update;

const PLACE: &str = "/game/interior/place";
const MOVE: &str = "/game/interior/move";
const STORE: &str = "/game/interior/store";

fn buy(kind: &str, x: i16, z: i16, rotation: i16, revision: i64) -> Value {
    json!({"kind":kind,"x":x,"z":z,"rotation":rotation,"revision":revision})
}

fn plan<'a>(state: &'a Value, kind: &str) -> &'a Value {
    find(&state["interior"]["catalog"], "id", kind)
}

fn piece<'a>(state: &'a Value, kind: &str) -> &'a Value {
    find(&state["interior"]["pieces"], "kind", kind)
}

#[laravel::test]
async fn the_catalog_tracks_real_catches_homestead_goals_and_cabin_upgrades(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, initial) = start(&app).await?;
    let plans = initial["interior"]["catalog"].as_array().unwrap();
    let expected = [
        ("bed", 2, 2, 48),
        ("table", 2, 1, 26),
        ("chair", 1, 1, 10),
        ("fern", 1, 1, 8),
        ("rug", 3, 2, 24),
        ("lamp", 1, 1, 14),
        ("bookcase", 2, 1, 44),
        ("armchair", 1, 1, 36),
        ("desk", 2, 1, 70),
        ("sofa", 2, 1, 90),
        ("aquarium", 2, 1, 70),
        ("clock", 1, 1, 120),
        ("piano", 2, 1, 160),
        ("easel", 1, 1, 80),
        ("basket", 1, 1, 12),
        ("bear", 1, 1, 18),
    ];
    assert_eq!(plans.len(), expected.len());
    for (plan, (id, width, depth, coins)) in plans.iter().zip(expected) {
        assert_eq!(plan["id"], id);
        assert_eq!(plan["width"], width);
        assert_eq!(plan["depth"], depth);
        assert_eq!(plan["coins"], coins);
        assert_eq!(plan["floor"], id == "rug");
        assert_eq!(
            plan["unlocked"],
            !matches!(id, "desk" | "sofa" | "aquarium" | "clock" | "piano" | "easel")
        );
    }
    assert_eq!(plan(&initial, "aquarium")["required_goal"], "first_catch");
    assert_eq!(plan(&initial, "desk")["required_level"], 2);
    assert_eq!(plan(&initial, "easel")["required_level"], 3);
    assert_eq!(plan(&initial, "sofa")["required_cabin_level"], 2);
    assert_eq!(plan(&initial, "piano")["required_cabin_level"], 3);
    for kind in ["desk", "sofa", "aquarium", "clock", "piano", "easel"] {
        post(&app, &owner, PLACE, buy(kind, 0, 6, 0, 0))
            .await
            .assert_unprocessable()
            .assert_invalid(&["kind"]);
    }
    assert_eq!(home(&app, &owner).await, initial);

    let cast = play(&app, &owner, "/game/fishing/cast", json!({"x":0,"z":16})).await;
    assert_eq!(plan(&cast, "aquarium")["unlocked"], false);
    app.travel_to(bite_time(&cast["fishing"]["cast"]));
    let caught = play(
        &app,
        &owner,
        "/game/fishing/reel",
        json!({"id":cast["fishing"]["cast"]["id"]}),
    )
    .await;
    assert_eq!(plan(&caught, "aquarium")["unlocked"], true);
    assert_eq!(plan(&caught, "desk")["unlocked"], false);
    let tank = play(&app, &owner, PLACE, buy("aquarium", 0, 6, 0, 0)).await;
    assert_eq!(tank["world"]["coins"], 280);

    let level = play(&app, &owner, "/game/glen/find", json!({"site":"hollow_log"})).await;
    assert_eq!(level["progression"]["level"], 2);
    assert_eq!(plan(&level, "desk")["unlocked"], true);
    assert_eq!(plan(&level, "easel")["unlocked"], false);
    assert_eq!(plan(&level, "sofa")["unlocked"], false);
    let desk = play(&app, &owner, PLACE, buy("desk", 7, 7, 0, 1)).await;
    let cabin = post(&app, &owner, "/game/cabin/upgrade", json!({"level":2}))
        .await
        .assert_ok()
        .json();
    assert_eq!(cabin["interior"]["pieces"], desk["interior"]["pieces"]);
    assert_eq!(plan(&cabin, "sofa")["unlocked"], true);
    assert_eq!(plan(&cabin, "clock")["unlocked"], true);
    assert_eq!(plan(&cabin, "piano")["unlocked"], false);
    let sofa = play(&app, &owner, PLACE, buy("sofa", 5, 3, 0, 2)).await;
    assert_eq!(sofa["world"]["coins"], 30);
    assert_eq!(sofa["interior"]["revision"], 3);
    assert_eq!(piece(&sofa, "aquarium"), piece(&tank, "aquarium"));
    Ok(())
}

#[laravel::test]
async fn the_ownership_limit_counts_storage_but_never_blocks_free_restoration(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, initial) = start(&app).await?;
    let mut saved = Homestead::owned_by(&owner).await?;
    let mut layout = saved.interior.take().unwrap();
    let limit = initial["interior"]["limit"].as_u64().unwrap() as usize;
    assert_eq!(limit, 64);
    while layout.pieces.len() < limit - 1 {
        let mut spare = layout.pieces[0].clone();
        spare.id = laravel::str::uuid();
        spare.x = None;
        spare.z = None;
        layout.pieces.push(spare);
    }
    update!(saved { interior: layout }).await?;
    let full = play(&app, &owner, PLACE, buy("bear", 0, 7, 0, 0)).await;
    let id = &piece(&full, "bear")["id"];
    play(&app, &owner, STORE, json!({"id":id,"revision":1})).await;
    post(&app, &owner, PLACE, buy("fern", 0, 7, 0, 2))
        .await
        .assert_unprocessable()
        .assert_invalid(&["kind"]);
    let restored = play(
        &app,
        &owner,
        MOVE,
        json!({"id":id,"x":8,"z":7,"rotation":1,"revision":2}),
    )
    .await;
    assert_eq!(restored["interior"]["pieces"].as_array().unwrap().len(), limit);
    assert_eq!(piece(&restored, "bear")["id"], *id);
    assert_eq!(restored["world"]["coins"], 350 - 18);
    Ok(())
}

#[laravel::test]
async fn furniture_needs_a_real_plan_and_strict_coordinates_from_the_current_player(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, initial) = start(&app).await?;
    let id = &piece(&initial, "chair")["id"];
    let place = buy("fern", 8, 7, 0, 0);
    let moved = json!({"id":id,"x":8,"z":7,"rotation":0,"revision":0});
    for (path, mut body) in [
        (PLACE, place.clone()),
        (MOVE, moved.clone()),
        (STORE, json!({"id":id,"revision":0})),
    ] {
        app.post(path)
            .acting_as(&owner)
            .header("X-Hearthstead-Player", (owner.id + 1).to_string())
            .json(&body)
            .await
            .assert_conflict()
            .assert_header("x-hearthstead-session", "changed");
        body.as_object_mut().unwrap().remove("revision");
        post(&app, &owner, path, body)
            .await
            .assert_unprocessable()
            .assert_invalid(&["revision"]);
    }
    for (field, value) in [
        ("x", json!(-1)),
        ("x", json!(9)),
        ("z", json!(8)),
        ("x", json!(1.5)),
        ("z", json!("1")),
        ("rotation", json!(-1)),
        ("rotation", json!(4)),
        ("rotation", json!("0")),
        ("revision", json!(-1)),
        ("revision", json!("0")),
    ] {
        for (path, mut body) in [(PLACE, place.clone()), (MOVE, moved.clone())] {
            body[field] = value.clone();
            post(&app, &owner, path, body)
                .await
                .assert_unprocessable()
                .assert_invalid(&[field]);
        }
    }
    for field in ["coins", "unlocked", "cost", "width", "floor", "id", "homestead_id"] {
        let mut body = place.clone();
        body[field] = json!(0);
        post(&app, &owner, PLACE, body).await.assert_unprocessable();
    }
    post(&app, &owner, PLACE, buy("coop", 1, 1, 0, 0))
        .await
        .assert_unprocessable()
        .assert_invalid(&["kind"]);
    post(&app, &owner, STORE, json!({"id":1,"revision":0}))
        .await
        .assert_unprocessable()
        .assert_invalid(&["id"]);
    post(&app, &owner, STORE, json!({"id":laravel::str::uuid(),"revision":0}))
        .await
        .assert_not_found();
    assert_eq!(home(&app, &owner).await, initial);
    Ok(())
}

#[laravel::test]
async fn rugs_share_solid_tiles_but_never_overlap_rugs_or_reserved_tiles(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, initial) = start(&app).await?;
    for reserved in initial["interior"]["reserved"].as_array().unwrap() {
        let mut spot = buy("basket", 0, 0, 0, 0);
        spot["x"] = reserved["x"].clone();
        spot["z"] = reserved["z"].clone();
        post(&app, &owner, PLACE, spot)
            .await
            .assert_unprocessable()
            .assert_invalid(&["position"]);
    }
    for body in [
        buy("rug", 0, 1, 0, 0),
        buy("rug", 2, 5, 0, 0),
        buy("rug", 5, 4, 2, 0),
        buy("rug", 7, 6, 1, 0),
        buy("bed", 7, 7, 0, 0),
        buy("table", 1, 1, 0, 0),
    ] {
        post(&app, &owner, PLACE, body)
            .await
            .assert_unprocessable()
            .assert_invalid(&["position"]);
    }
    assert_eq!(home(&app, &owner).await, initial);
    play(&app, &owner, PLACE, buy("bear", 3, 3, 0, 0)).await;
    let layered = play(&app, &owner, PLACE, buy("rug", 6, 0, 1, 1)).await;
    assert_eq!(piece(&layered, "bear")["x"], 3);
    assert_eq!(at(&layered["interior"]["pieces"], 3, 3)["kind"], "rug");
    assert_eq!(layered["interior"]["pieces"][7]["rotation"], 1);
    let rug = &piece(&initial, "rug")["id"];
    let slide = |x, z| json!({"id":rug,"x":x,"z":z,"rotation":1,"revision":2});
    post(&app, &owner, MOVE, slide(5, 2))
        .await
        .assert_unprocessable()
        .assert_invalid(&["position"]);
    let slid = play(&app, &owner, MOVE, slide(3, 3)).await;
    assert_eq!(piece(&slid, "rug")["rotation"], 1);
    assert_eq!(slid["world"]["coins"], 350 - 18 - 24);
    Ok(())
}

#[laravel::test]
async fn the_door_reaches_the_fire_and_every_free_tile_by_cardinal_steps(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, state) = start(&app).await?;
    let relocate =
        |kind, x, z, revision| json!({"id":piece(&state,kind)["id"],"x":x,"z":z,"rotation":0,"revision":revision});
    // The bed and the lamp would isolate the far corner.
    post(&app, &owner, MOVE, relocate("lamp", 8, 1, 0))
        .await
        .assert_unprocessable()
        .assert_invalid(&["position"]);
    play(&app, &owner, MOVE, relocate("chair", 1, 2, 0)).await;
    play(&app, &owner, PLACE, buy("basket", 2, 3, 0, 1)).await;
    let open = play(&app, &owner, PLACE, buy("rug", 0, 4, 0, 2)).await;
    // The only route to (1,3) is across this rug.
    for (path, input) in [(PLACE, buy("chair", 1, 4, 0, 3)), (MOVE, relocate("lamp", 1, 4, 3))] {
        post(&app, &owner, path, input)
            .await
            .assert_unprocessable()
            .assert_invalid(&["position"]);
    }
    let after = home(&app, &owner).await;
    assert_eq!(after["world"]["coins"], open["world"]["coins"]);
    assert_eq!(after["interior"], open["interior"]);
    Ok(())
}

#[laravel::test]
async fn an_existing_save_gets_one_free_room_and_can_put_everything_away(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, initial) = start(&app).await?;
    let mut saved = Homestead::owned_by(&owner).await?;
    let mut goals = saved.goals.0.clone();
    for goal in goals.iter_mut().take(6) {
        goal.progress = goal.target;
    }
    update!(saved {
        interior: None::<CabinLayout>,
        coins: 17,
        cabin_level: 3,
        goals: &goals
    })
    .await?;
    let state = home(&app, &owner).await;
    assert_eq!(state["world"]["coins"], 17);
    assert_eq!(state["world"]["cabin_level"], 3);
    assert_eq!(state["world"]["goals"], json!(goals));
    assert_eq!(state["progression"]["level"], 3);
    assert!(
        state["interior"]["catalog"]
            .as_array()
            .unwrap()
            .iter()
            .all(|entry| entry["unlocked"] == true)
    );
    for key in ["objects", "animals", "inventory", "crops", "orchard", "player"] {
        assert_eq!(initial[key], state[key]);
    }
    let room = &state["interior"];
    assert_eq!(room["revision"], 0);
    assert_eq!((room["width"].as_u64(), room["depth"].as_u64()), (Some(9), Some(8)));
    assert_eq!(room["entrance"], json!({"x":4,"z":7}));
    assert_eq!(room["fireplace"], json!([{"x":0,"z":2},{"x":0,"z":3}]));
    assert_eq!(
        room["reserved"],
        json!([{"x":4,"z":7},{"x":4,"z":6},{"x":0,"z":2},{"x":0,"z":3},{"x":1,"z":3}])
    );
    assert_eq!(room["pieces"].as_array().unwrap().len(), 6);
    assert_eq!(home(&app, &owner).await["interior"], *room);

    let mut empty = room.clone();
    for (revision, (kind, x, z, rotation)) in [
        ("bed", 6, 0, 0),
        ("fern", 0, 0, 0),
        ("rug", 3, 3, 0),
        ("table", 2, 1, 0),
        ("chair", 3, 2, 2),
        ("lamp", 8, 0, 0),
    ]
    .into_iter()
    .enumerate()
    {
        let item = &mut empty["pieces"][revision];
        let id = item["id"].as_str().unwrap();
        assert_eq!(*item, json!({"id":id,"kind":kind,"x":x,"z":z,"rotation":rotation}));
        let stored = play(&app, &owner, STORE, json!({"id":id,"revision":revision})).await;
        item["x"] = Value::Null;
        item["z"] = Value::Null;
        empty["revision"] = json!(revision + 1);
        assert_eq!(stored["interior"], empty);
        assert_eq!(stored["world"]["coins"], 17);
    }
    app.travel(100.days());
    post(&app, &owner, "/game/session", json!({}))
        .await
        .assert_ok()
        .assert_json_path("interior", &empty)
        .assert_json_path("world.coins", 17);
    Ok(())
}

#[laravel::test]
async fn a_purchase_charges_once_and_reuses_the_same_piece_through_rotations_and_storage(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, initial) = start(&app).await?;
    let request = buy("bookcase", 8, 6, 1, 0);
    let (a, b) = tokio::join!(
        post(&app, &owner, PLACE, request.clone()),
        post(&app, &owner, PLACE, request)
    );
    let (winner, stale) = if a.status().is_success() { (a, b) } else { (b, a) };
    stale.assert_conflict().assert_header_missing("x-hearthstead-session");
    winner
        .assert_ok()
        .assert_json_count_at("interior.pieces", 7)
        .assert_json_path("interior.revision", 1);
    let bought = winner.json();
    let balance = 350 - plan(&initial, "bookcase")["coins"].as_i64().unwrap();
    assert_eq!(bought["world"]["coins"], balance);
    let id = &piece(&bought, "bookcase")["id"];
    assert_eq!(
        piece(&bought, "bookcase"),
        &json!({"id":id,"kind":"bookcase","x":8,"z":6,"rotation":1})
    );
    let relocate = |x, z, rotation, revision| json!({"id":id,"x":x,"z":z,"rotation":rotation,"revision":revision});
    for input in [
        relocate(8, 6, 0, 1),
        relocate(7, 7, 3, 1),
        relocate(5, 0, 2, 1),
        relocate(4, 5, 1, 1),
    ] {
        post(&app, &owner, MOVE, input)
            .await
            .assert_unprocessable()
            .assert_invalid(&["position"]);
    }
    assert_eq!(home(&app, &owner).await["interior"], bought["interior"]);
    let moved = play(&app, &owner, MOVE, relocate(7, 7, 2, 1)).await;
    assert_eq!(piece(&moved, "bookcase")["rotation"], 2);
    let store = json!({"id":id,"revision":2});
    let stored = play(&app, &owner, STORE, store.clone()).await;
    assert_eq!(
        piece(&stored, "bookcase"),
        &json!({"id":id,"kind":"bookcase","x":null,"z":null,"rotation":2})
    );
    post(&app, &owner, STORE, store).await.assert_conflict();
    post(&app, &owner, STORE, json!({"id":id,"revision":3}))
        .await
        .assert_unprocessable()
        .assert_invalid(&["id"]);
    post(&app, &owner, MOVE, relocate(0, 6, 0, 2)).await.assert_conflict();
    post(&app, &owner, MOVE, relocate(6, 0, 0, 3))
        .await
        .assert_unprocessable();
    let restored = play(&app, &owner, MOVE, relocate(8, 6, 3, 3)).await;
    assert_eq!(
        piece(&restored, "bookcase"),
        &json!({"id":id,"kind":"bookcase","x":8,"z":6,"rotation":3})
    );
    assert_eq!(restored["interior"]["revision"], 4);
    let saved = home(&app, &owner).await;
    for state in [&moved, &stored, &restored, &saved] {
        assert_eq!(state["world"]["coins"], balance);
        assert_eq!(state["inventory"], initial["inventory"]);
        assert_eq!(state["objects"], initial["objects"]);
    }
    assert_eq!(saved["interior"], restored["interior"]);
    Ok(())
}
