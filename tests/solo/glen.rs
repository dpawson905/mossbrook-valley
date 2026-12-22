use laravel::time::Timestamp;
use std::collections::BTreeSet;

use super::*;

const FIND: &str = "/game/glen/find";
const SOLVE: &str = "/game/glen/solve";
const ARBOR: &str = "wind_chime_arbor";

fn assert_land(state: &Value, site: &Value) {
    let tile = json!({"x":site["x"],"z":site["z"]});
    for axis in ["x", "z"] {
        assert!((0..24).contains(&tile[axis].as_i64().unwrap()));
    }
    assert!(!state["world"]["water"].as_array().unwrap().contains(&tile));
}

fn assert_bundle_clearing(state: &Value, bundle: &Value) -> (i64, i64) {
    assert_land(state, bundle);
    let x = bundle["x"].as_i64().unwrap();
    let z = bundle["z"].as_i64().unwrap();
    assert!((3..23).contains(&x) && (1..23).contains(&z));
    let distance = |tile: &Value| {
        (
            x.abs_diff(tile["x"].as_i64().unwrap()),
            z.abs_diff(tile["z"].as_i64().unwrap()),
        )
    };
    let world = &state["world"];
    let glen = &state["glen"];
    let keepsakes = glen["sites"].as_array().unwrap();
    for landmark in keepsakes
        .iter()
        .chain([&glen["stones"], &world["owner_spawn"], &world["visitor_spawn"]])
    {
        let (dx, dz) = distance(landmark);
        assert!(dx.max(dz) >= 2, "bundle at ({x}, {z}) crowds a landmark");
    }
    for water in world["water"].as_array().unwrap() {
        let (dx, dz) = distance(water);
        assert!(dx + dz >= 2, "bundle at ({x}, {z}) touches the creek");
    }
    (x, z)
}

#[laravel::test]
async fn discoveries_persist_and_the_stones_require_every_clue_in_order(app: Application) -> laravel::Result<()> {
    app.freeze_second();
    let (owner, first) = start(&app).await?;
    let (other, _) = start(&app).await?;
    let stone = &first["glen"]["stones"];
    assert_land(&first, stone);
    assert_eq!(stone["ready"], false);
    assert_eq!(stone["reward"], ARBOR);
    assert_eq!(find(&first["build_catalog"], "id", ARBOR)["unlock_source"], "glen");
    let blueprint = json!({"kind":ARBOR,"x":16,"z":0,"rotation":1});
    post(&app, &owner, "/game/place", blueprint.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["kind"]);
    let solution = json!({"symbols":["ripple","leaf","sun","moon"]});
    post(&app, &owner, SOLVE, solution.clone()).await.assert_unprocessable();
    let mut journal = vec![];
    let mut coordinates = BTreeSet::new();
    for (site, kind) in [
        ("wildflowers", "monarch_butterfly"),
        ("pine_bough", "jay_feather"),
        ("hollow_log", "forest_mushroom"),
        ("quartz_ledge", "violet_geode"),
    ] {
        let marker = find(&first["glen"]["sites"], "site", site);
        assert_land(&first, marker);
        assert!(coordinates.insert((marker["x"].as_i64().unwrap(), marker["z"].as_i64().unwrap())));
        assert!(marker["find"].is_null() && marker["found_at"].is_null());
        let request = json!({"site":site});
        let state = play(&app, &owner, FIND, request.clone()).await;
        let found = find(&state["glen"]["sites"], "site", site);
        assert_eq!(found["found_at"], state["server_time"]);
        assert_eq!(found["find"]["kind"], kind);
        assert_eq!(goal(&state, "keepsake"), 1);
        let reward = &found["find"]["reward"];
        let item = reward["kind"].as_str().unwrap();
        assert_eq!(
            amount(&state, item),
            amount(&first, item) + reward["quantity"].as_i64().unwrap()
        );
        journal.push(found["find"].clone());
        post(&app, &owner, FIND, request)
            .await
            .assert_unprocessable()
            .assert_invalid(&["site"]);
        assert_eq!(home(&app, &owner).await["inventory"], state["inventory"]);
    }

    journal.sort_by_key(|clue| clue["order"].as_u64().unwrap());
    let symbols = journal.iter().map(|clue| clue["symbol"].clone()).collect::<Vec<_>>();
    assert_eq!(json!({"symbols":symbols}), solution);
    let progress = home(&app, &owner).await;
    assert_eq!(progress["glen"]["stones"]["ready"], true);
    post(&app, &owner, SOLVE, json!({"symbols":stone["symbols"]}))
        .await
        .assert_unprocessable()
        .assert_invalid(&["symbols"]);
    post(
        &app,
        &owner,
        SOLVE,
        json!({"symbols":["ripple","leaf","sun","moon","sun"]}),
    )
    .await
    .assert_unprocessable();
    assert_eq!(home(&app, &owner).await, progress);
    let success = play(&app, &owner, SOLVE, solution.clone()).await;
    assert_eq!(success["world"]["unlocks"], json!([ARBOR]));
    assert_eq!(success["glen"]["stones"]["solved_at"], success["server_time"]);
    assert_eq!(success["glen"]["stones"]["ready"], false);
    post(&app, &owner, SOLVE, solution.clone()).await.assert_unprocessable();
    post(&app, &other, SOLVE, solution).await.assert_unprocessable();
    let built = post(&app, &owner, "/game/place", blueprint.clone()).await;
    built.assert_ok();
    let snapshot = built.json();
    let arbor = at(&snapshot["objects"], 16, 0);
    assert_eq!(arbor["width"], 1);
    assert_eq!(arbor["depth"], 2);
    assert_eq!(arbor["refund"], json!({"wood":12,"stone":4,"fiber":6,"coins":20}));
    post(&app, &other, "/game/place", blueprint)
        .await
        .assert_unprocessable();
    app.travel(80.days());
    let saved = home(&app, &owner).await;
    assert_eq!(saved["glen"]["sites"], success["glen"]["sites"]);
    assert_eq!(saved["glen"]["stones"], success["glen"]["stones"]);
    assert_eq!(saved["world"]["unlocks"], json!([ARBOR]));
    assert_eq!(home(&app, &other).await["glen"]["sites"], first["glen"]["sites"]);
    assert_eq!(saved["crops"].as_array().unwrap().len(), 22);
    Ok(())
}

#[laravel::test]
async fn the_bundle_rotates_on_dry_ground_and_stale_requests_cannot_spend_todays_pickup(
    app: Application,
) -> laravel::Result<()> {
    // Start one second before midnight on the first day of a twelve-day circuit.
    app.travel_to("2027-04-08T23:59:59Z".parse::<Timestamp>().unwrap());
    let (owner, first) = start(&app).await?;
    let (_, other) = start(&app).await?;
    assert_eq!(first["glen"]["bundle"], other["glen"]["bundle"]);
    let mut locations = BTreeSet::new();
    let mut previous = None;
    for _ in 0..12 {
        let current = home(&app, &owner).await;
        let bundle = &current["glen"]["bundle"];
        let day = current["server_time"].as_i64().unwrap().div_euclid(DAY);
        assert_eq!(bundle["day"], day);
        assert_eq!(bundle["changes_at"], (day + 1) * DAY);
        assert!(locations.insert(assert_bundle_clearing(&current, bundle)));
        assert_eq!(bundle["items"][1]["kind"], "strawberry_seed");
        assert!(bundle["collected_at"].is_null());
        if let Some(old) = previous {
            post(&app, &owner, FIND, old)
                .await
                .assert_unprocessable()
                .assert_invalid(&["day"]);
        }
        let request = json!({"site":"bundle","day":bundle["day"]});
        let claimed = play(&app, &owner, FIND, request.clone()).await;
        let mut collected = bundle.clone();
        collected["collected_at"] = current["server_time"].clone();
        assert_eq!(claimed["glen"]["bundle"], collected);
        for item in bundle["items"].as_array().unwrap() {
            let kind = item["kind"].as_str().unwrap();
            assert_eq!(
                amount(&claimed, kind),
                amount(&current, kind) + item["quantity"].as_i64().unwrap()
            );
        }
        app.travel_to(Timestamp::from_second((day + 1) * DAY - 1).unwrap());
        post(&app, &owner, FIND, request.clone())
            .await
            .assert_unprocessable()
            .assert_invalid(&["site"]);
        let reloaded = home(&app, &owner).await;
        assert_eq!(reloaded["inventory"], claimed["inventory"]);
        assert_eq!(reloaded["glen"]["bundle"], collected);
        assert_eq!(claimed["glen"]["sites"], first["glen"]["sites"]);
        assert_eq!(claimed["glen"]["stones"], first["glen"]["stones"]);
        assert_eq!(goal(&claimed, "keepsake"), 0);
        previous = Some(request);
        app.travel(1.second());
    }
    assert!(locations.is_superset(&BTreeSet::from([(8, 12), (16, 8), (19, 21), (3, 13)])));
    app.travel(90.days());
    assert_eq!(
        home(&app, &owner).await["glen"]["bundle"]["items"][1]["kind"],
        "sunflower_seed"
    );
    Ok(())
}
