use app::models::{Homestead, User};
use laravel::testing::{TestResponse, prelude::*};
use serde_json::Value;

#[path = "../support/fishing_clock.rs"]
mod fishing_clock;
use fishing_clock::{after_bite, bite_time, current_fishing};

mod castaway;
mod construction;
mod demos;
mod garden;
mod invitations;
mod islands;
mod living;
mod manager;
mod play;
mod production;
mod rates;
mod registration;
mod sites;
#[path = "../support/mod.rs"]
mod support;
mod valley;

fn signup() -> Value {
    json!({
        "name": "  Willow  ",
        "email": "  Willow@Example.Test  ",
        "password": format!("A7{}", laravel::str::random(26))
    })
}

async fn post(app: &Application, session: &TestResponse, path: &str, body: Value) -> TestResponse {
    app.post(path).with_cookies_from(session).json(body).await
}

async fn on_island(app: &Application, owner: &TestResponse, path: &str, body: Value) -> TestResponse {
    app.post(path)
        .with_cookies_from(owner)
        .header("X-Hearthstead-Player", id(owner).to_string())
        .header("X-Hearthstead-Island", owner.json()["world"]["code"].as_str().unwrap())
        .json(body)
        .await
}

async fn home(app: &Application, owner: &TestResponse) -> TestResponse {
    let state = app.get("/game/home").with_cookies_from(owner).await;
    state.assert_ok();
    state
}

async fn register(app: &Application) -> TestResponse {
    let result = app.post("/game/register").json(signup()).await;
    result.assert_ok();
    result
}

fn id(response: &TestResponse) -> u64 {
    response.json()["player"]["id"].as_u64().unwrap()
}
