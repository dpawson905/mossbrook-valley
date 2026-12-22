use super::*;
use app::models::{Crop, Homestead, ObjectKind, PlacedObject};
use laravel::model::update;
use laravel::time::Dates;

const TRANSPLANT: &str = "/game/transplant";

fn request(crop: &Value, x: i32, z: i32) -> Value {
    json!({"id":crop["id"], "from_x":crop["x"], "from_z":crop["z"], "x":x, "z":z})
}

async fn move_and_reload(
    app: &Application,
    owner: &User,
    collection: &str,
    (from_x, from_z): (i32, i32),
    (x, z): (i32, i32),
) -> Value {
    let mut expected = home(app, owner).await;
    let input = request(at(&expected[collection], from_x, from_z), x, z);
    let mut moved = play(app, owner, TRANSPLANT, input).await;
    moved.as_object_mut().unwrap().remove("message");
    assert!(moved["undo"]["label"].as_str().unwrap().starts_with("moving "));
    assert_ne!(moved["undo"]["id"], expected["undo"]["id"]);
    expected["undo"] = moved["undo"].clone();
    for key in [collection, "objects"] {
        let item = expected[key]
            .as_array_mut()
            .unwrap()
            .iter_mut()
            .find(|row| row["x"] == from_x && row["z"] == from_z)
            .unwrap();
        item["x"] = json!(x);
        item["z"] = json!(z);
    }
    assert_eq!(moved, expected);
    assert_eq!(home(app, owner).await, expected);

    let support = &at(&moved["objects"], x, z)["id"];
    for (path, body) in [
        ("/game/remove", json!({"id":support})),
        (
            "/game/relocate",
            json!({"id":support,"x":from_x,"z":from_z,"rotation":0}),
        ),
    ] {
        post(app, owner, path, body)
            .await
            .assert_unprocessable()
            .assert_invalid(&["id"]);
    }
    moved
}

#[laravel::test]
async fn planting_and_transplanting_reach_both_eastern_corners_but_leave_the_shore_clear(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, _) = start(&app).await?;
    play(&app, &owner, "/game/till", json!({"x":111,"z":91})).await;
    let planted = play(&app, &owner, "/game/plant", json!({"kind":"carrot","x":111,"z":91})).await;
    let carrot = at(&planted["crops"], 111, 91);
    for (x, z) in [(111, 92), (104, 94), (0, 95), (61, 91), (74, 26), (52, 29)] {
        post(&app, &owner, TRANSPLANT, request(carrot, x, z))
            .await
            .assert_unprocessable()
            .assert_invalid(&["position"]);
        post(&app, &owner, "/game/plant", json!({"kind":"apple","x":x,"z":z}))
            .await
            .assert_unprocessable()
            .assert_invalid(&["position"]);
    }
    let moved = move_and_reload(&app, &owner, "crops", (111, 91), (111, 0)).await;
    assert_eq!(at(&moved["crops"], 111, 0)["id"], carrot["id"]);
    assert_eq!(moved["inventory"], planted["inventory"]);
    move_and_reload(&app, &owner, "crops", (111, 0), (28, 28)).await;
    app.travel(1.hour());
    let watered = home(&app, &owner).await;
    assert_eq!(at(&watered["crops"], 28, 28)["rain_watered"], true);
    Ok(())
}

#[laravel::test]
async fn a_paid_bed_keeps_its_rotation_refund_and_watered_deadline_through_a_move(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, initial) = start(&app).await?;
    let bed = json!({"kind":"bed","x":0,"z":0,"rotation":3});
    post(&app, &owner, "/game/place", bed).await.assert_ok();
    let planted = play(&app, &owner, "/game/plant", json!({"kind":"carrot","x":0,"z":0})).await;
    let crop = at(&planted["crops"], 0, 0);
    let id = json!({"id":crop["id"]});
    play(&app, &owner, "/game/water", id.clone()).await;
    app.travel(30.hours());
    let moved = move_and_reload(&app, &owner, "crops", (0, 0), (23, 23)).await;
    let support = at(&moved["objects"], 23, 23);
    assert_eq!(support["rotation"], 3);
    assert_eq!(support["refund"], find(&initial["build_catalog"], "id", "bed")["cost"]);
    for dest in [(23, 23), (0, 1)] {
        post(&app, &owner, TRANSPLANT, request(crop, dest.0, dest.1))
            .await
            .assert_unprocessable()
            .assert_invalid(&["position"]);
    }
    post(&app, &owner, "/game/water", id.clone())
        .await
        .assert_unprocessable();
    assert_eq!(home(&app, &owner).await, moved);
    app.travel((30 * HOUR - 1).seconds());
    post(&app, &owner, "/game/harvest", id.clone())
        .await
        .assert_unprocessable();
    app.travel(1.second());
    let picked = play(&app, &owner, "/game/harvest", id.clone()).await;
    assert_eq!(amount(&picked, "carrot"), 3);
    post(&app, &owner, "/game/harvest", id).await.assert_not_found();
    let remove = json!({"id":support["id"]});
    let refund = post(&app, &owner, "/game/remove", remove.clone()).await;
    refund.assert_ok();
    for material in ["wood", "fiber"] {
        assert_eq!(amount(&refund.json(), material), amount(&initial, material));
    }
    post(&app, &owner, "/game/remove", remove).await.assert_not_found();
    Ok(())
}

#[laravel::test]
async fn tilled_soil_keeps_visitor_help_and_kits_original_watering_time(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, _) = start(&app).await?;
    let mut farm = Homestead::owned_by(&owner).await?;
    update!(farm {
        kit_hired_at: laravel::now().timestamp(),
        kit_water: true
    })
    .await?;
    let seed = json!({"kind":"carrot","x":0,"z":0,"till":true});
    let planted = play(&app, &owner, "/game/plant", seed).await;
    let mut crop = Crop::find_or_fail(at(&planted["crops"], 0, 0)["id"].as_u64().unwrap()).await?;
    let helped = crop.planted_at.plus((66 * HOUR).seconds());
    update!(crop {
        visitor_boosted: true,
        ready_at: helped
    })
    .await?;
    app.travel(299.seconds());
    let moved = move_and_reload(&app, &owner, "crops", (0, 0), (23, 0)).await;
    assert_eq!(at(&moved["objects"], 23, 0)["kind"], "soil");
    assert_eq!(
        at(&moved["crops"], 23, 0)["water_due_at"],
        crop.planted_at.as_second() + 300
    );
    app.travel(1.second());
    let watered = home(&app, &owner).await;
    let carrot = at(&watered["crops"], 23, 0);
    assert_eq!(carrot["watered"], true);
    assert_eq!(carrot["visitor_boosted"], true);
    assert_eq!(carrot["ready_at"], crop.planted_at.as_second() + 54 * HOUR);
    assert_eq!(watered["helper"]["watered"], 1);
    app.travel(3.months());
    let ripe = home(&app, &owner).await;
    assert_eq!(at(&ripe["crops"], 23, 0)["ripe"], true);
    assert_eq!(ripe["helper"]["watered"], 1);
    Ok(())
}

#[laravel::test]
async fn a_starter_apple_tree_can_move_during_regrowth_without_restarting_the_cycle(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, first) = start(&app).await?;
    let id = json!({"id":at(&first["orchard"],7,9)["id"]});
    let picked = play(&app, &owner, "/game/harvest", id.clone()).await;
    app.travel(12.hours());
    let moved = move_and_reload(&app, &owner, "orchard", (7, 9), (0, 0)).await;
    let tree = at(&moved["orchard"], 0, 0);
    assert_eq!(tree["regrowth_at"], picked["server_time"]);
    assert_eq!(tree["rain_watered"], true);
    let duration = 60 * HOUR;
    assert_eq!(tree["ready_at"], picked["server_time"].as_i64().unwrap() + duration);
    play(&app, &owner, "/game/till", json!({"x":7,"z":9})).await;
    app.travel((duration - 12 * HOUR - 1).seconds());
    post(&app, &owner, "/game/harvest", id.clone())
        .await
        .assert_unprocessable();
    app.travel(1.second());
    let fruit = play(&app, &owner, "/game/harvest", id).await;
    assert_eq!(amount(&fruit, "apple"), 10);
    assert_eq!(at(&fruit["orchard"], 0, 0)["regrowth_at"], fruit["server_time"]);
    Ok(())
}

#[laravel::test]
async fn starter_plantings_need_an_open_destination_and_a_current_source(app: Application) -> laravel::Result<()> {
    app.freeze_second();
    let (owner, _) = start(&app).await?;
    play(&app, &owner, "/game/till", json!({"x":0,"z":0})).await;
    let before = home(&app, &owner).await;
    let crop = at(&before["crops"], 10, 5);
    for (x, z) in [
        (10, 5),
        (11, 5),
        (16, 8),
        (0, 0),
        (3, 7),
        (8, 12),
        (13, 11),
        (0, 16),
        (11, 17),
        (41, 42),
        (53, 18),
        (50, 26),
        (32, 30),
        (12, 12),
        (14, 16),
        (12, 7),
    ] {
        post(&app, &owner, TRANSPLANT, request(crop, x, z))
            .await
            .assert_unprocessable()
            .assert_invalid(&["position"]);
    }
    for axis in ["from_x", "from_z"] {
        let mut stale = request(crop, 0, 23);
        stale[axis] = json!(0);
        post(&app, &owner, TRANSPLANT, stale)
            .await
            .assert_unprocessable()
            .assert_invalid(&["position"]);
    }
    assert_eq!(home(&app, &owner).await, before);
    let moved = move_and_reload(&app, &owner, "crops", (10, 5), (0, 23)).await;
    assert_eq!(at(&moved["crops"], 0, 23)["ripe"], true);
    let picked = play(&app, &owner, "/game/harvest", json!({"id":crop["id"]})).await;
    assert_eq!(amount(&picked, "turnip"), 2);
    Ok(())
}

#[laravel::test]
async fn transplants_reject_incomplete_noninteger_or_forged_input(app: Application) -> laravel::Result<()> {
    app.freeze_second();
    let (owner, first) = start(&app).await?;
    let valid = request(at(&first["crops"], 10, 5), 0, 0);
    for field in ["id", "from_x", "from_z", "x", "z"] {
        let mut missing = valid.clone();
        missing.as_object_mut().unwrap().remove(field);
        post(&app, &owner, TRANSPLANT, missing)
            .await
            .assert_unprocessable()
            .assert_invalid(&[field]);
        let too_high = match field {
            "id" => json!(9007199254740992_u64),
            "from_x" | "x" => json!(112),
            _ => json!(96),
        };
        for value in [
            json!(-1),
            too_high,
            json!(0.5),
            json!(true),
            json!(valid[field].to_string()),
        ] {
            let mut body = valid.clone();
            body[field] = value;
            post(&app, &owner, TRANSPLANT, body)
                .await
                .assert_unprocessable()
                .assert_invalid(&[field]);
        }
    }
    for (field, value) in [
        ("id", json!(0)),
        ("object_id", json!(1)),
        ("rotation", json!(1)),
        ("homestead_id", json!(1)),
        ("ready_at", json!(0)),
        ("coins", json!(1000)),
    ] {
        let mut body = valid.clone();
        body[field] = value;
        post(&app, &owner, TRANSPLANT, body).await.assert_unprocessable();
    }
    assert_eq!(home(&app, &owner).await, first);
    Ok(())
}

#[laravel::test]
async fn mismatched_or_missing_support_cannot_move_a_crop_or_unrelated_object(app: Application) -> laravel::Result<()> {
    app.freeze_second();
    let (owner, first) = start(&app).await?;
    let mut bed = PlacedObject::find_or_fail(at(&first["objects"], 10, 5)["id"].as_u64().unwrap()).await?;
    let input = request(at(&first["crops"], 10, 5), 0, 0);
    for (kind, x, width) in [
        (ObjectKind::AppleTree, 10, 1),
        (ObjectKind::Bed, 10, 2),
        (ObjectKind::Bed, 9, 2),
        (ObjectKind::Bed, 9, 1),
    ] {
        update!(bed { kind, x, width }).await?;
        let before = home(&app, &owner).await;
        post(&app, &owner, TRANSPLANT, input.clone())
            .await
            .assert_unprocessable()
            .assert_invalid(&["position"]);
        assert_eq!(home(&app, &owner).await, before);
    }
    Ok(())
}
