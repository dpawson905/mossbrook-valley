use super::{castaway::*, sites::*, *};

mod geography;
mod journal;
mod market;
mod radish;

pub(super) const HEADER: &str = "X-Hearthstead-Layout";
const CAST: &str = "/game/fishing/cast";
const SELECT: &str = "/game/islands/select";
const MEET: &str = "/game/neighbors/meet";

async fn garden(app: &Application, owner: &TestResponse) -> Value {
    let camp = act(app, owner, TENT, json!({"site":"willow"})).await;
    build_bench(app, owner, &camp, &camp["opening"]["sites"][0]).await
}

async fn plant(app: &Application, owner: &TestResponse, kind: &str, x: i16, z: i16) -> Value {
    act(app, owner, "/game/plant", json!({"kind":kind,"x":x,"z":z,"till":true})).await
}

fn met(state: &Value, id: &str) -> bool {
    let neighbors = state["neighbors"].as_array().unwrap();
    let neighbor = neighbors.iter().find(|n| n["id"] == id).unwrap();
    neighbor["met"].as_bool().unwrap()
}

async fn trial(app: &Application) -> TestResponse {
    let started = app.post("/game/session").header(HEADER, "valley").json(json!({})).await;
    started.assert_ok();
    started
}

pub(super) async fn register_valley(app: &Application, input: Value) -> TestResponse {
    let player = app.post("/game/register").header(HEADER, "valley").json(input).await;
    player.assert_ok();
    player
}

pub(super) fn assert_landing(state: &Value) {
    let world = &state["world"];
    assert_eq!(world["layout"], "valley");
    assert_eq!(world["coins"], 0);
    assert_eq!(world["cabin_level"], 0);
    assert_eq!(world["privacy"], "private");
    assert_eq!(tile(&world["owner_spawn"]), (58, 91));
    assert_eq!(world["landmarks"][0]["name"], world["name"]);
    assert_eq!(tile(&world["landmarks"][0]), (58, 91));
    let intro = &state["opening"];
    assert_eq!(intro["phase"], "camp");
    assert!(intro["site"].is_null());
    assert_eq!(intro["tutorial_complete"], false);
    assert_eq!(intro["has_sold"], false);
    assert_eq!(intro["cinematic_finished_at"], state["server_time"]);
    assert_eq!(intro["salvaged_at"], state["server_time"]);
    assert!(intro.get("wreck").is_none() && intro.get("salvage").is_none());
    assert_eq!(intro["kit"], json!(["axe", "knife", "line", "cord", "canvas", "chest"]));
    assert_eq!(state["fishing"]["rod"], true);
    assert!(state["interior"].is_null());
    for key in ["animals", "crops", "orchard"] {
        assert_eq!(state[key], json!([]));
    }
    assert_eq!(state["storage"]["chest"], json!([]));
    assert_eq!(state["inventory"].as_array().unwrap().len(), 7);
    for (kind, quantity) in [
        ("radish_seed", 4),
        ("carrot_seed", 6),
        ("turnip_seed", 4),
        ("strawberry_seed", 2),
        ("pumpkin_seed", 2),
        ("sunflower_seed", 2),
        ("lavender_seed", 2),
    ] {
        assert_eq!(amount(state, kind), quantity);
    }
    assert_eq!(tile(item(&state["objects"], "chest")), (56, 90));
}

#[laravel::test]
async fn ferry_trial_can_forage_store_and_fish_immediately_without_a_cinematic_or_an_extra_kit(app: Application) {
    app::testing::sunny_start(&app);
    let player = trial(&app).await;
    let start = player.json();
    assert_landing(&start);
    let expires = start["server_time"].as_i64().unwrap() + 1800;
    assert_eq!(start["player"]["demo_expires_at"], expires);
    let receipt = act(&app, &player, MEET, json!({"neighbor":"finch"})).await;
    assert_eq!(receipt, json!({"met":true}));
    for path in [FINISH, SALVAGE, CABIN] {
        on_island(&app, &player, path, json!({}))
            .await
            .assert_unprocessable()
            .assert_invalid(&["opening"]);
    }
    for (path, body) in [
        ("/game/privacy", json!({"privacy":"public"})),
        ("/game/residents/invitations", json!({})),
        ("/game/islands", json!({"slot":2,"name":"Elsewhere"})),
        (
            "/game/claim",
            json!({"email":signup()["email"],"password":signup()["password"]}),
        ),
    ] {
        on_island(&app, &player, path, body).await.assert_forbidden();
    }
    let log = at(&start["objects"], &start["opening"]["sites"][0]["wood"]);
    let gathered = act(&app, &player, "/game/gather", json!({"id":log["id"]})).await;
    assert_eq!(amount(&gathered, "wood"), 12);
    assert_ne!(
        gathered["opening"]["sites"][0]["wood"],
        start["opening"]["sites"][0]["wood"]
    );
    act(
        &app,
        &player,
        "/game/storage",
        json!({"kind":"wood","quantity":12,"expected":12,"direction":"deposit"}),
    )
    .await;
    let line = act(&app, &player, CAST, json!({"x":58,"z":95})).await;
    app.travel_to(bite_time(&line["fishing"]["cast"]));
    let caught = act(
        &app,
        &player,
        "/game/fishing/reel",
        json!({"id":line["fishing"]["cast"]["id"]}),
    )
    .await;
    assert!(!caught["fishing"]["latest_catch"].is_null());
    assert_eq!(caught["opening"]["phase"], "camp");
    let tent = act(&app, &player, TENT, json!({"site":"cove"})).await;
    assert_eq!(
        item(&tent["objects"], "chest")["id"],
        item(&start["objects"], "chest")["id"]
    );
    assert_eq!(tile(item(&tent["objects"], "chest")), (91, 82));
    assert_eq!(item(&tent["storage"]["chest"], "wood")["quantity"], 12);
    assert_eq!(amount(&tent, "carrot_seed"), 6);
    app.travel_to(laravel::time::Timestamp::from_second(expires - 1).unwrap());
    let resumed = app
        .post("/game/session")
        .with_cookies_from(&player)
        .header(HEADER, "classic")
        .json(json!({}))
        .await;
    resumed
        .assert_ok()
        .assert_json_path("player.demo_expires_at", expires)
        .assert_json_path("world.layout", "valley");
    assert!(met(&resumed.json(), "finch"));
    assert_eq!(resumed.json()["fishing"], current_fishing(&tent["fishing"]));
    for key in ["inventory", "objects", "storage", "opening"] {
        assert_eq!(resumed.json()[key], tent[key]);
    }
    app.travel(1.second());
    app.get("/game/home")
        .with_cookies_from(&resumed)
        .await
        .assert_unauthorized()
        .assert_header("x-hearthstead-session", "expired");
    app.assert_database_count("homesteads", 1).await;
}

#[laravel::test]
async fn selection_uses_the_saved_map_and_preserves_classic_casts_and_deadlines(app: Application) {
    app::testing::sunny_start(&app);
    let first = support::legacy(&app).await;
    let start = first.json();
    assert_eq!(start["world"]["layout"], "classic");
    let data = signup();
    let claimed = app
        .post("/game/claim")
        .with_cookies_from(&first)
        .header(HEADER, "valley")
        .json(json!({"email":data["email"],"password":data["password"]}))
        .await;
    claimed.assert_ok().assert_json_path("world.layout", "classic");
    let saved = act(&app, &claimed, CAST, json!({"x":0,"z":16})).await;
    let second = app
        .post("/game/islands")
        .with_cookies_from(&claimed)
        .header("X-Hearthstead-Player", id(&claimed).to_string())
        .header("X-Hearthstead-Island", start["world"]["code"].as_str().unwrap())
        .header(HEADER, "valley")
        .json(json!({"name":"New Leaf","slot":2,"crop_rate":4}))
        .await;
    second
        .assert_ok()
        .assert_json_path("world.name", "New Leaf")
        .assert_json_path("world.crop_rate", 4);
    assert_landing(&second.json());
    let camping = act(&app, &second, TENT, json!({"site":"pond"})).await;
    app.post("/game/opening/tent")
        .with_cookies_from(&second)
        .header("X-Hearthstead-Island", start["world"]["code"].as_str().unwrap())
        .header(HEADER, "classic")
        .json(json!({"site":"grove"}))
        .await
        .assert_status(409)
        .assert_header("x-hearthstead-session", "changed");
    let resumed = post(&app, &second, "/game/session", json!({})).await;
    resumed
        .assert_ok()
        .assert_json_path("world.layout", "valley")
        .assert_json_path("opening.site", "pond");
    app.travel_to(bite_time(&saved["fishing"]["cast"]));
    let back = on_island(&app, &resumed, SELECT, json!({"slot":1})).await;
    back.assert_ok().assert_json_path("world.layout", "classic");
    let old = back.json();
    assert_eq!(old["fishing"], after_bite(&saved["fishing"]));
    for key in ["objects", "animals", "crops", "orchard", "inventory"] {
        assert_eq!(old[key], saved[key]);
    }
    assert_eq!(old["world"]["code"], start["world"]["code"]);
    let fish = act(
        &app,
        &back,
        "/game/fishing/reel",
        json!({"id":saved["fishing"]["cast"]["id"]}),
    )
    .await;
    assert!(fish["fishing"]["cast"].is_null());
    let valley = act(&app, &back, SELECT, json!({"slot":2})).await;
    assert_eq!(valley["fishing"], current_fishing(&camping["fishing"]));
    for key in ["opening", "objects", "inventory"] {
        assert_eq!(valley[key], camping[key]);
    }
    app.assert_database_count("homesteads", 2).await;
}

#[laravel::test]
async fn invalid_layout_cannot_create_an_account_or_consume_a_slot(app: Application) {
    app.post("/game/session")
        .header(HEADER, "classic,valley")
        .json(json!({}))
        .await
        .assert_unprocessable()
        .assert_invalid(&["layout"]);
    app.post("/game/register")
        .header(HEADER, "future")
        .json(signup())
        .await
        .assert_unprocessable()
        .assert_invalid(&["layout"]);
    app.assert_database_count("users", 0).await;
    let first = register(&app).await;
    let resume = app
        .post("/game/session")
        .with_cookies_from(&first)
        .header(HEADER, "valley")
        .json(json!({}))
        .await;
    resume
        .assert_ok()
        .assert_json_path("world.layout", "classic")
        .assert_json_path("opening.phase", "cinematic");
    app.post("/game/islands")
        .with_cookies_from(&resume)
        .header(HEADER, "valley-v2")
        .json(json!({"name":"Stone","slot":2}))
        .await
        .assert_unprocessable()
        .assert_invalid(&["layout"]);
    on_island(
        &app,
        &resume,
        "/game/islands",
        json!({"name":"Stone","slot":2,"layout":"valley"}),
    )
    .await
    .assert_unprocessable();
    app.assert_database_count("homesteads", 1).await;
}

#[laravel::test]
async fn a_second_start_from_the_same_welcome_page_cannot_reseed_or_change_the_layout(app: Application) {
    app::testing::sunny_start(&app);
    for (first, retry) in [("valley", "classic"), ("classic", "valley")] {
        let status = app.get("/game/session").await;
        let welcome = json!({"new_player_key":status.session("new_player_key").unwrap()});
        let demo = app
            .post("/game/session")
            .with_session(welcome.clone())
            .header(HEADER, first)
            .json(json!({}))
            .await;
        demo.assert_ok().assert_json_path("world.layout", first);
        let log = item(&demo.json()["objects"], "fallen_timber")["id"].clone();
        act(&app, &demo, "/game/gather", json!({"id":log})).await;
        app.travel(7.minutes());
        let saved = home(&app, &demo).await;
        let other_tab = app
            .post("/game/session")
            .with_session(welcome)
            .header(HEADER, retry)
            .json(json!({}))
            .await;
        other_tab.assert_ok().assert_exact_json(saved.json());
    }
    app.assert_database_count("homesteads", 2).await;
    app.assert_database_count("users", 2).await;
}

#[laravel::test]
async fn introductions_are_private_to_the_selected_household_even_on_a_shared_island(app: Application) {
    app::testing::sunny_start(&app);
    let founder = register_valley(&app, signup()).await;
    act(&app, &founder, MEET, json!({"neighbor":"rowan"})).await;
    act(&app, &founder, TENT, json!({"site":"willow"})).await;
    let player = living::account(&app, "Jay").await;
    let member = living::join(&app, &founder, &player, "grove").await;
    assert!(!met(&member.json(), "rowan"));
    let bea = json!({"neighbor":"bea"});
    post(&app, &member, MEET, bea.clone()).await.assert_conflict();
    app.post(MEET)
        .with_cookies_from(&member)
        .header("X-Hearthstead-Island", player.json()["world"]["code"].as_str().unwrap())
        .json(bea.clone())
        .await
        .assert_conflict()
        .assert_header("x-hearthstead-session", "changed");
    assert!(!met(&home(&app, &member).await.json(), "bea"));
    assert_eq!(act(&app, &member, MEET, bea).await, json!({"met":true}));
    let root = home(&app, &founder).await.json();
    assert!(met(&root, "rowan"));
    assert!(!met(&root, "bea"));
    let own = on_island(&app, &member, SELECT, json!({"slot":1})).await;
    own.assert_ok();
    assert!(!met(&own.json(), "bea"));
    let returned = act(&app, &own, SELECT, json!({"slot":member.json()["world"]["slot"]})).await;
    assert!(met(&returned, "bea"));
}

#[laravel::test]
async fn only_completed_sales_mark_the_selected_island_even_after_a_new_login(app: Application) -> laravel::Result<()> {
    use laravel::db;

    app::testing::sunny_start(&app);
    let credentials = signup();
    let first = register_valley(&app, credentials.clone()).await;
    let owner = id(&first);
    // A saved opening from before the first-sale marker was introduced.
    db::query!("UPDATE homesteads SET opening = opening - 'has_sold' WHERE owner_id={owner} AND slot=1")
        .update()
        .await?;
    let start = home(&app, &first).await.json();
    assert_eq!(start["opening"]["has_sold"], false);
    assert!(!met(&start, "rowan"));
    let spot = &start["treasure"]["spots"][0];
    let paid = act(
        &app,
        &first,
        "/game/treasure",
        json!({"day":start["treasure"]["day"],"x":spot["x"],"z":spot["z"]}),
    )
    .await;
    let bought = construction::buy(&app, &first, &paid, "wood", 1).await;
    assert_eq!(bought["opening"]["has_sold"], false);
    act(
        &app,
        &first,
        "/game/donations",
        json!({
            "room":bought["social"]["room"],"revision":0,"kind":"wood","quantity":1,"direction":"give","expected":1
        }),
    )
    .await;
    let sale = json!({"rotation_id":start["merchant"]["id"],"kind":"wood","quantity":1});
    on_island(&app, &first, "/game/merchant/sell", sale.clone())
        .await
        .assert_unprocessable();
    let empty = home(&app, &first).await.json();
    assert_eq!(empty["opening"]["has_sold"], false);
    assert!(!met(&empty, "rowan"));
    let log = item(&empty["objects"], "fallen_timber");
    let stocked = act(&app, &first, "/game/gather", json!({"id":log["id"]})).await;
    let mut forged = sale.clone();
    forged["has_sold"] = json!(true);
    on_island(&app, &first, "/game/merchant/sell", forged)
        .await
        .assert_unprocessable();
    let mut stale = sale.clone();
    stale["rotation_id"] = json!(start["merchant"]["id"].as_u64().unwrap() + 1);
    on_island(&app, &first, "/game/merchant/sell", stale)
        .await
        .assert_unprocessable()
        .assert_invalid(&["rotation_id"]);
    assert_eq!(home(&app, &first).await.json()["opening"]["has_sold"], false);
    for count in 1..=2 {
        let sold = act(&app, &first, "/game/merchant/sell", sale.clone()).await;
        assert_eq!(sold["opening"]["has_sold"], true);
        assert!(met(&sold, "rowan"));
        assert_eq!(sold["world"]["goals"], stocked["world"]["goals"]);
        assert_eq!(sold["progression"], stocked["progression"]);
        assert_eq!(
            sold["world"]["coins"],
            stocked["world"]["coins"].as_i64().unwrap() + count
        );
        assert_eq!(amount(&sold, "wood"), amount(&stocked, "wood") - count);
    }
    let second = app
        .post("/game/islands")
        .with_cookies_from(&first)
        .header(HEADER, "valley")
        .header("X-Hearthstead-Island", start["world"]["code"].as_str().unwrap())
        .json(json!({"slot":2,"name":"Birch"}))
        .await;
    second.assert_ok().assert_json_path("opening.has_sold", false);
    assert!(!met(&second.json(), "rowan"));
    app.travel(40.days());
    let relogged = app
        .post("/game/login")
        .json(json!({"email":credentials["email"],"password":credentials["password"]}))
        .await;
    relogged
        .assert_ok()
        .assert_json_path("world.slot", 1)
        .assert_json_path("opening.has_sold", true);
    assert!(met(&relogged.json(), "rowan"));
    home(&app, &second)
        .await
        .assert_json_path("world.slot", 2)
        .assert_json_path("opening.has_sold", false);
    Ok(())
}
