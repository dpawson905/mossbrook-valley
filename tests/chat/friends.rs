use super::*;

#[laravel::test]
async fn crossing_offers_leave_one_pending_request_and_require_consent(app: Application) {
    let a = Player::new(&app, "Blue").await;
    let b = Player::new(&app, "Gold").await;
    let first = a.sync(&app).await;
    let second = b.sync(&app).await;
    let (ab, ba) = tokio::join!(
        a.chat(&app, OFFER, json!({"code":second["code"]})),
        b.chat(&app, OFFER, json!({"code":first["code"]})),
    );
    let (won, lost, sender, recipient) = if ab.status().is_success() {
        (ab, ba, &a, &b)
    } else {
        (ba, ab, &b, &a)
    };
    won.assert_ok().assert_json_count_at("outgoing", 1);
    lost.assert_conflict();
    app.assert_database_count("friendships", 1).await;
    assert_eq!(sender.sync(&app).await["friends"], json!([]));
    recipient.act(&app, ACCEPT, json!({"player_id":sender.id})).await;
    assert_eq!(sender.sync(&app).await["friends"], json!([recipient.person(true)]));
}

#[laravel::test]
async fn remote_requests_need_a_separate_code_and_only_the_recipient_can_accept(app: Application) {
    let mut a = Player::new(&app, "Ash").await;
    let b = Player::new(&app, "Bee").await;
    let c = Player::new(&app, "Clover").await;
    let invite = a.share(&app, "code").await;
    let code = a.sync(&app).await["code"].clone();
    let other_code = b.sync(&app).await["code"].clone();
    c.sync(&app).await;
    assert_ne!(code, other_code);
    assert_ne!(code, invite["invite_code"]);
    b.post(&app, "/game/visit", json!({"code":code}))
        .await
        .assert_unprocessable();
    b.chat(&app, OFFER, json!({"code":invite["invite_code"]}))
        .await
        .assert_unprocessable();
    b.chat(&app, OFFER, json!({"player_id":a.id})).await.assert_forbidden();
    b.chat(&app, SEND, direct(&a, "Guess")).await.assert_forbidden();
    a.chat(&app, OFFER, json!({"code":code})).await.assert_forbidden();
    let events = broadcast::fake();
    let request = b
        .act(&app, OFFER, json!({"code":code.as_str().unwrap().to_lowercase()}))
        .await;
    assert_eq!(
        request,
        json!({
            "code":other_code, "outgoing":[a.person(false)], "incoming":[], "friends":[], "groups":[],
            "messages":[], "here":[]
        })
    );
    assert_eq!(a.sync(&app).await["incoming"], json!([b.person(false)]));
    b.chat(&app, ACCEPT, json!({"player_id":a.id})).await.assert_forbidden();
    c.chat(&app, ACCEPT, json!({"player_id":b.id})).await.assert_forbidden();
    a.chat(&app, OFFER, json!({"code":other_code})).await.assert_conflict();
    b.chat(&app, SEND, direct(&a, "Pending")).await.assert_forbidden();
    let accepted = a.act(&app, ACCEPT, json!({"player_id":b.id})).await;
    assert_eq!(accepted["incoming"], json!([]));
    assert_eq!(accepted["friends"], json!([b.person(true)]));
    let sent = b.act(&app, SEND, direct(&a, "Are you fishing?")).await;
    assert_eq!(sent["outgoing"], json!([]));
    assert_eq!(sent["friends"], json!([a.person(true)]));
    assert_eq!(sent["messages"][0]["player_id"], a.id);
    let inbox = a.sync(&app).await;
    assert_eq!(inbox["messages"][0]["player_id"], b.id);
    assert_eq!(inbox["messages"][0]["sender_id"], b.id);
    assert_eq!(inbox["messages"][0]["body"], "Are you fishing?");
    assert!(!inbox.to_string().contains(b.room.as_str().unwrap()));
    assert!(!inbox.to_string().contains(&b.island));
    assert!(!inbox.to_string().contains(other_code.as_str().unwrap()));
    assert!(!inbox.to_string().contains("example.test"));
    assert_eq!(c.sync(&app).await["messages"], json!([]));
    let changed = events.broadcast_named("chat.changed");
    assert_eq!(changed.len(), 3);
    for (event, target) in changed.iter().zip([a.id, b.id, a.id]) {
        assert_eq!(event.channels, [format!("private-farmer.{target}")]);
        assert_eq!(event.payload, json!({}));
    }
    let after = a.act(&app, UNFRIEND, json!({"player_id":b.id})).await;
    assert_eq!(after["friends"], json!([]));
    assert_eq!(after["messages"], json!([]));
    assert_eq!(b.sync(&app).await["friends"], json!([]));
    b.chat(&app, SEND, direct(&a, "No access")).await.assert_forbidden();
    befriend(&app, &a, &b).await;
    assert_eq!(b.sync(&app).await["messages"], json!([]));
}

#[laravel::test]
async fn nearby_friends_can_decline_cancel_or_stay_connected_when_apart(app: Application) {
    let mut a = Player::new(&app, "Fennel").await;
    let mut b = Player::new(&app, "Moss").await;
    a.share(&app, "public").await;
    a.sync(&app).await;
    b.visit(&app, &a).await;
    b.sync(&app).await;
    for (actor, other) in [(&b, &a), (&a, &b)] {
        let request = a.act(&app, OFFER, json!({"player_id":b.id})).await;
        assert_eq!(request["outgoing"], json!([b.person(true)]));
        actor.act(&app, UNFRIEND, json!({"player_id":other.id})).await;
        assert_eq!(b.sync(&app).await["incoming"], json!([]));
        assert_eq!(a.sync(&app).await["outgoing"], json!([]));
        b.chat(&app, ACCEPT, json!({"player_id":a.id})).await.assert_forbidden();
    }
    b.act(&app, OFFER, json!({"player_id":a.id})).await;
    b.leave(&app).await;
    let friends = a.act(&app, ACCEPT, json!({"player_id":b.id})).await;
    assert_eq!(friends["friends"], json!([b.person(false)]));
    assert_eq!(b.sync(&app).await["friends"], json!([a.person(true)]));
    b.act(&app, SEND, direct(&a, "Back home")).await;
    assert_eq!(a.sync(&app).await["messages"][0]["body"], "Back home");
}

#[laravel::test]
async fn nearby_only_messages_end_with_either_stay_even_if_the_players_become_friends(app: Application) {
    app.freeze_second();
    let mut host = Player::new(&app, "Dew").await;
    let mut guest = Player::new(&app, "Mist").await;
    host.share(&app, "public").await;
    host.sync(&app).await;
    guest.visit(&app, &host).await;
    guest.sync(&app).await;
    host.act(&app, SEND, direct(&guest, "Just here")).await;
    assert_eq!(guest.sync(&app).await["messages"][0]["body"], "Just here");
    app.travel(39.seconds());
    host.sync(&app).await;
    app.travel(1.second());
    assert_eq!(guest.sync(&app).await["messages"], json!([]));
    assert_eq!(host.sync(&app).await["messages"], json!([]));

    guest.act(&app, SEND, direct(&host, "Before friendship")).await;
    befriend(&app, &host, &guest).await;
    assert_eq!(host.sync(&app).await["messages"][0]["body"], "Before friendship");
    guest.leave(&app).await;
    assert_eq!(guest.sync(&app).await["messages"], json!([]));
    guest.visit(&app, &host).await;
    assert_eq!(guest.sync(&app).await["messages"], json!([]));
    assert_eq!(host.sync(&app).await["messages"], json!([]));
}

#[laravel::test]
async fn expired_and_logged_out_friends_cannot_receive_queued_messages(app: Application) {
    app.freeze_second();
    let a = Player::new(&app, "Robin").await;
    let b = Player::new(&app, "Ivy").await;
    befriend(&app, &a, &b).await;
    let sent = a.act(&app, SEND, direct(&b, "Missed notification")).await;
    app.travel(39.seconds());
    assert_eq!(a.sync(&app).await["friends"], json!([b.person(true)]));
    app.travel(1.seconds());
    assert_eq!(a.sync(&app).await["friends"], json!([b.person(false)]));
    a.chat(&app, SEND, direct(&b, "Too late")).await.assert_forbidden();
    b.chat(&app, SEND, direct(&a, "Stale tab")).await.assert_conflict();
    let events = broadcast::fake();
    let returned = b.sync(&app).await;
    assert_eq!(returned["messages"].as_array().unwrap().len(), 1);
    assert_eq!(returned["messages"][0]["id"], sent["messages"][0]["id"]);
    assert_eq!(returned["messages"][0]["body"], "Missed notification");
    b.sync(&app).await;
    assert_eq!(events.broadcast_named("chat.changed").len(), 1);
    a.act(&app, SEND, direct(&b, "Welcome back")).await;
    b.post(&app, "/game/logout", json!({})).await.assert_ok();
    assert_eq!(a.sync(&app).await["friends"], json!([b.person(false)]));
    a.chat(&app, SEND, direct(&b, "Signed out")).await.assert_forbidden();
    let changes = events.broadcast_named("chat.changed");
    assert_eq!(changes.len(), 3);
    assert_eq!(changes[0].channels, [format!("private-farmer.{}", a.id)]);
    assert_eq!(changes[2].channels, changes[0].channels);
    assert!(changes.iter().all(|event| event.payload == json!({})));
    app.assert_database_count("chat_messages", 2).await;
    app.assert_database_count("chat_presences", 1).await;
}
