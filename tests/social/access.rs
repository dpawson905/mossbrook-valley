use super::*;

const AUTH: &str = "/broadcasting/auth";

fn subscribe(name: &str) -> Value {
    json!({"channel_name":name, "socket_id":"852043.1079"})
}

async fn authorize(app: &Application, actor: &TestResponse, name: &str) -> TestResponse {
    post(app, actor, AUTH, subscribe(name)).await
}

fn assert_member(response: TestResponse, actor: &Value) {
    response.assert_ok();
    let body = response.json();
    assert!(body["auth"].as_str().is_some_and(|signature| !signature.is_empty()));
    let member: Value = serde_json::from_str(body["channel_data"].as_str().unwrap()).unwrap();
    assert_eq!(
        member,
        json!({
            "user_id":actor["player"]["id"].to_string(),
            "user_info":{"display_name":actor["player"]["display_name"], "avatar":actor["player"]["avatar"]}
        })
    );
}

#[laravel::test]
async fn both_players_share_only_their_public_looks_in_live_rooms_the_directory_and_mailbox(app: Application) {
    app.freeze_second();
    let host = start(&app).await;
    let guest = start(&app).await;
    let style = json!({"face":"calm","hair":"tail","tone":"honey","outfit":"trail","glasses":"round","beard":false});
    let other = json!({"face":"bright","hair":"long","tone":"teal","outfit":"sailor","glasses":"square","beard":true});
    let expected = |actor: &TestResponse, look: &Value| {
        let mut player = public(&actor.json());
        player["look"] = look.clone();
        player
    };
    play(&app, &host, "/game/profile", json!({"look":style})).await;
    play(&app, &guest, "/game/profile", json!({"look":other})).await;
    let farm = sharing(&app, &host, "public").await;
    let directory = get(&app, &guest, "/game/directory").await;
    assert_eq!(directory["farms"][0]["owner"], expected(&host, &style));
    let events = broadcast::fake();
    let visit = join(&app, &guest, &farm).await;
    let mut traveler = expected(&guest, &other);
    assert_eq!(
        events.broadcast_named("visit.joined")[0].payload,
        json!({"player":traveler})
    );
    traveler["is_guest"] = json!(true);
    assert_eq!(visit.json()["player"], traveler);
    assert_eq!(visit.json()["host"], expected(&host, &style));
    assert!(!visit.text().contains("can_invite"));
    let auth = authorize(&app, &visit, &channel(&farm)).await;
    let data: Value = serde_json::from_str(auth.assert_ok().json()["channel_data"].as_str().unwrap()).unwrap();
    assert_eq!(
        data["user_info"],
        json!({"display_name":traveler["display_name"],"avatar":traveler["avatar"],"look":other})
    );
    let target = &farm["social"]["room"];
    play(
        &app,
        &visit,
        "/game/visit/note",
        json!({"room":target,"message":"The dock looks lovely!"}),
    )
    .await;
    assert_eq!(
        get(&app, &host, "/game/guestbook").await["entries"][0]["author"],
        expected(&guest, &other)
    );
    for (path, event, body) in [
        (
            "/game/pose",
            "player.pose",
            json!({"room":target,"x":46.5,"z":30.5,"yaw":0,"moving":true}),
        ),
        ("/game/emote", "player.emote", json!({"room":target,"emote":"heart"})),
    ] {
        let mut forged = body.clone();
        forged["look"] = style.clone();
        post(&app, &visit, path, forged).await.assert_unprocessable();
        play(&app, &visit, path, body).await;
        let messages = events.broadcast_named(event);
        assert_eq!(messages.len(), 1);
        assert_eq!(messages[0].payload["player_id"], traveler["id"]);
        assert_eq!(messages[0].payload["look"], other);
        assert!(messages[0].payload.get("can_invite").is_none());
    }
    play(&app, &visit, "/game/profile", json!({"look":style})).await;
    let appearances = events.broadcast_named("appearance.changed");
    assert_eq!(appearances.len(), 2);
    for event in appearances {
        assert_eq!(event.payload, json!({"player":expected(&guest,&style)}));
    }
    let refreshed = play(&app, &visit, "/game/visit/refresh", room(&farm)).await;
    assert_eq!(refreshed["player"]["look"], style);
}

#[laravel::test]
async fn presence_requires_the_signed_in_member_and_the_current_room(app: Application) {
    let events = broadcast::fake();
    let host = start(&app).await;
    let guest = start(&app).await;
    let private = host.json();
    let initial = channel(&private);
    let mailbox = inbox(&private);
    app.post(AUTH).json(subscribe(&initial)).await.assert_forbidden();
    authorize(&app, &host, "private-example-channel")
        .await
        .assert_forbidden();
    authorize(&app, &guest, "presence-homestead.123")
        .await
        .assert_forbidden();
    post(
        &app,
        &host,
        AUTH,
        json!({"channel_name":initial, "socket_id":"not-a-socket"}),
    )
    .await
    .assert_status(400);
    authorize(&app, &host, &mailbox).await.assert_ok();
    authorize(&app, &guest, &mailbox).await.assert_forbidden();
    assert_member(authorize(&app, &host, &initial).await, &private);
    authorize(&app, &guest, &initial).await.assert_forbidden();
    post(&app, &guest, "/game/visit", room(&private))
        .await
        .assert_not_found();

    let shared = sharing(&app, &host, "code").await;
    let current = channel(&shared);
    assert_ne!(current, initial);
    post(&app, &guest, "/game/visit", room(&shared))
        .await
        .assert_not_found();
    authorize(&app, &guest, &current).await.assert_forbidden();
    let joined = join(&app, &guest, &shared).await;
    let authorized = authorize(&app, &joined, &current).await;
    assert_member(authorized, &guest.json());
    let mut forged = subscribe(&current);
    forged["user_id"] = private["player"]["id"].clone();
    forged["channel_data"] = json!({"user_info":public(&private)});
    assert_member(post(&app, &joined, AUTH, forged).await, &guest.json());
    assert_member(authorize(&app, &host, &current).await, &private);
    let toast = events.broadcast_named("visit.joined");
    assert_eq!(toast.len(), 1);
    assert_eq!(toast[0].channels, [mailbox]);
    assert_eq!(toast[0].payload, json!({"player":public(&guest.json())}));
    let refreshed = play(&app, &joined, "/game/visit/refresh", room(&shared)).await;
    assert_eq!(refreshed["social"], joined.json()["social"]);
    assert_eq!(events.broadcast_named("visit.joined").len(), 1);
    play(&app, &joined, "/game/visit/leave", room(&shared)).await;
    authorize(&app, &joined, &current).await.assert_forbidden();
    post(&app, &joined, "/game/visit/refresh", room(&shared))
        .await
        .assert_forbidden();
}

#[laravel::test]
async fn rotation_and_privacy_changes_retire_access_including_existing_subscriptions(app: Application) {
    app::testing::sunny_start(&app);
    let events = broadcast::fake();
    let host = start(&app).await;
    let visitor = start(&app).await;
    let invite = sharing(&app, &host, "code").await;
    let old_code = json!({"code":invite["social"]["invite_code"]});
    assert_ne!(invite["social"]["invite_code"], invite["social"]["room"]);
    assert!(invite["social"]["invite_code"].as_str().unwrap().len() >= 32);
    assert_eq!(invite["social"], sharing(&app, &host, "code").await["social"]);
    post(&app, &host, "/game/visit", old_code.clone())
        .await
        .assert_not_found();
    post(&app, &visitor, "/game/visit", json!({"code":laravel::str::uuid()}))
        .await
        .assert_not_found();
    post(&app, &visitor, "/game/visit", json!({"code":invite["world"]["code"]}))
        .await
        .assert_unprocessable();
    let joined = join(&app, &visitor, &invite).await;
    let new = play(&app, &host, "/game/invite/rotate", json!({})).await;
    assert_ne!(new["social"]["invite_code"], invite["social"]["invite_code"]);
    assert_ne!(channel(&invite), channel(&new));
    let retired = events.broadcast_named("visit.revoked");
    assert_eq!(retired.len(), 2);
    assert_eq!(retired.last().unwrap().channels, [channel(&invite)]);
    assert_eq!(retired.last().unwrap().payload, json!({}));
    post(&app, &joined, "/game/visit", old_code.clone())
        .await
        .assert_not_found();
    for name in [&invite, &new] {
        authorize(&app, &joined, &channel(name)).await.assert_forbidden();
        post(
            &app,
            &joined,
            "/game/emote",
            json!({"room":name["social"]["room"],"emote":"wave"}),
        )
        .await
        .assert_forbidden();
    }
    post(&app, &joined, "/game/visit/refresh", room(&invite))
        .await
        .assert_not_found();
    post(&app, &joined, "/game/visit/refresh", room(&new))
        .await
        .assert_forbidden();
    post(
        &app,
        &joined,
        "/game/visit/note",
        json!({"room":invite["social"]["room"],"message":"Stale"}),
    )
    .await
    .assert_not_found();
    let again = join(&app, &visitor, &new).await;
    assert_member(authorize(&app, &again, &channel(&new)).await, &visitor.json());
    play(
        &app,
        &host,
        "/game/transplant",
        json!({"id":at(&new["crops"],17,9)["id"],"from_x":17,"from_z":9,"x":0,"z":0}),
    )
    .await;
    let updates = events.broadcast_named("world.changed");
    assert_eq!(updates.len(), 1);
    assert_eq!(updates[0].channels, [channel(&new)]);
    assert_eq!(updates[0].payload, json!({}));
    let hidden = sharing(&app, &host, "private").await;
    assert!(hidden["social"]["invite_code"].is_null());
    authorize(&app, &again, &channel(&new)).await.assert_forbidden();
    post(&app, &again, "/game/visit/refresh", room(&new))
        .await
        .assert_not_found();
    let last_code = json!({"code":new["social"]["invite_code"]});
    post(&app, &again, "/game/visit", last_code.clone())
        .await
        .assert_not_found();
    post(&app, &host, "/game/invite/rotate", json!({}))
        .await
        .assert_unprocessable();
    let reopened = sharing(&app, &host, "code").await;
    assert_ne!(reopened["social"]["room"], new["social"]["room"]);
    post(&app, &again, "/game/visit", last_code).await.assert_not_found();
    let listed = sharing(&app, &host, "public").await;
    let public = join(&app, &visitor, &listed).await;
    sharing(&app, &host, "private").await;
    post(&app, &public, "/game/visit", room(&listed))
        .await
        .assert_not_found();
    post(&app, &public, "/game/visit/refresh", room(&listed))
        .await
        .assert_not_found();
    authorize(&app, &public, &channel(&listed)).await.assert_forbidden();
    assert!(
        get(&app, &host, "/game/guestbook").await["entries"]
            .as_array()
            .unwrap()
            .is_empty()
    );
}

#[laravel::test]
async fn directory_is_paginated_public_only_and_join_has_no_implicit_note(app: Application) {
    app.freeze_second();
    let viewer = start(&app).await;
    let hidden = start(&app).await;
    let invited = start(&app).await;
    sharing(&app, &viewer, "public").await;
    sharing(&app, &invited, "code").await;
    let empty = get(&app, &viewer, "/game/directory").await;
    assert_eq!(empty, json!({"page":1,"has_more":false,"farms":[]}));
    let mut cards = Vec::new();
    for index in 0..13 {
        let player = start(&app).await;
        play(
            &app,
            &player,
            "/game/profile",
            json!({"display_name":format!("Grower {index}"),"farm_name":format!("Garden {index}")}),
        )
        .await;
        let farm = sharing(&app, &player, "public").await;
        cards.push(json!({
            "room":farm["social"]["room"], "name":farm["world"]["name"], "owner":public(&farm),
            "season":farm["world"]["season"],"cabin_level":1,"animals":2,"crops":22,"trees":11
        }));
    }
    let first = get(&app, &viewer, "/game/directory").await;
    assert_eq!(first, json!({"page":1,"has_more":true,"farms":cards[..12]}));
    assert_eq!(get(&app, &viewer, "/game/directory?page=1").await, first);
    assert_eq!(
        get(&app, &viewer, "/game/directory?page=2").await,
        json!({"page":2,"has_more":false,"farms":cards[12..]})
    );
    assert_eq!(get(&app, &viewer, "/game/directory?page=3").await["farms"], json!([]));
    let current = json!({"room":cards[0]["room"]});
    post(&app, &viewer, "/game/visit/refresh", current.clone())
        .await
        .assert_forbidden();
    let name = format!("presence-homestead.{}", cards[0]["room"].as_str().unwrap());
    authorize(&app, &viewer, &name).await.assert_forbidden();
    let visit = play(&app, &viewer, "/game/visit", current).await;
    assert_eq!(visit["host"], cards[0]["owner"]);
    assert_eq!(visit["world"]["name"], cards[0]["name"]);
    assert_eq!(get(&app, &hidden, "/game/guestbook").await["entries"], json!([]));
}

#[laravel::test]
async fn a_grant_follows_one_session_and_a_delayed_leave_cannot_close_a_new_visit(app: Application) {
    let host_a = start(&app).await;
    let host_b = start(&app).await;
    let first = sharing(&app, &host_a, "code").await;
    let second = sharing(&app, &host_b, "public").await;
    let account = start(&app).await;
    let credentials = json!({"email":"river@example.com","password":laravel::str::random(28)});
    let desktop = post(&app, &account, "/game/claim", credentials.clone()).await;
    desktop.assert_ok();
    let mobile = app.post("/game/login").json(credentials).await;
    mobile.assert_ok();
    assert_eq!(desktop.json()["player"], mobile.json()["player"]);
    let events = broadcast::fake();
    let joined = join(&app, &desktop, &first).await;
    let status = get(&app, &joined, "/game/session").await;
    assert_eq!(status["visit_room"], first["social"]["room"]);
    assert_eq!(status.as_object().unwrap().len(), 5);
    assert!(
        !status
            .to_string()
            .contains(first["social"]["invite_code"].as_str().unwrap())
    );
    assert!(get(&app, &mobile, "/game/session").await.get("visit_room").is_none());
    let repeated = join(&app, &joined, &first).await;
    assert_eq!(events.broadcast_named("visit.joined").len(), 1);
    app.assert_database_count("visit_grants", 1).await;
    authorize(&app, &mobile, &channel(&first)).await.assert_forbidden();
    post(&app, &mobile, "/game/visit/refresh", room(&first))
        .await
        .assert_forbidden();
    let other = join(&app, &mobile, &first).await;
    let next = join(&app, &repeated, &second).await;
    app.assert_database_count("visit_grants", 2).await;
    play(&app, &joined, "/game/visit/leave", room(&first)).await;
    assert_eq!(
        get(&app, &next, "/game/session").await["visit_room"],
        second["social"]["room"]
    );
    assert_eq!(
        get(&app, &other, "/game/session").await["visit_room"],
        first["social"]["room"]
    );
    authorize(&app, &next, &channel(&first)).await.assert_forbidden();
    authorize(&app, &next, &channel(&second)).await.assert_ok();
    authorize(&app, &other, &channel(&first)).await.assert_ok();
    authorize(&app, &other, &channel(&second)).await.assert_forbidden();
    let exited = post(&app, &other, "/game/logout", json!({})).await;
    exited.assert_ok();
    app.assert_database_count("visit_grants", 1).await;
    authorize(&app, &exited, &channel(&first)).await.assert_forbidden();
    assert!(get(&app, &exited, "/game/session").await.get("visit_room").is_none());
    assert_eq!(
        get(&app, &next, "/game/session").await["visit_room"],
        second["social"]["room"]
    );
    sharing(&app, &host_b, "private").await;
    assert!(get(&app, &next, "/game/session").await.get("visit_room").is_none());
    app.assert_database_count("visit_grants", 0).await;
    authorize(&app, &next, &channel(&second)).await.assert_forbidden();
}
