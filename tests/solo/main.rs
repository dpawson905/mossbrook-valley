#[path = "../support/fishing_clock.rs"]
mod fishing_clock;
#[path = "../support/mod.rs"]
mod support;
use fishing_clock::{after_bite, bite_time, current_fishing};

use app::models::User;
use laravel::testing::{TestResponse, prelude::*};
use serde_json::Value;

mod animals;
mod authority;
mod beds;
mod favors;
mod fishing;
mod furniture;
mod garden;
mod glen;
mod helper;
mod interior;
mod rain;
mod regrowth;
mod storage;
mod trade;
mod transplant;
mod treasure;
mod undo;
mod workshop;

const HOUR: i64 = 3600;
const DAY: i64 = 86_400;

async fn start(app: &Application) -> laravel::Result<(User, Value)> {
    let response = support::legacy(app).await;
    response.assert_ok();
    let snapshot = response.json();
    let player = User::find_or_fail(snapshot["player"]["id"].as_u64().unwrap()).await?;
    Ok((player, snapshot))
}

async fn post(app: &Application, player: &User, path: &str, input: Value) -> TestResponse {
    app.post(path).acting_as(player).json(input).await
}

async fn play(app: &Application, player: &User, path: &str, input: Value) -> Value {
    let response = post(app, player, path, input).await;
    response.assert_ok();
    let state = response.json();
    assert!(!state["message"].as_str().unwrap().is_empty());
    state
}

async fn home(app: &Application, player: &User) -> Value {
    let response = app.get("/game/home").acting_as(player).await;
    response.assert_ok();
    response.json()
}

fn at(items: &Value, x: i32, z: i32) -> &Value {
    items
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["x"] == x && row["z"] == z)
        .unwrap()
}

fn find<'a>(items: &'a Value, field: &str, value: &str) -> &'a Value {
    items
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row[field] == value)
        .unwrap()
}

fn amount(snapshot: &Value, kind: &str) -> i64 {
    find(&snapshot["inventory"], "kind", kind)["quantity"].as_i64().unwrap()
}

fn goal(snapshot: &Value, key: &str) -> u64 {
    find(&snapshot["world"]["goals"], "key", key)["progress"]
        .as_u64()
        .unwrap()
}
