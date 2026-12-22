use super::*;
use app::models::{CropKind, Favor, Homestead};
use laravel::model::update;

const HIRE: &str = "/game/helper/hire";
const SETTINGS: &str = "/game/helper/settings";

#[laravel::test]
async fn old_saves_gain_new_goals_and_offers_once_without_losing_progress_or_exposing_journals(
    app: Application,
) -> laravel::Result<()> {
    app.freeze_second();
    let (owner, first) = start(&app).await?;
    let mut farm = Homestead::owned_by(&owner).await?;
    let mut goals = farm.goals.0.clone();
    goals.truncate(8);
    for goal in goals.iter_mut().take(5) {
        goal.progress = goal.target;
    }
    update!(farm {
        goals,
        favors: Vec::<Favor>::new(),
        coins: 94
    })
    .await?;
    let resumed = home(&app, &owner).await;
    assert_eq!(resumed["progression"]["level"], 3);
    assert_eq!(resumed["world"]["goals"].as_array().unwrap().len(), 17);
    assert_eq!(resumed["neighbors"].as_array().unwrap().len(), 3);
    assert_eq!(resumed["player"], first["player"]);
    post(&app, &owner, HIRE, json!({}))
        .await
        .assert_unprocessable()
        .assert_invalid(&["cost"]);
    assert_eq!(home(&app, &owner).await, resumed);
    let summary = serde_json::to_value(Homestead::owned_by(&owner).await?).unwrap();
    for field in ["goals", "kit_hired_at", "kit_watered", "favors", "glen"] {
        assert!(summary.get(field).is_none());
    }
    Ok(())
}

#[laravel::test]
async fn later_goals_count_what_an_older_save_already_did(app: Application) -> laravel::Result<()> {
    let (owner, _) = start(&app).await?;
    let mut farm = Homestead::owned_by(&owner).await?;
    let mut goals = farm.goals.0.clone();
    goals.truncate(12);
    let mut favors = farm.favors.0.clone();
    for (favor, fulfilled) in favors.iter_mut().zip([2, 5]) {
        favor.request.fulfilled = fulfilled;
    }
    let mut glen = farm.glen.clone();
    glen.harvested_crops = [(CropKind::Carrot, 50), (CropKind::Turnip, 30)].into();
    update!(farm { goals, favors, glen }).await?;

    let resumed = home(&app, &owner).await;
    assert_eq!(goal(&resumed, "bounty"), 60);
    assert_eq!(goal(&resumed, "neighborly"), 7);
    for key in ["pantry", "species", "trailkeeper"] {
        assert_eq!(goal(&resumed, key), 0);
    }
    assert_eq!(home(&app, &owner).await["world"]["goals"], resumed["world"]["goals"]);
    Ok(())
}

#[laravel::test]
async fn five_distinct_solo_goals_unlock_one_hire_and_the_owner_controls_each_chore(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, first) = start(&app).await?;
    let (other, _) = start(&app).await?;
    assert_eq!(
        first["progression"],
        json!({"level":1,"completed_goals":0,"next_level_at":2,"remaining":2})
    );
    let now = first["server_time"].as_i64().unwrap();
    assert_eq!(first["helper"]["price"], 95);
    assert_eq!(first["helper"]["required_level"], 3);
    assert!(first["helper"]["hired_at"].is_null());
    post(&app, &owner, SETTINGS, json!({"collect":true,"water":true}))
        .await
        .assert_unprocessable();
    for _ in 0..2 {
        let crafted = play(&app, &owner, "/game/craft", json!({"kind":"jam","quantity":1})).await;
        assert_eq!(crafted["progression"]["completed_goals"], 1);
    }
    let pet = play(
        &app,
        &owner,
        "/game/animals/adopt",
        json!({"kind":"cat","name":"Hazel"}),
    )
    .await;
    assert_eq!(pet["progression"]["level"], 2);
    for (kind, route) in [("lantern", "/game/lantern/light"), ("fallen_timber", "/game/gather")] {
        for item in first["objects"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|o| o["kind"] == kind)
            .take(3)
        {
            play(&app, &owner, route, json!({"id":item["id"]})).await;
        }
    }
    let four = home(&app, &owner).await;
    assert_eq!(four["progression"]["remaining"], 1);
    post(&app, &owner, HIRE, json!({}))
        .await
        .assert_unprocessable()
        .assert_invalid(&["helper"]);
    for item in first["crops"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|crop| crop["ripe"] == true)
        .take(4)
    {
        play(&app, &owner, "/game/harvest", json!({"id":item["id"]})).await;
    }
    let hired = play(&app, &owner, HIRE, json!({})).await;
    assert_eq!(
        hired["progression"],
        json!({"level":3,"completed_goals":5,"next_level_at":8,"remaining":3})
    );
    assert_eq!(hired["helper"]["hired_at"], now);
    assert_eq!(find(&hired["neighbors"], "id", "kit")["name"], "Kit");
    assert_eq!(find(&hired["neighbors"], "id", "kit")["met"], true);
    post(&app, &owner, "/game/neighbors/meet", json!({"neighbor":"kit"}))
        .await
        .assert_ok()
        .assert_exact_json(json!({"met":true}));
    assert_eq!(hired["helper"]["water_delay_seconds"], 300);
    assert_eq!(hired["helper"]["eggs"], 2);
    assert_eq!(amount(&hired, "egg"), 2);
    assert_eq!(hired["world"]["coins"], 350 - 65 - 95);
    assert_eq!(hired["crops"].as_array().unwrap().len(), 18);
    post(&app, &owner, HIRE, json!({})).await.assert_unprocessable();
    post(&app, &other, HIRE, json!({})).await.assert_unprocessable();
    let plant = json!({"kind":"carrot","x":16,"z":8});
    let first_crop = play(&app, &owner, "/game/plant", plant).await;
    assert_eq!(at(&first_crop["crops"], 16, 8)["water_due_at"], now + 300);
    let second = play(&app, &owner, "/game/plant", json!({"kind":"turnip","x":16,"z":9})).await;
    let watered = play(
        &app,
        &owner,
        "/game/water",
        json!({"id":at(&second["crops"],16,9)["id"]}),
    )
    .await;
    assert!(at(&watered["crops"], 16, 9)["water_due_at"].is_null());
    app.travel(299.seconds());
    let before = home(&app, &owner).await;
    assert_eq!(before["world"]["coins"], hired["world"]["coins"]);
    assert_eq!(at(&before["crops"], 16, 8)["watered"], false);
    app.travel(1.second());
    let after = home(&app, &owner).await;
    let carrot = at(&after["crops"], 16, 8);
    assert_eq!(after["helper"]["watered"], 1);
    assert_eq!(carrot["watered"], true);
    assert_eq!(carrot["rain_watered"], false);
    assert_eq!(carrot["ready_at"], now + 60 * HOUR);
    assert!(carrot["water_due_at"].is_null());
    assert_eq!(goal(&after, "water"), 1);
    post(&app, &owner, "/game/water", json!({"id":carrot["id"]}))
        .await
        .assert_unprocessable();
    let sapling = json!({"kind":"apple","x":16,"z":0});
    play(&app, &owner, "/game/plant", sapling).await;
    let off = play(&app, &owner, SETTINGS, json!({"collect":true,"water":false})).await;
    assert!(at(&off["orchard"], 16, 0)["water_due_at"].is_null());
    app.travel(5.minutes());
    assert_eq!(at(&home(&app, &owner).await["orchard"], 16, 0)["watered"], false);
    app.travel((25 * 60 - 5).minutes());
    let saved = home(&app, &owner).await;
    assert_eq!(saved["helper"]["eggs"], 4);
    assert_eq!(saved["helper"]["watered"], 1);
    assert_eq!(at(&saved["orchard"], 16, 0)["watered"], true);
    assert_eq!(at(&saved["orchard"], 16, 0)["rain_watered"], true);
    assert_eq!(amount(&saved, "egg"), 4);
    assert_eq!(saved["animals"][0]["next_drop_at"], now + 2 * DAY);
    let coop = json!({"id":find(&saved["objects"], "kind", "coop")["id"]});
    post(&app, &owner, "/game/animals/eggs", coop)
        .await
        .assert_unprocessable()
        .assert_invalid(&["id"]);
    assert_eq!(home(&app, &owner).await, saved);
    let hen = json!({"id":first["animals"][0]["id"]});
    post(&app, &owner, "/game/animals/collect", hen.clone())
        .await
        .assert_unprocessable();
    play(&app, &owner, SETTINGS, json!({"collect":false,"water":true})).await;
    app.travel(47.hours());
    let manual = play(&app, &owner, "/game/animals/collect", hen).await;
    assert_eq!(amount(&manual, "egg"), 6);
    assert_eq!(manual["helper"]["eggs"], 4);
    let back = play(&app, &owner, SETTINGS, json!({"collect":true,"water":true})).await;
    assert_eq!(amount(&back, "egg"), 8);
    assert_eq!(back["helper"]["eggs"], 6);
    assert_eq!(home(&app, &owner).await["helper"], back["helper"]);
    assert_eq!(home(&app, &other).await["helper"], first["helper"]);
    Ok(())
}
