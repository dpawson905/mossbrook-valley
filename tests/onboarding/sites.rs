use super::{castaway::*, *};
use std::collections::{BTreeSet, VecDeque};

pub(super) type Tile = (i64, i64);

pub(super) fn tile(point: &Value) -> Tile {
    (point["x"].as_i64().unwrap(), point["z"].as_i64().unwrap())
}

pub(super) fn tiles(items: &Value) -> impl Iterator<Item = Tile> + '_ {
    items.as_array().unwrap().iter().map(tile)
}

pub(super) fn area((x, z): Tile, w: i64, d: i64) -> impl Iterator<Item = Tile> {
    (x..x + w).flat_map(move |u| (z..z + d).map(move |v| (u, v)))
}

pub(super) fn level(world: &Value, (x, z): Tile) -> i64 {
    world["terraces"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|rect| {
            let (u, v) = tile(rect);
            let inside = (u..u + rect["width"].as_i64().unwrap()).contains(&x)
                && (v..v + rect["depth"].as_i64().unwrap()).contains(&z);
            inside.then(|| rect["height"].as_i64().unwrap())
        })
        .max()
        .unwrap_or(0)
}

pub(super) fn clear_paths(state: &Value) {
    let world = &state["world"];
    let mut blocked: BTreeSet<_> = tiles(&world["water"]).chain(tiles(&world["side_water"])).collect();
    for bridge in tiles(&world["bridge"]) {
        assert!(blocked.remove(&bridge));
    }
    blocked.extend(tiles(&world["merchant_sites"]));
    let valley = world["layout"] == "valley";
    if valley {
        // Check access even with the public bin and all the weeds treated as solid.
        assert!(blocked.insert((47, 52)));
    }
    for object in state["objects"].as_array().unwrap() {
        if valley || object["kind"] != "weed" {
            for cell in area(
                tile(object),
                object["width"].as_i64().unwrap(),
                object["depth"].as_i64().unwrap(),
            ) {
                assert!(blocked.insert(cell), "overlap at {cell:?}");
            }
        }
    }
    let mut unseen: BTreeSet<_> = area((0, 0), 112, 95).filter(|p| !blocked.contains(p)).collect();
    let spawn = tile(&world["owner_spawn"]);
    assert!(unseen.remove(&spawn));
    assert!(!blocked.contains(&tile(&world["visitor_spawn"])));
    for marker in tiles(&world["landmarks"]) {
        assert!(!blocked.contains(&marker), "landmark blocked at {marker:?}");
    }
    let mut queue = VecDeque::from([spawn]);
    while let Some((x, z)) = queue.pop_front() {
        for neighbor in [(x - 1, z), (x + 1, z), (x, z - 1), (x, z + 1)] {
            if unseen.contains(&neighbor) && level(world, (x, z)).abs_diff(level(world, neighbor)) <= 1 {
                unseen.remove(&neighbor);
                queue.push_back(neighbor);
            }
        }
    }
    assert!(unseen.is_empty(), "unreachable at {:?}", unseen.first());
}

#[laravel::test]
async fn six_level_clearings_have_a_walkable_porch_wood_stone_garden_and_real_bench_space(app: Application) {
    app::testing::sunny_start(&app);
    let expected = [
        ("willow", "Willow Bend", (6, 10), (16, 9), (28, 11), (8, 7)),
        ("grove", "Guava Glade", (35, 10), (38, 6), (57, 8), (32, 6)),
        ("heights", "Sunbird Lookout", (74, 10), (76, 17), (96, 6), (79, 18)),
        ("pond", "Lotus Hollow", (24, 48), (30, 48), (26, 70), (22, 46)),
        ("summit", "Cloudtop", (50, 58), (56, 62), (72, 57), (54, 55)),
        ("cove", "Palm Cove", (80, 85), (86, 89), (102, 84), (76, 87)),
    ];
    exercise_camps(&app, "classic", expected).await;
}

#[laravel::test]
async fn valley_has_six_level_camps_with_access_to_a_workbench_and_plantable_garden(app: Application) {
    app::testing::sunny_start(&app);
    let expected = [
        ("willow", "Willow Meadow", (36, 30), (42, 35), (55, 37), (33, 34)),
        ("grove", "Fernwood", (9, 12), (16, 16), (28, 11), (8, 10)),
        ("heights", "Cairn Lookout", (72, 11), (77, 17), (93, 31), (79, 14)),
        ("pond", "Lilymere", (19, 59), (24, 64), (9, 79), (18, 63)),
        ("summit", "Cloudrest", (62, 72), (68, 75), (83, 69), (65, 77)),
        ("cove", "Shell Cove", (87, 82), (93, 86), (68, 89), (84, 84)),
    ];
    exercise_camps(&app, "valley", expected).await;
}

type ExpectedSite = (&'static str, &'static str, Tile, Tile, Tile, Tile);

async fn exercise_camps(app: &Application, layout: &str, expected: [ExpectedSite; 6]) {
    for (i, (id, name, (x, z), bench, garden, wood)) in expected.into_iter().enumerate() {
        let mut signup = signup();
        signup["email"] = json!(format!("site-{i}@example.test"));
        let request = app.post("/game/register");
        let owner = if layout == "valley" {
            request.header(valley::HEADER, layout)
        } else {
            request
        }
        .json(signup)
        .await;
        let start = owner.assert_ok().assert_json_count_at("opening.sites", 6).json();
        let world = &start["world"];
        assert_eq!(world["layout"], layout);
        let site = &start["opening"]["sites"][i];
        assert_eq!(site["id"], id);
        assert_eq!(site["name"], name);
        assert!(!site["description"].as_str().unwrap().is_empty());
        assert_eq!(tile(site), (x, z));
        assert_eq!(tile(&site["entrance"]), (x + 4, z + 2));
        assert_eq!(tile(&site["mailbox"]), (x + 4, z + 4));
        assert_eq!(tile(&site["chest"]), (x + 4, z));
        assert_eq!(tile(&site["bench"]), bench);
        assert_eq!(tile(&site["garden"]), garden);
        assert_eq!(tile(&site["wood"]), wood);
        let reserved: BTreeSet<_> = tiles(&world["reserved"]).collect();
        let water: BTreeSet<_> = tiles(&world["water"]).chain(tiles(&world["side_water"])).collect();
        let mut occupied = BTreeSet::new();
        let objects = start["objects"].as_array().unwrap();
        for object in objects {
            let pos = tile(object);
            assert!(occupied.insert(pos), "overlapping wilderness at {pos:?}");
            if layout == "valley" && object["kind"] == "chest" {
                assert_eq!(pos, (56, 90));
            } else if layout == "classic" && object["kind"] == "wreck" {
                assert_eq!(pos, (56, 88));
                assert_eq!(object["width"], 4);
                assert_eq!(object["depth"], 2);
                assert!(area(pos, 4, 2).all(|p| reserved.contains(&p)));
            } else {
                assert!(matches!(
                    object["kind"].as_str().unwrap(),
                    "fir" | "broadleaf" | "shrub" | "berry_bush" | "fallen_timber" | "stone" | "weed"
                ));
                assert!(!reserved.contains(&pos), "reserved wild tile at {pos:?}");
            }
        }
        if layout == "valley" {
            assert!(!reserved.contains(&(x, z)), "unclaimed clearing blocked at {id}");
        }
        for p in area((x, z), 6, 5) {
            assert!(layout == "valley" || reserved.contains(&p));
            assert!(!water.contains(&p) && !occupied.contains(&p));
            assert_eq!(level(world, p), level(world, (x, z)));
        }
        for p in area(bench, 2, 1).chain(area(garden, 2, 2)) {
            assert!(
                !reserved.contains(&p) && !occupied.contains(&p),
                "{id} blocked at {p:?}"
            );
        }
        let materials = ["stone", "fallen_timber"]
            .into_iter()
            .chain((layout == "valley").then_some("weed"));
        for kind in materials {
            let count = objects
                .iter()
                .filter(|o| {
                    let (a, b) = tile(o);
                    o["kind"] == kind && a.abs_diff(x + 2) + b.abs_diff(z + 2) <= 11
                })
                .count();
            assert!(count >= 2, "too few nearby {kind} at {id}");
        }
        if i == 0 && layout == "classic" {
            clear_paths(&start);
            assert_eq!(
                tiles(&world["bridge"]).skip(20).take(4).collect::<Vec<_>>(),
                [(46, 30), (47, 30), (46, 31), (47, 31)]
            );
            for landing in area((46, 28), 2, 2).chain(area((46, 32), 2, 2)) {
                assert!(reserved.contains(&landing) && !water.contains(&landing) && !occupied.contains(&landing));
            }
        }
        let camp = if layout == "valley" {
            act(app, &owner, TENT, json!({"site":id})).await
        } else {
            pitch(app, &owner, id).await
        };
        assert_eq!(camp["opening"]["site"], id);
        assert_eq!(camp["opening"]["phase"], "workbench");
        let protected: BTreeSet<_> = tiles(&camp["world"]["reserved"]).collect();
        assert!(area((x, z), 6, 5).all(|p| protected.contains(&p)));
        assert_eq!(tile(&camp["world"]["owner_spawn"]), (x + 5, z + 2));
        assert_eq!(tile(&camp["world"]["landmarks"][0]), (x + 5, z + 2));
        assert_eq!(camp["world"]["starter_garden"], site["garden"]);
        let tent = item(&camp["objects"], "tent");
        assert_eq!(tile(tent), (x, z));
        assert_eq!(tent["width"], 4);
        assert_eq!(tent["depth"], 5);
        assert_eq!(tile(item(&camp["objects"], "chest")), (x + 4, z));
        let free = build_bench(app, &owner, &camp, site).await;
        clear_paths(&free);
        for (u, v) in area(garden, 2, 2) {
            act(
                app,
                &owner,
                "/game/plant",
                json!({"kind":"carrot","x":u,"z":v,"till":true}),
            )
            .await;
        }
        home(app, &owner).await.assert_json_count_at("crops", 4);
    }
}
