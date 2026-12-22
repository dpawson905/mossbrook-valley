use super::*;
use app::models::{Crop, Homestead};
use laravel::model::update;
use laravel::time::Timestamp;

async fn enable_kit(owner: &User) -> laravel::Result<()> {
    let mut farm = Homestead::owned_by(owner).await?;
    update!(farm {
        kit_hired_at: laravel::now().timestamp(),
        kit_water: true
    })
    .await?;
    Ok(())
}

#[laravel::test]
async fn a_shower_waters_new_farms_seeds_and_fruit_cycles_immediately(app: Application) -> laravel::Result<()> {
    app.travel_to("2026-07-01T00:59:59Z".parse::<Timestamp>().unwrap());
    let (owner, first) = start(&app).await?;
    let now = first["server_time"].as_i64().unwrap();
    assert_eq!(first["world"]["weather"], "rain");
    let flower = at(&first["crops"], 16, 5);
    assert_eq!(flower["ready_at"], now);
    assert_eq!(flower["ripe"], true);
    assert_eq!(flower["rain_watered"], true);
    assert_eq!(at(&first["crops"], 10, 5)["rain_watered"], false);
    assert_eq!(at(&first["orchard"], 3, 4)["rain_watered"], true);
    let apple = at(&first["orchard"], 7, 9);
    assert_eq!(apple["rain_watered"], false);
    enable_kit(&owner).await?;
    for seed in [
        json!({"kind":"carrot","x":16,"z":8}),
        json!({"kind":"carrot","x":0,"z":0,"till":true}),
        json!({"kind":"apple","x":1,"z":0}),
    ] {
        play(&app, &owner, "/game/plant", seed).await;
    }
    let picked = play(&app, &owner, "/game/harvest", json!({"id":apple["id"]})).await;
    for (group, x, z, duration) in [
        ("crops", 16, 8, 60 * HOUR),
        ("crops", 0, 0, 60 * HOUR),
        ("orchard", 1, 0, 228 * HOUR),
        ("orchard", 7, 9, 60 * HOUR),
    ] {
        let row = at(&picked[group], x, z);
        assert_eq!(row["ready_at"], now + duration);
        assert_eq!(row["watered"], true);
        assert_eq!(row["rain_watered"], true);
        assert!(row["water_due_at"].is_null() && row.get("rain_due_at").is_none());
        post(&app, &owner, "/game/water", json!({"id":row["id"]}))
            .await
            .assert_unprocessable()
            .assert_invalid(&["id"]);
    }
    let regrowth = at(&picked["orchard"], 7, 9);
    assert_eq!(regrowth["regrowth_at"], now);
    assert_eq!(regrowth["planted_at"], apple["planted_at"]);
    app.travel_to("2026-07-01T03:20:00Z".parse::<Timestamp>().unwrap());
    let later = home(&app, &owner).await;
    assert_eq!(later["world"]["weather"], "rain");
    for key in ["crops", "orchard", "inventory"] {
        assert_eq!(later[key], picked[key]);
    }
    assert_eq!(goal(&later, "water"), 0);
    assert_eq!(later["helper"]["watered"], 0);
    Ok(())
}

#[laravel::test]
async fn a_whole_shower_missed_offline_applies_at_the_first_drop_even_after_a_move(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, initial) = start(&app).await?;
    let start = initial["server_time"].as_i64().unwrap();
    let planted = play(&app, &owner, "/game/plant", json!({"kind":"carrot","x":16,"z":8})).await;
    let id = at(&planted["crops"], 16, 8)["id"].as_u64().unwrap();
    let rain = start + 2400;
    app.travel(20.minutes());
    let moved = play(
        &app,
        &owner,
        "/game/transplant",
        json!({"id":id,"from_x":16,"from_z":8,"x":0,"z":0}),
    )
    .await;
    assert_eq!(moved["world"]["weather"], "cloudy");
    assert_eq!(Crop::find_or_fail(id).await?.rain_due_at.unwrap().as_second(), rain);
    app.travel(1.hour());
    let resumed = post(&app, &owner, "/game/session", json!({})).await;
    resumed.assert_ok();
    let state = resumed.json();
    assert_eq!(state["world"]["weather"], "sunny");
    let carrot = at(&state["crops"], 0, 0);
    assert_eq!(carrot["id"], id);
    assert_eq!(carrot["planted_at"], start);
    assert_eq!(carrot["ready_at"], start + 60 * HOUR);
    assert_eq!(carrot["rain_watered"], true);
    assert_eq!(at(&state["crops"], 16, 5)["ready_at"], rain);
    assert_eq!(at(&state["crops"], 16, 6)["ready_at"], rain);
    assert_eq!(at(&state["orchard"], 7, 9), at(&initial["orchard"], 7, 9));
    assert_eq!(state["inventory"], moved["inventory"]);
    assert_eq!(state["world"]["goals"], moved["world"]["goals"]);
    assert!(Crop::find_or_fail(id).await?.rain_due_at.is_none());
    assert_eq!(home(&app, &owner).await, state);
    Ok(())
}

#[laravel::test]
async fn snow_and_clouds_leave_beds_dry_until_the_first_winter_rain(app: Application) -> laravel::Result<()> {
    app.travel_to("2027-01-01T00:59:59Z".parse::<Timestamp>().unwrap());
    let (owner, first) = start(&app).await?;
    assert_eq!(first["world"]["weather"], "sunny");
    app.travel(1.second());
    let planted = play(&app, &owner, "/game/plant", json!({"kind":"carrot","x":16,"z":8})).await;
    assert_eq!(planted["world"]["weather"], "snow");
    assert_eq!(planted["orchard"], first["orchard"]);
    let carrot = at(&planted["crops"], 16, 8);
    assert_eq!(carrot["watered"], false);
    assert_eq!(carrot["rain_watered"], false);
    app.travel((80 * 60 - 1).seconds());
    let cloudy = home(&app, &owner).await;
    assert_eq!(cloudy["world"]["weather"], "cloudy");
    assert_eq!(cloudy["crops"], planted["crops"]);
    app.travel(1.second());
    let rain = home(&app, &owner).await;
    assert_eq!(rain["world"]["weather"], "rain");
    assert_eq!(at(&rain["crops"], 16, 8)["rain_watered"], true);
    assert_eq!(at(&rain["orchard"], 3, 4)["rain_watered"], true);
    Ok(())
}

#[laravel::test]
async fn missed_kit_and_rain_deadlines_use_the_first_event_with_ties_to_rain(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, _) = start(&app).await?;
    enable_kit(&owner).await?;
    app.travel((35 * 60 - 1).seconds());
    for x in 0..3 {
        let plant = json!({"kind":"carrot","x":x,"z":0,"till":true});
        let sown = play(&app, &owner, "/game/plant", plant).await;
        let row = at(&sown["crops"], x, 0);
        assert_eq!(row["water_due_at"], row["planted_at"].as_i64().unwrap() + 300);
        app.travel(1.second());
    }
    app.travel(81.days());
    for _ in 0..2 {
        let back = home(&app, &owner).await;
        for x in 0..3 {
            let crop = at(&back["crops"], x, 0);
            assert_eq!(crop["watered"], true);
            assert_eq!(crop["rain_watered"], x != 0);
            assert_eq!(crop["ready_at"], crop["planted_at"].as_i64().unwrap() + 60 * HOUR);
            assert_eq!(crop["ripe"], true);
            assert!(crop["water_due_at"].is_null());
        }
        assert_eq!(back["helper"]["watered"], 1);
        assert_eq!(goal(&back, "water"), 0);
    }
    Ok(())
}
