#[path = "../support/fishing_clock.rs"]
mod fishing_clock;
#[path = "../support/mod.rs"]
mod support;
use fishing_clock::{after_bite, bite_time, current_fishing};

use laravel::broadcast;
use laravel::testing::{TestResponse, prelude::*};
use serde_json::Value;

mod access;
mod authority;
mod garden;
mod interactions;
mod signals;
mod waterways;

async fn start(app: &Application) -> TestResponse {
    let response = support::legacy(app).await;
    response.assert_ok();
    response
}

async fn post(app: &Application, session: &TestResponse, path: &str, body: Value) -> TestResponse {
    app.post(path).with_cookies_from(session).json(body).await
}

async fn play(app: &Application, session: &TestResponse, path: &str, body: Value) -> Value {
    let response = post(app, session, path, body).await;
    response.assert_ok();
    response.json()
}

async fn get(app: &Application, session: &TestResponse, path: &str) -> Value {
    let response = app.get(path).with_cookies_from(session).await;
    response.assert_ok();
    response.json()
}

async fn sharing(app: &Application, owner: &TestResponse, mode: &str) -> Value {
    play(app, owner, "/game/privacy", json!({"privacy":mode})).await
}

async fn join(app: &Application, player: &TestResponse, home: &Value) -> TestResponse {
    let input = match home["world"]["privacy"].as_str().unwrap() {
        "public" => json!({"room":home["social"]["room"]}),
        "code" => json!({"code":home["social"]["invite_code"]}),
        _ => panic!("Cannot join a private homestead"),
    };
    let response = post(app, player, "/game/visit", input).await;
    response.assert_ok();
    response
}

fn public(state: &Value) -> Value {
    let player = &state["player"];
    json!({"id":player["id"], "display_name":player["display_name"], "avatar":player["avatar"]})
}

fn visiting_player(state: &Value) -> Value {
    let mut player = public(state);
    player["is_guest"] = state["player"]["is_guest"].clone();
    player
}

fn room(state: &Value) -> Value {
    json!({"room":state["social"]["room"]})
}

fn channel(state: &Value) -> String {
    format!("presence-{}", state["social"]["channel"].as_str().unwrap())
}

fn inbox(state: &Value) -> String {
    format!("private-{}", state["social"]["inbox"].as_str().unwrap())
}

fn at(items: &Value, x: i32, z: i32) -> &Value {
    items
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["x"] == x && row["z"] == z)
        .unwrap()
}

fn find<'a>(items: &'a Value, key: &str, value: &str) -> &'a Value {
    items.as_array().unwrap().iter().find(|row| row[key] == value).unwrap()
}

fn progress(state: &Value, key: &str) -> u64 {
    find(&state["world"]["goals"], "key", key)["progress"].as_u64().unwrap()
}
