mod support;

use app::models::{Homestead, User};
use laravel::model::update;
use laravel::testing::prelude::*;

fn database_sessions() -> Application {
    app::testing::configure()
        .with_envs([("SESSION_DRIVER", "database"), ("SESSION_LIFETIME", "30")])
        .create()
}

#[laravel::test(app = database_sessions)]
async fn the_remember_cookie_restores_progress_after_the_database_session_expires(app: Application) {
    app::testing::sunny_start(&app);
    let start = support::legacy(&app).await;
    start.assert_ok();
    let change = app
        .post("/game/profile")
        .with_cookies_from(&start)
        .json(json!({ "display_name": "Rowan", "farm_name": "Orchard View" }))
        .await;
    change.assert_ok();
    app.assert_database_count("sessions", 1).await;
    app.travel(31.minutes());
    let restored = app
        .post("/game/session")
        .with_cookies_from(&start)
        .json(json!({}))
        .await;
    restored
        .assert_ok()
        .assert_json_path("player", &change.json()["player"])
        .assert_json_path("world.code", &change.json()["world"]["code"])
        .assert_json_path("world.name", "Orchard View")
        .assert_json_path("crops", &change.json()["crops"]);
    app.assert_database_count("homesteads", 1).await;
    app.assert_database_count("users", 1).await;
}

#[laravel::test]
async fn duplicate_starts_reuse_the_server_key_but_ignore_a_client_supplied_key(app: Application) {
    app.freeze_second();
    let key = laravel::str::uuid();
    let initial_session = json!({ "new_player_key": key });
    let first = app
        .post("/game/session")
        .with_session(initial_session.clone())
        .json(json!({}))
        .await;
    first.assert_ok().assert_session_missing("new_player_key");
    app.post("/game/session")
        .with_session(initial_session)
        .json(json!({}))
        .await
        .assert_ok()
        .assert_exact_json(first.json());
    app.assert_database_count("users", 1).await;
    app.assert_database_count("homesteads", 1).await;
    let different = app
        .post("/game/session")
        .json(json!({ "guest_key": key, "new_player_key": key, "user_id": first.json()["player"]["id"] }))
        .await;
    different.assert_ok();
    assert_ne!(first.json()["world"]["code"], different.json()["world"]["code"]);
    app.assert_database_count("homesteads", 2).await;
}

#[laravel::test]
async fn invalid_bodies_cannot_start_a_game_and_invalid_fields_return_json_without_accept(app: Application) {
    app.post("/game/session")
        .header("content-type", "application/json")
        .body("{")
        .await
        .assert_bad_request()
        .assert_header_contains("content-type", "application/json");
    app.post("/game/session").json(json!([])).await.assert_bad_request();
    app.post("/game/session")
        .form([("display_name", "Rowan")])
        .await
        .assert_status(415);
    app.post("/game/login")
        .header("content-type", "application/json")
        .body("{}")
        .await
        .assert_unprocessable()
        .assert_header_missing("location")
        .assert_header_contains("content-type", "application/json")
        .assert_invalid(&["email", "password"]);
    app.assert_database_count("users", 0).await;
}

#[laravel::test]
async fn a_legacy_guest_keeps_one_persistent_private_home(app: Application) -> laravel::Result<()> {
    app.freeze_second();
    let start = support::legacy(&app).await;
    start
        .assert_ok()
        .assert_header_contains("cache-control", "no-store")
        .assert_cookie_present("remember_web")
        .assert_cookie_present("XSRF-TOKEN")
        .assert_json(json!({
            "server_time": laravel::now().timestamp().as_second(),
            "player": { "is_guest": true, "display_name": "Farmer", "two_factor_enabled": false, "can_invite": false },
            "world": { "layout":"classic", "width": 112, "depth": 96, "island": true, "ocean_z": 95, "privacy": "private", "coins": 350, "cabin_level": 1 },
            "glen": { "width": 24, "depth": 24 }
        }))
        .assert_exact_json_structure(json!({
            "server_time": null,
            "opening": null,
            "island_count": null,
            "bin": ["revision","items"],
            "community": ["role","founder_id", {
                "members": {"*":["site","cabin_level","building", {
                    "player":["id","display_name",{"avatar":["coat","hat","skin"]}],
                    "entrance":["x","z"],"yard":["x","z","width","depth"]
                }]}
            }],
            "social": ["room", "channel", "inbox", "invite_code", "latest_note_id"],
            "player": ["id", "display_name", "is_guest", "two_factor_enabled", "can_invite", { "avatar": ["coat", "hat", "skin"] }],
            "progression": ["level", "completed_goals", "next_level_at", "remaining"],
            "helper": ["name","required_level","price","hired_at","collect","water","water_delay_seconds","eggs","milk","watered"],
            "neighbors": {"*": ["id","name","role","roaming","met","request_line","memory", {
                "favor": ["id","neighbor","fulfilled","available_at","coins",{
                    "input":["kind","quantity"],"reward":["kind","quantity"]
                }]
            }]},
            "glen": ["width","depth", {
                "sites": {"*":["site","x","z","found_at","find"]},
                "bundle": ["site","x","z","day","changes_at","collected_at",{"items":{"*":["kind","quantity"]}}],
                "stones": ["x","z","symbols","hint","ready","solved_at","reward"]
            }],
            "world": [
                "layout", "slot", "construction_rate", "crop_rate", "animal_rate", "shoals",
                "code", "name", "width", "depth", "island", "ocean_z", "privacy", "coins", "cabin_level", "unlocks", "weather", "weather_changes_at", "season", "festival",
                {
                    "goals": { "*": ["key", "label", "progress", "target"] },
                    "owner_spawn": ["x", "z"],
                    "visitor_spawn": ["x", "z"],
                    "merchant_sites": { "*": ["x", "z"] },
                    "water": { "*": ["x", "z"] },
                    "side_water": { "*": ["x", "z"] },
                    "bridge": { "*": ["x", "z"] },
                    "landmarks": { "*": ["id", "name", "x", "z"] },
                    "terraces": { "*": ["x", "z", "width", "depth", "height"] },
                    "reserved": { "*": ["x", "z"] }
                }
            ],
            "build_catalog": null,
            "cabin_upgrades": { "*": [
                "id", "name", "description", "level", { "cost": ["wood", "stone", "fiber", "coins"] }
            ] },
            "interior": ["width","depth","limit","revision",{
                "entrance": ["x","z"],
                "fireplace": {"*":["x","z"]},
                "reserved": {"*":["x","z"]},
                "catalog": {"*":["id","name","coins","width","depth","required_cabin_level","required_level","required_goal","floor","unlocked"]},
                "pieces": {"*":["id","kind","x","z","rotation"]}
            }],
            "objects": { "*": [
                "id", "owner_id", "kind", "x", "z", "width", "depth", "rotation", "movable", "removable", "lit", "gather",
                { "refund": ["wood", "stone", "fiber", "coins"] }
            ] },
            "crops": { "*": ["id", "owner_id", "kind", "x", "z", "planted_at", "ready_at", "watered", "rain_watered", "water_due_at", "ripe", "regrowth_at", "visitor_boosted"] },
            "orchard": { "*": ["id", "owner_id", "kind", "x", "z", "planted_at", "ready_at", "watered", "rain_watered", "water_due_at", "ripe", "regrowth_at", "visitor_boosted"] },
            "crop_catalog": { "*": [
                "kind", "name", "seed", "seed_quantity", "produce", "yield_quantity", "duration_seconds",
                "water_bonus_seconds", "visitor_bonus_seconds", "minimum_seconds", "regrowth"
            ] },
            "animals": { "*": ["id", "owner_id", "kind", "name", "color", "mode", "x", "z", "available", "next_drop_at", "petted_at"] },
            "production": ["wood_per_lumber", "seconds_per_lumber", "max_batch", "barn_seconds", "yards"],
            "animal_catalog": { "*": ["kind", "price", "sale_price", "colors", "modes", "produce", "interval_seconds", "per_coop", "per_barn", "owned", "capacity"] },
            "merchant": ["id", "name", "starts_at", "ends_at", {
                "hours": ["time_zone", "opens_at", "closes_at", "next_opens_at"],
                "offers": {"*": ["kind","name","category","buy","sell","featured","unlock"]}
            }],
            "recipes": {"*": ["kind", "name", {"ingredients": {"*": ["kind","quantity"]}}]},
            "fishing": ["rod", "server_time_ms", "cast", "latest_catch", "hint", "reward", {
                "skill": ["level","catches","next_at","rare_bonus"],
                "journal":{"*":["kind","name","habitat","season","caught","best_cm"]}
            }],
            "treasure": ["day","changes_at","total","latest_find",{
                "collection": {"*":["kind","name","count","first_found_at","last_found_at"]},
                "spots": {"*":["x","z","area","landmark","collected"]}
            }],
            "mini_golf": ["rounds","best"],
            "inventory": { "*": ["kind", "quantity"] },
            "storage": ["slots", "stack_size", "used", "chest"],
            "workshop": ["has_workbench", {
                "recipes": {"*": ["id","name","owned","available",{"cost":["wood","stone","fiber","coins"]}]}
            }],
            "harvested_crops": null
        }))
        .assert_json_count_at("objects", 300)
        .assert_json_count_at("treasure.spots", 14)
        .assert_json_count_at("crops", 22)
        .assert_json_count_at("orchard", 11)
        .assert_json_count_at("animals", 2);

    let snapshot = start.json();
    for plan in snapshot["build_catalog"].as_array().unwrap() {
        let fields = [
            "id",
            "name",
            "width",
            "depth",
            "required_cabin_level",
            "required_level",
            "unlock_source",
            "cost",
        ];
        assert!(fields.iter().all(|key| plan.get(key).is_some()));
        assert_eq!(
            plan.as_object().unwrap().len(),
            fields.len() + usize::from(plan.get("portable").is_some())
        );
        let cost = plan["cost"].as_object().unwrap();
        let mut keys = vec!["wood", "stone", "fiber", "coins"];
        if plan["id"] == "barn" || plan["id"] == "mini_golf" {
            keys.push("lumber");
        }
        assert_eq!(cost.len(), keys.len());
        assert!(keys.iter().all(|k| cost[*k].is_u64()));
    }
    let user = User::find_or_fail(snapshot["player"]["id"].as_u64().unwrap()).await?;
    assert!(user.is_guest() && user.remember_token.is_some());
    assert!(user.email.is_none() && user.password.is_none());
    let mut home = Homestead::owned_by(&user).await?;
    assert_eq!(home.code.len(), 12);
    assert_eq!(snapshot["world"]["code"], home.code);

    app.get("/game/home")
        .with_cookies_from(&start)
        .await
        .assert_ok()
        .assert_exact_json(&snapshot);
    app.get("/game/home")
        .cookie("remember_web", start.cookie("remember_web").unwrap())
        .await
        .assert_ok()
        .assert_exact_json(&snapshot);

    update!(home { coins: 217 }).await?;
    let resumed = app
        .post("/game/session")
        .with_cookies_from(&start)
        .json(json!({}))
        .await;
    let mut expected = snapshot;
    expected["world"]["coins"] = json!(217);
    resumed.assert_ok().assert_exact_json(expected);
    app.assert_database_count("users", 1).await;
    app.assert_database_count("homesteads", 1).await;
    Ok(())
}

#[laravel::test]
async fn a_player_without_a_world_can_start_it_once(app: Application) -> laravel::Result<()> {
    let player = User::factory().create().await?;
    app.get("/game/home").acting_as(&player).await.assert_not_found();
    app.assert_database_count("homesteads", 0).await;
    let start = app.post("/game/session").acting_as(&player).json(json!({})).await;
    start.assert_ok().assert_json_path("player.is_guest", false);
    app.post("/game/session")
        .acting_as(&player)
        .json(json!({}))
        .await
        .assert_ok()
        .assert_json_path("world.code", &start.json()["world"]["code"]);
    app.assert_database_count("users", 1).await;
    app.assert_database_count("homesteads", 1).await;
    Ok(())
}

#[laravel::test]
async fn personal_game_routes_require_authentication_even_without_an_accept_header(app: Application) {
    app.get("/game/home")
        .await
        .assert_unauthorized()
        .assert_header_contains("content-type", "application/json");
    for route in [
        "/game/profile",
        "/game/claim",
        "/game/logout",
        "/game/place",
        "/game/relocate",
        "/game/remove",
        "/game/cabin/upgrade",
    ] {
        app.post(route)
            .json(json!({}))
            .await
            .assert_unauthorized()
            .assert_header_contains("content-type", "application/json");
    }
    app.assert_database_count("users", 0).await;
}

#[laravel::test]
async fn unknown_game_routes_and_wrong_methods_return_json_errors(app: Application) {
    app.get("/game/missing")
        .await
        .assert_not_found()
        .assert_header_contains("content-type", "application/json")
        .assert_exact_json_structure(json!(["message"]));
    app.get("/game/register")
        .await
        .assert_status(405)
        .assert_header_contains("content-type", "application/json")
        .assert_exact_json_structure(json!(["message"]));
    app.assert_database_count("users", 0).await;
}
