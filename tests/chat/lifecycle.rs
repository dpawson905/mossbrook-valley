use super::*;

async fn reload(app: &Application, player: &mut Player, claim: Value) -> Value {
    let play = player.post(app, "/game/play", claim).await.assert_ok().json();
    assert_ne!(play["screen"], player.screen);
    player.chat(app, SYNC, json!({})).await.assert_conflict();
    player.screen = play["screen"].as_str().unwrap().to_owned();
    play["revision"].clone()
}

#[laravel::test]
async fn a_verified_reload_keeps_the_current_visit_and_all_delivered_audiences(app: Application) {
    let mut host = Player::new(&app, "Autumn").await;
    let mut guest = Player::new(&app, "Leaf").await;
    let friend = Player::new(&app, "Breeze").await;
    host.share(&app, "public").await;
    host.sync(&app).await;
    guest.visit(&app, &host).await;
    befriend(&app, &guest, &friend).await;
    let group = host
        .act(&app, CREATE, json!({"name":"Fall","player_ids":[guest.id]}))
        .await;
    host.act(&app, SEND, island("Welcome")).await;
    host.act(&app, SEND, direct(&guest, "Nearby")).await;
    friend.act(&app, SEND, direct(&guest, "Across the sea")).await;
    let delivered = guest
        .act(
            &app,
            SEND,
            json!({
                "kind":"group","group_id":group["groups"][0]["id"],"body":"Together"
            }),
        )
        .await;
    assert_eq!(delivered["messages"].as_array().unwrap().len(), 4);

    let revision = reload(&app, &mut guest, json!({})).await;
    assert_eq!(host.sync(&app).await["here"], json!([guest.person(true)]));
    assert_eq!(guest.sync(&app).await, delivered);
    let next = reload(&app, &mut guest, json!({})).await;
    assert_ne!(next, revision);
    host.act(&app, SEND, island("During reload")).await;
    let after = guest.sync(&app).await;
    assert_eq!(after["messages"][4]["body"], "During reload");
    guest.leave(&app).await;
    assert_eq!(
        guest.sync(&app).await["messages"],
        json!([delivered["messages"][2], delivered["messages"][3]])
    );

    reload(&app, &mut guest, json!({"take_over":next})).await;
    assert_eq!(friend.sync(&app).await["friends"], json!([guest.person(false)]));
    assert_eq!(guest.sync(&app).await["messages"], json!([]));
}

#[laravel::test]
async fn a_direct_message_racing_a_verified_reload_arrives_once(app: Application) {
    let sender = Player::new(&app, "Birch").await;
    let mut reader = Player::new(&app, "Hazel").await;
    befriend(&app, &sender, &reader).await;
    for i in 1..=6 {
        let message = direct(&reader, &format!("Delivery {i}"));
        let (sent, _) = tokio::join!(sender.act(&app, SEND, message), reload(&app, &mut reader, json!({})));
        let inbox = reader.sync(&app).await;
        assert_eq!(inbox["messages"].as_array().unwrap().len(), i);
        assert_eq!(inbox["messages"][i - 1]["id"], sent["messages"][i - 1]["id"]);
    }
}

#[laravel::test]
async fn a_reload_cannot_extend_or_restore_expired_presence(app: Application) {
    app.freeze_second();
    let a = Player::new(&app, "Pebble").await;
    let mut b = Player::new(&app, "Pond").await;
    befriend(&app, &a, &b).await;
    a.act(&app, SEND, direct(&b, "Before sleep")).await;
    b.act(&app, SEND, island("Also local")).await;
    app.travel(39.seconds());
    reload(&app, &mut b, json!({})).await;
    assert_eq!(a.sync(&app).await["friends"], json!([b.person(true)]));
    app.travel(1.second());
    assert_eq!(a.sync(&app).await["friends"], json!([b.person(false)]));
    b.chat(&app, SEND, island("Expired")).await.assert_conflict();
    reload(&app, &mut b, json!({})).await;
    a.chat(&app, SEND, direct(&b, "Still offline")).await.assert_forbidden();
    assert_eq!(b.sync(&app).await["messages"], json!([]));
}

#[laravel::test]
async fn signing_into_a_different_account_retires_the_previous_presence(app: Application) {
    let a = Player::new(&app, "Thorn").await;
    let b = Player::new(&app, "Berry").await;
    befriend(&app, &a, &b).await;
    let other = signup("Peach");
    app.post("/game/register").json(&other).await.assert_ok();
    app.post("/game/login")
        .with_cookies_from(&b.session)
        .json(json!({"email":other["email"],"password":"incorrect"}))
        .await
        .assert_unprocessable();
    assert_eq!(a.sync(&app).await["friends"], json!([b.person(true)]));
    app.post("/game/login")
        .with_cookies_from(&b.session)
        .json(json!({"email":other["email"],"password":other["password"]}))
        .await
        .assert_ok();
    assert_eq!(a.sync(&app).await["friends"], json!([b.person(false)]));
    a.chat(&app, SEND, direct(&b, "Old login")).await.assert_forbidden();
}

#[laravel::test]
async fn a_visitor_cannot_listen_at_home_or_keep_a_retired_visit(app: Application) {
    let mut host = Player::new(&app, "Glen").await;
    let mut visitor = Player::new(&app, "Petal").await;
    let mut neighbor = Player::new(&app, "Rose").await;
    let invite = host.share(&app, "code").await;
    visitor.share(&app, "public").await;
    neighbor.visit(&app, &visitor).await;
    visitor.sync(&app).await;
    host.sync(&app).await;
    assert_eq!(neighbor.sync(&app).await["here"], json!([visitor.person(true)]));
    let home = visitor.room.clone();
    visitor
        .post(&app, "/game/visit", json!({"code":invite["invite_code"]}))
        .await
        .assert_ok();
    visitor.room = host.room.clone();
    assert_eq!(neighbor.sync(&app).await["here"], json!([]));
    visitor.post(&app, SYNC, json!({"room":home})).await.assert_forbidden();
    visitor
        .post(&app, SEND, json!({"room":home,"body":"At home","kind":"island"}))
        .await
        .assert_forbidden();
    assert_eq!(visitor.sync(&app).await["here"], json!([host.person(true)]));
    neighbor.act(&app, SEND, island("At home")).await;
    let visit = host.act(&app, SEND, island("At the coast")).await;
    assert_eq!(visitor.sync(&app).await["messages"], visit["messages"]);
    assert_eq!(neighbor.sync(&app).await["messages"].as_array().unwrap().len(), 1);
    let rotated = host.post(&app, "/game/invite/rotate", json!({})).await;
    let new = rotated.assert_ok().json();
    host.chat(&app, SYNC, json!({})).await.assert_forbidden();
    visitor.chat(&app, SYNC, json!({})).await.assert_forbidden();
    visitor.chat(&app, SEND, island("Retired")).await.assert_forbidden();
    reload(&app, &mut visitor, json!({})).await;
    visitor.chat(&app, SYNC, json!({})).await.assert_forbidden();
    host.room = new["social"]["room"].clone();
    assert_eq!(host.sync(&app).await["messages"], json!([]));
    visitor
        .post(&app, SYNC, json!({"room":host.room}))
        .await
        .assert_forbidden();
    visitor.room = home;
    assert_eq!(visitor.sync(&app).await["messages"], json!([]));
}

#[laravel::test]
async fn changing_slots_even_without_polling_retires_the_old_stay_but_keeps_friends(app: Application) {
    let mut a = Player::new(&app, "Cove").await;
    let b = Player::new(&app, "Alder").await;
    befriend(&app, &a, &b).await;
    let code = a.sync(&app).await["code"].clone();
    a.act(&app, SEND, island("First slot")).await;
    let old = a.room.clone();
    a.change_island(&app, "/game/islands", json!({"slot":2,"name":"Second"}))
        .await;
    b.chat(&app, SEND, direct(&a, "Between slots")).await.assert_forbidden();
    a.post(&app, SYNC, json!({"room":old})).await.assert_forbidden();
    let second = a.sync(&app).await;
    assert_eq!(second["messages"], json!([]));
    assert_eq!(second["code"], code);
    assert_eq!(second["friends"], json!([b.person(true)]));
    let sent = a.act(&app, SEND, direct(&b, "Second slot")).await;
    assert_eq!(b.sync(&app).await["messages"][0]["body"], "Second slot");
    a.change_island(&app, "/game/islands/select", json!({"slot":1})).await;
    a.change_island(&app, "/game/islands/select", json!({"slot":2})).await;
    assert_eq!(a.sync(&app).await["messages"], sent["messages"]);
}

#[laravel::test]
async fn residents_share_the_founder_room_until_packed_even_if_their_current_location_is_a_visit(app: Application) {
    let mut host = Player::new(&app, "Spruce").await;
    let mut resident = Player::new(&app, "Dawn").await;
    let mut other = Player::new(&app, "Orchid").await;
    for (path, body) in [
        ("/game/opening/finish", json!({})),
        ("/game/opening/salvage", json!({})),
        ("/game/opening/tent", json!({"site":"willow"})),
    ] {
        host.post(&app, path, body).await.assert_ok();
    }
    let offer = host.post(&app, "/game/residents/invitations", json!({})).await;
    let token = &offer.assert_ok().json()["token"];
    let own_room = resident.room.clone();
    resident.sync(&app).await;
    resident
        .change_island(&app, "/game/residents/join", json!({"token":token,"site":"grove"}))
        .await;
    assert_eq!(resident.room, host.room);
    resident
        .post(&app, SYNC, json!({"room":own_room}))
        .await
        .assert_forbidden();
    host.sync(&app).await;
    assert_eq!(resident.sync(&app).await["here"], json!([host.person(true)]));
    resident.act(&app, SEND, island("From camp")).await;
    assert_eq!(host.sync(&app).await["messages"][0]["body"], "From camp");
    other.share(&app, "public").await;
    resident.visit(&app, &other).await;
    resident.sync(&app).await;
    assert_eq!(host.sync(&app).await["here"], json!([]));
    assert_eq!(other.sync(&app).await["here"], json!([resident.person(true)]));
    let packed = host
        .post(
            &app,
            "/game/residents/pack",
            json!({
                "room":host.room,"player_id":resident.id,"confirm":true
            }),
        )
        .await;
    host.room = packed.assert_ok().json()["social"]["room"].clone();
    assert_eq!(host.sync(&app).await["messages"], json!([]));
    assert_eq!(other.sync(&app).await["here"], json!([]));
    resident.chat(&app, SYNC, json!({})).await.assert_conflict();
}

#[laravel::test]
async fn another_screen_needs_control_and_never_inherits_a_delivery(app: Application) {
    let input = signup("Snow");
    let first = app.post("/game/register").json(&input).await;
    let a = Player::start(&app, first, json!({})).await;
    let friend = Player::new(&app, "Birch").await;
    befriend(&app, &a, &friend).await;
    let group = a
        .act(&app, CREATE, json!({"name":"Winter","player_ids":[friend.id]}))
        .await;
    friend.act(&app, SEND, direct(&a, "First screen only")).await;
    friend
        .act(
            &app,
            SEND,
            json!({"kind":"group","group_id":group["groups"][0]["id"],"body":"First group message"}),
        )
        .await;
    let login = app
        .post("/game/login")
        .json(json!({"email":input["email"],"password":input["password"]}))
        .await;
    login.assert_ok();
    app.post(SYNC)
        .with_cookies_from(&login)
        .header("X-Hearthstead-Play", &a.screen)
        .json(json!({"room":a.room}))
        .await
        .assert_conflict();
    let prompt = app.post("/game/play").with_cookies_from(&login).json(json!({})).await;
    let confirm = &prompt.assert_ok().json()["confirm"];
    app.post("/game/play")
        .with_cookies_from(&login)
        .header("X-Hearthstead-Play", &a.screen)
        .json(json!({}))
        .await
        .assert_ok()
        .assert_exact_json(json!({"confirm":confirm}));
    let first_screen = a.sync(&app).await;
    assert_eq!(first_screen["messages"][0]["body"], "First screen only");
    assert_eq!(first_screen["messages"][1]["body"], "First group message");
    let replacement = Player::start(&app, login, json!({"take_over":confirm})).await;
    a.chat(&app, SYNC, json!({})).await.assert_conflict();
    a.chat(&app, SEND, island("Lost control")).await.assert_conflict();
    friend
        .chat(&app, SEND, direct(&replacement, "Between screens"))
        .await
        .assert_forbidden();
    let fresh = replacement.sync(&app).await;
    assert_eq!(fresh["code"], group["code"]);
    assert_eq!(fresh["groups"], group["groups"]);
    assert_eq!(fresh["friends"], group["friends"]);
    assert_eq!(fresh["messages"], json!([]));
    a.post(&app, "/game/logout", json!({})).await.assert_ok();
    friend.act(&app, SEND, direct(&replacement, "New screen")).await;
    assert_eq!(replacement.sync(&app).await["messages"][0]["body"], "New screen");
}

#[laravel::test]
async fn sync_bounds_orders_and_expires_messages_before_the_purge_runs(app: Application) -> laravel::Result<()> {
    app.freeze_second();
    let a = Player::new(&app, "Swan").await;
    let b = Player::new(&app, "Dove").await;
    befriend(&app, &a, &b).await;
    let first = a.act(&app, CREATE, json!({"name":"Lake","player_ids":[b.id]})).await;
    for index in 0..101 {
        app.travel(2.seconds());
        a.act(&app, SEND, island(&index.to_string())).await;
    }
    let now = a.sync(&app).await;
    let messages = now["messages"].as_array().unwrap();
    assert_eq!(messages.len(), 100);
    assert_eq!(messages[0]["body"], "1");
    assert_eq!(messages[99]["body"], "100");
    assert!(
        messages
            .windows(2)
            .all(|pair| pair[0]["id"].as_u64() < pair[1]["id"].as_u64())
    );
    for _ in 0..60 {
        app.travel(30.seconds());
        a.sync(&app).await;
    }
    assert_eq!(a.sync(&app).await["messages"], json!([]));
    app.assert_database_count("chat_messages", 101).await;
    a.act(&app, SEND, island("Recent")).await;
    app::testing::purge_chat().await?;
    app.assert_database_count("chat_messages", 1).await;
    app.assert_database_count("chat_deliveries", 1).await;
    app.assert_database_count("chat_presences", 1).await;
    let after = a.sync(&app).await;
    assert_eq!(after["messages"][0]["body"], "Recent");
    assert_eq!(after["groups"][0]["id"], first["groups"][0]["id"]);
    assert_eq!(after["friends"], json!([b.person(false)]));
    Ok(())
}
