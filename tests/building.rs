mod support;

use app::models::{Crop, Homestead, InventoryItem, PlacedObject};
use laravel::model::update;
use laravel::testing::{TestResponse, prelude::*};
use serde_json::Value;

async fn post(app: &Application, owner: &TestResponse, path: &str, body: Value) -> TestResponse {
    app.post(path).with_cookies_from(owner).json(body).await
}

fn object_at(snapshot: &Value, x: i32, z: i32) -> &Value {
    snapshot["objects"]
        .as_array()
        .unwrap()
        .iter()
        .find(|object| object["x"] == x && object["z"] == z)
        .unwrap()
}

fn blueprint<'a>(snapshot: &'a Value, kind: &str) -> &'a Value {
    snapshot["build_catalog"]
        .as_array()
        .unwrap()
        .iter()
        .find(|plan| plan["id"] == kind)
        .unwrap()
}

fn balance(snapshot: &Value, resource: &str) -> i64 {
    if resource == "coins" {
        return snapshot["world"]["coins"].as_i64().unwrap();
    }
    snapshot["inventory"]
        .as_array()
        .unwrap()
        .iter()
        .find(|item| item["kind"] == resource)
        .unwrap()["quantity"]
        .as_i64()
        .unwrap()
}

fn assert_charge(before: &Value, after: &Value, cost: &Value) {
    for resource in ["wood", "stone", "fiber", "coins"] {
        let paid = balance(before, resource) - balance(after, resource);
        assert_eq!(paid, cost[resource], "incorrect {resource} charge");
    }
    if let Some(lumber) = cost.get("lumber") {
        assert_eq!(balance(before, "lumber") - balance(after, "lumber"), *lumber);
    }
}

#[laravel::test]
async fn rotated_footprints_fit_at_the_new_edges_and_cannot_cross_landings_or_ledges(app: Application) {
    app.freeze_second();
    let owner = app.post("/game/session").json(json!({})).await;
    let placed = post(
        &app,
        &owner,
        "/game/place",
        json!({"kind":"bench","x":110,"z":91,"rotation":1}),
    )
    .await;
    placed.assert_ok();
    let before = placed.json();
    let bench = object_at(&before, 110, 91);
    assert_eq!(bench["width"], 2);
    assert_eq!(bench["depth"], 1);
    let id = &bench["id"];
    for (x, z, rotation) in [
        (111, 91, 1),
        (111, 91, 0),
        (110, 94, 2),
        (111, 95, 3),
        (34, 22, 1),
        (67, 40, 0),
        (98, 47, 1),
        (52, 27, 0),
        (34, 42, 1), // Only the far end reaches Lotus Pond.
        (51, 19, 1),
        (32, 30, 0),
        (52, 26, 0),
        (46, 28, 1),
        (46, 32, 1),
        (45, 33, 1), // The far end reaches the southern landing.
        (40, 12, 1),
        (89, 14, 2),
        (94, 68, 2),
        (61, 90, 0),
        (71, 7, 1),
        (73, 7, 1),
        (80, 14, 1),
        (82, 14, 1),
        (12, 52, 0),
        (12, 64, 0),
        (5, 25, 1),
        (43, 14, 1),
        (42, 55, 1),
        (46, 60, 1),
        (73, 77, 1),
    ] {
        post(
            &app,
            &owner,
            "/game/relocate",
            json!({"id":id,"x":x,"z":z,"rotation":rotation}),
        )
        .await
        .assert_unprocessable()
        .assert_invalid(&["position"]);
    }
    app.get("/game/home")
        .with_cookies_from(&owner)
        .await
        .assert_ok()
        .assert_exact_json(&before);
    for (x, z, rotation) in [
        (111, 0, 0),
        (75, 14, 1),
        (83, 13, 3),
        (14, 57, 2),
        (10, 29, 1),
        (48, 17, 1),
        (54, 31, 1), // The previous landing is now open.
        (45, 55, 1),
        (51, 60, 1),
        (80, 75, 1),
        (106, 80, 0),
        (111, 90, 2),
    ] {
        let moved = post(
            &app,
            &owner,
            "/game/relocate",
            json!({"id":id,"x":x,"z":z,"rotation":rotation}),
        )
        .await;
        moved
            .assert_ok()
            .assert_json_path("inventory", &before["inventory"])
            .assert_json_path("world.coins", &before["world"]["coins"]);
        let state = moved.json();
        let bench = object_at(&state, x, z);
        assert_eq!(bench["id"], *id);
        assert_eq!(bench["rotation"], rotation);
    }
    post(&app, &owner, "/game/remove", json!({"id":id}))
        .await
        .assert_ok()
        .assert_exact_json(owner.json());
}

#[laravel::test]
async fn a_saved_build_on_a_new_ledge_or_landing_stays_put_until_the_owner_moves_it(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let owner = app.post("/game/session").json(json!({})).await;
    let bench = json!({"kind":"bench","x":0,"z":0,"rotation":1});
    let before = post(&app, &owner, "/game/place", bench).await.assert_ok().json();
    let mut expected = object_at(&before, 0, 0).clone();
    let id = expected["id"].as_u64().unwrap();

    // Older saves allowed a two-tile bench at the ledge and on both new approaches.
    for (x, z) in [(6_i16, 29_i16), (46, 28), (46, 33)] {
        update!(PlacedObject::query().filter(PlacedObject::id.eq(id)) { x, z }).await?;
        expected["x"] = json!(x);
        expected["z"] = json!(z);
        let reopened = post(&app, &owner, "/game/session", json!({})).await.assert_ok().json();
        assert_eq!(object_at(&reopened, x.into(), z.into()), &expected);
        assert_eq!(reopened["world"], before["world"]);
        assert_eq!(reopened["inventory"], before["inventory"]);
        post(
            &app,
            &owner,
            "/game/relocate",
            json!({"id":id,"x":0,"z":0,"rotation":1}),
        )
        .await
        .assert_ok()
        .assert_exact_json(&before);
        post(
            &app,
            &owner,
            "/game/relocate",
            json!({"id":id,"x":x,"z":z,"rotation":1}),
        )
        .await
        .assert_unprocessable()
        .assert_invalid(&["position"]);
    }
    Ok(())
}

#[laravel::test]
async fn replanted_landscaping_moves_and_refunds_without_becoming_a_wild_resource(app: Application) {
    app.freeze_second();
    let owner = app.post("/game/session").json(json!({})).await;
    let initial = owner.json();
    for (kind, x, z) in [("fir", 1, 1), ("broadleaf", 1, 6), ("shrub", 2, 5)] {
        let wild = object_at(&initial, x, z);
        assert!(wild["gather"].is_object());
        assert_eq!(wild["movable"], false);
        assert_eq!(wild["removable"], false);
        let request = json!({"id":wild["id"]});
        post(&app, &owner, "/game/remove", request.clone())
            .await
            .assert_unprocessable();
        let gathered = post(&app, &owner, "/game/gather", request).await;
        gathered.assert_ok();
        let before = gathered.json();
        let site = json!({"kind":kind,"x":x,"z":z,"rotation":0});
        let built = post(&app, &owner, "/game/place", site).await;
        built.assert_ok();
        let paid = built.json();
        assert_charge(&before, &paid, &blueprint(&initial, kind)["cost"]);
        let tree = object_at(&paid, x, z);
        assert!(tree["gather"].is_null());
        assert_eq!(tree["movable"], true);
        assert_eq!(tree["removable"], true);
        let id = json!({"id":tree["id"]});
        post(&app, &owner, "/game/gather", id.clone())
            .await
            .assert_unprocessable();
        let destination = json!({"id":tree["id"],"x":0,"z":0,"rotation":1});
        post(&app, &owner, "/game/relocate", destination).await.assert_ok();
        post(&app, &owner, "/game/gather", id.clone())
            .await
            .assert_unprocessable();
        post(&app, &owner, "/game/remove", id.clone())
            .await
            .assert_ok()
            .assert_json_path("inventory", &before["inventory"]);
        post(&app, &owner, "/game/remove", id).await.assert_not_found();
    }
}

#[laravel::test]
async fn wild_berry_bushes_move_ripe_or_resting_without_resetting_the_clock(app: Application) {
    app.freeze_second();
    let owner = support::legacy(&app).await;
    let initial = owner.json();
    let wild = object_at(&initial, 4, 8);
    assert_eq!(wild["movable"], true);
    assert_eq!(wild["removable"], true);
    assert_eq!(wild["refund"], json!({"wood":0,"stone":0,"fiber":0,"coins":0}));
    let id = &wild["id"];
    let destination = json!({"id":id,"x":0,"z":0,"rotation":3});
    let moved = post(&app, &owner, "/game/relocate", destination).await;
    assert_eq!(object_at(&moved.assert_ok().json(), 0, 0)["gather"], wild["gather"]);
    let picked = post(&app, &owner, "/game/gather", json!({"id":id})).await;
    let picked = picked.assert_ok().json();
    let deadline = &object_at(&picked, 0, 0)["berries_ready_at"];
    app.travel(1.day());
    let original = json!({"id":id,"x":4,"z":8,"rotation":1});
    let moved = post(&app, &owner, "/game/relocate", original).await.assert_ok().json();
    let resting = object_at(&moved, 4, 8);
    assert_eq!(resting["id"], *id);
    assert_eq!(resting["rotation"], 1);
    assert_eq!(resting["berries_ready_at"], *deadline);
    assert!(resting["gather"].is_null());
    let cleared = post(&app, &owner, "/game/remove", json!({"id":id})).await;
    cleared
        .assert_ok()
        .assert_json_path("inventory", &picked["inventory"])
        .assert_json_path("world.coins", &initial["world"]["coins"]);
}

#[laravel::test]
async fn replacing_a_ripe_berry_bush_never_grants_free_fruit_and_refunds_only_the_build_cost(app: Application) {
    app.freeze_second();
    let owner = support::legacy(&app).await;
    let initial = owner.json();
    let plan = blueprint(&initial, "berry_bush");
    assert_eq!(plan["name"], "Berry bush");
    assert_eq!(plan["cost"], json!({"wood":3,"stone":0,"fiber":4,"coins":12}));
    let id = &object_at(&initial, 4, 8)["id"];
    post(&app, &owner, "/game/remove", json!({"id":id}))
        .await
        .assert_ok()
        .assert_json_path("inventory", &initial["inventory"])
        .assert_json_path("world.coins", &initial["world"]["coins"]);
    let site = json!({"kind":"berry_bush","x":4,"z":8,"rotation":2});
    let mut forged = site.clone();
    forged["berries_ready_at"] = Value::Null;
    post(&app, &owner, "/game/place", forged).await.assert_unprocessable();
    let paid = post(&app, &owner, "/game/place", site.clone()).await.assert_ok().json();
    assert_charge(&initial, &paid, &plan["cost"]);
    let bush = object_at(&paid, 4, 8);
    assert_eq!(bush["refund"], plan["cost"]);
    assert_eq!(bush["rotation"], 2);
    assert_eq!(bush["width"], 1);
    assert_eq!(bush["depth"], 1);
    assert_ne!(bush["id"], *id);
    assert_eq!(
        bush["berries_ready_at"],
        paid["server_time"].as_i64().unwrap() + 72 * 3600
    );
    assert!(bush["gather"].is_null());
    let request = json!({"id":bush["id"]});
    post(&app, &owner, "/game/gather", request.clone())
        .await
        .assert_unprocessable();
    app.travel((72 * 3600 - 1).seconds());
    post(&app, &owner, "/game/gather", request.clone())
        .await
        .assert_unprocessable();
    app.travel(1.second());
    let fruit = post(&app, &owner, "/game/gather", request.clone())
        .await
        .assert_ok()
        .json();
    assert_eq!(balance(&fruit, "berry"), balance(&initial, "berry") + 6);
    let removed = post(&app, &owner, "/game/remove", request.clone())
        .await
        .assert_ok()
        .json();
    assert_charge(&removed, &fruit, &plan["cost"]);
    assert_eq!(balance(&removed, "berry"), balance(&fruit, "berry"));
    post(&app, &owner, "/game/remove", request).await.assert_not_found();
    let rebuilt = post(&app, &owner, "/game/place", site).await;
    rebuilt
        .assert_ok()
        .assert_json_path("inventory", &fruit["inventory"])
        .assert_json_path("world.coins", &fruit["world"]["coins"]);
    let rebuilt = rebuilt.json();
    let new_bush = object_at(&rebuilt, 4, 8);
    assert_ne!(new_bush["id"], bush["id"]);
    post(&app, &owner, "/game/gather", json!({"id":new_bush["id"]}))
        .await
        .assert_unprocessable();
}

#[laravel::test]
async fn a_rotation_move_and_refund_preserve_the_saved_object_and_charge_exactly_once(app: Application) {
    app.freeze_second();
    let owner = app.post("/game/session").json(json!({})).await;
    owner.assert_ok().assert_json_path("player.is_guest", true);
    let original = owner.json();
    let plan = blueprint(&original, "bench");
    assert_eq!((plan["width"].as_i64(), plan["depth"].as_i64()), (Some(1), Some(2)));
    let request = json!({"kind": "bench", "x": 0, "z": 0, "rotation": 1});
    let built = post(&app, &owner, "/game/place", request.clone()).await;
    built.assert_ok();
    let paid = built.json();
    let bench = object_at(&paid, 0, 0);
    let id = &bench["id"];
    assert_eq!(bench["kind"], "bench");
    assert_eq!(bench["rotation"], 1);
    assert_eq!(bench["width"], 2);
    assert_eq!(bench["depth"], 1);
    assert_eq!(bench["movable"], true);
    assert_eq!(bench["removable"], true);
    assert_eq!(bench["refund"], plan["cost"]);
    assert_charge(&original, &paid, &plan["cost"]);

    post(&app, &owner, "/game/place", request)
        .await
        .assert_unprocessable()
        .assert_invalid(&["position"]);
    for (x, z, rotation, width, depth) in [(0, 0, 0, 1, 2), (1, 0, 3, 2, 1), (23, 22, 2, 1, 2)] {
        let body = json!({"id": id, "x": x, "z": z, "rotation": rotation});
        let moved = post(&app, &owner, "/game/relocate", body).await;
        moved
            .assert_ok()
            .assert_json_path("world.coins", &paid["world"]["coins"])
            .assert_json_path("inventory", &paid["inventory"]);
        let snapshot = moved.json();
        let bench = object_at(&snapshot, x, z);
        assert_eq!(bench["id"], *id);
        assert_eq!(bench["width"], width);
        assert_eq!(bench["depth"], depth);
        assert_eq!(bench["rotation"], rotation);
        assert_eq!(bench["refund"], plan["cost"]);
    }
    let invalid = json!({"id": id, "x": 0, "z": 1, "rotation": 3});
    post(&app, &owner, "/game/relocate", invalid)
        .await
        .assert_unprocessable()
        .assert_invalid(&["position"]);
    let saved = post(&app, &owner, "/game/session", json!({})).await;
    saved.assert_ok();
    assert_eq!(object_at(&saved.json(), 23, 22)["id"], *id);
    post(&app, &owner, "/game/remove", json!({"id":id}))
        .await
        .assert_ok()
        .assert_exact_json(&original);
    post(&app, &owner, "/game/remove", json!({"id":id}))
        .await
        .assert_not_found();
    app.get("/game/home")
        .with_cookies_from(&owner)
        .await
        .assert_ok()
        .assert_exact_json(original);
}

#[laravel::test]
async fn only_valid_build_fields_and_catalogue_kinds_are_accepted(app: Application) {
    app.freeze_second();
    let owner = app.post("/game/session").json(json!({})).await;
    owner.assert_ok();
    let valid = json!({"kind":"lantern","x":0,"z":0,"rotation":0});
    for (field, value) in [
        ("kind", json!("dragon")),
        ("kind", json!("cabin")),
        ("kind", json!("stone")),
        ("x", json!(-1)),
        ("x", json!(112)),
        ("z", json!(96)),
        ("x", json!(1.5)),
        ("rotation", json!(4)),
        ("rotation", json!(-1)),
    ] {
        let mut input = valid.clone();
        input[field] = value;
        post(&app, &owner, "/game/place", input)
            .await
            .assert_unprocessable()
            .assert_invalid(&[field]);
    }
    for field in [
        "owner_id",
        "homestead_id",
        "inventory",
        "price",
        "cost",
        "width",
        "depth",
        "build_cost",
    ] {
        let mut input = valid.clone();
        input[field] = json!(0);
        post(&app, &owner, "/game/place", input).await.assert_unprocessable();
    }
    for (path, body, field) in [
        ("/game/place", json!({}), "kind"),
        ("/game/relocate", json!({"id":0,"rotation":0,"x":0,"z":0}), "id"),
        (
            "/game/relocate",
            json!({"id":object_at(&owner.json(),16,13)["id"],"rotation":4,"x":0,"z":0}),
            "rotation",
        ),
        ("/game/remove", json!({"id":-1}), "id"),
        ("/game/cabin/upgrade", json!({"level":4}), "level"),
    ] {
        post(&app, &owner, path, body)
            .await
            .assert_unprocessable()
            .assert_invalid(&[field]);
    }
    app.get("/game/home")
        .with_cookies_from(&owner)
        .await
        .assert_ok()
        .assert_exact_json(owner.json());
}

#[laravel::test]
async fn the_entire_rotated_area_must_clear_objects_crops_terrain_animals_and_edges(
    app: Application,
) -> laravel::Result<()> {
    app.freeze_second();
    let owner = app.post("/game/session").json(json!({})).await;
    owner.assert_ok();
    // A crop without a bed must still block the far end of a bench.
    let mut crop = Crop::query().first_or_fail().await?;
    update!(crop { x: 1, z: 0 }).await?;
    let before = app.get("/game/home").with_cookies_from(&owner).await;
    before.assert_ok();
    for (kind, x, z, rotation) in [
        ("path", 9, 14, 0),
        ("lantern", 20, 7, 0),
        ("bed", 17, 13, 0),
        ("bench", 0, 0, 1),
        ("bench", 0, 15, 0),
        ("flowerpot", 0, 16, 0),
        ("fence", 11, 18, 2),
        ("path", 12, 17, 0),
        ("path", 25, 16, 0),
        ("path", 46, 30, 0),
        ("path", 47, 29, 0),
        ("path", 84, 46, 0),
        ("path", 33, 30, 0),
        ("bed", 51, 27, 0),
        ("fence", 53, 22, 1),
        ("lantern", 38, 47, 0),
        ("path", 56, 24, 0),
        ("bench", 37, 38, 0),
        ("well", 12, 12, 0),
        ("coop", 14, 16, 0),
        ("path", 15, 16, 0),
        ("fence", 11, 14, 0),
        ("bed", 12, 10, 0),
        ("campfire", 12, 19, 0),
        ("flowerpot", 13, 11, 0),
        ("bench", 111, 0, 1),
        ("bench", 0, 95, 2),
    ] {
        let body = json!({"kind":kind,"x":x,"z":z,"rotation":rotation});
        let blocked = post(&app, &owner, "/game/place", body).await;
        blocked.assert_unprocessable().assert_invalid(&["position"]);
        assert!(!blocked.json()["errors"]["position"][0].as_str().unwrap().is_empty());
    }
    app.get("/game/home")
        .with_cookies_from(&owner)
        .await
        .assert_ok()
        .assert_exact_json(before.json());
    Ok(())
}

#[laravel::test]
async fn insufficient_coins_or_materials_roll_back_the_whole_purchase(app: Application) -> laravel::Result<()> {
    app.freeze_second();
    let owner = app.post("/game/session").json(json!({})).await;
    owner.assert_ok();
    let mut home = Homestead::query().first_or_fail().await?;
    let mut fiber = InventoryItem::query()
        .filter(InventoryItem::kind.eq("fiber"))
        .first_or_fail()
        .await?;
    for (coins, quantity) in [(0, 60), (350, 1)] {
        update!(home { coins }).await?;
        update!(fiber { quantity }).await?;
        let before = app.get("/game/home").with_cookies_from(&owner).await;
        before.assert_ok();
        let well = json!({"kind":"well","x":16,"z":0,"rotation":0});
        post(&app, &owner, "/game/place", well)
            .await
            .assert_unprocessable()
            .assert_invalid(&["cost"]);
        post(&app, &owner, "/game/cabin/upgrade", json!({"level":2}))
            .await
            .assert_unprocessable()
            .assert_invalid(&["cost"]);
        app.get("/game/home")
            .with_cookies_from(&owner)
            .await
            .assert_ok()
            .assert_exact_json(before.json());
    }
    Ok(())
}

#[laravel::test]
async fn other_owners_cannot_target_a_host_object_or_supply_another_farm(app: Application) {
    app.freeze_second();
    let owner = app.post("/game/session").json(json!({})).await;
    let other = app.post("/game/session").json(json!({})).await;
    owner.assert_ok();
    other.assert_ok();
    let body = json!({"kind":"well","x":16,"z":0,"rotation":0});
    let host = post(&app, &owner, "/game/place", body).await;
    host.assert_ok();
    let snapshot = host.json();
    let id = &object_at(&snapshot, 16, 0)["id"];
    let move_host = json!({"id":id,"x":4,"z":2,"rotation":0});
    post(&app, &other, "/game/relocate", move_host).await.assert_not_found();
    post(&app, &other, "/game/remove", json!({"id":id}))
        .await
        .assert_not_found();
    let forged = json!({"id":id,"owner_id":snapshot["player"]["id"]});
    post(&app, &other, "/game/remove", forged).await.assert_unprocessable();
    let forged = json!({"level":2,"code":snapshot["world"]["code"],"coins":999});
    post(&app, &other, "/game/cabin/upgrade", forged)
        .await
        .assert_unprocessable();
    app.get("/game/home")
        .with_cookies_from(&owner)
        .await
        .assert_ok()
        .assert_exact_json(snapshot);
    app.get("/game/home")
        .with_cookies_from(&other)
        .await
        .assert_ok()
        .assert_exact_json(other.json());
}

#[laravel::test]
async fn essential_sites_and_planted_beds_are_protected_but_empty_beds_are_flexible(app: Application) {
    app.freeze_second();
    let owner = app.post("/game/session").json(json!({})).await;
    owner.assert_ok();
    let start = owner.json();
    for (x, z) in [(6, 10), (10, 14), (10, 12), (19, 6), (16, 11), (13, 8), (7, 9)] {
        let object = object_at(&start, x, z);
        assert_eq!(object["movable"], false);
        assert_eq!(object["removable"], false);
        let id = &object["id"];
        let body = json!({"id":id,"x":16,"z":0,"rotation":0});
        post(&app, &owner, "/game/relocate", body)
            .await
            .assert_unprocessable()
            .assert_invalid(&["id"]);
        post(&app, &owner, "/game/remove", json!({"id":id}))
            .await
            .assert_unprocessable()
            .assert_invalid(&["id"]);
    }
    app.get("/game/home")
        .with_cookies_from(&owner)
        .await
        .assert_ok()
        .assert_exact_json(&start);
    let empty = object_at(&start, 16, 8);
    assert_eq!(empty["movable"], true);
    assert_eq!(empty["removable"], true);
    assert_eq!(empty["refund"], json!({"wood":0,"stone":0,"fiber":0,"coins":0}));
    let body = json!({"id":empty["id"],"x":0,"z":0,"rotation":0});
    let moved = post(&app, &owner, "/game/relocate", body).await;
    moved.assert_ok();
    assert_eq!(object_at(&moved.json(), 0, 0)["id"], empty["id"]);
    post(&app, &owner, "/game/remove", json!({"id":empty["id"]}))
        .await
        .assert_ok()
        .assert_json_count_at("objects", start["objects"].as_array().unwrap().len() - 1)
        .assert_json_path("crops", &start["crops"])
        .assert_json_path("inventory", &start["inventory"])
        .assert_json_path("world", &start["world"]);
}

#[laravel::test]
async fn the_starter_budget_covers_four_builds_but_the_lodge_requires_savings(app: Application) -> laravel::Result<()> {
    app.freeze_second();
    let owner = app.post("/game/session").json(json!({})).await;
    owner.assert_ok();
    let mut state = owner.json();
    let cabin = object_at(&state, 6, 10).clone();
    for (kind, x) in [("bench", 0), ("fence", 2), ("lantern", 3), ("well", 16)] {
        let body = json!({"kind":kind, "x":x, "z":0, "rotation":1});
        let placed = post(&app, &owner, "/game/place", body).await;
        placed.assert_ok();
        let after = placed.json();
        assert_charge(&state, &after, &blueprint(&state, kind)["cost"]);
        state = after;
    }
    for kind in ["greenhouse", "barn"] {
        assert_eq!(blueprint(&state, kind)["required_cabin_level"], 2);
        let body = json!({"kind":kind,"x":4,"z":2,"rotation":0});
        post(&app, &owner, "/game/place", body)
            .await
            .assert_unprocessable()
            .assert_invalid(&["kind"]);
    }
    post(&app, &owner, "/game/cabin/upgrade", json!({"level":3}))
        .await
        .assert_unprocessable()
        .assert_invalid(&["level"]);
    for (index, level) in [(0, 2), (1, 3)] {
        if level == 3 {
            assert_eq!(state["cabin_upgrades"][index]["cost"]["coins"], 850);
            post(&app, &owner, "/game/cabin/upgrade", json!({"level":3}))
                .await
                .assert_unprocessable()
                .assert_invalid(&["cost"]);
            app.get("/game/home")
                .with_cookies_from(&owner)
                .await
                .assert_exact_json(&state);
            update!(Homestead::query() {coins: 900}).await?;
            update!(InventoryItem::query().filter(InventoryItem::kind.is_in(["wood","stone","fiber"])) {quantity: 150})
                .await?;
            state = app.get("/game/home").with_cookies_from(&owner).await.json();
        }
        let stage = &state["cabin_upgrades"][index];
        assert_eq!(stage["level"], level);
        let body = json!({"level":level});
        let response = post(&app, &owner, "/game/cabin/upgrade", body.clone()).await;
        response.assert_ok().assert_json_path("world.cabin_level", level);
        let upgraded = response.json();
        assert_charge(&state, &upgraded, &stage["cost"]);
        assert_eq!(*object_at(&upgraded, 6, 10), cabin);
        post(&app, &owner, "/game/cabin/upgrade", body)
            .await
            .assert_unprocessable()
            .assert_invalid(&["level"]);
        app.get("/game/home")
            .with_cookies_from(&owner)
            .await
            .assert_ok()
            .assert_exact_json(&upgraded);
        state = upgraded;
    }
    Ok(())
}

#[laravel::test]
async fn instant_standard_plans_can_be_built_then_refunded_at_their_advertised_price(
    app: Application,
) -> laravel::Result<()> {
    app.freeze_second();
    let owner = app.post("/game/session").json(json!({})).await;
    owner.assert_ok();
    update!(Homestead::query() {coins: 1000}).await?;
    let timber = json!({"id":object_at(&owner.json(), 4, 10)["id"]});
    post(&app, &owner, "/game/gather", timber).await.assert_ok();
    let upgraded = post(&app, &owner, "/game/cabin/upgrade", json!({"level":2})).await;
    upgraded.assert_ok().assert_json_count_at("build_catalog", 27);
    let start = upgraded.json();
    for kind in [
        "path",
        "fence",
        "bed",
        "lantern",
        "bench",
        "well",
        "campfire",
        "flowerpot",
        "workbench",
    ] {
        let plan = blueprint(&start, kind);
        assert!(!plan["name"].as_str().unwrap().is_empty());
        let body = json!({"kind":kind, "x":16, "z":0, "rotation":0});
        let built = post(&app, &owner, "/game/place", body).await;
        built.assert_ok();
        let snapshot = built.json();
        let object = object_at(&snapshot, 16, 0);
        assert_eq!(object["kind"], kind);
        assert_eq!(object["width"], plan["width"]);
        assert_eq!(object["depth"], plan["depth"]);
        assert_eq!(object["removable"], true);
        for field in ["construction_started_at", "construction_ready_at", "under_construction"] {
            assert!(object.get(field).is_none());
        }
        assert_eq!(object["refund"], plan["cost"]);
        assert_charge(&start, &snapshot, &plan["cost"]);
        post(&app, &owner, "/game/remove", json!({"id":object["id"]}))
            .await
            .assert_ok()
            .assert_exact_json(&start);
    }
    Ok(())
}

#[laravel::test]
async fn coops_and_greenhouses_reserve_their_footprints_until_refundable_at_completion(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let owner = support::legacy(&app).await;
    update!(Homestead::query() {coins: 1000}).await?;
    let timber = json!({"id":object_at(&owner.json(), 4, 10)["id"]});
    post(&app, &owner, "/game/gather", timber).await.assert_ok();
    post(&app, &owner, "/game/cabin/upgrade", json!({"level":2}))
        .await
        .assert_ok();
    for (kind, seconds) in [("coop", 14_400), ("greenhouse", 21_600)] {
        let before = app.get("/game/home").with_cookies_from(&owner).await.assert_ok().json();
        let plan = blueprint(&before, kind);
        assert!(!plan["name"].as_str().unwrap().is_empty());
        let body = json!({"kind":kind,"x":16,"z":0,"rotation":0});
        let built = post(&app, &owner, "/game/place", body).await.assert_ok().json();
        let object = object_at(&built, 16, 0);
        assert_eq!(object["kind"], kind);
        assert_eq!(object["width"], plan["width"]);
        assert_eq!(object["depth"], plan["depth"]);
        assert_eq!(object["refund"], plan["cost"]);
        assert_charge(&before, &built, &plan["cost"]);
        assert_eq!(object["construction_started_at"], built["server_time"]);
        assert_eq!(
            object["construction_ready_at"],
            built["server_time"].as_i64().unwrap() + seconds
        );
        assert_eq!(object["under_construction"], true);
        assert_eq!(object["movable"], false);
        assert_eq!(object["removable"], false);
        app.travel((seconds - 1).seconds());
        let remove = json!({"id":object["id"]});
        let relocate = json!({"id":object["id"],"x":105,"z":79,"rotation":1});
        for (path, payload, field) in [
            ("/game/remove", remove.clone(), "id"),
            ("/game/relocate", relocate, "id"),
            ("/game/till", json!({"x":17,"z":1}), "position"),
        ] {
            post(&app, &owner, path, payload)
                .await
                .assert_unprocessable()
                .assert_invalid(&[field]);
        }
        app.travel(1.second());
        let mut expected = app.get("/game/home").with_cookies_from(&owner).await.assert_ok().json();
        let ready = object_at(&expected, 16, 0);
        assert_eq!(ready["id"], object["id"]);
        assert_eq!(ready["construction_ready_at"], expected["server_time"]);
        assert!(ready.get("under_construction").is_none());
        assert_eq!(ready["movable"], true);
        assert_eq!(ready["removable"], true);
        for field in ["objects", "inventory", "storage", "animal_catalog"] {
            expected[field] = before[field].clone();
        }
        expected["world"]["coins"] = before["world"]["coins"].clone();
        post(&app, &owner, "/game/remove", remove)
            .await
            .assert_ok()
            .assert_exact_json(&expected);
    }
    Ok(())
}

#[laravel::test]
async fn a_legacy_farm_can_mill_lumber_and_refund_the_finished_barn_at_its_advertised_price(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let owner = support::legacy(&app).await;
    update!(Homestead::query() {coins: 1000}).await?;
    for log in owner.json()["objects"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|o| o["kind"] == "fallen_timber")
        .take(4)
    {
        post(&app, &owner, "/game/gather", json!({"id":log["id"]}))
            .await
            .assert_ok();
    }
    post(&app, &owner, "/game/glen/find", json!({"site":"pine_bough"}))
        .await
        .assert_ok();
    post(&app, &owner, "/game/cabin/upgrade", json!({"level":2}))
        .await
        .assert_ok();
    let ready = post(
        &app,
        &owner,
        "/game/place",
        json!({"kind":"workbench","x":105,"z":79,"rotation":0}),
    )
    .await;
    let initial = ready.assert_ok().assert_json_path("progression.level", 2).json();
    let yard = post(
        &app,
        &owner,
        "/game/place",
        json!({"kind":"lumber_yard","x":105,"z":80,"rotation":0}),
    )
    .await;
    let milling = yard.assert_ok().json();
    let station = object_at(&milling, 105, 80);
    assert_eq!(station["refund"], blueprint(&initial, "lumber_yard")["cost"]);
    assert_charge(&initial, &milling, &station["refund"]);
    app.travel(6.hours());
    post(
        &app,
        &owner,
        "/game/lumber",
        json!({"id":station["id"],"revision":0,"quantity":12}),
    )
    .await
    .assert_ok();
    app.travel(36.minutes());
    let sawn = post(
        &app,
        &owner,
        "/game/lumber/collect",
        json!({"id":station["id"],"revision":1}),
    )
    .await;
    let start = sawn.assert_ok().json();
    assert_eq!(balance(&milling, "wood") - balance(&start, "wood"), 36);
    assert_eq!(balance(&start, "lumber"), 12);
    let plan = blueprint(&start, "barn");
    assert_eq!(plan["name"], "Red barn");
    assert_eq!(
        plan["cost"],
        json!({"wood":54,"lumber":12,"stone":44,"fiber":24,"coins":520})
    );
    let body = json!({"kind":"barn","x":24,"z":0,"rotation":0});
    let response = post(&app, &owner, "/game/place", body).await;
    let built = response.assert_ok().json();
    let barn = object_at(&built, 24, 0);
    assert_eq!(barn["kind"], "barn");
    assert_eq!(barn["width"], plan["width"]);
    assert_eq!(barn["depth"], plan["depth"]);
    assert_eq!(barn["under_construction"], true);
    assert_eq!(barn["construction_started_at"], built["server_time"]);
    assert_eq!(
        barn["construction_ready_at"],
        built["server_time"].as_i64().unwrap() + 108_000
    );
    assert_eq!(built["production"]["barn_seconds"], 108_000);
    assert_eq!(barn["removable"], false);
    assert_eq!(barn["movable"], false);
    assert_charge(&start, &built, &plan["cost"]);
    let receipt = json!({"id":barn["id"]});
    post(&app, &owner, "/game/remove", receipt.clone())
        .await
        .assert_unprocessable();
    app.travel(107_999.seconds());
    let almost = app.get("/game/home").with_cookies_from(&owner).await.assert_ok().json();
    assert_eq!(object_at(&almost, 24, 0), barn);
    post(&app, &owner, "/game/remove", receipt.clone())
        .await
        .assert_unprocessable();
    app.travel(1.second());
    let mut finished = app.get("/game/home").with_cookies_from(&owner).await.assert_ok().json();
    let object = object_at(&finished, 24, 0);
    assert_eq!(object["id"], barn["id"]);
    assert_eq!(object["removable"], true);
    assert_eq!(object["refund"], plan["cost"]);
    assert!(object.get("under_construction").is_none());
    let lumber = || InventoryItem::query().filter(InventoryItem::kind.eq("lumber"));
    // Fill every free slot with complete stacks, leaving no space for the refunded lumber.
    let bag = &finished["storage"];
    let free = bag["slots"].as_i64().unwrap() - bag["used"].as_i64().unwrap();
    let quantity = i32::try_from(free * bag["stack_size"].as_i64().unwrap()).unwrap();
    update!(lumber() {quantity}).await?;
    let full = app.get("/game/home").with_cookies_from(&owner).await.assert_ok().json();
    assert_eq!(full["storage"]["used"], full["storage"]["slots"]);
    post(&app, &owner, "/game/remove", receipt.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["inventory"]);
    app.get("/game/home")
        .with_cookies_from(&owner)
        .await
        .assert_ok()
        .assert_exact_json(&full);
    update!(lumber() {quantity: 0}).await?;
    // Keep every clock-driven update, undo just the building and its payment.
    for k in ["objects", "inventory", "storage", "animal_catalog"] {
        finished[k] = start[k].clone();
    }
    finished["world"]["coins"] = start["world"]["coins"].clone();
    post(&app, &owner, "/game/remove", receipt.clone())
        .await
        .assert_ok()
        .assert_exact_json(&finished);
    post(&app, &owner, "/game/remove", receipt).await.assert_not_found();
    let refunded = post(&app, &owner, "/game/remove", json!({"id":station["id"]})).await;
    let state = refunded.assert_ok().json();
    assert_charge(&state, &finished, &station["refund"]);
    Ok(())
}
