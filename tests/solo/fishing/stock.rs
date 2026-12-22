use std::collections::BTreeSet;

use super::*;
use laravel::time::Timestamp;

fn stock(state: &Value) -> &[Value] {
    state["world"]["shoals"].as_array().unwrap()
}

fn swimmer<'a>(state: &'a Value, id: &Value) -> &'a Value {
    stock(state).iter().find(|s| s["id"] == *id).unwrap()
}

fn aim(fish: &Value) -> Value {
    let mut body = json!({"x":fish["x"],"z":fish["z"],"swimmer_id":fish["id"]});
    if let Some(shore) = fish.get("shore") {
        body["shore"] = shore.clone();
    }
    body
}

fn tile(v: &Value) -> (i64, i64) {
    (v["x"].as_i64().unwrap(), v["z"].as_i64().unwrap())
}

fn verify_map(state: &Value, winter: bool) {
    let world = &state["world"];
    let deck: BTreeSet<_> = world["bridge"].as_array().unwrap().iter().map(tile).collect();
    let water: BTreeSet<_> = ["water", "side_water"]
        .into_iter()
        .flat_map(|key| world[key].as_array().unwrap().iter().map(tile))
        .collect();
    let mut sites = BTreeSet::new();
    for &(x, z) in &water {
        if !deck.contains(&(x, z)) && !((53..=54).contains(&x) && (21..=22).contains(&z)) {
            sites.insert((x, z, "creek"));
        }
    }
    for x in 0..112 {
        sites.insert((x, 95, "south"));
        if world["layout"] != "valley" || !(29..=37).contains(&x) {
            sites.insert((x, 0, "north"));
        }
    }
    for (x, coast) in [(0, "west"), (111, "east")] {
        for z in 0..95 {
            if !water.contains(&(x, z)) {
                sites.insert((x, z, coast));
            }
        }
    }
    let mut anchors = BTreeSet::new();
    let mut ids = BTreeSet::new();
    let mut kinds = BTreeSet::new();
    let mut koi = Vec::new();
    let mut snow_koi = 0;
    let mut butterflies = BTreeSet::new();
    for fish in stock(state) {
        let id = fish["id"].as_u64().unwrap();
        assert!(id > 0 && id <= u64::from(u32::MAX) && ids.insert(id));
        let (x, z) = tile(fish);
        let coast = fish["shore"]
            .as_str()
            .unwrap_or(if z == 95 { "south" } else { "creek" });
        assert!(sites.contains(&(x, z, coast)), "illegal anchor {fish}");
        assert!(anchors.insert((x, z, coast)));
        assert_eq!(
            fish.as_object().unwrap().len(),
            5 + usize::from(fish.get("shore").is_some())
        );
        let kind = fish["kind"].as_str().unwrap();
        let (creek, range) = match kind {
            "brook_trout" => (true, 16..=48),
            "bluegill" => (true, 10..=31),
            "perch" => (true, 14..=42),
            "golden_koi" => {
                koi.push((x, z));
                (true, 32..=88)
            }
            "sea_bass" => (false, 29..=82),
            "red_snapper" => (false, 25..=78),
            "butterflyfish" => {
                assert!(butterflies.insert(coast));
                (false, 8..=22)
            }
            "arctic_char" => (true, 20..=58),
            "snow_koi" => {
                snow_koi += 1;
                (true, 30..=84)
            }
            "cod" => (false, 34..=96),
            _ => panic!("unknown fish"),
        };
        assert!(range.contains(&fish["length_cm"].as_i64().unwrap()));
        assert_eq!(creek, coast == "creek");
        kinds.insert(kind);
    }
    assert_eq!(kinds.len(), if winter { 10 } else { 7 });
    assert_eq!(kinds.contains("cod") && kinds.contains("arctic_char"), winter);
    assert_eq!(snow_koi, usize::from(winter));
    assert_eq!(butterflies.len(), 4);
    assert_eq!(koi.len(), 3);
    assert!(koi.iter().any(|&(x, _)| x < 4));
    assert!(koi.iter().any(|&(x, _)| x >= 108));
    let (px, pz) = if world["layout"] == "valley" {
        (25, 74)
    } else {
        (38, 42)
    };
    assert!(koi.iter().any(|&(x, z)| (x - px).pow(2) + (z - pz).pow(2) < 10));
    assert!((130..=225).contains(&anchors.len()), "anchor count {}", anchors.len());
    for (x, z, coast) in sites {
        let choices = anchors
            .iter()
            .filter(|&&(fx, fz, side)| coast == side && (x - fx).pow(2) + (z - fz).pow(2) <= 25)
            .count();
        assert!(
            choices >= 2,
            "{} {coast} at {x},{z} has only {choices} choices",
            world["layout"]
        );
    }
}

#[laravel::test]
async fn both_layouts_cover_every_fishable_tile_including_tributaries_and_all_four_shores(app: Application) {
    for (date, layout) in [
        ("2026-07-01T00:00:00Z", "classic"),
        ("2026-07-01T00:00:00Z", "valley"),
        ("2027-01-10T00:00:00Z", "classic"),
        ("2027-01-10T00:00:00Z", "valley"),
    ] {
        app.travel_to(date.parse::<Timestamp>().unwrap());
        let player = app
            .post("/game/session")
            .header("X-Hearthstead-Layout", layout)
            .json(json!({}))
            .await;
        player.assert_ok().assert_json_path("world.layout", layout);
        let state = player.json();
        verify_map(&state, date.starts_with("2027"));
        app.travel(5.minutes());
        let reloaded = app.get("/game/home").with_cookies_from(&player).await;
        reloaded
            .assert_ok()
            .assert_json_path("world.shoals", &state["world"]["shoals"]);
    }
}

#[laravel::test]
async fn targeted_fish_match_their_profiles_and_return_at_the_exact_real_time(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    for (kind, delay) in [
        ("perch", 720),
        ("sea_bass", 720),
        ("golden_koi", 1440),
        ("butterflyfish", 1440),
    ] {
        let (owner, before) = start(&app).await?;
        let selected = find(&before["world"]["shoals"], "kind", kind);
        let id = &selected["id"];
        let input = aim(selected);
        let waiting = play(&app, &owner, CAST, input.clone()).await;
        let line = &waiting["fishing"]["cast"];
        assert_eq!(line["swimmer_id"], *id);
        assert_eq!(line["outcome"], "waiting");
        for hidden in ["bites", "species", "kind", "length_cm", "roll", "homestead_id"] {
            assert!(line.get(hidden).is_none());
        }
        let mut busy = selected.clone();
        busy["busy"] = json!(true);
        assert_eq!(swimmer(&waiting, id), &busy);
        let body = json!({"id":line["id"]});
        post(&app, &owner, REEL, body.clone()).await.assert_unprocessable();
        app.travel_to(bite_time(line));
        let resumed = home(&app, &owner).await;
        assert_eq!(resumed["fishing"]["cast"], ready(line));
        assert_eq!(swimmer(&resumed, id), &busy);
        let landed = play(&app, &owner, REEL, body.clone()).await;
        let caught_at = landed["server_time"].as_i64().unwrap();
        assert_eq!(
            landed["fishing"]["latest_catch"],
            json!({"kind":kind,"length_cm":selected["length_cm"],"caught_at":caught_at})
        );
        assert_eq!(amount(&landed, kind), 1);
        let mut resting = selected.clone();
        resting["returns_at"] = json!(caught_at + delay);
        assert_eq!(swimmer(&landed, id), &resting);
        assert_eq!(stock(&landed).iter().filter(|s| !s["returns_at"].is_null()).count(), 1);
        post(&app, &owner, REEL, body).await.assert_not_found();
        app.travel((delay - 1).seconds());
        let away = home(&app, &owner).await;
        assert_eq!(swimmer(&away, id), &resting);
        post(&app, &owner, CAST, input.clone())
            .await
            .assert_unprocessable()
            .assert_invalid(&["swimmer_id"]);
        app.travel(1.second());
        let again = play(&app, &owner, CAST, input).await;
        assert_eq!(swimmer(&again, id), &busy);
        let returned = play(&app, &owner, CANCEL, json!({"id":again["fishing"]["cast"]["id"]})).await;
        assert_eq!(stock(&returned), stock(&before));
        assert_eq!(returned["fishing"], current_fishing(&landed["fishing"]));
    }
    Ok(())
}

#[laravel::test]
async fn winter_visitors_can_be_landed_sold_and_gone_by_spring(app: Application) -> laravel::Result<()> {
    app.travel_to("2027-01-10T00:00:00Z".parse::<Timestamp>().unwrap());
    for (kind, delay) in [("arctic_char", 720), ("cod", 720), ("snow_koi", 1440)] {
        let (owner, before) = start(&app).await?;
        let selected = find(&before["world"]["shoals"], "kind", kind);
        let waiting = play(&app, &owner, CAST, aim(selected)).await;
        let line = &waiting["fishing"]["cast"];
        set_bites(line, true).await?;
        app.travel_to(bite_time(line));
        let landed = play(&app, &owner, REEL, json!({"id":line["id"]})).await;
        assert_eq!(landed["fishing"]["latest_catch"]["length_cm"], selected["length_cm"]);
        assert_eq!(goal(&landed, "angler"), 0);
        assert_eq!(
            swimmer(&landed, &selected["id"])["returns_at"],
            landed["server_time"].as_i64().unwrap() + delay
        );
        let sale = json!({"rotation_id":landed["merchant"]["id"],"kind":kind,"quantity":1});
        let sold = play(&app, &owner, "/game/merchant/sell", sale).await;
        assert_eq!(amount(&sold, kind), 0);
        assert_eq!(find(&sold["fishing"]["journal"], "kind", kind)["caught"], 1);
    }
    let (owner, _) = start(&app).await?;
    app.travel_to("2027-03-01T00:00:00Z".parse::<Timestamp>().unwrap());
    let spring = home(&app, &owner).await;
    assert!(
        ["arctic_char", "cod", "snow_koi"]
            .iter()
            .all(|kind| stock(&spring).iter().all(|s| s["kind"] != *kind))
    );
    Ok(())
}

#[laravel::test]
async fn the_same_anchor_on_two_islands_has_independent_stock(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (first, a) = start(&app).await?;
    let (second, b) = start(&app).await?;
    let anchor = find(&a["world"]["shoals"], "kind", "butterflyfish");
    let id = &anchor["id"];
    let one = play(&app, &first, CAST, aim(anchor)).await;
    assert_eq!(stock(&home(&app, &second).await), stock(&b));
    let two = play(&app, &second, CAST, aim(anchor)).await;
    assert_eq!(two["fishing"]["cast"]["swimmer_id"], *id);
    app.travel_to(bite_time(&one["fishing"]["cast"]).max(bite_time(&two["fishing"]["cast"])));
    let caught = play(&app, &first, REEL, json!({"id":one["fishing"]["cast"]["id"]})).await;
    assert!(swimmer(&caught, id)["returns_at"].is_number());
    let pending = home(&app, &second).await;
    assert_eq!(swimmer(&pending, id), swimmer(&two, id));
    let other = play(&app, &second, REEL, json!({"id":two["fishing"]["cast"]["id"]})).await;
    assert_eq!(
        other["fishing"]["latest_catch"]["length_cm"],
        swimmer(&b, id)["length_cm"]
    );
    Ok(())
}

#[laravel::test]
async fn explicitly_empty_water_never_hooks_even_on_the_first_quiet_cast(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, original) = start(&app).await?;
    let events = laravel::broadcast::fake();
    let state = play(&app, &owner, CAST, json!({"x":0,"z":16,"swimmer_id":0})).await;
    let line = &state["fishing"]["cast"];
    assert_eq!(line["outcome"], "waiting");
    assert_eq!(line["swimmer_id"], 0);
    assert_eq!(stock(&state), stock(&original));
    let stored = FishingCast::query().first_or_fail().await?;
    assert_eq!(stored.swimmer_id, Some(0));
    assert!(stored.species.is_none() && stored.length_cm.is_none() && !stored.bites);
    app.travel_to(stored.bite_at);
    let body = json!({"id":line["id"]});
    let missed = play(&app, &owner, REEL, body.clone()).await;
    assert_eq!(missed["fishing_miss"], true);
    skill::unchanged(&original, &missed);
    assert_eq!(stock(&missed), stock(&original));
    post(&app, &owner, REEL, body).await.assert_not_found();
    events.assert_nothing_broadcasted();
    let fish = find(&original["world"]["shoals"], "kind", "golden_koi");
    let first = play(&app, &owner, CAST, aim(fish)).await;
    app.travel_to(bite_time(&first["fishing"]["cast"]));
    let caught = play(&app, &owner, REEL, json!({"id":first["fishing"]["cast"]["id"]})).await;
    assert_eq!(caught["fishing"]["latest_catch"]["kind"], "golden_koi");
    assert_eq!(caught["fishing"]["skill"]["catches"], 1);
    Ok(())
}

#[laravel::test]
async fn untargeted_casts_can_only_draw_from_the_local_stock_even_across_reloads(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, before) = start(&app).await?;
    let area = json!({"x":54,"z":95});
    let mut nearby: BTreeSet<_> = stock(&before)
        .iter()
        .filter(|s| {
            let (x, z) = tile(s);
            z == 95 && (x - 54).abs() <= 5
        })
        .map(|s| s["id"].as_u64().unwrap())
        .collect();
    let count = nearby.len();
    assert!(count >= 2);
    for _ in 0..count {
        let cast = play(&app, &owner, CAST, area.clone()).await;
        let line = &cast["fishing"]["cast"];
        assert!(nearby.remove(&line["swimmer_id"].as_u64().unwrap()));
        let fish = swimmer(&before, &line["swimmer_id"]);
        set_bites(line, true).await?;
        app.travel_to(bite_time(line));
        let caught = play(&app, &owner, REEL, json!({"id":line["id"]})).await;
        assert_eq!(caught["fishing"]["latest_catch"]["kind"], fish["kind"]);
        assert_eq!(caught["fishing"]["latest_catch"]["length_cm"], fish["length_cm"]);
    }
    let empty = home(&app, &owner).await;
    let blank = play(&app, &owner, CAST, area.clone()).await;
    let line = &blank["fishing"]["cast"];
    assert_eq!(line["swimmer_id"], 0);
    app.travel_to(bite_time(line));
    assert_eq!(home(&app, &owner).await["fishing"]["cast"]["outcome"], "miss");
    let miss = play(&app, &owner, REEL, json!({"id":line["id"]})).await;
    skill::unchanged(&empty, &miss);
    assert_eq!(stock(&miss), stock(&empty));
    assert_eq!(miss["fishing"]["skill"]["catches"], count);
    app.travel(900.days());
    let refilled = play(&app, &owner, CAST, area).await;
    let target = &refilled["fishing"]["cast"]["swimmer_id"];
    assert!(target.as_u64().unwrap() > 0);
    set_bites(&refilled["fishing"]["cast"], true).await?;
    app.travel_to(bite_time(&refilled["fishing"]["cast"]));
    let next = play(&app, &owner, REEL, json!({"id":refilled["fishing"]["cast"]["id"]})).await;
    assert_eq!(next["fishing"]["skill"]["catches"], count + 1);
    assert_eq!(Homestead::owned_by(&owner).await?.fish_returns.len(), 1);
    Ok(())
}

#[laravel::test]
async fn a_target_must_be_a_real_nearby_swimmer_on_the_same_coast_and_in_the_same_water(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, initial) = start(&app).await?;
    let sea = stock(&initial).iter().find(|f| tile(f) == (0, 95)).unwrap();
    let west = stock(&initial)
        .iter()
        .find(|f| f["shore"] == "west" && tile(f).1 <= 5)
        .unwrap();
    let koi = stock(&initial)
        .iter()
        .find(|f| f["kind"] == "golden_koi" && tile(f).0 == 0)
        .unwrap();
    let near_mouth = stock(&initial)
        .iter()
        .find(|f| f["shore"] == "west" && (tile(f).1 - 16).abs() <= 5)
        .unwrap();
    for id in [
        json!(null),
        json!(true),
        json!(-1),
        json!("0"),
        json!(1.25),
        json!(0.0),
        json!([1]),
        json!(4_294_967_295_u64),
        json!(4_294_967_296_u64),
        json!(sea["id"].to_string()),
    ] {
        let mut invalid = aim(sea);
        invalid["swimmer_id"] = id;
        post(&app, &owner, CAST, invalid)
            .await
            .assert_unprocessable()
            .assert_invalid(&["swimmer_id"]);
    }
    for body in [
        json!({"x":6,"z":95,"swimmer_id":sea["id"]}),
        json!({"x":0,"z":0,"shore":"north","swimmer_id":west["id"]}),
        json!({"x":0,"z":15,"shore":"west","swimmer_id":koi["id"]}),
        json!({"x":0,"z":16,"swimmer_id":near_mouth["id"]}),
        json!({"x":0,"z":94,"shore":"west","swimmer_id":sea["id"]}),
    ] {
        post(&app, &owner, CAST, body)
            .await
            .assert_unprocessable()
            .assert_invalid(&["swimmer_id"]);
    }
    for key in [
        "returns_at",
        "busy",
        "bites",
        "species",
        "length_cm",
        "kind",
        "homestead_id",
        "bite_at",
    ] {
        let mut invalid = aim(sea);
        invalid[key] = json!(1);
        post(&app, &owner, CAST, invalid).await.assert_unprocessable();
    }
    for body in [
        json!({"x":11,"z":17,"swimmer_id":0}),
        json!({"x":54,"z":21,"swimmer_id":0}),
        json!({"x":0,"z":94,"swimmer_id":sea["id"]}),
    ] {
        post(&app, &owner, CAST, body)
            .await
            .assert_unprocessable()
            .assert_invalid(&["position"]);
    }
    assert_eq!(home(&app, &owner).await, initial);
    app.assert_database_count("fishing_casts", 0).await;
    let edge = play(&app, &owner, CAST, json!({"x":5,"z":95,"swimmer_id":sea["id"]})).await;
    assert_eq!(edge["fishing"]["cast"]["swimmer_id"], sea["id"]);
    Ok(())
}

#[laravel::test]
async fn missed_lines_release_their_fish_even_before_the_owner_reels_or_cancels(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, initial) = start(&app).await?;
    let target = find(&initial["world"]["shoals"], "kind", "butterflyfish");
    let mut cast = aim(target);
    cast["approach"] = json!("spooked");
    let events = laravel::broadcast::fake();
    for path in [REEL, CANCEL] {
        let state = play(&app, &owner, CAST, cast.clone()).await;
        let line = &state["fishing"]["cast"];
        set_bites(line, false).await?;
        assert_eq!(swimmer(&state, &target["id"])["busy"], true);
        app.travel(1.day());
        let pending = home(&app, &owner).await;
        assert_eq!(pending["fishing"]["cast"]["outcome"], "miss");
        assert_eq!(stock(&initial), stock(&pending));
        let released = play(&app, &owner, path, json!({"id":line["id"]})).await;
        assert_eq!(stock(&released), stock(&initial));
        assert_eq!(released.get("fishing_miss").is_some(), path == REEL);
        assert_eq!(released["fishing"], current_fishing(&initial["fishing"]));
        assert_eq!(released["inventory"], initial["inventory"]);
    }
    let notices = events.broadcast_named("world.changed");
    assert_eq!(notices.len(), 4);
    assert!(notices.iter().all(|e| e.payload == json!({})));
    assert!(Homestead::owned_by(&owner).await?.fish_returns.is_empty());
    Ok(())
}
