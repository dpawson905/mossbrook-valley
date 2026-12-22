use std::collections::BTreeSet;

use super::*;

// These saves predate the shipwreck opening, including their free cabin and ripe carrot.
async fn garden_account(app: &Application) -> TestResponse {
    let password = laravel::str::random(38);
    let owner = laravel::model::create!(User {
        name: "Willow",
        email: "garden@example.test",
        password: password.clone(),
        ..
    })
    .await
    .unwrap();
    app::testing::legacy_garden(&owner).await.unwrap();
    let login = app
        .post("/game/login")
        .json(json!({"email":owner.email,"password":password}))
        .await;
    login.assert_ok().assert_json_path("player.new_home", true);
    login
}

fn tile(value: &Value) -> (i64, i64) {
    (value["x"].as_i64().unwrap(), value["z"].as_i64().unwrap())
}

fn by_kind<'a>(items: &'a Value, kind: &str) -> &'a Value {
    items
        .as_array()
        .unwrap()
        .iter()
        .find(|item| item["kind"] == kind)
        .unwrap()
}

#[laravel::test]
async fn demo_and_registered_cabins_have_separate_free_furniture_and_enforce_their_balances(app: Application) {
    app::testing::sunny_start(&app);
    let _mail = laravel::mail::fake();
    let _queue = laravel::queue::fake();
    let demo = app.post("/game/session").json(json!({})).await;
    let registered = garden_account(&app).await;
    let starter = registered.json();
    let trial = demo.json();
    assert_eq!(
        starter["storage"],
        json!({"slots":24,"used":11,"stack_size":99,"chest":[]})
    );
    assert_eq!(
        trial["storage"],
        json!({"slots":24,"used":16,"stack_size":99,"chest":[]})
    );
    assert_eq!(trial["workshop"], starter["workshop"]);
    assert_eq!(trial["interior"]["catalog"], starter["interior"]["catalog"]);
    assert_eq!(starter["interior"]["pieces"].as_array().unwrap().len(), 6);
    for piece in starter["interior"]["pieces"].as_array().unwrap() {
        let mut other = by_kind(&trial["interior"]["pieces"], piece["kind"].as_str().unwrap()).clone();
        assert_ne!(other["id"], piece["id"]);
        other["id"] = piece["id"].clone();
        assert_eq!(other, *piece);
    }
    let place = "/game/interior/place";
    let bed = json!({"kind":"bed","x":7,"z":6,"rotation":0,"revision":0});
    for (session, coins) in [(&demo, 350), (&registered, 75)] {
        app.post(place)
            .with_cookies_from(session)
            .header("X-Hearthstead-Player", id(session).to_string())
            .json(&bed)
            .await
            .assert_ok()
            .assert_json_path("world.coins", coins - 48)
            .assert_json_count_at("interior.pieces", 7);
    }
    let chair = json!({"kind":"armchair","x":0,"z":7,"rotation":0,"revision":1});
    post(&app, &registered, place, chair.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["cost"]);
    app.travel(30.minutes());
    post(&app, &demo, place, chair)
        .await
        .assert_unauthorized()
        .assert_header("x-hearthstead-session", "expired");
    post(&app, &registered, "/game/session", json!({}))
        .await
        .assert_ok()
        .assert_json_path("world.coins", 27)
        .assert_json_path("interior.revision", 1)
        .assert_json_count_at("interior.pieces", 7)
        .assert_json_path("objects", &starter["objects"]);
}

#[laravel::test]
async fn legacy_registered_homes_keep_a_clear_walk_to_four_beds_and_coastal_palms(app: Application) {
    app::testing::sunny_start(&app);
    let demo = app.post("/game/session").json(json!({})).await;
    let account = garden_account(&app).await;
    let state = account.json();
    let world = &state["world"];
    assert_eq!(world["reserved"], demo.json()["world"]["reserved"]);
    assert_eq!(world["starter_garden"], json!({"x":28,"z":11}));
    let objects = state["objects"].as_array().unwrap();
    let sites = |kind: &str| {
        objects
            .iter()
            .filter(|o| o["kind"] == kind)
            .map(tile)
            .collect::<BTreeSet<_>>()
    };
    assert_eq!(sites("cabin"), BTreeSet::from([(6, 10)]));
    assert_eq!(sites("mailbox"), BTreeSet::from([(10, 14)]));
    assert_eq!(sites("bed"), BTreeSet::from([(28, 11), (28, 12), (29, 11), (29, 12)]));
    assert_eq!(sites("apple_tree"), BTreeSet::from([(94, 61), (101, 65)]));
    assert_eq!(
        state["orchard"]
            .as_array()
            .unwrap()
            .iter()
            .map(tile)
            .collect::<BTreeSet<_>>(),
        sites("apple_tree")
    );
    assert!(
        ["stone", "weed", "berry_bush", "fir", "fallen_timber"]
            .iter()
            .all(|kind| !sites(kind).is_empty())
    );
    let mut occupied = world["reserved"]
        .as_array()
        .unwrap()
        .iter()
        .map(tile)
        .collect::<BTreeSet<_>>();
    for target in [(12, 15), (12, 16)] {
        assert!(occupied.remove(&target) && sites("path").contains(&target));
    }
    for site in objects {
        let (x, z) = tile(site);
        let kind = site["kind"].as_str().unwrap();
        assert!(matches!(
            kind,
            "cabin"
                | "mailbox"
                | "bed"
                | "path"
                | "apple_tree"
                | "broadleaf"
                | "fir"
                | "berry_bush"
                | "stone"
                | "weed"
                | "fallen_timber"
                | "shrub"
        ));
        for i in x..x + site["width"].as_i64().unwrap() {
            for j in z..z + site["depth"].as_i64().unwrap() {
                assert!((0..112).contains(&i) && (0..92).contains(&j));
                assert!(occupied.insert((i, j)), "overlap at {i}, {j}");
                if matches!((i, j), (10..=31, 5..=14)) {
                    assert!(matches!(kind, "mailbox" | "path" | "bed"));
                }
            }
        }
    }
    for spot in state["treasure"]["spots"].as_array().unwrap() {
        assert!(!objects.iter().any(|o| tile(o) == tile(spot)));
    }
    let old = demo.json()["objects"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|o| o["kind"] == "broadleaf")
        .map(tile)
        .collect::<BTreeSet<_>>();
    let palms = sites("broadleaf").difference(&old).copied().collect::<Vec<_>>();
    for region in [0, 1, 2] {
        let count = palms
            .iter()
            .filter(|&&(x, z)| match region {
                0 => (1..=2).contains(&x),
                1 => (109..=110).contains(&x),
                _ => (1..=2).contains(&z),
            })
            .count();
        assert_eq!(count, 3);
    }
    for palm in palms {
        let tree = objects.iter().find(|o| tile(o) == palm).unwrap();
        assert_eq!(tree["gather"]["kind"], "wood");
    }
    account
        .assert_json_count_at("crops", 1)
        .assert_json_path("crops.0.kind", "carrot")
        .assert_json_path("crops.0.ripe", true)
        .assert_json_count_at("treasure.spots", 14)
        .assert_json_count_at("neighbors", 3)
        .assert_json_path("progression.completed_goals", 0);
    assert_eq!(tile(&state["crops"][0]), (28, 11));
    for kind in ["wood", "stone", "fiber", "radish_seed", "carrot_seed", "turnip_seed"] {
        assert!(by_kind(&state["inventory"], kind)["quantity"].as_i64().unwrap() >= 4);
    }
    assert!(state["inventory"].as_array().unwrap().iter().all(|item| {
        let kind = item["kind"].as_str().unwrap();
        matches!(kind, "wood" | "stone" | "fiber" | "berry") || kind.ends_with("_seed")
    }));
    post(&app, &account, "/game/session", json!({}))
        .await
        .assert_ok()
        .assert_exact_json(state);
}

#[laravel::test]
async fn selling_the_welcome_carrot_then_planting_and_watering_unlocks_pets_without_a_wait(app: Application) {
    app::testing::sunny_start(&app);
    let player = garden_account(&app).await;
    let initial = player.json();
    let adopt = |kind: &str| json!({"kind":kind,"name":"Daisy"});
    for species in ["dog", "cat"] {
        assert_eq!(by_kind(&initial["animal_catalog"], species)["required_level"], 2);
        post(&app, &player, "/game/animals/adopt", adopt(species))
            .await
            .assert_unprocessable()
            .assert_invalid(&["kind"]);
    }
    app.get("/game/home")
        .with_cookies_from(&player)
        .await
        .assert_exact_json(&initial);
    let picked = post(&app, &player, "/game/harvest", json!({"id":initial["crops"][0]["id"]})).await;
    picked.assert_ok().assert_json_count_at("crops", 0);
    let quantity = by_kind(&picked.json()["inventory"], "carrot")["quantity"]
        .as_i64()
        .unwrap();
    let sell = by_kind(&initial["merchant"]["offers"], "carrot")["sell"]
        .as_i64()
        .unwrap();
    assert!(quantity > 0 && sell > 0);
    let coins = 75 + quantity * sell;
    let trade = json!({"rotation_id":initial["merchant"]["id"],"kind":"carrot","quantity":quantity});
    post(&app, &player, "/game/merchant/sell", trade)
        .await
        .assert_ok()
        .assert_json_path("world.coins", coins);
    for (x, z) in [(28, 11), (29, 11), (28, 12), (29, 12)] {
        post(&app, &player, "/game/plant", json!({"kind":"carrot","x":x,"z":z}))
            .await
            .assert_ok();
    }
    let new = app.get("/game/home").with_cookies_from(&player).await;
    new.assert_ok()
        .assert_json_count_at("crops", 4)
        .assert_json_path("progression.completed_goals", 1);
    post(&app, &player, "/game/animals/adopt", adopt("cat"))
        .await
        .assert_unprocessable();
    for crop in new.json()["crops"].as_array().unwrap() {
        post(&app, &player, "/game/water", json!({"id":crop["id"]}))
            .await
            .assert_ok();
    }
    app.get("/game/home")
        .with_cookies_from(&player)
        .await
        .assert_json_path("progression.level", 2)
        .assert_json_path("progression.completed_goals", 2);
    let pet = post(&app, &player, "/game/animals/adopt", adopt("dog")).await;
    pet.assert_ok()
        .assert_json_path("world.coins", coins - 75)
        .assert_json_path("animals.0.kind", "dog");
    app.travel(90.days());
    app.post("/game/session")
        .cookie("remember_web", player.cookie("remember_web").unwrap())
        .json(json!({}))
        .await
        .assert_ok()
        .assert_json_path("player.new_home", true)
        .assert_json_path("animals", &pet.json()["animals"])
        .assert_json_path("world.coins", coins - 75)
        .assert_json_count_at("crops", 4);
}
