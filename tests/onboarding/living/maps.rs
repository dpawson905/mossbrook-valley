use super::*;
use crate::{
    sites::{clear_paths, tile},
    valley::{HEADER, register_valley},
};
use app::jobs::AdvanceHomesteads;

fn same_geography(a: &Value, b: &Value) {
    for field in [
        "layout",
        "water",
        "side_water",
        "bridge",
        "visitor_spawn",
        "merchant_sites",
        "terraces",
        "ocean_z",
    ] {
        assert_eq!(a["world"][field], b["world"][field], "{field}");
    }
}

#[laravel::test]
async fn all_six_camps_share_one_walkable_valley_even_for_a_classic_visitor(app: Application) {
    app::testing::sunny_start(&app);
    let host = register_valley(&app, signup()).await;
    let pitched = act(&app, &host, TENT, json!({"site":"willow"})).await;
    let founder = build_bench(&app, &host, &pitched, &pitched["opening"]["sites"][0]).await;
    let sites = founder["opening"]["sites"].as_array().unwrap();
    for (i, site) in sites.iter().enumerate().skip(1) {
        let person = account(&app, &format!("Hiker{i}")).await;
        assert_eq!(person.json()["world"]["layout"], "classic");
        let invitation = issue(&app, &host).await;
        let preview = act(&app, &person, PREVIEW, key(&invitation)).await;
        assert_eq!(preview["sites"][0], *site);
        let moving = app
            .post(JOIN)
            .with_cookies_from(&person)
            .header(HEADER, "classic")
            .header("X-Hearthstead-Player", id(&person).to_string())
            .header("X-Hearthstead-Island", person.json()["world"]["code"].as_str().unwrap())
            .json(board(&invitation, site["id"].as_str().unwrap()))
            .await;
        moving
            .assert_ok()
            .assert_json_path("opening.phase", "workbench")
            .assert_json_path("opening.kit", &founder["opening"]["kit"])
            .assert_json_path("community.role", "resident")
            .assert_json_count_at("community.members", i + 1);
        let state = moving.json();
        same_geography(&state, &founder);
        assert_eq!(state["inventory"], pitched["inventory"]);
        assert_eq!(state["world"]["coins"], 0);
        assert_eq!(state["community"]["members"][i]["entrance"], site["entrance"]);
        assert_eq!(tile(mine(&state, "objects", "tent")), tile(site));
        assert_eq!(tile(mine(&state, "objects", "chest")), tile(&site["chest"]));
        assert_eq!(state["world"]["starter_garden"], site["garden"]);
        let own = resident_bench(&app, &moving).await;
        assert_eq!(tile(mine(&own, "objects", "workbench")), tile(&site["bench"]));
        let garden = &site["garden"];
        on_island(&app, &host, "/game/till", garden.clone())
            .await
            .assert_unprocessable()
            .assert_invalid(&["position"]);
        act(
            &app,
            &moving,
            "/game/plant",
            json!({"kind":"carrot","x":garden["x"],"z":garden["z"],"till":true}),
        )
        .await;
    }
    let shared = act(&app, &host, "/game/privacy", json!({"privacy":"public"})).await;
    clear_paths(&shared);
    assert_eq!(shared["crops"].as_array().unwrap().len(), 5);
    assert_eq!(shared["treasure"]["spots"].as_array().unwrap().len(), 14);
    assert_eq!(shared["community"]["members"].as_array().unwrap().len(), 6);
    for (kind, expected) in [
        ("tent", 6),
        ("chest", 6),
        ("workbench", 6),
        ("fallen_timber", 23),
        ("fir", 73),
    ] {
        assert_eq!(
            shared["objects"]
                .as_array()
                .unwrap()
                .iter()
                .filter(|o| o["kind"] == kind)
                .count(),
            expected
        );
    }
    let guest = support::legacy(&app).await;
    let room = json!({"room":shared["social"]["room"]});
    let view = act(&app, &guest, "/game/visit", room.clone()).await;
    same_geography(&view, &shared);
    assert_eq!(view["world"]["landmarks"], shared["world"]["landmarks"]);
    assert_eq!(view["community"]["members"], shared["community"]["members"]);
    assert_eq!(
        view["objects"].as_array().unwrap().len(),
        shared["objects"].as_array().unwrap().len()
    );
    for private in [
        "inventory",
        "opening",
        "treasure",
        "fishing",
        "storage",
        "interior",
        "workshop",
    ] {
        assert!(view.get(private).is_none());
    }
    for private in ["code", "coins", "goals", "starter_garden"] {
        assert!(view["world"].get(private).is_none());
    }
    let bench = mine(&shared, "objects", "workbench");
    on_island(&app, &guest, "/game/remove", json!({"id":bench["id"]}))
        .await
        .assert_not_found();
    on_island(&app, &guest, "/game/fishing/cast", json!({"x":25,"z":74}))
        .await
        .assert_unprocessable();
    let refresh = act(&app, &guest, "/game/visit/refresh", room.clone()).await;
    same_geography(&refresh, &shared);
    act(&app, &guest, "/game/visit/leave", room).await;
    home(&app, &guest).await.assert_json_path("world.layout", "classic");
}

#[laravel::test]
async fn a_packed_valley_camp_keeps_its_map_crops_deadlines_and_line_on_return(app: Application) {
    app::testing::sunny_start(&app);
    let mut settings = signup();
    for rate in ["construction_rate", "crop_rate", "animal_rate"] {
        settings[rate] = json!(4);
    }
    let host = register_valley(&app, settings).await;
    let founder = act(&app, &host, TENT, json!({"site":"pond"})).await;
    let player = account(&app, "Moss").await;
    let member = join(&app, &host, &player, "grove").await;
    let free = resident_bench(&app, &member).await;
    fund(&app, &member, &free).await;
    let carrot = act(
        &app,
        &member,
        "/game/plant",
        json!({"x":28,"z":11,"kind":"carrot","till":true}),
    )
    .await;
    let now = carrot["server_time"].as_i64().unwrap();
    assert_eq!(carrot["crops"][0]["ready_at"], now + 72 * 3600 / 4);
    act(
        &app,
        &member,
        "/game/fishing/cast",
        json!({"x":0,"z":16,"shore":"west"}),
    )
    .await;
    let started = act(&app, &member, CABIN, json!({})).await;
    assert_eq!(started["opening"]["construction_ready_at"], now + 18_000);
    let grove = &started["community"]["members"][1];
    assert_eq!(grove["site"], "grove");
    assert_eq!(grove["cabin_started_at"], now);
    assert_eq!(grove["cabin_ready_at"], now + 18_000);
    assert_eq!(started["opening"]["harvest_rewards"], true);
    assert!(grove.get("opening").is_none() && grove.get("harvest_rewards").is_none());
    home(&app, &host).await.assert_json_path("community.members.1", grove);
    let left = on_island(&app, &member, PACK, pack(&founder["social"]["room"], &member)).await;
    left.assert_ok()
        .assert_json_path("world.layout", "classic")
        .assert_json_path("opening.phase", "cinematic");
    assert_eq!(left.json()["world"]["code"], player.json()["world"]["code"]);
    app.travel(5.hours());
    for _ in 0..2 {
        app.job(AdvanceHomesteads).await.assert_succeeded();
    }
    let returned = join(&app, &host, &left, "summit").await;
    let state = returned.json();
    same_geography(&founder, &state);
    assert_eq!(state["opening"]["phase"], "settled");
    assert_eq!(state["opening"]["construction_ready_at"], now + 18_000);
    assert_eq!(state["world"]["owner_spawn"], json!({"x":67,"z":74}));
    assert_eq!(
        mine(&state, "objects", "cabin")["id"],
        mine(&started, "objects", "tent")["id"]
    );
    assert_eq!(tile(mine(&state, "objects", "cabin")), (62, 72));
    assert_eq!(tile(mine(&state, "objects", "mailbox")), (66, 76));
    assert_eq!(tile(mine(&state, "objects", "chest")), (66, 72));
    assert_eq!(state["world"]["starter_garden"], json!({"x":83,"z":69}));
    assert_eq!(state["inventory"], started["inventory"]);
    assert_eq!(state["fishing"], escaped(&started["fishing"]));
    let crop = &state["crops"][0];
    assert_eq!(crop["id"], carrot["crops"][0]["id"]);
    assert_eq!(crop["planted_at"], now);
    assert_eq!(crop["ready_at"], now + 60 * 3600 / 4);
    assert_eq!(crop["rain_watered"], true);
    let missed = act(
        &app,
        &returned,
        "/game/fishing/reel",
        json!({"id":state["fishing"]["cast"]["id"]}),
    )
    .await;
    assert_eq!(missed["fishing_miss"], true);
    assert_eq!(missed["fishing"]["skill"]["catches"], 0);
    assert_eq!(missed["inventory"], started["inventory"]);
    let fresh = act(
        &app,
        &returned,
        "/game/fishing/cast",
        json!({"x":0,"z":16,"shore":"west"}),
    )
    .await;
    let line = &fresh["fishing"]["cast"];
    app.travel_to(bite_time(line));
    let caught = act(&app, &returned, "/game/fishing/reel", json!({"id":line["id"]})).await;
    assert_eq!(caught["fishing"]["skill"]["catches"], 1);
    assert_eq!(caught["opening"]["has_sold"], false);
    let sale = act(
        &app,
        &returned,
        "/game/merchant/sell",
        json!({
            "rotation_id":caught["merchant"]["id"],"kind":caught["fishing"]["latest_catch"]["kind"],"quantity":1
        }),
    )
    .await;
    assert_eq!(sale["opening"]["has_sold"], true);
    assert_eq!(sale["fishing"], caught["fishing"]);
    let refresh = home(&app, &host).await.json();
    assert_eq!(refresh["fishing"]["skill"]["catches"], 0);
    assert_eq!(refresh["opening"]["has_sold"], false);
    assert_eq!(refresh["crops"][0]["ready_at"], crop["ready_at"]);
    assert!(refresh["crops"][0].get("rain_watered").is_none());
    clear_paths(&refresh);
}

#[laravel::test]
async fn a_valley_player_boarding_a_classic_island_uses_its_original_sites_and_kit(app: Application) {
    app::testing::sunny_start(&app);
    let player = register_valley(&app, signup()).await;
    let host = account(&app, "Meadow").await;
    let old = pitch(&app, &host, "grove").await;
    let joined = join(&app, &host, &player, "summit").await;
    let state = joined.json();
    same_geography(&state, &old);
    assert_eq!(state["opening"]["kit"], old["opening"]["kit"]);
    assert_eq!(tile(mine(&state, "objects", "tent")), (50, 58));
    assert_eq!(tile(&state["world"]["starter_garden"]), (72, 57));
    let own = act(&app, &joined, SELECT, json!({"slot":1})).await;
    super::super::valley::assert_landing(&own);
    assert_eq!(own["objects"], player.json()["objects"]);
}
