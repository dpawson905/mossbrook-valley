use super::{
    castaway::*,
    construction::{fund, prepared},
    *,
};

mod authority;
mod camps;
mod donations;
mod fishing;
mod garden;
mod maps;
mod membership;
mod packing;

const INVITES: &str = "/game/residents/invitations";
const PREVIEW: &str = "/game/residents/preview";
const JOIN: &str = "/game/residents/join";
const SELECT: &str = "/game/islands/select";
const PACK: &str = "/game/residents/pack";
const RESTORE: &str = "/game/residents/restore";
const BIN: &str = "/game/donations";

fn escaped(fishing: &Value) -> Value {
    let mut expected = current_fishing(fishing);
    assert_eq!(expected["cast"]["outcome"], "waiting");
    assert!(expected["server_time_ms"].as_i64().unwrap() >= expected["cast"]["reel_until_ms"].as_i64().unwrap());
    expected["cast"]["outcome"] = json!("miss");
    expected["cast"]["expired"] = json!(true);
    expected
}

pub(super) fn presence(state: &Value) -> String {
    format!("presence-{}", state["social"]["channel"].as_str().unwrap())
}

async fn subscribe(app: &Application, player: &TestResponse, channel: &str) -> TestResponse {
    post(
        app,
        player,
        "/broadcasting/auth",
        json!({"channel_name":channel,"socket_id":"1234.978"}),
    )
    .await
}

fn profile(name: &str) -> Value {
    let mut input = signup();
    input["name"] = json!(name);
    input["email"] = json!(format!("{name}@example.test"));
    input
}

pub(super) async fn account(app: &Application, name: &str) -> TestResponse {
    let user = app.post("/game/register").json(profile(name)).await;
    user.assert_ok();
    user
}

async fn get(app: &Application, p: &TestResponse, path: &str) -> TestResponse {
    app.get(path)
        .with_cookies_from(p)
        .header("X-Hearthstead-Island", p.json()["world"]["code"].as_str().unwrap())
        .await
}

async fn issue(app: &Application, host: &TestResponse) -> Value {
    let invite = on_island(app, host, INVITES, json!({})).await;
    invite
        .assert_ok()
        .assert_header_contains("cache-control", "no-store")
        .assert_exact_json_structure(json!(["token", "expires_at", "id"]));
    invite.json()
}

fn key(invite: &Value) -> Value {
    json!({"token":invite["token"]})
}
fn board(invite: &Value, site: &str) -> Value {
    json!({"token":invite["token"],"site":site})
}
pub(super) fn pack(room: &Value, member: &TestResponse) -> Value {
    json!({"room":room,"player_id":id(member),"confirm":true})
}

pub(super) async fn join(app: &Application, host: &TestResponse, player: &TestResponse, site: &str) -> TestResponse {
    let offer = issue(app, host).await;
    let moved = on_island(app, player, JOIN, board(&offer, site)).await;
    moved
        .assert_ok()
        .assert_json_path("community.role", "resident")
        .assert_json_path("opening.site", site);
    moved
}

fn mine<'a>(state: &'a Value, list: &str, kind: &str) -> &'a Value {
    state[list]
        .as_array()
        .unwrap()
        .iter()
        .find(|o| o["kind"] == kind && o["owner_id"] == state["player"]["id"])
        .unwrap()
}

pub(super) async fn resident_bench(app: &Application, member: &TestResponse) -> Value {
    let start = member.json();
    let site = start["opening"]["sites"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["id"] == start["opening"]["site"])
        .unwrap();
    build_bench(app, member, &start, site).await
}

#[laravel::test]
async fn a_shared_island_is_one_landscape_with_independent_camps_and_personal_slots(app: Application) {
    app::testing::sunny_start(&app);
    let mut first = profile("Rae");
    first["construction_rate"] = json!(4);
    first["crop_rate"] = json!(4);
    first["island_name"] = json!("Kingfisher");
    let founder = app.post("/game/register").json(first).await;
    founder.assert_ok();
    let player = account(&app, "Jules").await;
    on_island(&app, &founder, INVITES, json!({}))
        .await
        .assert_unprocessable();
    let ground = pitch(&app, &founder, "willow").await;
    let invite = issue(&app, &founder).await;
    let preview = act(&app, &player, PREVIEW, key(&invite)).await;
    assert_eq!(preview["name"], "Kingfisher");
    assert_eq!(preview["founder"]["id"], id(&founder));
    assert_eq!(preview["returning"], false);
    assert_eq!(
        preview["sites"].as_array().unwrap().as_slice(),
        &ground["opening"]["sites"].as_array().unwrap()[1..]
    );
    for private in ["world", "code", "inventory", "goals", "id", "room"] {
        assert!(preview.get(private).is_none())
    }
    on_island(&app, &player, JOIN, board(&invite, "willow"))
        .await
        .assert_unprocessable()
        .assert_invalid(&["site"]);
    let events = laravel::broadcast::fake();
    let member = on_island(&app, &player, JOIN, board(&invite, "grove")).await;
    member
        .assert_ok()
        .assert_json_path("world.slot", 4)
        .assert_json_path("world.coins", 0)
        .assert_json_path("world.cabin_level", 0)
        .assert_json_path("opening.phase", "workbench")
        .assert_json_path("opening.construction_seconds", 18_000)
        .assert_json_path("island_count", 1)
        .assert_json_count_at("animals", 0)
        .assert_json_count_at("inventory", 7)
        .assert_json_count_at("community.members", 2)
        .assert_json_path("community.role", "resident");
    let state = member.json();
    assert_eq!(state["world"]["name"], "Kingfisher");
    for k in ["construction_rate", "crop_rate", "animal_rate", "weather", "season"] {
        assert_eq!(state["world"][k], ground["world"][k]);
    }
    assert_eq!(state["inventory"], ground["inventory"]);
    assert_eq!(state["opening"]["kit"], ground["opening"]["kit"]);
    assert_eq!(state["social"]["room"], ground["social"]["room"]);
    assert!(state["social"]["inbox"].is_null());
    assert!(state["interior"].is_null());
    assert_ne!(state["world"]["code"], ground["world"]["code"]);
    assert_eq!(
        state["objects"].as_array().unwrap().len(),
        ground["objects"].as_array().unwrap().len() + 2
    );
    assert_eq!(mine(&state, "objects", "tent")["x"], 35);
    assert_eq!(state["world"]["owner_spawn"], json!({"x":40,"z":12}));
    let updates = events.broadcast_named("world.changed");
    assert_eq!(updates.len(), 1);
    assert_eq!(updates[0].payload, json!({}));
    assert_eq!(
        updates[0].channels,
        [format!("presence-{}", ground["social"]["channel"].as_str().unwrap())]
    );

    let fresh = home(&app, &founder).await.json();
    assert_eq!(fresh["community"]["members"], state["community"]["members"]);
    let free = resident_bench(&app, &member).await;
    let latest = home(&app, &founder).await.json();
    let bench = mine(&free, "objects", "workbench");
    let other = at(&latest["objects"], bench);
    assert_eq!(other["id"], bench["id"]);
    assert_eq!(other["owner_id"], id(&member));
    assert!(other.get("refund").is_none());
    assert_eq!(latest["workshop"]["has_workbench"], false);
    assert_eq!(latest["opening"]["phase"], "workbench");
    assert_eq!(latest["inventory"], ground["inventory"]);
    assert_eq!(free["workshop"]["has_workbench"], true);
    let saves = get(&app, &member, "/game/islands").await;
    saves
        .assert_ok()
        .assert_json_count_at("islands", 1)
        .assert_json_count_at("shared", 1)
        .assert_json_path("shared.0.selected", true)
        .assert_json_path("shared.0.phase", "free")
        .assert_json_path("shared.0.founder.id", id(&founder));
    let back = on_island(&app, &member, SELECT, json!({"slot":1})).await;
    back.assert_ok()
        .assert_json_path("opening.phase", "cinematic")
        .assert_json_path("world.code", &player.json()["world"]["code"]);
    let new = on_island(&app, &back, "/game/islands", json!({"slot":2,"name":"New Island"})).await;
    new.assert_ok().assert_json_path("island_count", 2);
    on_island(&app, &new, SELECT, json!({"slot":4}))
        .await
        .assert_ok()
        .assert_json_path("world.code", &state["world"]["code"])
        .assert_json_path("workshop.has_workbench", true);
    app.assert_database_count("homesteads", 4).await;
}
