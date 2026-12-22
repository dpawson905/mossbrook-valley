use super::*;
use app::models::{Crop, InventoryItem, PlacedObject};
use laravel::model::update;

const UNDO: &str = "/game/undo";

fn receipt(state: &Value) -> Value {
    let id = state["undo"]["id"].as_u64().expect("undo available");
    assert!(state["undo"]["label"].is_string());
    assert!(state["undo"].get("change").is_none());
    json!({"id":id})
}

fn assert_plot(before: &Value, after: &Value) {
    for key in [
        "objects",
        "crops",
        "orchard",
        "inventory",
        "storage",
        "progression",
        "opening",
        "undo",
    ] {
        assert_eq!(before[key], after[key], "{key}");
    }
    assert_eq!(before["world"]["goals"], after["world"]["goals"]);
    assert_eq!(before["world"]["coins"], after["world"]["coins"]);
}

#[laravel::test]
async fn planting_refunds_once_and_only_returns_the_ground_it_created(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, initial) = start(&app).await?;
    let bed = play(&app, &owner, "/game/plant", json!({"x":16,"z":8,"kind":"carrot"})).await;
    let bare = play(
        &app,
        &owner,
        "/game/plant",
        json!({"x":105,"z":79,"kind":"radish","till":true}),
    )
    .await;
    assert_eq!(goal(&bare, "plant"), goal(&initial, "plant") + 2);
    post(&app, &owner, UNDO, receipt(&bed)).await.assert_conflict();
    let reload = home(&app, &owner).await;
    let events = laravel::broadcast::fake();
    let once = play(&app, &owner, UNDO, receipt(&reload)).await;
    assert_plot(&bed, &once);
    post(&app, &owner, UNDO, receipt(&reload)).await.assert_conflict();
    assert_eq!(events.broadcast_named("world.changed").len(), 1);
    let twice = play(&app, &owner, UNDO, receipt(&once)).await;
    assert_plot(&initial, &twice);
    app.assert_database_count("plot_edits", 0).await;
    Ok(())
}

#[laravel::test]
async fn undoing_a_sapling_restores_soil_and_undoing_tilling_returns_grass(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, initial) = start(&app).await?;
    let soil = play(&app, &owner, "/game/till", json!({"x":105,"z":79})).await;
    let apple = play(&app, &owner, "/game/plant", json!({"x":105,"z":79,"kind":"apple"})).await;
    let restored = play(&app, &owner, UNDO, receipt(&apple)).await;
    assert_plot(&soil, &restored);
    let grass = play(&app, &owner, UNDO, receipt(&restored)).await;
    assert_plot(&initial, &grass);
    Ok(())
}

#[laravel::test]
async fn a_bed_patch_undo_keeps_preexisting_beds_and_the_irrigated_plants(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, _) = start(&app).await?;
    play(
        &app,
        &owner,
        "/game/beds",
        json!({"x":105,"z":79,"width":1,"depth":1,"expected_count":1}),
    )
    .await;
    let s = play(
        &app,
        &owner,
        "/game/plant",
        json!({"x":106,"z":79,"kind":"carrot","till":true}),
    )
    .await;
    let id = &at(&s["crops"], 106, 79)["id"];
    play(&app, &owner, "/game/water", json!({"id":id})).await;
    let before = home(&app, &owner).await;
    let built = play(
        &app,
        &owner,
        "/game/beds",
        json!({"x":105,"z":79,"width":4,"depth":3,"expected_count":11}),
    )
    .await;
    let back = play(&app, &owner, UNDO, receipt(&built)).await;
    assert_plot(&before, &back);
    assert!(back.get("undo").is_none());
    post(&app, &owner, UNDO, receipt(&s)).await.assert_conflict();
    Ok(())
}

#[laravel::test]
async fn undo_keeps_rotation_cost_and_bag_furniture_distinct(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, initial) = start(&app).await?;
    let bench = post(
        &app,
        &owner,
        "/game/place",
        json!({"kind":"workbench","x":16,"z":0,"rotation":0}),
    )
    .await
    .assert_ok()
    .json();
    let id = &at(&bench["objects"], 16, 0)["id"];
    let moved = post(
        &app,
        &owner,
        "/game/relocate",
        json!({"id":id,"x":105,"z":79,"rotation":1}),
    )
    .await
    .assert_ok()
    .json();
    let back = play(&app, &owner, UNDO, receipt(&moved)).await;
    assert_plot(&bench, &back);
    assert_plot(&initial, &play(&app, &owner, UNDO, receipt(&back)).await);
    let made = play(&app, &owner, "/game/furniture/make", json!({"kind":"bench"})).await;
    let placed = play(
        &app,
        &owner,
        "/game/furniture/place",
        json!({"kind":"bench","x":105,"z":79,"rotation":1}),
    )
    .await;
    let packed = play(&app, &owner, UNDO, receipt(&placed)).await;
    assert_plot(&made, &packed);
    Ok(())
}

#[laravel::test]
async fn a_move_back_checks_for_a_new_occupant_without_restarting_growth(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, before) = start(&app).await?;
    let id = &at(&before["crops"], 10, 5)["id"];
    let moved = play(
        &app,
        &owner,
        "/game/transplant",
        json!({"id":id,"from_x":10,"from_z":5,"x":105,"z":79}),
    )
    .await;
    let mut obstacle = PlacedObject::find_or_fail(at(&before["objects"], 16, 8)["id"].as_u64().unwrap()).await?;
    update!(obstacle { x: 10, z: 5 }).await?;
    post(&app, &owner, UNDO, receipt(&moved)).await.assert_unprocessable();
    update!(obstacle { x: 16, z: 8 }).await?;
    let back = play(&app, &owner, UNDO, receipt(&moved)).await;
    assert_plot(&before, &back);
    Ok(())
}

#[laravel::test]
async fn another_owner_changed_crop_or_expired_edit_cannot_be_refunded(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, _) = start(&app).await?;
    let (other, _) = start(&app).await?;
    let planted = play(&app, &owner, "/game/plant", json!({"x":16,"z":8,"kind":"carrot"})).await;
    let request = receipt(&planted);
    post(&app, &other, UNDO, request.clone()).await.assert_conflict();
    post(&app, &owner, UNDO, json!({"id":request["id"],"seed":"apple_sapling"}))
        .await
        .assert_unprocessable();
    let id = at(&planted["crops"], 16, 8)["id"].as_u64().unwrap();
    let mut crop = Crop::find_or_fail(id).await?;
    update!(crop { visitor_boosted: true }).await?;
    post(&app, &owner, UNDO, request.clone()).await.assert_conflict();
    let now = home(&app, &owner).await;
    assert!(now.get("undo").is_none());
    assert_eq!(planted["inventory"], now["inventory"]);
    let tilled = play(&app, &owner, "/game/till", json!({"x":105,"z":79})).await;
    app.travel(5.minutes());
    post(&app, &owner, UNDO, receipt(&tilled)).await.assert_conflict();
    let later = home(&app, &owner).await;
    assert_eq!(at(&later["objects"], 105, 79)["kind"], "soil");
    assert!(later.get("undo").is_none());
    Ok(())
}

#[laravel::test]
async fn only_the_last_twelve_edits_can_be_undone(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, _) = start(&app).await?;
    let first = play(&app, &owner, "/game/till", json!({"x":105,"z":79})).await;
    for x in 105..109 {
        for z in 80..83 {
            play(&app, &owner, "/game/till", json!({"x":x,"z":z})).await;
        }
    }
    app.assert_database_count("plot_edits", 12).await;
    for _ in 0..12 {
        let state = home(&app, &owner).await;
        play(&app, &owner, UNDO, receipt(&state)).await;
    }
    app.assert_database_count("plot_edits", 0).await;
    let last = home(&app, &owner).await;
    assert_eq!(last["objects"], first["objects"]);
    assert!(last.get("undo").is_none());
    post(&app, &owner, UNDO, receipt(&first)).await.assert_conflict();
    Ok(())
}

#[laravel::test]
async fn failed_refund_keeps_the_crop_and_edit_until_there_is_bag_space(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, _) = start(&app).await?;
    let planted = play(&app, &owner, "/game/plant", json!({"x":16,"z":8,"kind":"carrot"})).await;
    let mut seed = InventoryItem::query()
        .filter(InventoryItem::kind.eq("carrot_seed"))
        .first_or_fail()
        .await?;
    let empty = planted["storage"]["slots"].as_i64().unwrap() - planted["storage"]["used"].as_i64().unwrap();
    let quantity = (empty as i32 + 1) * 99;
    update!(seed { quantity }).await?;
    let full = home(&app, &owner).await;
    post(&app, &owner, UNDO, receipt(&planted))
        .await
        .assert_unprocessable()
        .assert_invalid(&["inventory"]);
    assert_eq!(full, home(&app, &owner).await);
    update!(seed { quantity: 1 }).await?;
    let restored = play(&app, &owner, UNDO, receipt(&planted)).await;
    assert_eq!(amount(&restored, "carrot_seed"), 2);
    Ok(())
}
