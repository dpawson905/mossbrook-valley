use std::collections::BTreeSet;

use super::*;
use app::models::{Animal, Crop, Homestead, InventoryItem, PlacedObject};
use laravel::model::update;
use laravel::time::Timestamp;

const DIG: &str = "/game/treasure";

fn request(state: &Value, spot: &Value) -> Value {
    json!({"day":state["treasure"]["day"],"x":spot["x"],"z":spot["z"]})
}

fn tile(row: &Value) -> (i64, i64) {
    (row["x"].as_i64().unwrap(), row["z"].as_i64().unwrap())
}

#[laravel::test]
async fn digs_require_a_real_listed_site_and_the_current_actor_and_day(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (player, first) = start(&app).await?;
    let (other, theirs) = start(&app).await?;
    let valid = request(&first, &first["treasure"]["spots"][0]);
    app.post(DIG)
        .acting_as(&player)
        .header("X-Hearthstead-Player", other.id.to_string())
        .json(valid.clone())
        .await
        .assert_status(409)
        .assert_header("x-hearthstead-session", "changed");
    for field in ["day", "x", "z"] {
        let mut missing = valid.clone();
        missing.as_object_mut().unwrap().remove(field);
        post(&app, &player, DIG, missing)
            .await
            .assert_unprocessable()
            .assert_invalid(&[field]);
        for value in [json!(-1), json!(valid[field].to_string()), json!(0.5), json!(true)] {
            let mut input = valid.clone();
            input[field] = value;
            post(&app, &player, DIG, input)
                .await
                .assert_unprocessable()
                .assert_invalid(&[field]);
        }
    }
    for (key, value) in [
        ("x", json!(112)),
        ("z", json!(96)),
        ("day", json!(valid["day"].as_i64().unwrap() + 1)),
        ("kind", json!("tide_chest")),
        ("coins", json!(100)),
        ("cost", json!(0)),
        ("room", theirs["social"]["room"].clone()),
        ("homestead_id", json!(other.id)),
    ] {
        let mut input = valid.clone();
        input[key] = value;
        post(&app, &player, DIG, input).await.assert_unprocessable();
    }
    for (x, z) in [(0, 0), (89, 14), (88, 13), (12, 17), (0, 95), (111, 94)] {
        post(&app, &player, DIG, json!({"day":valid["day"],"x":x,"z":z}))
            .await
            .assert_unprocessable()
            .assert_invalid(&["position"]);
    }
    assert_eq!(home(&app, &player).await, first);
    assert_eq!(home(&app, &other).await, theirs);
    Ok(())
}

#[laravel::test]
async fn duplicate_digs_are_throttled_per_player_without_spending_or_paying_twice(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (player, initial) = start(&app).await?;
    let (other, theirs) = start(&app).await?;
    let input = request(&initial, &initial["treasure"]["spots"][0]);
    let paid = play(&app, &player, DIG, input.clone()).await;
    for _ in 1..30 {
        post(&app, &player, DIG, input.clone()).await.assert_unprocessable();
    }
    let next = request(&initial, &initial["treasure"]["spots"][1]);
    post(&app, &player, DIG, next.clone()).await.assert_too_many_requests();
    let saved = home(&app, &player).await;
    assert_eq!(saved["treasure"], paid["treasure"]);
    assert_eq!(saved["world"]["coins"], paid["world"]["coins"]);
    play(&app, &other, DIG, request(&theirs, &theirs["treasure"]["spots"][0])).await;
    app.travel(2.seconds());
    assert_eq!(play(&app, &player, DIG, next).await["treasure"]["total"], 2);
    Ok(())
}

#[laravel::test]
async fn overlapping_footprints_crops_and_animals_hide_sites_and_reject_stale_clicks(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (player, first) = start(&app).await?;
    let layout = &first["treasure"]["spots"];
    let bench_site = find(layout, "landmark", "grove");
    let crop_site = find(layout, "landmark", "ridge");
    let hen_site = find(layout, "landmark", "meadow");
    // Simulate older scenery covering a site, including the far tile of a bench.
    let mut bench = PlacedObject::find_or_fail(at(&first["objects"], 16, 13)["id"].as_u64().unwrap()).await?;
    let (x, z) = tile(bench_site);
    update!(bench {
        x: (x - 1) as i16,
        z: z as i16
    })
    .await?;
    let mut crop = Crop::query().first_or_fail().await?;
    let (x, z) = tile(crop_site);
    update!(crop {
        x: x as i16,
        z: z as i16
    })
    .await?;
    let mut hen = Animal::query().first_or_fail().await?;
    let (x, z) = tile(hen_site);
    update!(hen {
        x: x as i16,
        z: z as i16
    })
    .await?;
    let blocked = home(&app, &player).await;
    let remaining = blocked["treasure"]["spots"].as_array().unwrap();
    assert_eq!(remaining.len(), 11);
    for site in [bench_site, crop_site, hen_site] {
        assert!(!remaining.contains(site));
        post(&app, &player, DIG, request(&first, site))
            .await
            .assert_unprocessable()
            .assert_invalid(&["position"]);
    }
    assert_eq!(home(&app, &player).await, blocked);
    Ok(())
}

#[laravel::test]
async fn new_beach_digs_yield_to_builds_and_cannot_be_reset_by_moving_them(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (player, first) = start(&app).await?;
    let mut state = first.clone();
    for site in &first["treasure"]["spots"].as_array().unwrap()[11..] {
        let (x, z) = tile(site);
        let input = request(&first, site);
        let mut forged = input.clone();
        forged["shore"] = json!("north");
        post(&app, &player, DIG, forged).await.assert_unprocessable();
        for collected in [false, true] {
            let build = json!({"kind":"lantern","x":x,"z":z,"rotation":0});
            let placed = post(&app, &player, "/game/place", build).await.assert_ok().json();
            let visible = placed["treasure"]["spots"].as_array().unwrap();
            assert_eq!(visible.len(), 13);
            assert!(visible.iter().all(|spot| tile(spot) != (x, z)));
            post(&app, &player, DIG, input.clone())
                .await
                .assert_unprocessable()
                .assert_invalid(&["position"]);
            let object = at(&placed["objects"], x as i32, z as i32);
            let cleared = post(&app, &player, "/game/remove", json!({"id":object["id"]}))
                .await
                .assert_ok()
                .json();
            assert_eq!(cleared["treasure"], state["treasure"]);
            if collected {
                post(&app, &player, DIG, input.clone())
                    .await
                    .assert_unprocessable()
                    .assert_invalid(&["position"]);
            } else {
                state = play(&app, &player, DIG, input.clone()).await;
            }
        }
    }
    assert_eq!(state["treasure"]["total"], 3);
    assert_eq!(home(&app, &player).await["world"]["coins"], state["world"]["coins"]);
    Ok(())
}

#[laravel::test]
async fn rewards_that_would_overflow_leave_the_whole_find_available(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (player, first) = start(&app).await?;
    let mut farm = Homestead::owned_by(&player).await?;
    let trail = request(&first, find(&first["treasure"]["spots"], "area", "trail"));
    update!(farm { coins: i32::MAX }).await?;
    post(&app, &player, DIG, trail.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["coins"]);
    let saved = home(&app, &player).await;
    assert_eq!(saved["world"]["coins"], i32::MAX);
    assert_eq!(saved["inventory"], first["inventory"]);
    assert_eq!(saved["treasure"], first["treasure"]);
    update!(farm { coins: 0 }).await?;
    update!(InventoryItem::query().filter(InventoryItem::homestead_id.eq(farm.id)) {quantity:i32::MAX}).await?;
    post(&app, &player, DIG, trail.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["inventory"]);
    let saved = home(&app, &player).await;
    assert_eq!(saved["world"]["coins"], 0);
    assert_eq!(saved["treasure"], first["treasure"]);
    update!(InventoryItem::query().filter(InventoryItem::homestead_id.eq(farm.id)) {quantity:0}).await?;
    assert_eq!(play(&app, &player, DIG, trail).await["treasure"]["total"], 1);
    Ok(())
}

#[laravel::test]
async fn digs_pay_once_in_any_order_and_only_the_sites_refresh_at_utc_midnight(
    app: Application,
) -> laravel::Result<()> {
    app.travel_to("2027-01-31T23:59:46Z".parse::<Timestamp>().unwrap());
    let (player, first) = start(&app).await?;
    let initial = &first["treasure"];
    let spots = initial["spots"].as_array().unwrap();
    assert_eq!(spots.len(), 14);
    let mut previous = first.clone();
    for (index, spot) in spots.iter().rev().enumerate() {
        let input = request(&first, spot);
        let saved = play(&app, &player, DIG, input.clone()).await;
        let map = &saved["treasure"];
        let receipt = &map["latest_find"];
        let now = saved["server_time"].as_i64().unwrap();
        assert_eq!(receipt["found_at"], now);
        assert_eq!(tile(receipt), tile(spot));
        assert_eq!(map["day"], initial["day"]);
        assert_eq!(map["total"], index + 1);
        let kind = receipt["kind"].as_str().unwrap();
        let entry = find(&map["collection"], "kind", kind);
        let prior = find(&previous["treasure"]["collection"], "kind", kind);
        assert!(
            saved["message"]
                .as_str()
                .unwrap()
                .contains(entry["name"].as_str().unwrap())
        );
        assert_eq!(entry["count"], prior["count"].as_i64().unwrap() + 1);
        assert_eq!(entry["first_found_at"], prior["first_found_at"].as_i64().unwrap_or(now));
        assert_eq!(entry["last_found_at"], now);
        let coins = receipt["coins"].as_i64().unwrap();
        assert_eq!(
            saved["world"]["coins"],
            previous["world"]["coins"].as_i64().unwrap() + coins
        );
        assert_eq!(saved["world"]["goals"], first["world"]["goals"]);
        if spot["area"] == "trail" {
            assert_eq!(kind, "trail_cache");
            assert!((3..=6).contains(&coins));
            let item = receipt["item"]["kind"].as_str().unwrap();
            let quantity = receipt["item"]["quantity"].as_i64().unwrap();
            assert!(quantity > 0);
            assert_eq!(amount(&saved, item), amount(&previous, item) + quantity);
            let offer = find(&saved["merchant"]["offers"], "kind", item);
            assert!(matches!(offer["category"].as_str(), Some("seed" | "material")));
        } else {
            let base = match kind {
                "shell" => 4,
                "sea_glass" => 6,
                "pearl" => 14,
                "doubloon" => 22,
                "tide_chest" => 48,
                _ => panic!("unexpected beach find"),
            };
            assert!((base..=base + 3).contains(&coins));
            assert!(receipt["item"].is_null());
            assert_eq!(saved["inventory"], previous["inventory"]);
        }
        let sites = map["spots"].as_array().unwrap();
        assert_eq!(sites.iter().filter(|s| s["collected"] == true).count(), index + 1);
        assert!(sites.iter().any(|s| tile(s) == tile(spot) && s["collected"] == true));
        post(&app, &player, DIG, input)
            .await
            .assert_unprocessable()
            .assert_invalid(&["position"]);
        let reloaded = home(&app, &player).await;
        for key in ["world", "inventory", "treasure"] {
            assert_eq!(reloaded[key], saved[key]);
        }
        previous = saved;
        app.travel(1.second());
    }
    let reset = home(&app, &player).await;
    assert_eq!(reset["server_time"], initial["changes_at"]);
    let fresh = &reset["treasure"];
    for key in ["collection", "total", "latest_find"] {
        assert_eq!(fresh[key], previous["treasure"][key]);
    }
    assert_eq!(fresh["spots"].as_array().unwrap().len(), 14);
    assert!(
        fresh["spots"]
            .as_array()
            .unwrap()
            .iter()
            .all(|s| s["collected"] == false)
    );
    let spot = find(&fresh["spots"], "area", "trail");
    for stale in [request(&first, &spots[0]), request(&first, spot)] {
        post(&app, &player, DIG, stale)
            .await
            .assert_unprocessable()
            .assert_invalid(&["day"]);
    }
    let next = play(&app, &player, DIG, request(&reset, spot)).await;
    assert_eq!(next["treasure"]["total"], 15);
    let cache = find(&next["treasure"]["collection"], "kind", "trail_cache");
    assert_eq!(cache["count"], 6);
    assert_eq!(cache["first_found_at"], first["server_time"].as_i64().unwrap() + 3);
    assert_eq!(cache["last_found_at"], reset["server_time"]);
    app.travel(180.days());
    let resumed = post(&app, &player, "/game/session", json!({})).await.assert_ok().json();
    for key in ["total", "latest_find", "collection"] {
        assert_eq!(resumed["treasure"][key], next["treasure"][key]);
    }
    assert_eq!(resumed["inventory"], next["inventory"]);
    Ok(())
}

#[laravel::test]
async fn daily_routes_are_stable_clear_and_distinct_across_the_entire_shore_and_five_trails(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (player, first) = start(&app).await?;
    let (other, theirs) = start(&app).await?;
    assert_ne!(first["treasure"]["spots"], theirs["treasure"]["spots"]);
    let world = &first["world"];
    let reserved: BTreeSet<_> = world["reserved"].as_array().unwrap().iter().map(tile).collect();
    let water: BTreeSet<_> = ["water", "side_water"]
        .iter()
        .flat_map(|key| world[key].as_array().unwrap())
        .map(tile)
        .collect();
    let mut yesterday = BTreeSet::new();
    let mut routes = BTreeSet::new();
    for _ in 0..21 {
        let state = home(&app, &player).await;
        let map = &state["treasure"];
        let now = state["server_time"].as_i64().unwrap();
        assert_eq!(map["day"], now / DAY);
        assert_eq!(map["changes_at"], now + DAY);
        assert_eq!(map["total"], 0);
        assert!(map["latest_find"].is_null());
        let mut beach = vec![];
        let mut landmarks = BTreeSet::new();
        let mut today = BTreeSet::new();
        let spots = map["spots"].as_array().unwrap();
        assert_eq!(spots.len(), 14);
        assert!(matches!(tile(&spots[11]), (26..=68, 0)));
        assert!(matches!(tile(&spots[12]), (111, 8..=46)));
        assert!(matches!(tile(&spots[13]), (0, 28..=84)));
        for (index, spot) in spots.iter().enumerate() {
            let (x, z) = tile(spot);
            assert!(today.insert((x, z)) && !yesterday.contains(&(x, z)));
            assert!(!water.contains(&(x, z)));
            assert_eq!(reserved.contains(&(x, z)), index < 11);
            assert_eq!(spot["collected"], false);
            assert_eq!(spot.as_object().unwrap().len(), 5);
            for marker in world["landmarks"].as_array().unwrap() {
                let (a, b) = tile(marker);
                assert!(!matches!((x - a, z - b), (0, 0) | (-1, -1)));
            }
            match index {
                0..=5 => {
                    assert_eq!(spot["area"], "beach");
                    assert!(spot["landmark"].is_null());
                    assert!((0..112).contains(&x) && (92..=94).contains(&z));
                    assert!(x.abs_diff(61) > 1 || z > 92);
                    beach.push(x);
                }
                6..=10 => {
                    assert_eq!(spot["area"], "trail");
                    let id = spot["landmark"].as_str().unwrap();
                    let (a, b) = tile(find(&world["landmarks"], "id", id));
                    assert_eq!(x.abs_diff(a).max(z.abs_diff(b)), 1);
                    assert!(landmarks.insert(id));
                }
                _ => {
                    assert_eq!(spot["area"], "beach");
                    assert!(spot["landmark"].is_null());
                }
            }
        }
        assert_eq!(
            landmarks,
            BTreeSet::from(["grove", "ridge", "bend", "meadow", "orchard"])
        );
        assert_eq!(beach.len(), 6);
        assert!(beach[0] < 18 && beach[5] >= 93);
        assert!(beach.array_windows().all(|[left, right]| right - left >= 5));
        assert!(routes.insert(today.clone()));
        yesterday = today;
        app.travel(12.hours());
        post(&app, &player, "/game/session", json!({}))
            .await
            .assert_ok()
            .assert_json_path("treasure", map);
        app.travel(12.hours());
    }
    assert_eq!(home(&app, &other).await["treasure"]["total"], 0);
    Ok(())
}
