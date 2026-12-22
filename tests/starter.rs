mod support;

use std::collections::{BTreeMap, BTreeSet, VecDeque};

use laravel::testing::prelude::*;
use laravel::time::Timestamp;
use serde_json::Value;

type Tile = (i64, i64);

fn tile(item: &Value) -> Tile {
    (item["x"].as_i64().unwrap(), item["z"].as_i64().unwrap())
}

fn northwest(&(x, z): &Tile) -> bool {
    x < 24 && z < 24
}

fn tiles(items: &Value) -> BTreeSet<Tile> {
    let items = items.as_array().unwrap();
    let unique = items.iter().map(tile).collect::<BTreeSet<_>>();
    assert_eq!(unique.len(), items.len());
    unique
}

fn freshwater(world: &Value) -> BTreeSet<Tile> {
    let mut water = tiles(&world["water"]);
    let sides = tiles(&world["side_water"]);
    assert!(water.is_disjoint(&sides));
    water.extend(sides);
    water
}

#[laravel::test]
async fn every_footprint_fits_and_leaves_water_access_and_reserved_sites_clear(app: Application) {
    let start = app.post("/game/session").json(json!({})).await;
    start.assert_ok();
    let snapshot = start.json();
    let world = &snapshot["world"];
    let water = freshwater(world);
    let bridge = tiles(&world["bridge"]);
    let baseline = [
        16, 16, 16, 15, 15, 15, 16, 16, 17, 17, 17, 17, 17, 17, 18, 18, 19, 19, 19, 18, 18, 17, 16, 16,
    ];
    let expected = (0..)
        .zip(baseline)
        .flat_map(|(x, z)| [(x, z), (x, z + 1)])
        .collect::<BTreeSet<_>>();
    assert_eq!(
        water.iter().copied().filter(northwest).collect::<BTreeSet<_>>(),
        expected
    );
    assert_eq!(
        bridge.iter().copied().filter(northwest).collect::<BTreeSet<_>>(),
        BTreeSet::from([(11, 17), (12, 17), (11, 18), (12, 18)])
    );
    assert!(bridge.is_subset(&water));
    assert_eq!(tile(&world["owner_spawn"]), (12, 12));
    assert_eq!(tile(&world["visitor_spawn"]), (12, 17));
    assert_eq!(tiles(&world["merchant_sites"]), BTreeSet::from([(14, 16), (15, 16)]));

    let mut occupied = tiles(&world["reserved"]);
    assert!(water.is_subset(&occupied));
    // The original walkable path already covers these two protected landing tiles.
    assert!(occupied.remove(&(12, 15)) && occupied.remove(&(12, 16)));
    for tile in [(12, 12), (14, 16), (15, 16), (11, 16), (12, 19), (12, 10), (13, 15)] {
        assert!(occupied.contains(&tile));
    }
    let mut sites = BTreeMap::<&str, BTreeSet<Tile>>::new();
    for object in snapshot["objects"].as_array().unwrap() {
        let kind = object["kind"].as_str().unwrap();
        let (x, z) = tile(object);
        let width = object["width"].as_i64().unwrap();
        let depth = object["depth"].as_i64().unwrap();
        assert!(x >= 0 && z >= 0 && width > 0 && depth > 0 && x + width <= 112 && z + depth <= 92);
        if northwest(&(x, z)) {
            assert!(x + width <= 24 && z + depth <= 24);
        }
        assert!((0..=3).contains(&object["rotation"].as_i64().unwrap()));
        for field in ["under_construction", "construction_started_at", "construction_ready_at"] {
            assert!(object.get(field).is_none());
        }
        if kind == "cabin" {
            assert_eq!((x, z, width, depth), (6, 10, 4, 5));
            assert_eq!(object["rotation"], 0);
        }
        if kind == "coop" {
            assert_eq!((x, z, width, depth), (19, 6, 2, 2));
        }
        if kind == "bed" {
            assert_eq!((width, depth), (1, 1));
        }
        if kind == "bench" {
            assert_eq!((width, depth), (2, 1));
            assert_eq!(object["rotation"], 3);
        }
        for i in x..x + width {
            for j in z..z + depth {
                assert!(occupied.insert((i, j)), "{kind} overlaps at ({i}, {j})");
            }
        }
        sites.entry(kind).or_default().insert((x, z));
    }
    assert_eq!(sites["cabin"].len(), 1);
    assert_eq!(sites["mailbox"], BTreeSet::from([(10, 14)]));
    assert_eq!(sites["campfire"], BTreeSet::from([(16, 11)]));
    assert!(sites["apple_tree"].contains(&(7, 9)));
    assert_eq!(tiles(&snapshot["orchard"]), sites["apple_tree"]);
    assert_eq!(sites["apple_tree"].iter().copied().filter(northwest).count(), 5);
    assert_eq!(
        sites["fir"]
            .union(&sites["broadleaf"])
            .copied()
            .filter(northwest)
            .count(),
        10
    );
    assert_eq!(sites.values().flatten().copied().filter(northwest).count(), 100);
    for (kind, before, after) in [
        ("shrub", (8, 15), (2, 11)),
        ("fir", (2, 21), (4, 19)),
        ("fallen_timber", (18, 15), (20, 14)),
        ("fallen_timber", (17, 3), (19, 4)),
        ("fir", (15, 2), (15, 0)),
    ] {
        assert!(!occupied.contains(&before));
        assert!(sites[kind].contains(&after));
    }
    assert_eq!(
        sites["path"],
        BTreeSet::from([(10, 12), (11, 12), (11, 13), (12, 13), (12, 14), (12, 15), (12, 16)])
    );
    for kind in [
        "coop",
        "bench",
        "lantern",
        "fence",
        "apple_tree",
        "fir",
        "broadleaf",
        "shrub",
        "berry_bush",
        "fallen_timber",
        "stone",
        "weed",
    ] {
        assert!(!sites[kind].is_empty());
    }
    assert_eq!(tiles(&snapshot["animals"]), BTreeSet::from([(13, 11), (15, 12)]));
    for animal in snapshot["animals"].as_array().unwrap() {
        assert_eq!(animal["kind"], "chicken");
        assert_eq!(animal["color"], "white");
        let (x, z) = tile(animal);
        assert!((0..24).contains(&x) && (0..24).contains(&z));
        assert!(occupied.insert((x, z)));
    }
    assert!(occupied.iter().copied().filter(northwest).count() < 24 * 24 / 2);
}

#[laravel::test]
async fn creek_crossings_and_the_south_shore_leave_four_dry_approaches_per_bank(app: Application) {
    let start = app.post("/game/session").json(json!({})).await;
    start.assert_ok();
    let world = &start.json()["world"];
    let water = tiles(&world["water"]);
    let reserved = tiles(&world["reserved"]);
    assert_eq!(world["island"], true);
    assert_eq!(world["ocean_z"], 95);
    assert_eq!(water.len(), 224);
    assert!(
        world["water"]
            .as_array()
            .unwrap()
            .iter()
            .map(tile)
            .eq(water.iter().copied())
    );
    let mut banks = vec![];
    for x in 0..112 {
        let column: Vec<_> = water.range((x, 0)..=(x, 94)).map(|&(_, z)| z).collect();
        assert_eq!(column, [column[0], column[0] + 1]);
        banks.push(column[0]);
        for z in 92..=95 {
            assert!(reserved.contains(&(x, z)) && !water.contains(&(x, z)));
        }
    }
    assert_eq!(
        banks,
        [
            16, 16, 16, 15, 15, 15, 16, 16, 17, 17, 17, 17, 17, 17, 18, 18, 19, 19, 19, 18, 18, 17, 16, 16, 16, 16, 16,
            17, 18, 19, 20, 21, 22, 23, 24, 24, 24, 24, 24, 25, 26, 26, 27, 28, 29, 29, 30, 30, 29, 29, 29, 29, 28, 28,
            29, 29, 30, 30, 31, 32, 33, 34, 35, 36, 37, 38, 38, 38, 38, 38, 38, 38, 39, 40, 41, 42, 43, 43, 44, 45, 46,
            47, 48, 48, 47, 47, 46, 46, 45, 45, 44, 44, 44, 44, 44, 44, 44, 44, 44, 44, 45, 46, 47, 48, 49, 50, 51, 52,
            53, 53, 54, 55
        ]
    );
    for (x, z) in [
        (23, 16),
        (26, 16),
        (34, 24),
        (38, 24),
        (46, 30),
        (53, 28),
        (58, 31),
        (65, 38),
        (71, 38),
        (82, 48),
        (90, 44),
        (96, 44),
        (99, 44),
        (105, 50),
        (111, 55),
    ] {
        assert_eq!(banks[x], z);
    }
    assert!(water.contains(&(52, 29)));
    assert!(banks.array_windows().all(|[a, b]| a.abs_diff(*b) <= 1));
    assert!(
        banks[22..]
            .array_windows()
            .all(|[a, b, c]| (b - a).abs_diff(c - b) <= 1)
    );
    let water = freshwater(world);
    let mut expected = Vec::new();
    for (x, z) in [
        (11, 17),
        (35, 24),
        (67, 38),
        (97, 44),
        (25, 16),
        (46, 30),
        (84, 47),
        (33, 30),
        (50, 26),
    ] {
        expected.extend([(x, z), (x + 1, z), (x, z + 1), (x + 1, z + 1)]);
        for offset in [-2, -1, 2, 3] {
            let landings = if matches!((x, z), (33, 30) | (50, 26)) {
                [(x + offset, z), (x + offset, z + 1)]
            } else {
                [(x, z + offset), (x + 1, z + offset)]
            };
            for landing in landings {
                assert!(
                    !water.contains(&landing) && reserved.contains(&landing),
                    "landing {landing:?}"
                );
            }
        }
    }
    let deck = tiles(&world["bridge"]);
    assert_eq!(deck.len(), 36);
    assert!(deck.is_subset(&water));
    assert_eq!(
        world["bridge"].as_array().unwrap().iter().map(tile).collect::<Vec<_>>(),
        expected
    );
}

#[laravel::test]
async fn both_branches_match_their_banks_and_join_the_original_creek(app: Application) {
    let state = app.post("/game/session").json(json!({})).await.assert_ok().json();
    let world = &state["world"];
    let rows = |top: i64, spans: &[(i64, i64)]| {
        (top..)
            .zip(spans)
            .flat_map(|(z, &(first, last))| (first..=last).map(move |x| (x, z)))
            .collect::<BTreeSet<_>>()
    };
    let pond = rows(
        21,
        &[
            (29, 29),
            (29, 30),
            (29, 31),
            (29, 30),
            (29, 30),
            (29, 31),
            (30, 32),
            (31, 33),
            (32, 34),
            (33, 34),
            (33, 34),
            (33, 34),
            (33, 35),
            (34, 35),
            (34, 35),
            (33, 35),
            (33, 35),
            (34, 36),
            (34, 38),
            (35, 41),
            (35, 42),
            (35, 42),
            (35, 42),
            (36, 42),
            (36, 41),
            (38, 40),
        ],
    );
    let falls = rows(
        17,
        &[
            (53, 54),
            (52, 55),
            (52, 55),
            (53, 55),
            (53, 54),
            (53, 54),
            (52, 55),
            (51, 55),
            (50, 54),
            (50, 51),
            (50, 51),
            (49, 51),
        ],
    );
    assert_eq!((pond.len(), falls.len()), (96, 38));
    let branch = tiles(&world["side_water"]);
    assert_eq!(branch, &pond | &falls);
    assert!(branch.is_subset(&tiles(&world["reserved"])));
    assert!(branch.iter().all(|point| !northwest(point)));
    let water = freshwater(world);
    assert_eq!(water.len(), 358);
    let mut unvisited = water;
    let mut queue = VecDeque::from([(0, 16)]);
    assert!(unvisited.remove(&(0, 16)));
    while let Some((x, z)) = queue.pop_front() {
        for near in [(x - 1, z), (x + 1, z), (x, z - 1), (x, z + 1)] {
            if unvisited.remove(&near) {
                queue.push_back(near);
            }
        }
    }
    assert!(unvisited.is_empty());
}

#[laravel::test]
async fn the_countryside_is_sparse_with_clear_banks_and_room_for_canopies(app: Application) {
    let start = app.post("/game/session").json(json!({})).await;
    start.assert_ok();
    let snapshot = start.json();
    let world = &snapshot["world"];
    let mut clear = tiles(&world["reserved"]);
    let water = tiles(&world["water"]);
    let markers = tiles(&world["landmarks"]);
    let distance = |(x, z): Tile, (a, b): Tile| x.abs_diff(a).max(z.abs_diff(b));
    let mut trees = Vec::new();
    let mut palms = Vec::new();
    let mut additions = 0;
    for object in snapshot["objects"].as_array().unwrap() {
        let (x, z) = tile(object);
        if northwest(&(x, z)) {
            continue;
        }
        additions += 1;
        assert!(clear.insert((x, z)));
        assert!(x >= 27 || z >= 27);
        assert!(z <= 90);
        assert!(water.iter().chain(&markers).all(|&p| distance((x, z), p) >= 4));
        assert_eq!((object["width"].as_i64(), object["depth"].as_i64()), (Some(1), Some(1)));
        let kind = object["kind"].as_str().unwrap();
        if matches!(kind, "fir" | "broadleaf" | "apple_tree") {
            trees.push((x, z));
        }
        if kind != "apple_tree" {
            assert!(object["gather"]["quantity"].as_i64().unwrap() > 0);
        }
        if z >= 86 {
            assert_eq!(kind, "broadleaf");
            assert!((1..=110).contains(&x));
            palms.push(x);
        }
    }
    assert_eq!((additions, trees.len(), palms.len()), (200, 88, 12));
    palms.sort_unstable();
    assert!(palms.array_windows().all(|[a, b]| b - a >= 6));
    for &tree in &trees {
        let nearest = trees
            .iter()
            .filter(|&&p| p != tree)
            .map(|&p| distance(tree, p))
            .min()
            .unwrap();
        assert!((5..=10).contains(&nearest), "tree at {tree:?}, nearest {nearest}");
    }
    for apple in snapshot["orchard"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|a| !northwest(&tile(a)))
    {
        assert_eq!(apple["ripe"], true);
        assert!(distance(tile(apple), (94, 68)) <= 10);
    }
    for spot in [(111, 91), (111, 0), (28, 28)]
        .into_iter()
        .chain((105..=108).flat_map(|x| (79..=82).map(move |z| (x, z))))
    {
        assert!(!clear.contains(&spot));
    }
}

#[laravel::test]
async fn every_arrival_and_walkable_tile_is_connected_across_climbable_terraces(app: Application) {
    let _mail = laravel::mail::fake();
    let start = app.post("/game/session").json(json!({})).await;
    start.assert_ok();
    assert_reachable(&start.json(), 422, 10_036);
    let owner = app::models::User::factory().create().await.unwrap();
    app::testing::legacy_garden(&owner).await.unwrap();
    let registered = app.get("/game/home").acting_as(&owner).await;
    registered.assert_ok();
    assert_reachable(&registered.json(), 476, 10_084);
}

fn assert_reachable(snapshot: &Value, yard_count: usize, island_count: usize) {
    let world = &snapshot["world"];
    let reserved = tiles(&world["reserved"]);
    let water = tiles(&world["water"]);
    let mut blocked = freshwater(world);
    assert_eq!(blocked.len(), 358);
    for bridge in tiles(&world["bridge"]) {
        assert!(blocked.remove(&bridge));
    }
    blocked.extend(tiles(&world["merchant_sites"]));
    for object in snapshot["objects"].as_array().unwrap() {
        // Paths and weeds allow walking, while the market stall blocks both merchant sites.
        if object["kind"] == "path" || object["kind"] == "weed" {
            continue;
        }
        let (x, z) = tile(object);
        for x in x..x + object["width"].as_i64().unwrap() {
            for z in z..z + object["depth"].as_i64().unwrap() {
                blocked.insert((x, z));
            }
        }
    }

    let mut levels = BTreeMap::new();
    let terraces = [
        (73, 3, 32, 24, 1),
        (82, 9, 15, 11, 2),
        (6, 54, 24, 11, 1),
        (7, 25, 20, 14, 1),
        (45, 12, 22, 10, 1),
        (44, 50, 19, 26, 1),
        (48, 53, 13, 19, 2),
        (75, 71, 23, 12, 1),
    ];
    assert_eq!(
        world["terraces"],
        json!(
            terraces
                .map(|(x, z, width, depth, height)| json!({ "x":x,"z":z,"width":width,"depth":depth,"height":height }))
        )
    );
    for (x, z, width, depth, height) in terraces {
        for a in x - 1..=x + width {
            for b in z - 1..=z + depth {
                assert!(!northwest(&(a, b)) && !water.contains(&(a, b)));
                let edge = (a - x).min(x + width - 1 - a).min(b - z).min(z + depth - 1 - b);
                if edge >= 0 {
                    levels.insert((a, b), height);
                }
                if edge <= 0 {
                    assert!(reserved.contains(&(a, b)));
                    assert_eq!(blocked.contains(&(a, b)), matches!((a, b), (53..=54, 21..=22)));
                }
            }
        }
    }
    let level = |p| levels.get(&p).copied().unwrap_or(0_i64);
    assert_eq!(level((89, 14)), 2);
    assert_eq!(level((52, 58)), 2);
    assert_eq!(level((45, 57)), 1);
    assert!(!reserved.contains(&(23, 23)));
    let markers = [
        ("home", "Willow Bend", 12, 12),
        ("bridge", "Market Bridge", 12, 16),
        ("grove", "Guava Grove", 42, 12),
        ("ridge", "Sunbird Heights", 89, 14),
        ("meadow", "Hibiscus Meadow", 26, 43),
        ("bend", "Kingfisher Bend", 65, 41),
        ("orchard", "Sunset Orchard", 94, 68),
        ("strand", "Shell Beach", 61, 91),
        ("glen", "Fern Gate", 14, 73),
        ("pond", "Lotus Pond", 38, 47),
        ("falls", "Orchid Falls", 56, 24),
    ];
    assert_eq!(
        world["landmarks"],
        json!(markers.map(|(id, name, x, z)| json!({"id":id,"name":name,"x":x,"z":z})))
    );
    for (id, _, x, z) in markers {
        let radius = if northwest(&(x, z)) || matches!(id, "pond" | "falls") {
            0
        } else {
            1
        };
        for a in x - radius..=x + radius {
            for b in z - radius..=z + radius {
                assert!(reserved.contains(&(a, b)) && !blocked.contains(&(a, b)));
            }
        }
    }

    // The original farm also has to work without taking a detour through the new land.
    let spawn = tile(&world["owner_spawn"]);
    for (width, depth, count) in [(24, 24, yard_count), (112, 95, island_count)] {
        let mut unseen: BTreeSet<_> = (0..width)
            .flat_map(|x| (0..depth).map(move |z| (x, z)))
            .filter(|p| !blocked.contains(p))
            .collect();
        assert_eq!(unseen.len(), count);
        assert!(unseen.remove(&spawn));
        let mut queue = VecDeque::from([spawn]);
        while let Some((x, z)) = queue.pop_front() {
            for next in [(x - 1, z), (x + 1, z), (x, z - 1), (x, z + 1)] {
                if level((x, z)).abs_diff(level(next)) <= 1 && unseen.remove(&next) {
                    queue.push_back(next);
                }
            }
        }
        assert!(
            unseen.is_empty(),
            "first unreachable tile in {width}×{depth} is {:?}",
            unseen.first()
        );
    }
}

#[laravel::test]
async fn beds_hold_six_crop_varieties_and_leave_two_spaces_to_plant(app: Application) {
    app::testing::sunny_start(&app);
    let start = app.post("/game/session").json(json!({})).await;
    start.assert_ok();
    let snapshot = start.json();
    let beds = snapshot["objects"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|item| item["kind"] == "bed")
        .map(tile)
        .collect::<BTreeSet<_>>();
    let mut expected = BTreeSet::new();
    for x in [10, 11, 13, 14, 16, 17] {
        for z in [5, 6, 8, 9] {
            expected.insert((x, z));
        }
    }
    assert_eq!(beds, expected);
    let planted = tiles(&snapshot["crops"]);
    assert!(planted.is_subset(&beds));
    assert_eq!(
        beds.difference(&planted).copied().collect::<Vec<_>>(),
        [(16, 8), (16, 9)]
    );

    let now = laravel::now().timestamp().as_second();
    let mut mature = 0;
    let mut thirsty = 0;
    for crop in snapshot["crops"].as_array().unwrap() {
        let kind = match tile(crop) {
            (10..=11, 5..=6) => "turnip",
            (13..=14, 5..=6) => "strawberry",
            (16..=17, 5..=6) => "sunflower",
            (10..=11, 8..=9) => "lavender",
            (13..=14, 8..=9) => "pumpkin",
            (17, 8..=9) => "carrot",
            _ => panic!("crop outside a planted group"),
        };
        assert_eq!(crop["kind"], kind);
        let planted = crop["planted_at"].as_i64().unwrap();
        let ready = crop["ready_at"].as_i64().unwrap();
        assert!(planted < now && planted < ready);
        assert_eq!(
            ready > now,
            matches!(kind, "sunflower" | "lavender") || tile(crop) == (17, 9)
        );
        assert_eq!(crop["ripe"], ready <= now);
        let plan = snapshot["crop_catalog"]
            .as_array()
            .unwrap()
            .iter()
            .find(|plan| plan["kind"] == kind)
            .unwrap();
        let bonus = if crop["watered"] == true {
            plan["water_bonus_seconds"].as_i64().unwrap()
        } else {
            0
        };
        assert_eq!(ready - planted, plan["duration_seconds"].as_i64().unwrap() - bonus);
        let watered = crop["watered"].as_bool().unwrap();
        if ready <= now {
            assert!(watered);
            mature += 1;
        } else if !watered {
            thirsty += 1;
        }
    }
    assert_eq!(mature, 13);
    assert!(thirsty >= 4);
}

#[laravel::test]
async fn the_kit_does_not_complete_action_goals(app: Application) {
    let start = app.post("/game/session").json(json!({})).await;
    start.assert_ok().assert_json_count_at("inventory", 15);
    let snapshot = start.json();
    let kit = snapshot["inventory"]
        .as_array()
        .unwrap()
        .iter()
        .map(|item| (item["kind"].as_str().unwrap(), item["quantity"].as_u64().unwrap()))
        .collect::<BTreeMap<_, _>>();
    for kind in [
        "wood",
        "stone",
        "fiber",
        "berry",
        "radish_seed",
        "carrot_seed",
        "turnip_seed",
        "strawberry_seed",
        "pumpkin_seed",
        "lavender_seed",
        "sunflower_seed",
    ] {
        assert!(kit[kind] >= 12);
    }
    assert_eq!(kit["apple_sapling"], 3);
    let goals = snapshot["world"]["goals"].as_array().unwrap();
    assert_eq!(goals.len(), 12);
    for goal in goals {
        assert_eq!(goal["progress"], 0);
        assert!(goal["target"].as_u64().unwrap() > 0);
        assert!(!goal["label"].as_str().unwrap().is_empty());
        assert!(!kit.contains_key(goal["key"].as_str().unwrap()));
    }
    app.assert_database_count("guestbook_entries", 0).await;
    app.assert_database_count("merchant_rotations", 1).await;
}

#[laravel::test]
async fn all_worlds_share_the_clock_and_weather_without_replanting(app: Application) {
    let hour = "2026-07-01T00:00:00Z".parse::<Timestamp>().unwrap().as_second();
    app.travel_to(Timestamp::from_second(hour).unwrap());
    let first = support::legacy(&app).await;
    let second = support::legacy(&app).await;
    first.assert_ok().assert_json_path("world.weather", "sunny");
    second.assert_ok().assert_json_path("world.weather", "sunny");
    let first_rain = hour + 2400;
    let after_rain = |player: &Value, group: &str| {
        let mut rows = player[group].clone();
        for row in rows.as_array_mut().unwrap() {
            if row["ripe"] == true {
                continue;
            }
            let bonus = player["crop_catalog"]
                .as_array()
                .unwrap()
                .iter()
                .find(|plant| plant["kind"] == row["kind"])
                .unwrap()["water_bonus_seconds"]
                .as_i64()
                .unwrap();
            let due = (row["ready_at"].as_i64().unwrap() - bonus).max(first_rain);
            row["ready_at"] = json!(due);
            row["ripe"] = json!(due <= first_rain);
            row["watered"] = json!(true);
            row["rain_watered"] = json!(true);
        }
        rows
    };
    for (offset, weather) in [
        (1199, "sunny"),
        (1200, "cloudy"),
        (2399, "cloudy"),
        (2400, "rain"),
        (3600, "cloudy"),
        (4800, "sunny"),
        (6000, "sunny"),
        (7200, "cloudy"),
    ] {
        app.travel_to(Timestamp::from_second(hour + offset).unwrap());
        for player in [&first, &second] {
            let home = app.get("/game/home").with_cookies_from(player).await;
            home.assert_ok()
                .assert_json_path("server_time", hour + offset)
                .assert_json_path("world.weather", weather)
                .assert_json_path("world.weather_changes_at", hour + (offset / 1200 + 1) * 1200)
                .assert_json_path("inventory", &player.json()["inventory"]);
            let initial = player.json();
            for group in ["crops", "orchard"] {
                if hour + offset < first_rain {
                    home.assert_json_path(group, &initial[group]);
                } else {
                    home.assert_json_path(group, after_rain(&initial, group));
                }
            }
        }
    }
    app.post("/game/session")
        .with_cookies_from(&first)
        .json(json!({}))
        .await
        .assert_ok()
        .assert_json_path("crops", after_rain(&first.json(), "crops"));
}

#[laravel::test]
async fn snow_replaces_clouds_only_in_winter(app: Application) -> laravel::Result<()> {
    let player = app::models::User::factory().create().await?;
    for (date, season, weather) in [
        ("2027-01-01T01:00:00Z", "winter", "snow"),
        ("2027-02-01T03:00:00Z", "winter", "snow"),
        ("2027-03-01T02:40:00Z", "spring", "cloudy"),
        ("2027-11-01T02:20:00Z", "autumn", "cloudy"),
        ("2027-12-01T01:00:00Z", "winter", "snow"),
    ] {
        let time = date.parse::<Timestamp>().unwrap();
        app.travel_to(time);
        app.post("/game/session")
            .acting_as(&player)
            .json(json!({}))
            .await
            .assert_ok()
            .assert_json_path("world.season", season)
            .assert_json_path("world.weather", weather)
            .assert_json_path("world.weather_changes_at", time.as_second() + 1200);
    }
    Ok(())
}
