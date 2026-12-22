use super::*;
use app::models::User;
use laravel::db;

fn group_message(group: &Value, body: &str) -> Value {
    json!({"kind":"group","group_id":group,"body":body})
}

#[laravel::test]
async fn group_membership_and_missed_messages_follow_the_current_roster(app: Application) {
    let mut a = Player::new(&app, "Fern").await;
    let b = Player::new(&app, "Hazel").await;
    let mut c = Player::new(&app, "Acorn").await;
    a.share(&app, "public").await;
    befriend(&app, &a, &b).await;
    c.sync(&app).await;
    a.chat(&app, CREATE, json!({"name":"Strangers", "player_ids":[b.id,c.id]}))
        .await
        .assert_forbidden();
    app.assert_database_count("chat_groups", 0).await;
    let created = a
        .act(&app, CREATE, json!({"name":"  Campers 🌳 ", "player_ids":[b.id]}))
        .await;
    let id = &created["groups"][0]["id"];
    assert_eq!(
        created["groups"],
        json!([{
            "id":id, "name":"Campers 🌳", "owner_id":a.id, "members":[a.person(true),b.person(true)]
        }])
    );
    a.act(&app, UNFRIEND, json!({"player_id":b.id})).await;
    assert_eq!(b.sync(&app).await["groups"], created["groups"]);
    b.chat(&app, SEND, direct(&a, "Group only")).await.assert_forbidden();
    let add_c = json!({"group_id":id,"player_id":c.id});
    a.chat(&app, ADD, add_c.clone()).await.assert_forbidden();
    c.chat(&app, SEND, group_message(id, "Not invited"))
        .await
        .assert_forbidden();
    c.chat(&app, REMOVE, add_c.clone()).await.assert_forbidden();
    c.visit(&app, &a).await;
    assert_eq!(c.sync(&app).await["groups"], json!([]));
    b.chat(&app, ADD, add_c.clone()).await.assert_forbidden();
    a.act(&app, SEND, group_message(id, "Before joining")).await;
    let before = b.sync(&app).await;
    assert_eq!(before["messages"][0]["body"], "Before joining");
    assert_eq!(c.sync(&app).await["messages"], json!([]));
    let added = a.act(&app, ADD, add_c.clone()).await;
    assert_eq!(added["groups"][0]["members"].as_array().unwrap().len(), 3);
    assert_eq!(c.sync(&app).await["messages"], json!([]));
    a.chat(&app, ADD, add_c.clone()).await.assert_unprocessable();
    b.chat(&app, REMOVE, add_c.clone()).await.assert_forbidden();
    b.chat(&app, REMOVE, json!({"group_id":id,"player_id":a.id}))
        .await
        .assert_forbidden();
    let events = broadcast::fake();
    a.chat(&app, REMOVE, json!({"group_id":id,"player_id":9007199254740991_u64}))
        .await
        .assert_forbidden();
    events.assert_nothing_broadcasted();
    b.act(&app, SEND, group_message(id, "Team only")).await;
    let message = &c.sync(&app).await["messages"][0];
    assert_eq!(message["body"], "Team only");
    assert_eq!(message["group_id"], *id);
    assert_eq!(message["kind"], "group");
    assert_eq!(message["sender_id"], b.id);
    assert!(message["player_id"].is_null());
    let changed = events.broadcast_named("chat.changed");
    assert_eq!(changed.len(), 2);
    for target in [a.id, c.id] {
        assert!(
            changed
                .iter()
                .any(|event| event.channels == [format!("private-farmer.{target}")] && event.payload == json!({}))
        );
    }
    a.act(&app, REMOVE, add_c.clone()).await;
    assert_eq!(c.sync(&app).await["messages"], json!([]));
    c.chat(&app, SEND, group_message(id, "Removed"))
        .await
        .assert_forbidden();
    a.act(&app, ADD, add_c.clone()).await;
    assert_eq!(c.sync(&app).await["messages"], json!([]));
    c.act(&app, SEND, group_message(id, "Back again")).await;
    let left = c.act(&app, REMOVE, add_c).await;
    assert_eq!(left["groups"], json!([]));
    assert_eq!(left["messages"], json!([]));
    let disbanded = a.act(&app, REMOVE, json!({"group_id":id,"player_id":a.id})).await;
    assert_eq!(disbanded["groups"], json!([]));
    assert_eq!(b.sync(&app).await["messages"], json!([]));
    b.chat(&app, SEND, group_message(id, "Gone")).await.assert_forbidden();
    app.assert_database_count("chat_deliveries", 0).await;
    app.assert_database_count("chat_members", 0).await;
    app.assert_database_count("chat_messages", 0).await;
}

#[laravel::test]
async fn friend_and_group_messages_follow_a_visit_but_only_with_continuous_membership(app: Application) {
    let mut host = Player::new(&app, "Frost").await;
    let mut guest = Player::new(&app, "Flake").await;
    host.share(&app, "public").await;
    befriend(&app, &host, &guest).await;
    let group = host
        .act(&app, CREATE, json!({"name":"Snow","player_ids":[guest.id]}))
        .await;
    let id = &group["groups"][0]["id"];
    host.act(&app, SEND, direct(&guest, "Come visit")).await;
    host.act(&app, SEND, group_message(id, "Packing")).await;
    let before = guest.sync(&app).await;
    assert_eq!(before["messages"].as_array().unwrap().len(), 2);
    guest.act(&app, SEND, island("Home")).await;
    host.act(&app, SEND, island("Before arrival")).await;

    guest.visit(&app, &host).await;
    host.chat(&app, SEND, direct(&guest, "In transit"))
        .await
        .assert_forbidden();
    host.act(&app, SEND, group_message(id, "In transit")).await;
    guest
        .chat(&app, SEND, group_message(id, "Before sync"))
        .await
        .assert_conflict();
    assert_eq!(guest.sync(&app).await["messages"], before["messages"]);
    let together = guest.act(&app, SEND, direct(&host, "Made it")).await;
    assert_eq!(together["messages"].as_array().unwrap().len(), 3);
    host.act(&app, SEND, island("At the coast")).await;
    assert_eq!(guest.sync(&app).await["messages"][3]["body"], "At the coast");
    guest.leave(&app).await;
    assert_eq!(guest.sync(&app).await["messages"], together["messages"]);
    guest.visit(&app, &host).await;
    assert_eq!(guest.sync(&app).await["messages"], together["messages"]);

    guest.leave(&app).await;
    let member = json!({"group_id":id,"player_id":guest.id});
    host.act(&app, REMOVE, member.clone()).await;
    host.act(&app, ADD, member).await;
    let rejoined = guest.sync(&app).await;
    assert_eq!(
        rejoined["messages"],
        json!([together["messages"][0], together["messages"][2]])
    );
    host.act(&app, UNFRIEND, json!({"player_id":guest.id})).await;
    assert_eq!(guest.sync(&app).await["messages"], json!([]));
    befriend(&app, &host, &guest).await;
    assert_eq!(guest.sync(&app).await["messages"], json!([]));
}

#[laravel::test]
async fn a_background_lapse_keeps_only_delivered_private_messages_until_expiry(
    app: Application,
) -> laravel::Result<()> {
    app.freeze_second();
    let a = Player::new(&app, "Sleet").await;
    let b = Player::new(&app, "Rain").await;
    befriend(&app, &a, &b).await;
    let group = a.act(&app, CREATE, json!({"name":"Weather","player_ids":[b.id]})).await;
    let id = &group["groups"][0]["id"];
    a.act(&app, SEND, direct(&b, "Before sleep")).await;
    a.act(&app, SEND, group_message(id, "Forecast")).await;
    let delivered = b.sync(&app).await;
    assert_eq!(delivered["messages"].as_array().unwrap().len(), 2);
    b.act(&app, SEND, island("Local")).await;
    app.travel(40.seconds());
    app::testing::purge_chat().await?;
    app.assert_database_count("chat_presences", 0).await;
    a.sync(&app).await;
    a.chat(&app, SEND, direct(&b, "While asleep")).await.assert_forbidden();
    a.act(&app, SEND, group_message(id, "While asleep")).await;
    assert_eq!(b.sync(&app).await["messages"], delivered["messages"]);
    app.travel(29.minutes().seconds(20));
    assert_eq!(b.sync(&app).await["messages"], json!([]));
    app::testing::purge_chat().await?;
    app.assert_database_count("chat_deliveries", 1).await;
    Ok(())
}

#[laravel::test]
async fn offline_friends_can_be_members_but_do_not_get_a_backlog(app: Application) {
    app.freeze_second();
    let a = Player::new(&app, "Brook").await;
    let b = Player::new(&app, "Sky").await;
    befriend(&app, &a, &b).await;
    app.travel(41.seconds());
    a.sync(&app).await;
    let state = a.act(&app, CREATE, json!({"name":"Clouds","player_ids":[b.id]})).await;
    let group = &state["groups"][0];
    assert_eq!(group["members"], json!([a.person(true), b.person(false)]));
    a.act(&app, SEND, group_message(&group["id"], "While away")).await;
    let returned = b.sync(&app).await;
    assert_eq!(returned["messages"], json!([]));
    assert_eq!(
        returned["groups"][0]["members"],
        json!([a.person(true), b.person(true)])
    );
}

#[laravel::test]
async fn group_capacity_includes_the_creator_on_both_creation_and_add(app: Application) -> laravel::Result<()> {
    let a = Player::new(&app, "Lake").await;
    a.sync(&app).await;
    let users = User::factory().count(16).create().await?;
    let ids: Vec<_> = users.iter().map(|user| user.id).collect();
    let owner = a.id;
    db::query!(
        "INSERT INTO friendships (requester_id,recipient_id,accepted)
         SELECT {owner},id,true FROM users WHERE id IN ({...ids})"
    )
    .insert()
    .await?;
    a.chat(&app, CREATE, json!({"name":"Full","player_ids":ids}))
        .await
        .assert_unprocessable();
    let result = a
        .act(&app, CREATE, json!({"name":"Full","player_ids":&ids[..15]}))
        .await;
    let group = &result["groups"][0];
    assert_eq!(group["members"].as_array().unwrap().len(), 16);
    let member = |index: usize| json!({"group_id":group["id"],"player_id":ids[index]});
    a.chat(&app, ADD, member(15)).await.assert_unprocessable();
    a.act(&app, REMOVE, member(14)).await;
    let (first, second) = tokio::join!(a.chat(&app, ADD, member(14)), a.chat(&app, ADD, member(15)));
    let (added, full) = if first.status().is_success() {
        (first, second)
    } else {
        (second, first)
    };
    added.assert_ok().assert_json_count_at("groups.0.members", 16);
    full.assert_unprocessable().assert_invalid(&["player_id"]);
    app.assert_database_count("chat_members", 16).await;
    Ok(())
}
