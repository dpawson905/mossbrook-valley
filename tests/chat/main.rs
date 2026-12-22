mod friends;
mod groups;
mod lifecycle;
#[path = "../support/mod.rs"]
mod support;
mod validation;

use laravel::broadcast;
use laravel::testing::{TestResponse, prelude::*};
use serde_json::Value;

const SYNC: &str = "/game/chat/sync";
const SEND: &str = "/game/chat/messages";
const OFFER: &str = "/game/chat/friends";
const ACCEPT: &str = "/game/chat/friends/accept";
const UNFRIEND: &str = "/game/chat/friends/remove";
const CREATE: &str = "/game/chat/groups";
const ADD: &str = "/game/chat/groups/add";
const REMOVE: &str = "/game/chat/groups/remove";

struct Player {
    session: TestResponse,
    id: u64,
    name: String,
    screen: String,
    island: String,
    room: Value,
}

fn signup(name: &str) -> Value {
    json!({"name":name, "email":format!("{name}@example.test"), "password":format!("B7{}", laravel::str::random(22))})
}

impl Player {
    async fn new(app: &Application, name: &str) -> Self {
        let session = app.post("/game/register").json(signup(name)).await;
        session.assert_ok();
        Self::start(app, session, json!({})).await
    }

    async fn start(app: &Application, session: TestResponse, claim: Value) -> Self {
        let state = session.json();
        let play = app.post("/game/play").with_cookies_from(&session).json(claim).await;
        play.assert_ok();
        Self {
            session,
            id: state["player"]["id"].as_u64().unwrap(),
            name: state["player"]["display_name"].as_str().unwrap().into(),
            screen: play.json()["screen"].as_str().unwrap().into(),
            island: state["world"]["code"].as_str().unwrap().into(),
            room: state["social"]["room"].clone(),
        }
    }

    fn person(&self, online: bool) -> Value {
        json!({"id":self.id, "display_name":self.name, "online":online})
    }

    async fn post(&self, app: &Application, path: &str, body: Value) -> TestResponse {
        app.post(path)
            .with_cookies_from(&self.session)
            .header("X-Hearthstead-Play", &self.screen)
            .header("X-Hearthstead-Player", self.id.to_string())
            .header("X-Hearthstead-Island", &self.island)
            .json(body)
            .await
    }

    async fn chat(&self, app: &Application, path: &str, mut body: Value) -> TestResponse {
        body["room"] = self.room.clone();
        self.post(app, path, body).await
    }

    async fn act(&self, app: &Application, path: &str, body: Value) -> Value {
        self.chat(app, path, body).await.assert_ok().json()
    }

    async fn sync(&self, app: &Application) -> Value {
        self.act(app, SYNC, json!({})).await
    }

    async fn share(&mut self, app: &Application, mode: &str) -> Value {
        let response = self.post(app, "/game/privacy", json!({"privacy":mode})).await;
        let data = response.assert_ok().json();
        self.room = data["social"]["room"].clone();
        self.session = response;
        data["social"].clone()
    }

    async fn visit(&mut self, app: &Application, host: &Player) {
        self.post(app, "/game/visit", json!({"room":host.room}))
            .await
            .assert_ok();
        self.room = host.room.clone();
    }

    async fn leave(&mut self, app: &Application) {
        self.post(app, "/game/visit/leave", json!({"room":self.room}))
            .await
            .assert_ok();
        self.room = self.session.json()["social"]["room"].clone();
    }

    async fn change_island(&mut self, app: &Application, path: &str, body: Value) {
        let response = self.post(app, path, body).await;
        let state = response.assert_ok().json();
        self.island = state["world"]["code"].as_str().unwrap().into();
        self.room = state["social"]["room"].clone();
        self.session = response;
    }
}

fn island(body: &str) -> Value {
    json!({"kind":"island", "body":body})
}

fn direct(target: &Player, body: &str) -> Value {
    json!({"kind":"individual", "player_id":target.id, "body":body})
}

async fn befriend(app: &Application, a: &Player, b: &Player) {
    a.sync(app).await;
    let code = b.sync(app).await;
    a.act(app, OFFER, json!({"code":code["code"]})).await;
    b.act(app, ACCEPT, json!({"player_id":a.id})).await;
}

#[laravel::test]
async fn only_a_registered_controlling_screen_can_read_or_write_chat(app: Application) {
    let unknown = json!({"room":laravel::str::uuid()});
    app.post(SYNC).json(&unknown).await.assert_unauthorized();
    let demo = app.post("/game/session").json(json!({})).await;
    let guest = support::legacy(&app).await;
    for session in [&demo, &guest] {
        app.post(SYNC)
            .with_cookies_from(session)
            .json(&unknown)
            .await
            .assert_forbidden();
    }
    let registered = app.post("/game/register").json(signup("River")).await;
    let home = json!({"room":registered.json()["social"]["room"]});
    app.post(SYNC)
        .with_cookies_from(&registered)
        .json(&home)
        .await
        .assert_forbidden();
    let player = Player::start(&app, registered, json!({})).await;
    app.post(SYNC)
        .with_cookies_from(&player.session)
        .json(&home)
        .await
        .assert_conflict();
    player.post(&app, SYNC, unknown).await.assert_forbidden();
    player.chat(&app, SEND, island("queued")).await.assert_conflict();
    app.assert_database_count("chat_presences", 0).await;
    let result = player.post(&app, SYNC, home).await;
    let state = result
        .assert_ok()
        .assert_header_contains("cache-control", "no-store")
        .json();
    assert_eq!(state["code"].as_str().unwrap().len(), 16);
    assert_eq!(
        state,
        json!({
            "code":state["code"], "here":[], "friends":[], "incoming":[], "outgoing":[], "groups":[], "messages":[]
        })
    );
    assert_eq!(player.sync(&app).await, state);
}

#[laravel::test]
async fn island_deliveries_are_only_for_players_here_when_sent_and_private_replies_stay_private(app: Application) {
    app.freeze_second();
    let mut host = Player::new(&app, "River").await;
    let mut guest = Player::new(&app, "June").await;
    let mut late = Player::new(&app, "Maple").await;
    let social = host.share(&app, "public").await;
    host.sync(&app).await;
    guest.sync(&app).await;
    late.sync(&app).await;
    let home = guest.room.clone();
    guest.visit(&app, &host).await;
    guest.post(&app, SYNC, json!({"room":home})).await.assert_forbidden();
    assert_eq!(guest.sync(&app).await["here"], json!([host.person(true)]));
    assert_eq!(host.sync(&app).await["here"], json!([guest.person(true)]));
    let events = broadcast::fake();
    let sent = guest.act(&app, SEND, island("   Hello 🌱  ")).await;
    let first = &sent["messages"][0];
    assert_eq!(
        first,
        &json!({
            "id":first["id"], "kind":"island", "sender_id":guest.id, "display_name":guest.name,
            "player_id":null, "group_id":null, "body":"Hello 🌱", "at_ms":laravel::now().timestamp().as_millisecond()
        })
    );
    assert_eq!(host.sync(&app).await["messages"], sent["messages"]);
    assert_eq!(late.sync(&app).await["messages"], json!([]));
    late.visit(&app, &host).await;
    assert_eq!(late.sync(&app).await["messages"], json!([]));
    let reply = host.act(&app, SEND, direct(&guest, "Only you")).await;
    assert_eq!(reply["messages"][1]["player_id"], guest.id);
    let received = guest.sync(&app).await;
    assert_eq!(received["messages"][1]["player_id"], host.id);
    assert_eq!(received["messages"][1]["kind"], "individual");
    assert_eq!(received["messages"][1]["body"], "Only you");
    assert_eq!(late.sync(&app).await["messages"], json!([]));
    let changes = events.broadcast_named("chat.changed");
    assert_eq!(changes.len(), 4);
    assert_eq!(
        changes[0].channels,
        [format!("presence-{}", social["channel"].as_str().unwrap())]
    );
    for id in [host.id, guest.id] {
        assert!(
            changes[1..3]
                .iter()
                .any(|event| event.channels == [format!("private-farmer.{id}")])
        );
    }
    assert_eq!(changes[3].channels, [format!("private-farmer.{}", guest.id)]);
    assert!(changes.iter().all(|event| event.payload == json!({})));

    guest.leave(&app).await;
    assert_eq!(host.sync(&app).await["here"], json!([late.person(true)]));
    host.chat(&app, SEND, direct(&guest, "Missed")).await.assert_forbidden();
    guest.visit(&app, &host).await;
    assert_eq!(guest.sync(&app).await["messages"], json!([]));
    let later = late.act(&app, SEND, island("Welcome back")).await;
    assert_eq!(guest.sync(&app).await["messages"], later["messages"]);
}
