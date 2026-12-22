use super::{
    castaway::*,
    construction::{buy, prepared},
    *,
};
use app::jobs::AdvanceHomesteads;
use app::models::{InventoryItem, ObjectKind, PlacedObject};
use laravel::model::update;
use laravel::time::Timestamp;

mod barns;
mod cattle;
mod lumber;
mod mini_golf;
mod packing;
mod shared;

const MILL: &str = "/game/lumber";
const PICK_UP: &str = "/game/lumber/collect";
const ADOPT: &str = "/game/animals/adopt";
const SALE: &str = "/game/animals/sale";
const MILK: &str = "/game/animals/collect";
const DAY: i64 = 86_400;

fn wait_for_rowan(app: &Application, state: &Value) {
    let hours = &state["merchant"]["hours"];
    let today = hours["opens_at"].as_i64().unwrap();
    let next = if state["server_time"].as_i64().unwrap() < today {
        today
    } else {
        hours["next_opens_at"].as_i64().unwrap()
    };
    app.travel_to(Timestamp::from_second(next).unwrap());
}

fn placement(kind: &str, x: i16, z: i16) -> Value {
    place(kind, &json!({"x":x,"z":z}))
}

fn plan<'a>(state: &'a Value, kind: &str) -> &'a Value {
    state["build_catalog"]
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["id"] == kind)
        .unwrap()
}

fn order(yard: &Value, quantity: i16) -> Value {
    json!({"id":yard["id"],"revision":yard["revision"],"quantity":quantity})
}

fn collect(yard: &Value) -> Value {
    json!({"id":yard["id"],"revision":yard["revision"]})
}

fn sale(cow: &Value) -> Value {
    json!({"id":cow["id"],"expected_name":cow["name"],"expected_price":110,"confirm":true})
}

async fn build(app: &Application, owner: &TestResponse, kind: &str, x: i16, z: i16) -> Value {
    act(app, owner, "/game/place", placement(kind, x, z)).await
}

async fn gather(app: &Application, owner: &TestResponse, state: &Value, kind: &str, count: usize) {
    let sources: Vec<_> = state["objects"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|o| o["kind"] == kind && o["owner_id"].is_null())
        .take(count)
        .collect();
    assert_eq!(sources.len(), count);
    for o in sources {
        act(app, owner, "/game/gather", json!({"id":o["id"]})).await;
    }
}

async fn level_two(app: &Application, owner: &TestResponse, state: &Value) -> Value {
    gather(app, owner, state, "fallen_timber", 3).await;
    let ready = act(app, owner, "/game/glen/find", json!({"site":"pine_bough"})).await;
    assert_eq!(ready["progression"]["level"], 2);
    ready
}

async fn stock(app: &Application, owner: &TestResponse, state: &Value) {
    // Focus the long clock and ownership cases on actual trades and builds.
    update!(Homestead::query().filter(Homestead::code.eq(state["world"]["code"].as_str().unwrap())) {coins: 5000})
        .await
        .unwrap();
    for (kind, quantity) in [
        ("wood", 99),
        ("wood", 99),
        ("wood", 99),
        ("stone", 99),
        ("stone", 99),
        ("fiber", 99),
    ] {
        buy(app, owner, state, kind, quantity).await;
    }
}

async fn job(app: &Application) {
    app.job(AdvanceHomesteads).await.assert_succeeded();
}

async fn settled(app: &Application, owner: &TestResponse, free: &Value) -> Value {
    level_two(app, owner, free).await;
    stock(app, owner, free).await;
    let started = act(app, owner, CABIN, json!({})).await;
    let seconds = 72_000 / started["world"]["construction_rate"].as_i64().unwrap();
    assert_eq!(started["opening"]["construction_seconds"], seconds);
    app.travel(seconds.seconds());
    act(app, owner, "/game/cabin/upgrade", json!({"level":2})).await
}

async fn saw(app: &Application, owner: &TestResponse, units: i16) -> Value {
    let state = build(app, owner, "lumber_yard", 105, 79).await;
    app.travel((21_600 / state["world"]["construction_rate"].as_i64().unwrap()).seconds());
    let first = &state["production"]["yards"][0];
    let milling = act(app, owner, MILL, order(first, units)).await;
    app.travel((i64::from(units) * state["production"]["seconds_per_lumber"].as_i64().unwrap()).seconds());
    act(app, owner, PICK_UP, collect(&milling["production"]["yards"][0])).await
}

async fn fast_island(app: &Application, animal_rate: i16) -> TestResponse {
    let mut data = signup();
    data["construction_rate"] = json!(4);
    data["animal_rate"] = json!(animal_rate);
    let player = app.post("/game/register").json(data).await;
    player.assert_ok();
    player
}
