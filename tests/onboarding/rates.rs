use super::{
    castaway::*,
    construction::{buy, fund, prepared},
    *,
};
use app::jobs::AdvanceHomesteads;
use app::models::{Animal, Crop, InventoryItem};
use laravel::model::{create, update};

const HOUR: i64 = 3600;
const DAY: i64 = 86_400;

fn check_cycle(cycle: &Value, hours: i64, rate: i64) {
    let duration = hours * HOUR;
    let water = (duration / 6).min(12 * HOUR);
    let help = (duration / 12).min(6 * HOUR);
    assert_eq!(cycle["duration_seconds"], duration / rate);
    assert_eq!(cycle["water_bonus_seconds"], water / rate);
    assert_eq!(cycle["visitor_bonus_seconds"], help / rate);
    assert_eq!(cycle["minimum_seconds"], (duration - water - help) / rate);
}

fn check_catalog(catalog: &Value, rate: i64) {
    let crops = [
        ("radish", 12, 2, None),
        ("basil", 18, 3, None),
        ("lettuce", 24, 2, None),
        ("lavender", 24, 3, None),
        ("spinach", 48, 3, None),
        ("turnip", 48, 2, None),
        ("potato", 72, 3, None),
        ("carrot", 72, 3, None),
        ("sunflower", 72, 3, None),
        ("strawberry", 96, 4, Some(48)),
        ("tomato", 96, 4, Some(48)),
        ("pepper", 120, 4, Some(48)),
        ("pumpkin", 120, 2, Some(48)),
        ("blueberry", 168, 6, Some(72)),
        ("apple", 240, 5, Some(72)),
    ];
    assert_eq!(catalog.as_array().unwrap().len(), crops.len());
    for (kind, hours, quantity, repeat) in crops {
        let row = item(catalog, kind);
        let seed = if kind == "apple" {
            "apple_sapling".into()
        } else {
            format!("{kind}_seed")
        };
        assert_eq!(row["seed"], seed);
        assert_eq!(row["seed_quantity"], 1);
        assert_eq!(row["produce"], kind);
        assert_eq!(row["yield_quantity"], quantity);
        check_cycle(row, hours, rate);
        match repeat {
            Some(hours) => check_cycle(&row["regrowth"], hours, rate),
            None => assert!(row["regrowth"].is_null()),
        }
    }
}

// Keep the weather and animal clocks fixed while trading at 18:00 and 01:15 UTC.
fn gambier_market() -> Application {
    app::testing::configure()
        .with_env("HEARTHSTEAD_MARKET_TIMEZONE", "Pacific/Gambier")
        .create()
}

#[laravel::test(app = gambier_market)]
async fn five_years_away_at_daily_speed_catch_up_on_login(app: Application) -> laravel::Result<()> {
    long_absence(&app, 1, false).await
}

#[laravel::test(app = gambier_market)]
async fn five_years_of_six_hour_drops_survive_repeated_worker_runs(app: Application) -> laravel::Result<()> {
    long_absence(&app, 4, true).await
}

async fn long_absence(app: &Application, rate: i64, worker: bool) -> laravel::Result<()> {
    app.travel_to("2026-06-30T18:00:00Z".parse::<laravel::time::Timestamp>().unwrap());
    let mut input = signup();
    input["construction_rate"] = json!(4);
    input["crop_rate"] = json!(rate);
    input["animal_rate"] = json!(rate);
    let owner = app.post("/game/register").json(&input).await;
    owner.assert_ok();
    let free = prepared(app, &owner).await;
    fund(app, &owner, &free).await;
    act(app, &owner, CABIN, json!({})).await;
    app.travel(5.hours());
    act(app, &owner, "/game/place", place("coop", &json!({"x":105,"z":79}))).await;
    app.travel(1.hour());
    for (kind, name) in [("chicken", "Poppy"), ("goat", "Sage")] {
        act(app, &owner, "/game/animals/adopt", json!({"kind":kind,"name":name})).await;
    }
    let planted = plant(app, &owner, "carrot", 28, 11).await;
    let start = planted["server_time"].as_i64().unwrap();
    let harvest = json!({"id":planted["crops"][0]["id"]});

    // Fill every pocket and start with large, existing chest stacks.
    let mut farm = Homestead::owned_by(&User::find_or_fail(id(&owner)).await?).await?;
    update!(farm {
        kit_hired_at: laravel::now().timestamp(),
        kit_collect: true
    })
    .await?;
    let wood = (25 - planted["storage"]["used"].as_i64().unwrap()) * 99;
    assert!((1..=99).contains(&amount(&planted, "wood")));
    update!(InventoryItem::query().filter(InventoryItem::homestead_id.eq(farm.id) & InventoryItem::kind.eq("wood")) {
        quantity: wood as i32
    })
    .await?;
    for kind in ["egg", "milk"] {
        create!(InventoryItem {
            homestead_id: farm.id,
            kind,
            quantity: 0,
            chest_quantity: 9900_i64
        })
        .await?;
    }
    let before = home(app, &owner).await.assert_json_path("storage.used", 24).json();
    on_island(app, &owner, "/game/logout", json!({})).await.assert_ok();
    app.travel_to("2031-07-01T01:15:00Z".parse::<laravel::time::Timestamp>().unwrap());
    if worker {
        for _ in 0..2 {
            app.job(AdvanceHomesteads).await.assert_succeeded();
        }
    }
    let login = app
        .post("/game/login")
        .json(json!({"email":input["email"],"password":input["password"]}))
        .await;
    let saved = login.assert_ok().json();
    assert_eq!(saved["server_time"], start + 1826 * DAY + 4500);
    assert_eq!(saved["inventory"], before["inventory"]);
    assert_eq!(saved["world"]["coins"], before["world"]["coins"]);
    assert_eq!(saved["crops"][0]["id"], harvest["id"]);
    assert_eq!(saved["crops"][0]["planted_at"], start);
    assert_eq!(saved["crops"][0]["ready_at"], start + 60 * HOUR / rate);
    assert_eq!(saved["crops"][0]["rain_watered"], true);
    assert_eq!(saved["crops"][0]["ripe"], true);
    let due = 1826 * rate;
    for (kind, product, total) in [("chicken", "egg", "eggs"), ("goat", "milk", "milk")] {
        let animal = item(&saved["animals"], kind);
        assert_eq!(animal["available"], 0);
        assert_eq!(animal["next_drop_at"], start + (due + 1) * (DAY / rate));
        assert_eq!(saved["helper"][total], due);
        assert_eq!(item(&saved["storage"]["chest"], product)["quantity"], 9900 + due);
    }
    let stale = json!({"kind":"egg","direction":"withdraw","expected":9900,"quantity":1});
    on_island(app, &login, "/game/storage", stale).await.assert_conflict();
    let trade = json!({"kind":"wood","quantity":1,"rotation_id":before["merchant"]["id"]});
    on_island(app, &login, "/game/merchant/sell", trade)
        .await
        .assert_unprocessable()
        .assert_invalid(&["rotation_id"]);
    on_island(app, &login, "/game/harvest", harvest.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["inventory"]);
    app.job(AdvanceHomesteads).await.assert_succeeded();
    home(app, &login).await.assert_exact_json(&saved);
    let deposit = json!({"kind":"wood","direction":"deposit","quantity":99,"expected":wood});
    act(app, &login, "/game/storage", deposit).await;
    let picked = act(app, &login, "/game/harvest", harvest.clone()).await;
    assert_eq!(amount(&picked, "carrot"), 3);
    on_island(app, &login, "/game/harvest", harvest)
        .await
        .assert_not_found();
    Ok(())
}

async fn plant(app: &Application, owner: &TestResponse, kind: &str, x: i64, z: i64) -> Value {
    act(app, owner, "/game/plant", json!({"kind":kind,"x":x,"z":z,"till":true})).await
}

async fn fast(app: &Application, construction: i16, crops: i16, animals: i16) -> TestResponse {
    let mut input = signup();
    input["construction_rate"] = json!(construction);
    input["crop_rate"] = json!(crops);
    input["animal_rate"] = json!(animals);
    let result = app.post("/game/register").json(input).await;
    result.assert_ok();
    result
}

#[laravel::test]
async fn fast_vines_and_blueberries_restart_in_rain_and_accept_fresh_visitor_help(
    app: Application,
) -> laravel::Result<()> {
    app.travel_to("2026-06-25T00:00:00Z".parse::<laravel::time::Timestamp>().unwrap());
    let owner = fast(&app, 1, 4, 1).await;
    let prepared = prepared(&app, &owner).await;
    fund(&app, &owner, &prepared).await;
    let host = act(&app, &owner, "/game/privacy", json!({"privacy":"code"})).await;
    let guest = support::legacy(&app).await;
    let visit = post(
        &app,
        &guest,
        "/game/visit",
        json!({"code":host["social"]["invite_code"]}),
    )
    .await;
    visit.assert_ok();
    let help = |row: &Value| json!({"room":host["social"]["room"],"id":row["id"],"x":row["x"],"z":row["z"]});
    let kinds = [("tomato", 28, 10, 9 * HOUR), ("blueberry", 29, 15, 54 * HOUR / 4)];
    for (kind, x, _, _) in kinds {
        buy(&app, &owner, &prepared, &format!("{kind}_seed"), 1).await;
        let planted = plant(&app, &owner, kind, x, 11).await;
        let crop = item(&planted["crops"], kind);
        post(&app, &guest, "/game/visit/water", help(crop)).await.assert_ok();
    }

    app.travel_to("2026-07-01T00:40:00Z".parse::<laravel::time::Timestamp>().unwrap());
    let mut farm = Homestead::owned_by(&User::find_or_fail(id(&owner)).await?).await?;
    update!(farm {
        kit_hired_at: laravel::now().timestamp(),
        kit_water: true
    })
    .await?;
    let ripe = home(&app, &owner).await.json();
    let now = ripe["server_time"].as_i64().unwrap();
    assert_eq!(ripe["world"]["weather"], "rain");
    for (kind, _, wet_hours, helped_seconds) in kinds {
        let previous = item(&ripe["crops"], kind);
        assert_eq!(previous["visitor_boosted"], true);
        let pick = json!({"id":previous["id"]});
        let harvest = act(&app, &owner, "/game/harvest", pick.clone()).await;
        let new = item(&harvest["crops"], kind);
        assert_eq!(new["id"], previous["id"]);
        assert_eq!(new["planted_at"], previous["planted_at"]);
        assert_eq!(new["regrowth_at"], now);
        assert_eq!(new["ready_at"], now + wet_hours * HOUR);
        assert_eq!(new["visitor_boosted"], false);
        assert_eq!(new["watered"], true);
        assert_eq!(new["rain_watered"], true);
        assert!(new["water_due_at"].is_null());
        on_island(&app, &owner, "/game/water", pick)
            .await
            .assert_unprocessable();
        let helped = post(&app, &guest, "/game/visit/water", help(new))
            .await
            .assert_ok()
            .json();
        assert_eq!(item(&helped["crops"], kind)["ready_at"], now + helped_seconds);
        post(&app, &guest, "/game/visit/water", help(new))
            .await
            .assert_unprocessable();
    }
    let mut elapsed = 0;
    for (kind, _, _, seconds) in kinds {
        let pick = json!({"id":item(&ripe["crops"],kind)["id"]});
        app.travel((seconds - elapsed - 1).seconds());
        on_island(&app, &owner, "/game/harvest", pick.clone())
            .await
            .assert_unprocessable();
        app.travel(1.second());
        app.job(AdvanceHomesteads).await.assert_succeeded();
        let ready = home(&app, &owner).await.json();
        let row = item(&ready["crops"], kind);
        assert_eq!(row["ripe"], true);
        assert_eq!(row["ready_at"], now + seconds);
        if elapsed == 0 {
            assert_eq!(ready["helper"]["watered"], 0);
            assert_eq!(item(&ready["crops"], "blueberry")["ripe"], false);
        }
        let paid = act(&app, &owner, "/game/harvest", pick).await;
        assert_eq!(amount(&paid, kind), if kind == "tomato" { 8 } else { 12 });
        assert_eq!(item(&paid["crops"], kind)["visitor_boosted"], false);
        elapsed = seconds;
    }
    Ok(())
}

#[laravel::test]
async fn mixed_slots_advance_from_the_same_shower_without_leaking_a_crop_or_changing_the_clock(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let first = register(&app).await;
    prepared(&app, &first).await;
    let normal = plant(&app, &first, "carrot", 28, 11).await;
    let now = normal["server_time"].as_i64().unwrap();
    let slow = &normal["crops"][0];
    assert_eq!(slow["ready_at"], now + 72 * HOUR);
    let second = on_island(
        &app,
        &first,
        "/game/islands",
        json!({"name":"June","slot":2,"crop_rate":4}),
    )
    .await;
    second.assert_ok();
    let chosen = prepared(&app, &second).await;
    for key in ["server_time", "merchant", "animal_catalog"] {
        assert_eq!(chosen[key], normal[key]);
    }
    for key in ["weather", "season", "festival", "weather_changes_at"] {
        assert_eq!(chosen["world"][key], normal["world"][key]);
    }
    check_catalog(&normal["crop_catalog"], 1);
    check_catalog(&chosen["crop_catalog"], 4);
    for entry in normal["crop_catalog"].as_array().unwrap() {
        let other = item(&chosen["crop_catalog"], entry["kind"].as_str().unwrap());
        assert_eq!(
            entry["duration_seconds"].as_i64().unwrap(),
            4 * other["duration_seconds"].as_i64().unwrap()
        );
    }
    assert_eq!(chosen["opening"]["construction_seconds"], 72_000);
    for endpoint in ["/game/water", "/game/harvest"] {
        on_island(&app, &second, endpoint, json!({"id":slow["id"]}))
            .await
            .assert_not_found();
    }
    let foreign = &item(&normal["objects"], "fallen_timber")["id"];
    on_island(&app, &second, "/game/gather", json!({"id":foreign}))
        .await
        .assert_not_found();
    on_island(
        &app,
        &second,
        "/game/remove",
        json!({"id":item(&normal["objects"],"workbench")["id"]}),
    )
    .await
    .assert_not_found();
    let quick = plant(&app, &second, "carrot", 28, 11).await;
    assert_eq!(quick["crops"][0]["ready_at"], now + 18 * HOUR);
    let slow_id = slow["id"].as_u64().unwrap();
    let fast_id = quick["crops"][0]["id"].as_u64().unwrap();
    assert_ne!(slow_id, fast_id);
    let bush = item(&quick["objects"], "berry_bush");
    let berries = act(&app, &second, "/game/gather", json!({"id":bush["id"]})).await;
    assert_eq!(at(&berries["objects"], bush)["berries_ready_at"], now + 72 * HOUR / 4);
    assert!(berries["message"].as_str().unwrap().contains("18 hours"));
    app.travel(2399.seconds());
    app.job(AdvanceHomesteads).await.assert_succeeded();
    for id in [slow_id, fast_id] {
        assert!(!Crop::find_or_fail(id).await?.watered);
    }
    app.travel(1.second());
    for _ in 0..2 {
        app.job(AdvanceHomesteads).await.assert_succeeded();
    }
    for (id, hours) in [(slow_id, 60), (fast_id, 15)] {
        let crop = Crop::find_or_fail(id).await?;
        assert!(crop.watered && crop.rain_watered);
        assert_eq!(crop.ready_at.as_second(), now + hours * HOUR);
        assert_eq!(crop.planted_at.as_second(), now);
    }
    app.travel((15 * HOUR - 2401).seconds());
    on_island(&app, &second, "/game/harvest", json!({"id":fast_id}))
        .await
        .assert_unprocessable();
    app.travel(1.second());
    let paid = act(&app, &second, "/game/harvest", json!({"id":fast_id})).await;
    assert_eq!(amount(&paid, "carrot"), 3);
    let original = on_island(&app, &second, "/game/islands/select", json!({"slot":1})).await;
    original
        .assert_ok()
        .assert_json_path("crops.0.ripe", false)
        .assert_json_path("crops.0.ready_at", now + 60 * HOUR)
        .assert_json_path("objects", &normal["objects"])
        .assert_json_path("inventory", &normal["inventory"]);
    Ok(())
}

#[laravel::test]
async fn visitors_use_the_hosts_growth_rate_in_both_bonus_orders_including_tree_regrowth(app: Application) {
    app::testing::sunny_start(&app);
    let owner = fast(&app, 1, 4, 1).await;
    let free = prepared(&app, &owner).await;
    fund(&app, &owner, &free).await;
    buy(&app, &owner, &free, "apple_sapling", 1).await;
    plant(&app, &owner, "carrot", 28, 11).await;
    plant(&app, &owner, "carrot", 29, 11).await;
    let fruit = plant(&app, &owner, "apple", 29, 12).await;
    let now = fruit["server_time"].as_i64().unwrap();
    let apple = &fruit["orchard"][0];
    assert_eq!(apple["ready_at"], now + 60 * HOUR);
    let tree_id = json!({"id":apple["id"]});
    let watered = act(&app, &owner, "/game/water", tree_id.clone()).await;
    assert_eq!(watered["orchard"][0]["ready_at"], now + 57 * HOUR);
    let host = act(&app, &owner, "/game/privacy", json!({"privacy":"public"})).await;
    let guest = support::legacy(&app).await;
    let room = &host["social"]["room"];
    let view = post(&app, &guest, "/game/visit", json!({"room":room})).await;
    view.assert_ok().assert_json_path("crop_catalog", &host["crop_catalog"]);
    let plan = item(&host["crop_catalog"], "carrot");
    assert_eq!(plan["duration_seconds"], 18 * HOUR);
    assert_eq!(plan["water_bonus_seconds"], 3 * HOUR);
    assert_eq!(plan["visitor_bonus_seconds"], 6 * HOUR / 4);
    assert_eq!(plan["minimum_seconds"], 54 * HOUR / 4);
    let help = |row: &Value| json!({"room":room,"id":row["id"],"x":row["x"],"z":row["z"]});
    for (i, crop) in host["crops"].as_array().unwrap().iter().enumerate() {
        let water = json!({"id":crop["id"]});
        if i == 0 {
            let state = act(&app, &owner, "/game/water", water.clone()).await;
            assert_eq!(state["crops"][i]["ready_at"], now + 15 * HOUR);
        }
        let helped = post(&app, &guest, "/game/visit/water", help(crop)).await;
        let visit = helped.assert_ok().json();
        assert_eq!(
            visit["crops"][i]["ready_at"],
            now + if i == 0 { 54 * HOUR / 4 } else { 66 * HOUR / 4 }
        );
        if i == 1 {
            act(&app, &owner, "/game/water", water).await;
        }
        post(&app, &guest, "/game/visit/water", help(crop))
            .await
            .assert_unprocessable();
    }
    app.travel((54 * HOUR / 4 - 1).seconds());
    let before = home(&app, &owner).await.json();
    for row in before["crops"].as_array().unwrap() {
        assert_eq!(row["ready_at"], now + 54 * HOUR / 4);
        assert_eq!(row["ripe"], false);
        assert_eq!(row["rain_watered"], false);
    }
    app.travel(1.second());
    home(&app, &owner)
        .await
        .assert_json_path("crops.0.ripe", true)
        .assert_json_path("crops.1.ripe", true);
    // Return on another dry day. No fruit expires and the original planting isn't reset.
    app.travel_to("2026-09-01T00:40:00Z".parse::<laravel::time::Timestamp>().unwrap());
    let harvest = act(&app, &owner, "/game/harvest", tree_id.clone()).await;
    let start = harvest["server_time"].as_i64().unwrap();
    assert_eq!(amount(&harvest, "apple"), 5);
    let fresh = &harvest["orchard"][0];
    assert_eq!(fresh["id"], apple["id"]);
    assert_eq!(fresh["planted_at"], now);
    assert_eq!(fresh["regrowth_at"], start);
    assert_eq!(fresh["watered"], false);
    assert_eq!(fresh["ready_at"], start + 72 * HOUR / 4);
    assert_eq!(
        item(&harvest["crop_catalog"], "apple")["regrowth"]["duration_seconds"],
        72 * HOUR / 4
    );
    let assisted = post(&app, &guest, "/game/visit/water", help(fresh)).await;
    assisted.assert_ok();
    app.travel(12.days());
    let next = home(&app, &owner).await.json();
    assert_eq!(next["orchard"][0]["ready_at"], start + 54 * HOUR / 4);
    assert_eq!(next["orchard"][0]["rain_watered"], true);
    assert_eq!(next["orchard"][0]["ripe"], true);
    let second = act(&app, &owner, "/game/harvest", tree_id).await;
    assert_eq!(amount(&second, "apple"), 10);
    assert_eq!(second["orchard"][0]["visitor_boosted"], false);
}

#[laravel::test(app = gambier_market)]
async fn accelerated_animals_retain_partial_intervals_and_kit_uses_real_minutes(
    app: Application,
) -> laravel::Result<()> {
    app.travel_to("2026-06-30T18:00:00Z".parse::<laravel::time::Timestamp>().unwrap());
    let owner = fast(&app, 4, 4, 4).await;
    let free = prepared(&app, &owner).await;
    fund(&app, &owner, &free).await;
    act(&app, &owner, CABIN, json!({})).await;
    app.travel(5.hours());
    act(&app, &owner, "/game/place", place("coop", &json!({"x":105,"z":79}))).await;
    app.travel(1.hour());
    let coop = home(&app, &owner).await.json();
    let now = coop["server_time"].as_i64().unwrap();
    assert_eq!(coop["world"]["weather"], "sunny");
    for (kind, name) in [("goat", "Taffy"), ("chicken", "Henrietta")] {
        assert_eq!(item(&coop["animal_catalog"], kind)["interval_seconds"], DAY / 4);
        let animals = act(&app, &owner, "/game/animals/adopt", json!({"kind":kind,"name":name})).await;
        let animal = item(&animals["animals"], kind);
        assert_eq!(animal["next_drop_at"], now + DAY / 4);
        assert_eq!(animal["available"], 0);
    }
    for x in 28..30 {
        for z in 11..13 {
            let seeds = plant(&app, &owner, "carrot", x, z).await;
            let id = &at(&seeds["crops"], &json!({"x":x,"z":z}))["id"];
            act(&app, &owner, "/game/water", json!({"id":id})).await;
        }
    }
    let dog = act(
        &app,
        &owner,
        "/game/animals/adopt",
        json!({"kind":"dog","name":"Coconut"}),
    )
    .await;
    assert!(item(&dog["animals"], "dog")["next_drop_at"].is_null());
    for log in coop["objects"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|o| o["kind"] == "fallen_timber")
        .take(2)
    {
        act(&app, &owner, "/game/gather", json!({"id":log["id"]})).await;
    }
    act(
        &app,
        &owner,
        "/game/gather",
        json!({"id":item(&coop["objects"],"berry_bush")["id"]}),
    )
    .await;
    act(&app, &owner, "/game/craft", json!({"kind":"jam","quantity":1})).await;
    let hired = act(&app, &owner, "/game/helper/hire", json!({})).await;
    assert_eq!(hired["helper"]["water_delay_seconds"], 300);
    let planted = plant(&app, &owner, "carrot", 111, 91).await;
    let crop = at(&planted["crops"], &json!({"x":111,"z":91}));
    assert_eq!(crop["water_due_at"], now + 300);
    app.travel(299.seconds());
    home(&app, &owner).await.assert_json_path("helper.watered", 0);
    app.travel(1.second());
    app.job(AdvanceHomesteads).await.assert_succeeded();
    let worked = home(&app, &owner).await.json();
    assert_eq!(worked["helper"]["watered"], 1);
    assert_eq!(at(&worked["crops"], crop)["ready_at"], now + 15 * HOUR);
    assert_eq!(at(&worked["crops"], crop)["rain_watered"], false);
    let chores = |collect: bool| json!({"water":true,"collect":collect});
    act(&app, &owner, "/game/helper/settings", chores(false)).await;
    app.travel((DAY / 4 - 301).seconds());
    let early = home(&app, &owner).await.json();
    assert_eq!(item(&early["animals"], "chicken")["available"], 0);
    app.travel(1.second());
    app.job(AdvanceHomesteads).await.assert_succeeded();
    let hen = Animal::find_or_fail(item(&early["animals"], "chicken")["id"].as_u64().unwrap()).await?;
    assert_eq!(hen.available, 1);
    assert_eq!(hen.next_drop_at.unwrap().as_second(), now + DAY / 2);
    app.travel(14.hours());
    let missed = home(&app, &owner).await.json();
    for kind in ["chicken", "goat"] {
        let animal = item(&missed["animals"], kind);
        assert_eq!(animal["available"], 3);
        assert_eq!(animal["next_drop_at"], now + DAY);
    }
    let eggs = act(
        &app,
        &owner,
        "/game/animals/eggs",
        json!({"id":item(&coop["objects"],"coop")["id"]}),
    )
    .await;
    assert_eq!(amount(&eggs, "egg"), 3);
    let resume = act(&app, &owner, "/game/helper/settings", chores(true)).await;
    assert_eq!(amount(&resume, "milk"), 3);
    app.travel(4.hours());
    for _ in 0..2 {
        app.job(AdvanceHomesteads).await.assert_succeeded();
    }
    let collected = home(&app, &owner).await.json();
    assert_eq!(amount(&collected, "egg"), 4);
    assert_eq!(amount(&collected, "milk"), 4);
    assert_eq!(collected["helper"]["eggs"], 1);
    assert_eq!(collected["helper"]["milk"], 4);
    assert_eq!(collected["helper"]["watered"], 1);
    assert_eq!(item(&collected["animals"], "dog")["available"], 0);
    Ok(())
}
