use super::super::valley::register_valley;
use super::*;

fn origins(survey: &Value) -> Vec<(i64, i64)> {
    let mut out = vec![];
    for row in survey["rows"].as_array().unwrap() {
        let z = row[0].as_i64().unwrap();
        for x in row[1].as_i64().unwrap()..=row[2].as_i64().unwrap() {
            out.push((x, z));
        }
    }
    out
}

#[laravel::test]
async fn a_tent_can_claim_open_ground_away_from_the_six_old_clearings(app: Application) {
    app::testing::sunny_start(&app);
    let player = register_valley(&app, signup()).await;
    let before = player.json();
    let open = origins(&before["opening"]["survey"]);
    assert!(open.len() > 400, "{} open sites", open.len());
    let &(x, z) = open
        .iter()
        .find(|&&(x, z)| (41..=60).contains(&x) && (26..=42).contains(&z))
        .unwrap();
    for site in [
        "plot-0-0",
        "plot-255-255",
        "plot-44-52",
        "plot-90-39",
        "plot-102-39",
        "plot-19-41",
        "plot-56-88",
        "plot-37-06",
        "plot-2000-0",
        "plot--1-32",
    ] {
        on_island(&app, &player, TENT, json!({"site":site}))
            .await
            .assert_unprocessable()
            .assert_invalid(&["site"]);
    }
    let id = format!("plot-{x}-{z}");
    let camp = act(&app, &player, TENT, json!({"site":id})).await;
    let s = &camp["opening"]["sites"][0];
    assert_eq!(s["id"], id);
    assert_eq!(camp["opening"]["site"], id);
    assert_eq!(camp["world"]["owner_spawn"], json!({"x":x+5,"z":z+2}));
    assert_eq!(
        camp["community"]["members"][0]["yard"],
        json!({"x":x-2,"z":z-2,"width":10,"depth":9})
    );
    assert_eq!(home(&app, &player).await.json()["opening"]["site"], id);
    let ready = build_bench(&app, &player, &camp, s).await;
    assert_eq!(ready["opening"]["phase"], "free");
}

#[laravel::test]
async fn an_invited_household_chooses_its_own_ground_and_the_island_rechecks_every_claim(app: Application) {
    app::testing::sunny_start(&app);
    let host = register_valley(&app, signup()).await;
    act(&app, &host, TENT, json!({"site":"willow"})).await;
    let guest = account(&app, "Juniper").await;
    let other = account(&app, "Birch").await;
    let invite = issue(&app, &host).await;
    let second = issue(&app, &host).await;
    let preview = act(&app, &guest, PREVIEW, key(&invite)).await;
    assert_eq!(preview["landscape"]["layout"], "valley");
    let survey = &preview["survey"];
    assert_eq!(survey["separation"], 16);
    let free = origins(survey);
    assert!(free.iter().all(|&(x, z)| (x - 36).pow(2) + (z - 30).pow(2) >= 16 * 16));
    let &(x, z) = free
        .iter()
        .find(|&&(x, z)| (65..=95).contains(&x) && (48..=80).contains(&z))
        .unwrap();
    let id = format!("plot-{x}-{z}");
    for taken in ["plot-36-30", "plot-50-30", "plot-48-37"] {
        on_island(&app, &guest, JOIN, board(&invite, taken))
            .await
            .assert_unprocessable()
            .assert_invalid(&["site"]);
    }
    let joined = act(&app, &guest, JOIN, board(&invite, &id)).await;
    assert_eq!(joined["opening"]["site"], id);
    assert_eq!(joined["community"]["members"].as_array().unwrap().len(), 2);
    let root = home(&app, &host).await.json();
    assert_eq!(root["community"]["members"][1]["site"], id);
    on_island(&app, &other, JOIN, board(&second, &id))
        .await
        .assert_unprocessable()
        .assert_invalid(&["site"]);
    let refreshed = act(&app, &other, PREVIEW, key(&second)).await;
    assert!(!origins(&refreshed["survey"]).contains(&(x, z)));
    assert_eq!(refreshed["survey"]["homes"].as_array().unwrap().len(), 2);
}

const SURVEY: &str = "/game/opening/tent/preview";
const MOVE: &str = "/game/opening/tent/move";

fn shift(from: &str, x: i64, z: i64) -> Value {
    json!({"from":from,"site":format!("plot-{x}-{z}")})
}

#[laravel::test]
async fn a_camper_can_move_the_tent_and_full_chest_until_cabin_construction_starts(app: Application) {
    app::testing::sunny_start(&app);
    let player = register_valley(&app, signup()).await;
    on_island(&app, &player, SURVEY, json!({})).await.assert_unprocessable();
    let camp = act(&app, &player, TENT, json!({"site":"willow"})).await;
    let ready = build_bench(&app, &player, &camp, &camp["opening"]["sites"][0]).await;
    fund(&app, &player, &ready).await;
    let before = act(
        &app,
        &player,
        "/game/storage",
        json!({"direction":"deposit","kind":"wood","expected":60,"quantity":4}),
    )
    .await;
    let survey = act(&app, &player, SURVEY, json!({})).await;
    let open = origins(&survey);
    assert_eq!(survey["homes"], json!([]));
    assert!(!open.contains(&(36, 30)));
    for input in [
        shift("willow", 36, 30),
        shift("willow", 255, 255),
        shift("grove", open[0].0, open[0].1),
    ] {
        on_island(&app, &player, MOVE, input).await.assert_unprocessable();
    }
    let (x, z) = open[open.len() / 2];
    let input = shift("willow", x, z);
    let moved = act(&app, &player, MOVE, input.clone()).await;
    assert_eq!(moved["opening"]["site"], input["site"]);
    assert_eq!(moved["opening"]["phase"], "free");
    assert_eq!(moved["world"]["owner_spawn"], json!({"x":x+5,"z":z+2}));
    assert_eq!(
        item(&moved["objects"], "workbench"),
        item(&before["objects"], "workbench")
    );
    for (kind, dx) in [("tent", 0), ("chest", 4)] {
        let object = at(&moved["objects"], &json!({"x":x+dx,"z":z}));
        assert_eq!(object["id"], item(&before["objects"], kind)["id"]);
    }
    assert_eq!(moved["storage"], before["storage"]);
    assert_eq!(moved["inventory"], before["inventory"]);
    assert_eq!(moved["world"]["coins"], before["world"]["coins"]);
    on_island(&app, &player, MOVE, shift("willow", open[1].0, open[1].1))
        .await
        .assert_unprocessable();
    let started = act(&app, &player, CABIN, json!({})).await;
    assert_eq!(started["opening"]["phase"], "building");
    on_island(&app, &player, SURVEY, json!({})).await.assert_unprocessable();
    on_island(
        &app,
        &player,
        MOVE,
        shift(input["site"].as_str().unwrap(), open[0].0, open[0].1),
    )
    .await
    .assert_unprocessable();
    app.travel(25.hours());
    let finished = home(&app, &player).await.json();
    assert_eq!(finished["opening"]["phase"], "settled");
    assert_eq!(at(&finished["objects"], &json!({"x":x,"z":z}))["kind"], "cabin");
    assert_eq!(at(&finished["objects"], &json!({"x":x+4,"z":z+4}))["kind"], "mailbox");
    assert_eq!(finished["storage"]["chest"], before["storage"]["chest"]);
}

#[laravel::test]
async fn moving_before_the_bench_preserves_the_tutorial_and_does_not_duplicate_supplies(app: Application) {
    app::testing::sunny_start(&app);
    let player = register_valley(&app, signup()).await;
    let plots = origins(&player.json()["opening"]["survey"]);
    // A horizontal move of four tiles puts the tent on the old chest's coordinates, or the reverse.
    let (x, z) = plots
        .iter()
        .copied()
        .find(|&(x, z)| plots.contains(&(x + 4, z)))
        .unwrap();
    let first = format!("plot-{x}-{z}");
    let camp = act(&app, &player, TENT, json!({"site":first})).await;
    let left = act(&app, &player, MOVE, shift(&first, x + 4, z)).await;
    let back = act(
        &app,
        &player,
        MOVE,
        shift(left["opening"]["site"].as_str().unwrap(), x, z),
    )
    .await;
    assert_eq!(back["opening"]["phase"], "workbench");
    assert_eq!(back["inventory"], camp["inventory"]);
    assert_eq!(
        back["objects"].as_array().unwrap().len(),
        camp["objects"].as_array().unwrap().len()
    );
    build_bench(&app, &player, &back, &back["opening"]["sites"][0]).await;
}
#[laravel::test]
async fn two_neighbors_cannot_move_to_the_same_space_or_move_each_others_homes(app: Application) {
    app::testing::sunny_start(&app);
    let host = register_valley(&app, signup()).await;
    act(&app, &host, TENT, json!({"site":"willow"})).await;
    let player = account(&app, "Nell").await;
    let resident = join(&app, &host, &player, "grove").await;
    let one = act(&app, &host, SURVEY, json!({})).await;
    let two = act(&app, &resident, SURVEY, json!({})).await;
    assert_eq!(one["homes"].as_array().unwrap().len(), 1);
    assert_eq!(two["homes"], json!([{"x":36,"z":30}]));
    let plots = origins(&one);
    let (x, z) = origins(&two).into_iter().find(|p| plots.contains(p)).unwrap();
    for bad in [shift("willow", x, z), shift("grove", 36, 30), shift("grove", 50, 30)] {
        on_island(&app, &resident, MOVE, bad)
            .await
            .assert_unprocessable()
            .assert_invalid(&["site"]);
    }
    let host_tent = mine(&home(&app, &host).await.json(), "objects", "tent")["id"].clone();
    let other_tent = mine(&resident.json(), "objects", "tent")["id"].clone();
    let (a, b) = tokio::join!(
        on_island(&app, &host, MOVE, shift("willow", x, z)),
        on_island(&app, &resident, MOVE, shift("grove", x, z))
    );
    let other_moved = b.status().is_success();
    let (yes, no) = if other_moved { (b, a) } else { (a, b) };
    yes.assert_ok();
    no.assert_unprocessable().assert_invalid(&["site"]);
    let current = home(&app, &host).await.json();
    assert_eq!(
        current["community"]["members"],
        home(&app, &resident).await.json()["community"]["members"]
    );
    assert_eq!(
        at(&current["objects"], &json!({"x":x,"z":z}))["id"],
        if other_moved { other_tent } else { host_tent }
    );
    let still = &current["community"]["members"][usize::from(!other_moved)];
    assert_eq!(still["site"], if other_moved { "willow" } else { "grove" });
    if !other_moved {
        let safe = act(&app, &resident, SURVEY, json!({})).await;
        let (u, v) = origins(&safe)[0];
        act(&app, &resident, MOVE, shift("grove", u, v)).await;
    }
}
