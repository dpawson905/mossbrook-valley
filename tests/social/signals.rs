use super::*;
use laravel::http::client;

fn pose(farm: &Value) -> Value {
    json!({"room":farm["social"]["room"],"x":11.25,"z":17,"yaw":-1.5,"moving":true})
}

fn fishing_pose(farm: &Value) -> Value {
    json!({"room":farm["social"]["room"],"x":0.5,"z":12,"yaw":-1.5,"moving":false,"holding_line":true})
}

#[laravel::test]
async fn fishing_poses_reveal_only_the_float_and_the_current_server_outcome(app: Application) {
    app::testing::sunny_start(&app);
    let host = start(&app).await;
    let farm = host.json();
    let input = fishing_pose(&farm);
    let events = broadcast::fake();
    for (cast, outcome) in [
        (json!({"x":0,"z":12,"shore":"west","aim_x":-317,"aim_z":1262}), "bite"),
        (json!({"x":0,"z":16,"swimmer_id":0,"approach":"spooked"}), "miss"),
    ] {
        let state = play(&app, &host, "/game/fishing/cast", cast).await;
        let line = &state["fishing"]["cast"];
        let seconds = line["bite_at"].as_i64().unwrap() - line["cast_at"].as_i64().unwrap();
        let mut public = json!({
            "x":0, "z":line["z"], "cast_at":line["cast_at"], "bite_at":line["bite_at"],
            "cast_at_ms":line["cast_at_ms"],"bite_at_ms":line["bite_at_ms"],"reel_until_ms":line["reel_until_ms"],
            "swimmer_id":line["swimmer_id"], "approach":line["approach"], "outcome":"waiting"
        });
        if outcome == "bite" {
            public["shore"] = json!("west");
            public["aim_x"] = json!(-317);
            public["aim_z"] = json!(1262);
            assert!(public["swimmer_id"].as_u64().unwrap() > 0);
        } else {
            assert_eq!(public["swimmer_id"], 0);
        }
        for (advance, status) in [(0, "waiting"), (seconds - 1, "waiting"), (1, outcome)] {
            app.travel(advance.seconds());
            assert_eq!(
                play(&app, &host, "/game/pose", input.clone()).await,
                json!({"sent":true})
            );
            public["outcome"] = json!(status);
            let poses = events.broadcast_named("player.pose");
            let sent = poses.last().unwrap();
            assert_eq!(sent.channels, [channel(&farm)]);
            assert_eq!(
                sent.payload,
                json!({
                    "x":0.5,"z":12.0,"yaw":-1.5,"moving":false,"line":public,
                    "player_id":farm["player"]["id"], "at_ms":laravel::now().timestamp().as_millisecond()
                })
            );
        }
        let reeling = play(&app, &host, "/game/fishing/reel", json!({"id":line["id"]})).await;
        assert_eq!(reeling["fishing_miss"] == true, outcome == "miss");
        play(&app, &host, "/game/pose", input.clone()).await;
        assert!(
            events
                .broadcast_named("player.pose")
                .last()
                .unwrap()
                .payload
                .get("line")
                .is_none()
        );
    }
    assert_eq!(events.broadcast_named("player.pose").len(), 8);
}

#[laravel::test]
async fn only_opted_in_poses_read_a_line_and_legacy_lines_omit_the_swimmer(app: Application) -> laravel::Result<()> {
    use app::models::FishingCast;
    use laravel::model::update;
    use std::sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    };

    app::testing::sunny_start(&app);
    let host = start(&app).await;
    let farm = play(&app, &host, "/game/fishing/cast", json!({"x":0,"z":16})).await;
    let mut saved = FishingCast::query().first_or_fail().await?;
    update!(saved {
        swimmer_id: None::<u32>
    })
    .await?;
    let events = broadcast::fake();
    let reads = Arc::new(AtomicUsize::new(0));
    let counter = reads.clone();
    laravel::db::listen(move |query| {
        if query.sql.contains("fishing_casts") {
            counter.fetch_add(1, Ordering::Relaxed);
        }
    });

    let mut moving = pose(&farm);
    play(&app, &host, "/game/pose", moving.clone()).await;
    moving["holding_line"] = json!(false);
    play(&app, &host, "/game/pose", moving).await;
    assert_eq!(reads.load(Ordering::Relaxed), 0);
    play(&app, &host, "/game/pose", fishing_pose(&farm)).await;
    assert_eq!(reads.load(Ordering::Relaxed), 1);
    let poses = events.broadcast_named("player.pose");
    assert_eq!(poses[0].payload, poses[1].payload);
    assert_eq!(
        poses[2].payload["line"],
        json!({
            "x":0,"z":16,"cast_at":saved.cast_at.as_second(),"bite_at":saved.bite_at.as_second(),
            "cast_at_ms":saved.cast_at.as_millisecond(),"bite_at_ms":saved.bite_at.as_millisecond(),
            "reel_until_ms":saved.bite_at.as_millisecond()+3200,
            "approach":"quiet","outcome":"waiting"
        })
    );
    play(&app, &host, "/game/fishing/cancel", json!({"id":saved.line_id})).await;
    play(&app, &host, "/game/pose", fishing_pose(&farm)).await;
    assert!(events.broadcast_named("player.pose")[3].payload.get("line").is_none());
    Ok(())
}

#[laravel::test]
async fn a_visitor_cannot_show_either_players_line_even_when_signalling_their_own_room(app: Application) {
    app::testing::sunny_start(&app);
    let host = start(&app).await;
    let guest = start(&app).await;
    let farm = sharing(&app, &host, "public").await;
    let own = play(&app, &guest, "/game/fishing/cast", json!({"x":0,"z":16})).await;
    let events = broadcast::fake();
    post(&app, &guest, "/game/pose", fishing_pose(&farm))
        .await
        .assert_forbidden();
    let joined = join(&app, &guest, &farm).await;
    let visitor = joined.json();
    assert!(visitor.get("fishing").is_none() && visitor.get("line").is_none());
    play(&app, &host, "/game/fishing/cast", json!({"x":0,"z":12,"shore":"west"})).await;
    for target in [&farm, &own] {
        assert_eq!(
            play(&app, &joined, "/game/pose", fishing_pose(target)).await,
            json!({"sent":true})
        );
    }
    let poses = events.broadcast_named("player.pose");
    assert_eq!(poses.len(), 2);
    for (sent, target) in poses.iter().zip([&farm, &own]) {
        assert_eq!(sent.channels, [channel(target)]);
        assert_eq!(sent.payload["player_id"], own["player"]["id"]);
        assert!(sent.payload.get("line").is_none());
    }
    play(&app, &joined, "/game/visit/leave", room(&farm)).await;
    post(&app, &guest, "/game/pose", fishing_pose(&farm))
        .await
        .assert_forbidden();
    play(&app, &guest, "/game/pose", fishing_pose(&own)).await;
    let poses = events.broadcast_named("player.pose");
    assert_eq!(poses.len(), 3);
    assert_eq!(
        poses[2].payload["line"]["swimmer_id"],
        own["fishing"]["cast"]["swimmer_id"]
    );
}

#[laravel::test]
async fn a_fishing_pose_requires_an_unseated_still_player_and_only_a_json_boolean(app: Application) {
    app::testing::sunny_start(&app);
    let host = start(&app).await;
    let farm = play(&app, &host, "/game/fishing/cast", json!({"x":0,"z":16})).await;
    let input = fishing_pose(&farm);
    let events = broadcast::fake();
    for value in [
        json!(1),
        json!(0),
        json!("true"),
        json!("false"),
        json!(null),
        json!([]),
        json!({}),
    ] {
        let mut bad = input.clone();
        bad["holding_line"] = value;
        post(&app, &host, "/game/pose", bad)
            .await
            .assert_unprocessable()
            .assert_invalid(&["holding_line"]);
    }
    app.travel(1.second());
    for (field, value) in [("moving", json!(true)), ("resting_on", json!(1))] {
        let mut bad = input.clone();
        bad[field] = value;
        post(&app, &host, "/game/pose", bad)
            .await
            .assert_unprocessable()
            .assert_invalid(&["holding_line"]);
    }
    app.travel(1.second());
    for key in [
        "line",
        "swimmer_id",
        "cast_at",
        "bite_at",
        "approach",
        "outcome",
        "aim_x",
        "aim_z",
    ] {
        let mut bad = input.clone();
        bad[key] = json!(1);
        post(&app, &host, "/game/pose", bad).await.assert_unprocessable();
    }
    events.assert_nothing_broadcasted();
    app.travel(1.second());
    let mut idle = input;
    idle.as_object_mut().unwrap().remove("holding_line");
    play(&app, &host, "/game/pose", idle.clone()).await;
    idle["holding_line"] = json!(false);
    play(&app, &host, "/game/pose", idle).await;
    let poses = events.broadcast_named("player.pose");
    assert_eq!(poses[0].payload, poses[1].payload);
    assert!(poses[0].payload.get("line").is_none() && poses[0].payload.get("holding_line").is_none());
}

#[laravel::test]
async fn hosts_and_visitors_can_share_a_resting_pose_for_one_signal(app: Application) {
    app.freeze_second();
    let host = start(&app).await;
    let guest = start(&app).await;
    let farm = sharing(&app, &host, "code").await;
    let joined = join(&app, &guest, &farm).await;
    let events = broadcast::fake();
    let bench = find(&farm["objects"], "kind", "bench");
    let idle = json!({"room":farm["social"]["room"],"x":bench["x"],"z":bench["z"],"yaw":0,"moving":false});
    let mut resting = idle.clone();
    resting["resting_on"] = bench["id"].clone();
    for session in [&host, &joined] {
        for pose in [&resting, &idle] {
            assert_eq!(
                play(&app, session, "/game/pose", pose.clone()).await,
                json!({"sent":true})
            );
        }
    }
    let poses = events.broadcast_named("player.pose");
    assert_eq!(poses.len(), 4);
    let (pairs, _) = poses.as_chunks::<2>();
    for ([seated, standing], session) in pairs.iter().zip([&host, &joined]) {
        let mut expected = json!({
            "x":bench["x"].as_f64(), "z":bench["z"].as_f64(), "yaw":0.0, "moving":false,
            "player_id":session.json()["player"]["id"], "at_ms":laravel::now().timestamp().as_millisecond()
        });
        assert_eq!(seated.channels, [channel(&farm)]);
        assert_eq!(standing.payload, expected);
        expected["resting_on"] = bench["id"].clone();
        assert_eq!(seated.payload, expected);
    }
}

#[laravel::test]
async fn resting_requires_a_stationary_pose_and_a_positive_safe_json_integer(app: Application) {
    app.freeze_second();
    let host = start(&app).await;
    let farm = sharing(&app, &host, "public").await;
    let events = broadcast::fake();
    let mut input = pose(&farm);
    input["resting_on"] = json!(1);
    post(&app, &host, "/game/pose", input.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["resting_on"]);
    input["moving"] = json!(false);
    for bad in [
        json!(0),
        json!(-1),
        json!(1.5),
        json!("1"),
        json!(true),
        json!(null),
        json!(9_007_199_254_740_992_u64),
    ] {
        input["resting_on"] = bad;
        post(&app, &host, "/game/pose", input.clone())
            .await
            .assert_unprocessable()
            .assert_invalid(&["resting_on"]);
    }
    events.assert_nothing_broadcasted();
    app.travel(1.second());
    for id in [1, 9_007_199_254_740_991_u64] {
        input["resting_on"] = json!(id);
        play(&app, &host, "/game/pose", input.clone()).await;
        assert_eq!(
            events.broadcast_named("player.pose").last().unwrap().payload["resting_on"],
            id
        );
    }
}

#[laravel::test]
async fn poses_cover_the_full_rectangular_map_for_both_room_members(app: Application) {
    app.freeze_second();
    let host = start(&app).await;
    let guest = start(&app).await;
    let farm = sharing(&app, &host, "code").await;
    let joined = join(&app, &guest, &farm).await;
    let events = broadcast::fake();
    for (index, session) in [&host, &joined].into_iter().enumerate() {
        for (x, z) in [(111.01, 91.0), (111.0, 95.01)] {
            let mut invalid = pose(&farm);
            invalid["x"] = json!(x);
            invalid["z"] = json!(z);
            post(&app, session, "/game/pose", invalid).await.assert_unprocessable();
        }
        let mut movement = pose(&farm);
        movement["x"] = json!(111.0);
        movement["z"] = json!(95.0);
        assert_eq!(play(&app, session, "/game/pose", movement).await, json!({"sent":true}));
        let poses = events.broadcast_named("player.pose");
        assert_eq!(poses.len(), index + 1);
        assert_eq!(poses[index].channels, [channel(&farm)]);
        assert_eq!(poses[index].payload["player_id"], session.json()["player"]["id"]);
        assert_eq!(poses[index].payload["x"], 111.0);
        assert_eq!(poses[index].payload["z"], 95.0);
    }
    for (x, z) in [(25.5, 16.5), (46.5, 30.5), (84.5, 47.5), (33.5, 30.5), (50.5, 26.5)] {
        let mut crossing = pose(&farm);
        crossing["x"] = json!(x);
        crossing["z"] = json!(z);
        assert_eq!(play(&app, &joined, "/game/pose", crossing).await, json!({"sent":true}));
        let poses = events.broadcast_named("player.pose");
        let sent = poses.last().unwrap();
        assert_eq!(sent.channels, [channel(&farm)]);
        assert_eq!(sent.payload["player_id"], guest.json()["player"]["id"]);
        assert_eq!((&sent.payload["x"], &sent.payload["z"]), (&json!(x), &json!(z)));
    }
}

#[laravel::test]
async fn signals_are_bounded_scoped_and_bound_to_the_session_and_clock(app: Application) {
    app.freeze_second();
    let host = start(&app).await;
    let visitor = start(&app).await;
    let outsider = start(&app).await;
    let farm = sharing(&app, &host, "public").await;
    let joined = join(&app, &visitor, &farm).await;
    let events = broadcast::fake();
    let movement = pose(&farm);
    let target = &farm["social"]["room"];
    post(&app, &outsider, "/game/pose", movement.clone())
        .await
        .assert_forbidden();
    post(&app, &joined, "/game/pose", pose(&outsider.json()))
        .await
        .assert_forbidden();
    post(&app, &outsider, "/game/emote", json!({"room":target,"emote":"wave"}))
        .await
        .assert_forbidden();
    for (key, bad) in [
        ("x", json!(-1)),
        ("z", json!(95.1)),
        ("x", json!("NaN")),
        ("yaw", json!(7)),
        ("player_id", host.json()["player"]["id"].clone()),
        ("avatar", json!({})),
        ("at_ms", json!(123)),
    ] {
        let mut malformed = movement.clone();
        malformed[key] = bad;
        post(&app, &joined, "/game/pose", malformed)
            .await
            .assert_unprocessable();
    }
    for input in [
        json!({"room":target,"emote":"hug"}),
        json!({"room":target,"emote":"wave","name":"Rowan"}),
        json!({"room":target,"emote":"wave","player_id":farm["player"]["id"]}),
    ] {
        post(&app, &joined, "/game/emote", input).await.assert_unprocessable();
    }
    events.assert_nothing_broadcasted();
    app.travel(1.second());
    for _ in 0..8 {
        assert_eq!(
            play(&app, &joined, "/game/pose", movement.clone()).await,
            json!({"sent":true})
        );
    }
    post(&app, &joined, "/game/pose", movement.clone())
        .await
        .assert_too_many_requests();
    let pose_events = events.broadcast_named("player.pose");
    assert_eq!(pose_events.len(), 8);
    let now = laravel::now().timestamp().as_millisecond();
    let player_id = &visitor.json()["player"]["id"];
    assert_eq!(pose_events[0].channels, [channel(&farm)]);
    assert_eq!(
        pose_events[0].payload,
        json!({"x":11.25,"z":17.0,"yaw":-1.5,"moving":true,"at_ms":now,"player_id":player_id})
    );
    play(&app, &host, "/game/pose", movement.clone()).await;
    assert_eq!(
        events.broadcast_named("player.pose")[8].payload["player_id"],
        farm["player"]["id"]
    );
    for (i, emote) in ["wave", "heart", "clap"].iter().enumerate() {
        let response = play(&app, &joined, "/game/emote", json!({"room":target,"emote":emote})).await;
        assert_eq!(response, json!({"sent":true}));
        let emotes = events.broadcast_named("player.emote");
        assert_eq!(emotes[i].channels, [channel(&farm)]);
        assert_eq!(
            emotes[i].payload,
            json!({"emote":emote,"player_id":player_id,"at_ms":now})
        );
    }
    app.travel(1.second());
    play(&app, &joined, "/game/pose", movement).await;
    assert_eq!(events.broadcast_named("player.pose")[9].payload["at_ms"], now + 1000);
}

#[laravel::test]
async fn only_successful_visible_actions_and_public_appearance_are_announced(app: Application) {
    app::testing::sunny_start(&app);
    let host = start(&app).await;
    let guest = start(&app).await;
    let farm = sharing(&app, &host, "public").await;
    let joined = join(&app, &guest, &farm).await;
    let changes = broadcast::fake();
    let mut avatar = guest.json()["player"]["avatar"].clone();
    avatar["hat"] = json!("#95633F");
    let profile = play(
        &app,
        &joined,
        "/game/profile",
        json!({"display_name":"Spruce","avatar":avatar}),
    )
    .await;
    let host_profile = play(
        &app,
        &host,
        "/game/profile",
        json!({"display_name":"Robin","farm_name":"Tulip Hill"}),
    )
    .await;
    let looks = changes.broadcast_named("appearance.changed");
    assert_eq!(looks.len(), 3);
    assert_eq!(looks[0].channels, [channel(&guest.json())]);
    assert_eq!(looks[1].channels, [channel(&farm)]);
    assert_eq!(looks[1].payload, json!({"player":public(&profile)}));
    assert_eq!(looks[2].payload, json!({"player":public(&host_profile)}));
    let scene = play(&app, &joined, "/game/visit/refresh", room(&farm)).await;
    assert_eq!(scene["host"], public(&host_profile));
    assert_eq!(scene["player"], visiting_player(&profile));
    assert_eq!(scene["world"]["name"], "Tulip Hill");
    let plan = json!({"kind":"lantern","x":0,"z":0,"rotation":0});
    let built = play(&app, &host, "/game/place", plan.clone()).await;
    post(&app, &host, "/game/place", plan).await.assert_unprocessable();
    let item = &at(&built["objects"], 0, 0)["id"];
    play(
        &app,
        &host,
        "/game/relocate",
        json!({"id":item,"x":0,"z":1,"rotation":1}),
    )
    .await;
    play(&app, &host, "/game/remove", json!({"id":item})).await;
    post(&app, &host, "/game/remove", json!({"id":item}))
        .await
        .assert_not_found();
    play(&app, &host, "/game/water", json!({"id":at(&farm["crops"],17,9)["id"]})).await;
    play(
        &app,
        &host,
        "/game/animals/name",
        json!({"id":farm["animals"][0]["id"],"name":"Alfie"}),
    )
    .await;
    play(
        &app,
        &host,
        "/game/animals/collect",
        json!({"id":farm["animals"][0]["id"]}),
    )
    .await;
    play(&app, &host, "/game/glen/find", json!({"site":"hollow_log"})).await;
    let events = changes.broadcast_named("world.changed");
    assert_eq!(events.len(), 6);
    for event in events {
        assert_eq!(event.channels, [channel(&farm)]);
        assert_eq!(event.payload, json!({}));
    }
}

fn reverb() -> Application {
    app::testing::configure()
        .with_envs([
            ("BROADCAST_CONNECTION", "reverb"),
            ("REVERB_HOST", "127.0.0.1"),
            ("REVERB_PORT", "8514"),
            ("REVERB_SCHEME", "http"),
        ])
        .create()
}

#[laravel::test(app = reverb)]
async fn an_unavailable_broadcaster_does_not_lose_committed_actions_or_report_a_sent_pose(app: Application) {
    let http = client::fake().with("*", client::failed_connection());
    let host = start(&app).await;
    let farm = sharing(&app, &host, "public").await;
    let body = json!({"kind":"lantern","x":0,"z":0,"rotation":0});
    let saved = play(&app, &host, "/game/place", body).await;
    let loaded = get(&app, &host, "/game/home").await;
    assert_eq!(at(&saved["objects"], 0, 0), at(&loaded["objects"], 0, 0));
    assert_eq!(saved["world"]["coins"], loaded["world"]["coins"]);
    assert_eq!(
        play(&app, &host, "/game/pose", pose(&farm)).await,
        json!({"sent":false})
    );
    assert_eq!(http.sent().len(), 3);
}

#[laravel::test(app = reverb)]
async fn reverb_publishes_a_server_bound_pose_to_the_exact_authorized_channel(app: Application) {
    let http = client::fake();
    let owner = start(&app).await;
    let farm = sharing(&app, &owner, "public").await;
    let guest = start(&app).await;
    let member = join(&app, &guest, &farm).await;
    let reply = play(&app, &member, "/game/pose", pose(&farm)).await;
    assert_eq!(reply, json!({"sent":true}));
    let requests = http.sent();
    assert_eq!(requests.len(), 3);
    let request = &requests[2];
    assert!(request.url().starts_with("http://127.0.0.1:8514/apps/"));
    let wire = request.data();
    assert_eq!(wire["name"], "player.pose");
    assert_eq!(wire["channels"], json!([channel(&farm)]));
    let pose: Value = serde_json::from_str(wire["data"].as_str().unwrap()).unwrap();
    assert_eq!(pose["player_id"], guest.json()["player"]["id"]);
}
