use super::*;
use app::models::{Homestead, User};
use laravel::model::update;

const HOUR: i64 = 3600;
const HELP: &str = "/game/visit/water";

fn help(farm: &Value, planting: &Value) -> Value {
    json!({"room":farm["social"]["room"],"id":planting["id"],"x":planting["x"],"z":planting["z"]})
}

#[laravel::test]
async fn guests_can_help_on_the_eastern_shore_but_cannot_take_or_move_the_hosts_plantings(app: Application) {
    app::testing::sunny_start(&app);
    let host = start(&app).await;
    let visitor = start(&app).await;
    let outsider = start(&app).await;
    play(&app, &host, "/game/profile", json!({"farm_name":"Palm View"})).await;
    play(
        &app,
        &host,
        "/game/plant",
        json!({"kind":"carrot","x":111,"z":91,"till":true}),
    )
    .await;
    let farm = sharing(&app, &host, "public").await;
    let joined = join(&app, &visitor, &farm).await;
    let view = joined.json();
    assert_eq!(find(&view["world"]["landmarks"], "id", "home")["name"], "Palm View");
    let carrot = at(&view["crops"], 111, 91);
    let request = help(&farm, carrot);
    let palm = at(&view["objects"], 107, 90);
    let apple = at(&view["orchard"], 103, 71);
    let events = broadcast::fake();
    post(&app, &outsider, HELP, request.clone()).await.assert_forbidden();
    for (path, body) in [
        ("/game/gather", json!({"id":palm["id"]})),
        ("/game/harvest", json!({"id":apple["id"]})),
        (
            "/game/transplant",
            json!({"id":carrot["id"],"from_x":111,"from_z":91,"x":111,"z":0}),
        ),
    ] {
        post(&app, &joined, path, body).await.assert_not_found();
    }
    events.assert_nothing_broadcasted();
    let helped = play(&app, &joined, HELP, request.clone()).await;
    let updated = at(&helped["crops"], 111, 91);
    assert_eq!(updated["ready_at"], carrot["planted_at"].as_i64().unwrap() + 66 * HOUR);
    assert_eq!(updated["visitor_boosted"], true);
    assert_eq!(
        events.broadcast_named("crop.helped")[0].payload,
        json!({"id":carrot["id"],"x":111,"z":91,"player_id":visitor.json()["player"]["id"]})
    );
    post(&app, &joined, HELP, request).await.assert_unprocessable();
    assert_eq!(get(&app, &host, "/game/home").await["inventory"], farm["inventory"]);
    assert_eq!(get(&app, &visitor, "/game/home").await, visitor.json());
}

#[laravel::test]
async fn visitors_see_berries_ripen_on_refresh_but_cannot_take_or_move_the_bush(app: Application) {
    app.freeze_second();
    let host = start(&app).await;
    let guest = start(&app).await;
    let farm = sharing(&app, &host, "public").await;
    let member = join(&app, &guest, &farm).await;
    let view = member.json();
    let bush = at(&view["objects"], 4, 8);
    let id = &bush["id"];
    let events = broadcast::fake();
    for (path, body) in [
        ("/game/gather", json!({"id":id})),
        ("/game/remove", json!({"id":id})),
        ("/game/relocate", json!({"id":id,"x":0,"z":0,"rotation":1})),
    ] {
        post(&app, &member, path, body).await.assert_not_found();
    }
    events.assert_nothing_broadcasted();
    assert_eq!(get(&app, &guest, "/game/home").await, guest.json());
    let picked = play(&app, &host, "/game/gather", json!({"id":id})).await;
    post(&app, &host, "/game/gather", json!({"id":id}))
        .await
        .assert_unprocessable();
    assert_eq!(events.broadcast_named("world.changed").len(), 1);
    let mut resting = bush.clone();
    resting["berries_ready_at"] = at(&picked["objects"], 4, 8)["berries_ready_at"].clone();
    let refresh = play(&app, &member, "/game/visit/refresh", room(&farm)).await;
    assert_eq!(at(&refresh["objects"], 4, 8), &resting);

    app.travel((72 * HOUR - 1).seconds());
    let back = join(&app, &guest, &farm).await;
    assert_eq!(at(&back.json()["objects"], 4, 8), &resting);
    let before = events.broadcast_named("world.changed").len();
    app.travel(1.second());
    let ripe = play(&app, &back, "/game/visit/refresh", room(&farm)).await;
    assert_eq!(at(&ripe["objects"], 4, 8), bush);
    let owner = get(&app, &host, "/game/home").await;
    assert_eq!(owner["inventory"], picked["inventory"]);
    assert_eq!(at(&owner["objects"], 4, 8)["gather"]["quantity"], 6);
    let changes = events.broadcast_named("world.changed");
    assert_eq!(changes.len(), before + 1);
    assert_eq!(changes[before].channels, [channel(&farm)]);
    assert_eq!(changes[before].payload, json!({}));
}

#[laravel::test]
async fn carrot_help_is_once_across_visitors_and_stacks_in_either_order_to_54_real_hours(app: Application) {
    app::testing::sunny_start(&app);
    let host = start(&app).await;
    let first = start(&app).await;
    let second = start(&app).await;
    sharing(&app, &host, "public").await;
    for (x, z) in [(16, 8), (16, 9), (0, 0)] {
        play(
            &app,
            &host,
            "/game/plant",
            json!({"kind":"carrot","x":x,"z":z,"till":true}),
        )
        .await;
    }
    let farm = get(&app, &host, "/game/home").await;
    let start = farm["server_time"].as_i64().unwrap();
    let first_crop = at(&farm["crops"], 16, 8);
    let second_crop = at(&farm["crops"], 16, 9);
    let third_crop = at(&farm["crops"], 0, 0);
    assert_eq!(first_crop["ready_at"], start + 72 * HOUR);
    let one = join(&app, &first, &farm).await;
    let two = join(&app, &second, &farm).await;
    let events = broadcast::fake();
    let result = play(&app, &one, HELP, help(&farm, first_crop)).await;
    let a = at(&result["crops"], 16, 8);
    assert_eq!(a["ready_at"], start + 66 * HOUR);
    assert_eq!(a["watered"], false);
    assert_eq!(a["visitor_boosted"], true);
    for member in [&one, &two] {
        post(&app, member, HELP, help(&farm, first_crop))
            .await
            .assert_unprocessable();
    }
    assert_eq!(events.broadcast_named("crop.helped").len(), 1);
    let spark = &events.broadcast_named("crop.helped")[0];
    assert_eq!(spark.channels, [channel(&farm)]);
    assert_eq!(
        spark.payload,
        json!({"player_id":first.json()["player"]["id"],"id":first_crop["id"],"x":16,"z":8})
    );
    let watered = play(&app, &host, "/game/water", json!({"id":first_crop["id"]})).await;
    assert_eq!(at(&watered["crops"], 16, 8)["ready_at"], start + 54 * HOUR);
    let watered = play(&app, &host, "/game/water", json!({"id":second_crop["id"]})).await;
    assert_eq!(at(&watered["crops"], 16, 9)["ready_at"], start + 60 * HOUR);
    let result = play(&app, &two, HELP, help(&farm, second_crop)).await;
    let b = at(&result["crops"], 16, 9);
    assert_eq!(b["ready_at"], start + 54 * HOUR);
    assert_eq!(b["watered"], true);
    assert_eq!(b["visitor_boosted"], true);
    play(&app, &one, HELP, help(&farm, third_crop)).await;
    post(&app, &one, HELP, help(&farm, second_crop))
        .await
        .assert_unprocessable();
    post(&app, &one, HELP, help(&farm, at(&first.json()["crops"], 17, 9)))
        .await
        .assert_not_found();
    post(&app, &two, HELP, help(&farm, at(&farm["crops"], 10, 5)))
        .await
        .assert_unprocessable();
    assert_eq!(events.broadcast_named("crop.helped").len(), 3);
    let progress_state = get(&app, &host, "/game/home").await;
    assert_eq!(progress(&progress_state, "plant"), 3);
    assert_eq!(progress(&progress_state, "water"), 2);
    assert_eq!(progress(&progress_state, "welcome"), 1);
    assert_eq!(at(&progress_state["crops"], 0, 0)["ready_at"], start + 66 * HOUR);
    assert_eq!(get(&app, &first, "/game/home").await, first.json());
    app.travel((54 * HOUR - 1).seconds());
    let before = get(&app, &host, "/game/home").await;
    assert_eq!(at(&before["crops"], 16, 8)["ripe"], false);
    assert_eq!(at(&before["crops"], 16, 9)["ripe"], false);
    let third = at(&before["crops"], 0, 0);
    assert_eq!(third["rain_watered"], true);
    assert_eq!(third["ready_at"], start + 54 * HOUR);
    assert_eq!(third["ripe"], false);
    app.travel(1.second());
    let ripe = get(&app, &host, "/game/home").await;
    assert_eq!(at(&ripe["crops"], 16, 8)["ripe"], true);
    assert_eq!(at(&ripe["crops"], 16, 9)["ripe"], true);
    assert_eq!(at(&ripe["crops"], 0, 0)["ripe"], true);
    assert_eq!(progress(&ripe, "water"), 2);
}

#[laravel::test]
async fn a_visitor_can_help_after_rain_but_cannot_water_a_cycle_that_already_ripened(app: Application) {
    app::testing::sunny_start(&app);
    let host = start(&app).await;
    let guest = start(&app).await;
    sharing(&app, &host, "public").await;
    let farm = play(&app, &host, "/game/plant", json!({"kind":"carrot","x":16,"z":8})).await;
    let start = farm["server_time"].as_i64().unwrap();
    let member = join(&app, &guest, &farm).await;
    let sunflower = help(&farm, at(&farm["crops"], 16, 5));
    let early = play(&app, &member, HELP, sunflower.clone()).await;
    let ready = at(&early["crops"], 16, 5);
    assert_eq!(ready["ready_at"], start);
    assert_eq!(ready["ripe"], true);
    assert_eq!(ready["watered"], false);

    let events = broadcast::fake();
    app.travel(40.minutes());
    let view = play(&app, &member, "/game/visit/refresh", room(&farm)).await;
    assert_eq!(at(&view["crops"], 16, 5), ready);
    let carrot = at(&view["crops"], 16, 8);
    assert_eq!(carrot["ready_at"], start + 60 * HOUR);
    assert_eq!(carrot["watered"], true);
    assert_eq!(carrot["visitor_boosted"], false);
    assert!(carrot.get("rain_watered").is_none() && carrot.get("rain_due_at").is_none());
    assert!(events.broadcast_named("crop.helped").is_empty());
    let input = help(&farm, carrot);
    let helped = play(&app, &member, HELP, input.clone()).await;
    assert_eq!(at(&helped["crops"], 16, 8)["ready_at"], start + 54 * HOUR);
    for body in [input, sunflower] {
        post(&app, &member, HELP, body).await.assert_unprocessable();
    }
    let saved = get(&app, &host, "/game/home").await;
    let crop = at(&saved["crops"], 16, 8);
    assert_eq!(crop["rain_watered"], true);
    assert_eq!(crop["visitor_boosted"], true);
    assert_eq!(crop["ready_at"], start + 54 * HOUR);
    assert_eq!(at(&saved["crops"], 16, 5)["rain_watered"], false);
    assert_eq!(progress(&saved, "water"), 0);
    assert_eq!(saved["helper"]["watered"], 0);
    assert_eq!(saved["inventory"], farm["inventory"]);
    let changes = events.broadcast_named("world.changed");
    assert_eq!(changes.len(), 1);
    assert_eq!(changes[0].channels, [channel(&farm)]);
    assert_eq!(changes[0].payload, json!({}));
    assert_eq!(events.broadcast_named("crop.helped").len(), 1);
}

#[laravel::test]
async fn transplant_invalidates_stale_help_and_apples_reset_it_only_on_harvest(app: Application) {
    app::testing::sunny_start(&app);
    let host = start(&app).await;
    let guest = start(&app).await;
    let farm = sharing(&app, &host, "code").await;
    let member = join(&app, &guest, &farm).await;
    let apple = at(&farm["orchard"], 3, 4);
    let id = &apple["id"];
    let before = help(&farm, apple);
    let moved = play(
        &app,
        &host,
        "/game/transplant",
        json!({"id":id,"from_x":3,"from_z":4,"x":0,"z":0}),
    )
    .await;
    post(&app, &member, HELP, before).await.assert_unprocessable();
    let request = help(&farm, at(&moved["orchard"], 0, 0));
    let helped = play(&app, &member, HELP, request.clone()).await;
    let timing = find(&farm["crop_catalog"], "kind", "apple");
    assert_eq!(
        at(&helped["orchard"], 0, 0)["ready_at"],
        apple["ready_at"].as_i64().unwrap() - timing["visitor_bonus_seconds"].as_i64().unwrap()
    );
    let ripe = at(&farm["orchard"], 7, 9);
    let regrowing = play(&app, &host, "/game/harvest", json!({"id":ripe["id"]})).await;
    let new_cycle = at(&regrowing["orchard"], 7, 9);
    let request = help(&farm, new_cycle);
    let helped = play(&app, &member, HELP, request.clone()).await;
    let deadline =
        new_cycle["ready_at"].as_i64().unwrap() - timing["regrowth"]["visitor_bonus_seconds"].as_i64().unwrap();
    assert_eq!(at(&helped["orchard"], 7, 9)["ready_at"], deadline);
    post(&app, &member, HELP, request.clone()).await.assert_unprocessable();
    app.travel((72 * HOUR).seconds());
    let harvest = play(&app, &host, "/game/harvest", json!({"id":ripe["id"]})).await;
    assert_eq!(at(&harvest["orchard"], 7, 9)["visitor_boosted"], false);
    let back = join(&app, &guest, &farm).await;
    let helped = play(&app, &back, HELP, request).await;
    assert_eq!(at(&helped["orchard"], 7, 9)["visitor_boosted"], true);
}

#[laravel::test]
async fn movement_does_no_farm_work_and_kit_keeps_its_own_clock_and_credit(app: Application) -> laravel::Result<()> {
    use app::jobs::AdvanceHomesteads;
    use app::models::Crop;

    app::testing::sunny_start(&app);
    let host = start(&app).await;
    let user = User::find_or_fail(host.json()["player"]["id"].as_u64().unwrap()).await?;
    let mut farm = Homestead::owned_by(&user).await?;
    update!(farm {
        kit_hired_at: laravel::now().timestamp(),
        kit_water: true,
        kit_collect: true
    })
    .await?;
    sharing(&app, &host, "public").await;
    let planted = play(&app, &host, "/game/plant", json!({"kind":"carrot","x":16,"z":8})).await;
    let crop = at(&planted["crops"], 16, 8);
    let guest = start(&app).await;
    let member = join(&app, &guest, &planted).await;
    play(&app, &member, HELP, help(&planted, crop)).await;
    let events = broadcast::fake();
    app.travel(5.minutes());
    let pose = json!({"room":planted["social"]["room"],"x":12.0,"z":17.0,"yaw":0,"moving":false});
    play(&app, &member, "/game/pose", pose).await;
    let pending = Crop::find_or_fail(crop["id"].as_u64().unwrap()).await?;
    assert!(!pending.watered && pending.visitor_boosted);
    assert_eq!(
        pending.water_due_at.unwrap().as_second(),
        laravel::now().timestamp().as_second()
    );
    assert!(events.broadcast_named("world.changed").is_empty());
    let refresh = play(&app, &member, "/game/visit/refresh", room(&planted)).await;
    let watered = at(&refresh["crops"], 16, 8);
    assert_eq!(watered["watered"], true);
    assert_eq!(watered["ready_at"], crop["planted_at"].as_i64().unwrap() + 54 * HOUR);
    let changes = events.broadcast_named("world.changed");
    assert_eq!(changes.len(), 1);
    assert_eq!(changes[0].channels, [channel(&planted)]);
    assert_eq!(changes[0].payload, json!({}));
    assert!(events.broadcast_named("crop.helped").is_empty());
    let state = get(&app, &host, "/game/home").await;
    assert_eq!(state["helper"]["watered"], 1);
    assert_eq!(progress(&state, "water"), 0);
    assert_eq!(progress(&state, "plant"), 1);
    let mine = get(&app, &member, "/game/home").await;
    assert_eq!(mine["helper"], guest.json()["helper"]);
    assert_eq!(mine["world"]["goals"], guest.json()["world"]["goals"]);

    app.travel(4.hours());
    app.job(AdvanceHomesteads).await.assert_succeeded();
    app.job(AdvanceHomesteads).await.assert_succeeded();
    let changes = events.broadcast_named("world.changed");
    assert_eq!(changes.len(), 2);
    assert_eq!(changes[1].channels, [channel(&planted)]);
    assert_eq!(changes[1].payload, json!({}));
    Ok(())
}

#[laravel::test]
async fn failed_visit_actions_discard_pending_ripening_events_and_changes(app: Application) -> laravel::Result<()> {
    use app::models::Crop;
    app::testing::sunny_start(&app);
    let host = start(&app).await;
    let guest = start(&app).await;
    let farm = sharing(&app, &host, "public").await;
    let member = join(&app, &guest, &farm).await;
    let sunflower = at(&farm["crops"], 16, 5);
    let id = sunflower["id"].as_u64().unwrap();
    let events = broadcast::fake();
    app.travel(3.hours());
    post(&app, &member, HELP, help(&farm, sunflower))
        .await
        .assert_unprocessable();
    events.assert_nothing_broadcasted();
    let pending = Crop::find_or_fail(id).await?;
    assert!(!pending.ripe && !pending.watered);
    assert_eq!(
        pending.rain_due_at.unwrap().as_second(),
        farm["server_time"].as_i64().unwrap() + 2400
    );
    let fresh = play(&app, &member, "/game/visit/refresh", room(&farm)).await;
    assert_eq!(at(&fresh["crops"], 16, 5)["ripe"], true);
    assert_eq!(
        at(&fresh["crops"], 16, 5)["ready_at"],
        pending.rain_due_at.unwrap().as_second()
    );
    assert_eq!(events.broadcast_named("world.changed").len(), 1);
    assert!(events.broadcast_named("crop.helped").is_empty());
    Ok(())
}
