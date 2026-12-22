use super::*;
use app::jobs::AdvanceHomesteads;
use app::models::Homestead;
use laravel::model::update;
use laravel::time::Timestamp;

const LIFT: &str = "/game/lift-plant";
const PICK: &str = "/game/harvest";

#[laravel::test]
async fn lifting_requires_a_confirmed_unripe_repeat_and_one_free_seed_space(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, start) = start(&app).await?;
    let apple = &at(&start["orchard"], 7, 9)["id"];
    play(&app, &owner, PICK, json!({"id":apple})).await;
    let first = play(&app, &owner, "/game/plant", json!({"kind":"pumpkin","x":16,"z":8})).await;
    let ripe = &at(&start["crops"], 13, 5)["id"];
    let lift = json!({"id":ripe, "confirm":true});
    for id in [
        apple,
        ripe,
        &at(&first["crops"], 16, 8)["id"],
        &at(&first["crops"], 16, 5)["id"],
    ] {
        post(&app, &owner, LIFT, json!({"id":id,"confirm":true}))
            .await
            .assert_unprocessable()
            .assert_invalid(&["id"]);
    }
    let picked = play(&app, &owner, PICK, json!({"id":ripe})).await;
    let regrowing = at(&picked["crops"], 13, 5);
    assert_eq!(
        regrowing["ready_at"],
        picked["server_time"].as_i64().unwrap() + 48 * HOUR
    );
    assert_eq!(regrowing["regrowth_at"], picked["server_time"]);
    assert_eq!(regrowing["watered"], false);
    for invalid in [
        json!({"id":ripe}),
        json!({"id":ripe,"confirm":false}),
        json!({"id":ripe,"confirm":1}),
        json!({"id":ripe,"confirm":"true"}),
        json!({"id":ripe,"confirm":true,"seed":"apple_sapling"}),
        json!({"id":0,"confirm":true}),
        json!({"id":ripe.to_string(),"confirm":true}),
    ] {
        post(&app, &owner, LIFT, invalid).await.assert_unprocessable();
    }
    assert_eq!(home(&app, &owner).await["crops"], picked["crops"]);
    storage::set_quantity(&owner, "strawberry_seed", 99).await?;
    let wood = (26 - picked["storage"]["used"].as_i64().unwrap()) * 99;
    storage::set_quantity(&owner, "wood", wood as i32).await?;
    let full = home(&app, &owner).await;
    assert_eq!(full["storage"]["used"], 24);
    post(&app, &owner, LIFT, lift.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["inventory"]);
    assert_eq!(home(&app, &owner).await, full);
    let before = play(
        &app,
        &owner,
        "/game/storage",
        json!({
            "kind":"wood","quantity":99,"expected":wood,"direction":"deposit"
        }),
    )
    .await;
    let (a, b) = tokio::join!(post(&app, &owner, LIFT, lift.clone()), post(&app, &owner, LIFT, lift));
    let (success, stale) = if a.status().is_success() { (a, b) } else { (b, a) };
    stale.assert_not_found();
    let saved = success.assert_ok().json();
    assert_eq!(amount(&saved, "strawberry_seed"), 100);
    assert_eq!(amount(&saved, "strawberry"), amount(&picked, "strawberry"));
    assert_eq!(saved["world"]["goals"], before["world"]["goals"]);
    assert_eq!(saved["world"]["coins"], before["world"]["coins"]);
    assert_eq!(saved["storage"]["chest"], before["storage"]["chest"]);
    assert!(
        !saved["crops"]
            .as_array()
            .unwrap()
            .iter()
            .any(|crop| crop["id"] == *ripe)
    );
    assert_eq!(at(&saved["objects"], 13, 5)["id"], at(&start["objects"], 13, 5)["id"]);
    assert_eq!(at(&saved["objects"], 13, 5)["removable"], true);
    let reused = play(&app, &owner, "/game/plant", json!({"kind":"radish","x":13,"z":5})).await;
    assert_eq!(at(&reused["crops"], 13, 5)["kind"], "radish");
    Ok(())
}

#[laravel::test]
async fn mixed_sickle_restarts_both_schedules_and_kit_waters_each_regrower_once(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, first) = start(&app).await?;
    let bench = post(
        &app,
        &owner,
        "/game/place",
        json!({"kind":"workbench","x":16,"z":0,"rotation":0}),
    )
    .await
    .assert_ok()
    .json();
    play(
        &app,
        &owner,
        "/game/workshop",
        json!({"kind":"sickle","workbench_id":at(&bench["objects"],16,0)["id"]}),
    )
    .await;
    play(
        &app,
        &owner,
        "/game/merchant/buy",
        json!({"kind":"blueberry_seed","quantity":1,"rotation_id":first["merchant"]["id"]}),
    )
    .await;
    for (kind, x, z) in [
        ("pumpkin", 106, 80),
        ("radish", 105, 79),
        ("blueberry", 105, 80),
        ("apple", 107, 80),
    ] {
        play(
            &app,
            &owner,
            "/game/plant",
            json!({"kind":kind,"x":x,"z":z,"till":true}),
        )
        .await;
    }
    // Return in a dry slot, with all four ripe and watered by previous showers.
    app.travel_to("2026-09-01T00:40:00Z".parse::<Timestamp>().unwrap());
    let mut farm = Homestead::owned_by(&owner).await?;
    update!(farm {
        kit_hired_at: laravel::now().timestamp(),
        kit_water: true
    })
    .await?;
    let ready = home(&app, &owner).await;
    let now = ready["server_time"].as_i64().unwrap();
    let cut = json!({"kind":"sickle","id":at(&ready["crops"],106,80)["id"]});
    let picked = play(&app, &owner, "/game/tools/use", cut.clone()).await;
    assert_eq!(amount(&picked, "radish"), 2);
    assert_eq!(amount(&picked, "pumpkin"), 2);
    assert_eq!(amount(&picked, "blueberry"), 6);
    assert_eq!(amount(&picked, "apple"), 5);
    assert_eq!(at(&picked["objects"], 105, 79)["removable"], true);
    assert_eq!(at(&picked["objects"], 105, 80)["kind"], "soil");
    let growing = [("crops", 106, 48), ("crops", 105, 72), ("orchard", 107, 72)];
    for (group, x, hours) in growing {
        let previous = at(&ready[group], x, 80);
        let row = at(&picked[group], x, 80);
        assert_eq!(previous["rain_watered"], true);
        assert_eq!(row["id"], previous["id"]);
        assert_eq!(row["planted_at"], first["server_time"]);
        assert_eq!(row["regrowth_at"], now);
        assert_eq!(row["water_due_at"], now + 300);
        assert_eq!(row["ready_at"], now + hours * HOUR);
        for flag in ["watered", "rain_watered", "visitor_boosted", "ripe"] {
            assert_eq!(row[flag], false);
        }
    }
    post(&app, &owner, "/game/tools/use", cut.clone())
        .await
        .assert_unprocessable();
    app.travel(299.seconds());
    app.job(AdvanceHomesteads).await.assert_succeeded();
    assert_eq!(home(&app, &owner).await["helper"]["watered"], 0);
    app.travel(1.second());
    for _ in 0..2 {
        app.job(AdvanceHomesteads).await.assert_succeeded();
    }
    let wet = home(&app, &owner).await;
    assert_eq!(wet["helper"]["watered"], 3);
    assert_eq!(goal(&wet, "water"), 0);
    for (group, x, hours) in growing {
        let row = at(&wet[group], x, 80);
        assert_eq!(row["ready_at"], now + hours * HOUR * 5 / 6);
        assert!(row["water_due_at"].is_null());
        assert_eq!(row["watered"], true);
        assert_eq!(row["rain_watered"], false);
    }
    app.travel((40 * HOUR - 301).seconds());
    post(&app, &owner, "/game/tools/use", cut.clone())
        .await
        .assert_unprocessable();
    app.travel(1.second());
    let pumpkin = &at(&wet["crops"], 106, 80)["id"];
    post(&app, &owner, LIFT, json!({"id":pumpkin,"confirm":true}))
        .await
        .assert_unprocessable();
    let second = play(&app, &owner, "/game/tools/use", cut).await;
    assert_eq!(amount(&second, "pumpkin"), 4);
    assert_eq!(amount(&second, "blueberry"), 6);
    assert_eq!(amount(&second, "apple"), 5);
    assert_eq!(at(&second["crops"], 106, 80)["regrowth_at"], now + 40 * HOUR);
    assert_eq!(at(&second["crops"], 105, 80), at(&wet["crops"], 105, 80));
    let berry = &at(&second["crops"], 105, 80)["id"];
    let lifted = play(&app, &owner, LIFT, json!({"id":berry,"confirm":true})).await;
    assert_eq!(amount(&lifted, "blueberry_seed"), 1);
    assert_eq!(at(&lifted["objects"], 105, 80)["kind"], "soil");
    assert_eq!(at(&lifted["objects"], 105, 80)["removable"], true);
    Ok(())
}
