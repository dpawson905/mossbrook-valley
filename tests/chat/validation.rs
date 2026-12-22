use super::*;

#[laravel::test]
async fn every_action_requires_the_current_room_and_rejects_forged_fields(app: Application) {
    let a = Player::new(&app, "Cedar").await;
    let b = Player::new(&app, "Sage").await;
    befriend(&app, &a, &b).await;
    let created = a.act(&app, CREATE, json!({"name":"Camp","player_ids":[b.id]})).await;
    let group = &created["groups"][0]["id"];
    let events = broadcast::fake();
    for (path, mut body) in [
        (SYNC, json!({})),
        (SEND, direct(&b, "Wrong island")),
        (OFFER, json!({"player_id":b.id})),
        (ACCEPT, json!({"player_id":b.id})),
        (UNFRIEND, json!({"player_id":b.id})),
        (CREATE, json!({"name":"Camp", "player_ids":[b.id]})),
        (ADD, json!({"group_id":group,"player_id":b.id})),
        (REMOVE, json!({"group_id":group,"player_id":a.id})),
    ] {
        app.post(path).json(&body).await.assert_unauthorized();
        app.post(path)
            .with_cookies_from(&a.session)
            .header("sec-fetch-site", "none")
            .json(&body)
            .await
            .assert_forbidden()
            .assert_header("x-csrf-error", "token-mismatch");
        app.post(path)
            .with_cookies_from(&a.session)
            .json(&body)
            .await
            .assert_conflict();
        a.post(&app, path, body.clone())
            .await
            .assert_unprocessable()
            .assert_invalid(&["room"]);
        body["room"] = b.room.clone();
        a.post(&app, path, body.clone()).await.assert_forbidden();
        body["sender_id"] = json!(b.id);
        a.chat(&app, path, body).await.assert_unprocessable();
    }
    events.assert_nothing_broadcasted();
    assert_eq!(a.sync(&app).await, created);
}

#[laravel::test]
async fn a_message_needs_one_explicit_audience_and_one_plain_unicode_line(app: Application) {
    let a = Player::new(&app, "Olive").await;
    let b = Player::new(&app, "Pine").await;
    befriend(&app, &a, &b).await;
    let events = broadcast::fake();
    for bad in [
        json!({"body":"Missing kind"}),
        json!({"kind":"global","body":"Everywhere"}),
        json!({"kind":"individual","body":"Missing player"}),
        json!({"kind":"group","body":"Missing group"}),
        json!({"kind":"group","player_id":b.id,"body":"Wrong address"}),
        json!({"kind":"individual","group_id":1,"player_id":b.id,"body":"Both"}),
        json!({"kind":"individual","player_id":b.id.to_string(),"body":"String"}),
        json!({"kind":"individual","player_id":0,"body":"Zero"}),
        json!({"kind":"individual","player_id":9007199254740992_u64,"body":"Too big"}),
        json!({"kind":"group","group_id":1.0,"body":"Floating"}),
        json!({"kind":"island","player_id":b.id,"body":"Private"}),
        json!({"kind":"island","group_id":null,"body":"Unexpected null"}),
        json!({"kind":"island","body":1234}),
        island(""),
        island(" \u{a0} "),
        island("a\nb"),
        island("tab\t"),
        island("\rleading"),
        island("\0raw"),
        island("NUL\0inside"),
        island("\u{2028}line"),
        island("multi\u{2029}paragraph"),
        island("hide\u{202e}direction"),
        island("\u{200b}"),
        island("<b>markup</b>"),
        island(&"🦊".repeat(281)),
    ] {
        a.chat(&app, SEND, bad).await.assert_unprocessable();
    }
    app.post(SEND)
        .with_cookies_from(&a.session)
        .header("X-Hearthstead-Play", &a.screen)
        .header("content-type", "application/json")
        .header("accept", "application/json")
        .body(format!(
            r#"{{"room":{},"kind":"individual","kind":"island","body":"Ambiguous"}}"#,
            a.room
        ))
        .await
        .assert_unprocessable();
    a.chat(&app, SEND, direct(&a, "Self")).await.assert_forbidden();
    a.chat(
        &app,
        SEND,
        json!({"kind":"individual","player_id":9007199254740991_u64,"body":"Unknown"}),
    )
    .await
    .assert_forbidden();
    a.chat(
        &app,
        SEND,
        json!({"kind":"group","group_id":9007199254740991_u64,"body":"Unknown"}),
    )
    .await
    .assert_forbidden();
    app.assert_database_count("chat_messages", 0).await;
    events.assert_nothing_broadcasted();
    let line = "🦊".repeat(280);
    let state = a.act(&app, SEND, island(&format!("  {line}  "))).await;
    assert_eq!(state["messages"][0]["body"], line);
    let literal = "We're here, $1 {name} -- 😊";
    a.act(&app, SEND, direct(&b, literal)).await;
    assert_eq!(b.sync(&app).await["messages"][0]["body"], literal);
}

#[laravel::test]
async fn joined_emoji_are_allowed_only_in_messages_and_count_as_unicode_scalars(app: Application) {
    let a = Player::new(&app, "Elm").await;
    let b = Player::new(&app, "Fir").await;
    befriend(&app, &a, &b).await;
    let limit = format!("{}👩‍🌾", "🌽".repeat(277));
    let sent = a.act(&app, SEND, island(&format!("  {limit}  "))).await;
    assert_eq!(sent["messages"][0]["body"], limit);
    let joined = "👩🏽‍🌾 👨‍👩‍👧‍👦 🏳️‍🌈";
    a.act(&app, SEND, direct(&b, joined)).await;
    assert_eq!(b.sync(&app).await["messages"][0]["body"], joined);
    for bad in [
        &format!("{limit}!"),
        "\u{200d}",
        "a\u{200d}b",
        "👩\u{200d}b",
        "a\u{200d}🌾",
        "👩\u{200d}",
        "👩\u{200c}🌾",
        "👩‍🌾\u{202e}text",
    ] {
        a.chat(&app, SEND, island(bad))
            .await
            .assert_unprocessable()
            .assert_invalid(&["body"]);
    }
    a.chat(&app, CREATE, json!({"name":"👩‍🌾","player_ids":[b.id]}))
        .await
        .assert_unprocessable()
        .assert_invalid(&["name"]);
}

#[laravel::test]
async fn requests_and_groups_are_strict_about_ids_names_and_selection(app: Application) {
    let a = Player::new(&app, "Mint").await;
    let b = Player::new(&app, "Rain").await;
    let code = a.sync(&app).await["code"].clone();
    b.sync(&app).await;
    for body in [
        json!({}),
        json!({"code":code,"player_id":a.id}),
        json!({"code":code,"player_id":null}),
        json!({"code":"not-a-code"}),
        json!({"player_id":a.id.to_string()}),
    ] {
        b.chat(&app, OFFER, body).await.assert_unprocessable();
    }
    befriend(&app, &a, &b).await;
    for body in [
        json!({"name":" ","player_ids":[b.id]}),
        json!({"name":"group\n","player_ids":[b.id]}),
        json!({"name":"☀".repeat(37),"player_ids":[b.id]}),
        json!({"name":"test","player_ids":[]}),
        json!({"name":"test","player_ids":[b.id,b.id]}),
        json!({"name":"test","player_ids":[b.id.to_string()]}),
        json!({"name":"test","player_ids":[0]}),
        json!({"name":"test","player_ids":{"0":b.id}}),
    ] {
        a.chat(&app, CREATE, body).await.assert_unprocessable();
    }
    a.chat(&app, CREATE, json!({"name":"Self","player_ids":[a.id]}))
        .await
        .assert_forbidden();
    app.assert_database_count("chat_groups", 0).await;
    let state = a
        .act(&app, CREATE, json!({"name":"☀".repeat(36),"player_ids":[b.id]}))
        .await;
    assert_eq!(state["groups"][0]["name"], "☀".repeat(36));
}

#[laravel::test]
async fn throttling_messages_does_not_block_sync_or_friend_requests(app: Application) {
    app.freeze_second();
    let a = Player::new(&app, "Mallow").await;
    let b = Player::new(&app, "Rue").await;
    a.sync(&app).await;
    let code = b.sync(&app).await["code"].clone();
    for _ in 0..40 {
        a.chat(&app, SEND, island("")).await.assert_unprocessable();
    }
    a.chat(&app, SEND, island("Throttled")).await.assert_status(429);
    assert_eq!(a.sync(&app).await["messages"], json!([]));
    a.act(&app, OFFER, json!({"code":code})).await;
}
