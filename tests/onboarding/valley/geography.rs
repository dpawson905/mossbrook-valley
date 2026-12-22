use super::*;
use app::models::FishingCast;
use laravel::model::update;
use std::collections::{BTreeSet, VecDeque};

const DECKS: [Tile; 5] = [(12, 43), (45, 53), (90, 39), (31, 63), (62, 34)];

fn check_channel(world: &Value) -> BTreeSet<Tile> {
    let bends: [Tile; 20] = [
        (0, 35),
        (5, 39),
        (11, 43),
        (15, 43),
        (21, 47),
        (27, 49),
        (33, 49),
        (39, 53),
        (44, 53),
        (48, 53),
        (54, 50),
        (60, 50),
        (68, 46),
        (74, 47),
        (83, 41),
        (89, 39),
        (94, 39),
        (100, 42),
        (106, 48),
        (111, 50),
    ];
    let stream = tiles(&world["water"]).collect::<Vec<_>>();
    assert_eq!(stream.len(), 224);
    for [(a, start), (b, end)] in bends.array_windows().copied() {
        for x in a..=b {
            let fraction = (x - a) as f64 / (b - a) as f64;
            let z = (start as f64 + fraction * (end - start) as f64).round() as i64;
            let at = 2 * x as usize;
            assert_eq!(&stream[at..at + 2], [(x, z), (x, z + 1)]);
        }
    }
    let mut water = BTreeSet::from_iter(stream);
    for p in tiles(&world["side_water"]) {
        assert!(water.insert(p), "duplicated water at {p:?}");
    }
    assert_eq!(water.len(), 224 + 241);
    for (x, z) in &water {
        assert!((0..112).contains(x) && (0..95).contains(z));
        if level(world, (*x, *z)) > 0 {
            assert!((52..=55).contains(x) && (17..=21).contains(z));
        }
    }
    let mut unseen = water.clone();
    let mut river = VecDeque::from([(0, 35)]);
    while let Some(p @ (x, z)) = river.pop_front() {
        if unseen.remove(&p) {
            river.extend([(x + 1, z), (x - 1, z), (x, z + 1), (x, z - 1)]);
        }
    }
    assert!(unseen.is_empty(), "disconnected water at {:?}", unseen.first());
    for (x, z) in [
        (26, 50),
        (27, 50),
        (31, 62),
        (32, 65),
        (19, 74),
        (32, 74),
        (25, 79),
        (53, 17),
        (56, 25),
        (62, 33),
        (63, 36),
        (68, 46),
    ] {
        assert!(water.contains(&(x, z)));
    }
    water
}

#[laravel::test]
async fn valley_has_a_connected_river_five_wooden_decks_and_clear_landings(app: Application) {
    app::testing::sunny_start(&app);
    let start = trial(&app).await.json();
    let world = &start["world"];
    let water = check_channel(world);
    let reservations = BTreeSet::from_iter(tiles(&world["reserved"]));
    let objects = BTreeSet::from_iter(tiles(&start["objects"]));
    assert!(water.is_subset(&reservations));
    let check_path = |p| {
        assert!(
            reservations.contains(&p) && !water.contains(&p) && !objects.contains(&p),
            "blocked landing at {p:?}"
        );
    };
    let deck = tiles(&world["bridge"]).collect::<Vec<_>>();
    assert_eq!(deck.len(), 20);
    for (i, &(x, z)) in DECKS.iter().enumerate() {
        for &(u, v) in &DECKS[..i] {
            assert!(x.abs_diff(u) + z.abs_diff(v) >= 18);
        }
        assert_eq!(deck[i * 4..i * 4 + 4], [(x, z), (x + 1, z), (x, z + 1), (x + 1, z + 1)]);
        for p in area((x, z), 2, 2) {
            assert!(water.contains(&p) && !objects.contains(&p));
        }
        for step in 1..=4 {
            for offset in 0..2 {
                if i < 3 {
                    check_path((x + offset, z - step));
                    check_path((x + offset, z + 1 + step));
                } else {
                    check_path((x - step, z + offset));
                    check_path((x + 1 + step, z + offset));
                }
            }
        }
    }
    assert_eq!(tile(&world["visitor_spawn"]), (46, 54));
    assert_eq!(
        tiles(&world["merchant_sites"]).collect::<Vec<_>>(),
        [(49, 57), (50, 57)]
    );
    for p in area((44, 55), 8, 6)
        .chain(area((44, 49), 5, 4))
        .chain(area((55, 87), 5, 5))
    {
        if p != (56, 90) {
            check_path(p);
        }
    }
    clear_paths(&start);
}

#[laravel::test]
async fn valley_starts_with_an_empty_beach_and_harvestable_woods_on_the_ridges(app: Application) {
    app::testing::sunny_start(&app);
    let player = register_valley(&app, signup()).await;
    let start = player.json();
    assert_landing(&start);
    let world = &start["world"];
    assert_eq!(world["width"], 112);
    assert_eq!(world["depth"], 96);
    assert_eq!(world["ocean_z"], 95);
    assert_eq!(world["name"], "Willow Meadow");
    let landmarks = world["landmarks"].as_array().unwrap();
    let markers = [
        ("bridge", "Market Bridge", 46, 56),
        ("grove", "Fernwood", 14, 17),
        ("ridge", "High Cairn", 92, 15),
        ("meadow", "Clover Meadow", 29, 30),
        ("bend", "Kingfisher Bend", 76, 43),
        ("orchard", "Hilltop Orchard", 96, 61),
        ("strand", "Shell Beach", 61, 91),
        ("glen", "Fern Trail", 33, 0),
        ("pond", "Lilymere", 34, 74),
        ("falls", "Mossveil Falls", 57, 24),
    ];
    assert_eq!(landmarks.len(), markers.len() + 1);
    for ((id, name, x, z), m) in markers.into_iter().zip(&landmarks[1..]) {
        assert_eq!(*m, json!({"id":id,"name":name,"x":x,"z":z}));
    }
    let steps = [
        (39, 6, 65, 16, 1),
        (74, 22, 30, 5, 1),
        (81, 9, 20, 13, 2),
        (87, 11, 11, 8, 3),
        (5, 7, 19, 14, 1),
        (5, 54, 12, 18, 1),
        (53, 66, 26, 16, 1),
        (59, 70, 14, 9, 2),
        (91, 56, 14, 10, 1),
    ];
    let terraces = world["terraces"].as_array().unwrap();
    assert_eq!(terraces.len(), steps.len());
    for ((x, z, w, d, h), r) in steps.into_iter().zip(terraces) {
        assert_eq!(*r, json!({"x":x,"z":z,"width":w,"depth":d,"height":h}));
    }
    let reserved = BTreeSet::from_iter(tiles(&world["reserved"]));
    assert!(
        reserved
            .iter()
            .all(|&(x, z)| (0..112).contains(&x) && (0..96).contains(&z))
    );
    for x in 29..=37 {
        assert!(reserved.contains(&(x, 0)));
        assert!(!reserved.contains(&(x, 1)));
    }
    assert!(!reserved.contains(&(12, 78)));
    let mut occupied = BTreeSet::new();
    let mut treeline = Vec::new();
    let mut uphill = 0;
    let objects = start["objects"].as_array().unwrap();
    for object in objects {
        let p @ (x, z) = tile(object);
        assert_eq!((object["width"].as_i64(), object["depth"].as_i64()), (Some(1), Some(1)));
        assert!(occupied.insert(p), "overlap at {p:?}");
        assert!((0..112).contains(&x) && (0..95).contains(&z));
        let kind = object["kind"].as_str().unwrap();
        if kind == "chest" {
            assert_eq!(p, (56, 90));
            assert!(reserved.contains(&p));
            continue;
        }
        assert!(!reserved.contains(&p), "wild {kind} on a protected tile {p:?}");
        assert!(matches!(
            kind,
            "fir" | "broadleaf" | "berry_bush" | "fallen_timber" | "weed" | "shrub" | "stone"
        ));
        if matches!(kind, "fir" | "broadleaf") {
            assert!((5..=105).contains(&x) && (7..86).contains(&z));
            assert_eq!(object["gather"]["kind"], "wood");
            if level(world, p) > 0 {
                uphill += 1;
            }
            treeline.push(p);
        }
    }
    assert_eq!(treeline.len(), 127);
    assert!(uphill > 60);
    for (pos, &(x, z)) in treeline.iter().enumerate() {
        for &(a, b) in &treeline[..pos] {
            assert!((x - a).pow(2) + (z - b).pow(2) >= 8);
        }
    }
    let fir = item(&start["objects"], "fir");
    let bag = act(&app, &player, "/game/gather", json!({"id":fir["id"]})).await;
    assert_eq!(amount(&bag, "wood"), 16);
    assert!(
        home(&app, &player).await.json()["objects"]
            .as_array()
            .unwrap()
            .iter()
            .all(|o| o["id"] != fir["id"])
    );
}

#[laravel::test]
async fn casts_use_the_selected_river_mouth_pond_and_falls_and_avoid_every_deck(app: Application) {
    app::testing::sunny_start(&app);
    let owner = trial(&app).await;
    for (x, z) in DECKS
        .into_iter()
        .chain([(53, 21), (54, 22), (0, 16), (111, 55), (29, 21)])
    {
        on_island(&app, &owner, CAST, json!({"x":x,"z":z}))
            .await
            .assert_unprocessable()
            .assert_invalid(&["position"]);
    }
    for (x, z, shore) in [(0, 35, "west"), (111, 51, "east")] {
        on_island(&app, &owner, CAST, json!({"x":x,"z":z,"shore":shore}))
            .await
            .assert_unprocessable()
            .assert_invalid(&["position"]);
    }
    for (x, z) in [(0, 35), (111, 50), (25, 74), (54, 18), (27, 52), (65, 40)] {
        let cast = act(&app, &owner, CAST, json!({"x":x,"z":z})).await;
        let line = &cast["fishing"]["cast"];
        assert_eq!(tile(line), (x, z));
        let mut stored = FishingCast::query().first_or_fail().await.unwrap();
        assert_eq!(line["id"], stored.line_id.to_string());
        update!(stored { bites: true }).await.unwrap();
        app.travel_to(stored.bite_at);
        let catch = act(&app, &owner, "/game/fishing/reel", json!({"id":line["id"]})).await;
        let species = item(
            &catch["fishing"]["journal"],
            catch["fishing"]["latest_catch"]["kind"].as_str().unwrap(),
        );
        assert_eq!(species["habitat"], "creek");
    }
    for (x, z, shore) in [(0, 16, "west"), (0, 17, "west"), (111, 55, "east"), (111, 56, "east")] {
        let sea = act(&app, &owner, CAST, json!({"x":x,"z":z,"shore":shore})).await;
        let line = &sea["fishing"]["cast"];
        assert_eq!(line["shore"], shore);
        assert!(line.get("layout").is_none());
        act(&app, &owner, "/game/fishing/cancel", json!({"id":line["id"]})).await;
    }
}

#[laravel::test]
async fn fern_trail_closes_only_new_north_casts_and_keeps_the_previous_line(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let owner = trial(&app).await;
    let start = act(&app, &owner, "/game/glen/find", json!({"site":"hollow_log"})).await;
    let north = |x| json!({"x":x,"z":0,"shore":"north"});
    assert!(
        start["world"]["shoals"]
            .as_array()
            .unwrap()
            .iter()
            .all(|fish| { fish["shore"] != "north" || !(29..=37).contains(&tile(fish).0) })
    );
    for x in 29..=37 {
        let mut request = north(x);
        if x == 33 {
            request["aim_x"] = json!(3350);
            request["aim_z"] = json!(-400);
            request["swimmer_id"] = json!(0);
        }
        on_island(&app, &owner, CAST, request)
            .await
            .assert_unprocessable()
            .assert_invalid(&["position"]);
    }
    let east = act(&app, &owner, CAST, north(38)).await;
    act(
        &app,
        &owner,
        "/game/fishing/cancel",
        json!({"id":east["fishing"]["cast"]["id"]}),
    )
    .await;
    let west = act(&app, &owner, CAST, north(28)).await;
    let mut line = west["fishing"]["cast"].clone();
    // A saved northern swimmer's ID is its original tile index plus one.
    let mut saved = FishingCast::query().first_or_fail().await?;
    update!(saved {
        x: 33,
        swimmer_id: 34_u32
    })
    .await?;
    line["x"] = json!(33);
    line["swimmer_id"] = json!(34);
    assert_eq!(home(&app, &owner).await.json()["fishing"]["cast"], line);
    app.travel_to(saved.bite_at);
    let caught = act(&app, &owner, "/game/fishing/reel", json!({"id":line["id"]})).await;
    assert_eq!(caught["fishing"]["latest_catch"]["kind"], json!(saved.species));
    assert_eq!(caught["glen"], start["glen"]);
    Ok(())
}

#[laravel::test]
async fn valley_placement_and_gardening_use_real_water_and_protected_paths(app: Application) {
    app::testing::sunny_start(&app);
    let owner = trial(&app).await;
    let camp = act(&app, &owner, TENT, json!({"site":"willow"})).await;
    let free = build_bench(&app, &owner, &camp, &camp["opening"]["sites"][0]).await;
    let bench = item(&free["objects"], "workbench");
    for (x, z) in [
        (25, 74),
        (46, 54),
        (54, 18),
        (30, 63),
        (64, 34),
        (47, 52),
        (49, 57),
        (56, 88),
        (41, 32),
        (57, 24),
        (81, 10),
    ] {
        for (path, request) in [
            ("/game/till", json!({"x":x,"z":z})),
            ("/game/plant", json!({"x":x,"z":z,"kind":"carrot","till":true})),
            ("/game/relocate", json!({"id":bench["id"],"x":x,"z":z,"rotation":0})),
        ] {
            on_island(&app, &owner, path, request)
                .await
                .assert_unprocessable()
                .assert_invalid(&["position"]);
        }
    }
    let latest = home(&app, &owner).await.json();
    assert_eq!(latest["objects"], free["objects"]);
    assert_eq!(latest["inventory"], free["inventory"]);
    // An unused former tent location is ordinary land.
    assert!(!tiles(&latest["world"]["reserved"]).any(|t| t == (19, 59)));
    // This was part of the Classic pond branch. Here it is open meadow.
    let garden = act(
        &app,
        &owner,
        "/game/plant",
        json!({"x":29,"z":21,"kind":"carrot","till":true}),
    )
    .await;
    let crop = &garden["crops"][0];
    assert_eq!(tile(crop), (29, 21));
    on_island(
        &app,
        &owner,
        "/game/transplant",
        json!({"id":crop["id"],"from_x":29,"from_z":21,"x":25,"z":74}),
    )
    .await
    .assert_unprocessable()
    .assert_invalid(&["position"]);
    assert_eq!(home(&app, &owner).await.json()["crops"], garden["crops"]);
}

#[laravel::test]
async fn finds_are_reachable_before_pitching_and_stay_collected_across_the_move(app: Application) {
    app::testing::sunny_start(&app);
    let player = register_valley(&app, signup()).await;
    let start = player.json();
    let spots = &start["treasure"]["spots"];
    assert_eq!(spots.as_array().unwrap().len(), 14);
    let reserved = BTreeSet::from_iter(tiles(&start["world"]["reserved"]));
    let taken = BTreeSet::from_iter(tiles(&start["objects"]));
    for p in tiles(spots) {
        assert!(reserved.contains(&p) && !taken.contains(&p));
    }
    let spot = &spots[6];
    assert_eq!(spot["landmark"], "grove");
    let (x, z) = tile(spot);
    assert!(x.abs_diff(14).max(z.abs_diff(17)) == 1 && (x, z) != (13, 16));
    let dig = json!({"x":x,"z":z,"day":start["treasure"]["day"]});
    let found = act(&app, &player, "/game/treasure", dig.clone()).await;
    assert_eq!(found["treasure"]["spots"][6]["collected"], true);
    assert!(found["world"]["coins"].as_u64().unwrap() > 0);
    let tent = act(&app, &player, TENT, json!({"site":"grove"})).await;
    assert_eq!(tent["treasure"], found["treasure"]);
    on_island(&app, &player, "/game/treasure", dig.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["position"]);
    app.travel(1.day());
    let fresh = home(&app, &player).await.json();
    assert_eq!(fresh["treasure"]["spots"].as_array().unwrap().len(), 14);
    assert_eq!(fresh["treasure"]["total"], 1);
    assert_eq!(fresh["treasure"]["collection"], found["treasure"]["collection"]);
    assert!(!tiles(&fresh["treasure"]["spots"]).any(|p| p == (x, z)));
    on_island(&app, &player, "/game/treasure", dig)
        .await
        .assert_unprocessable()
        .assert_invalid(&["day"]);
}
