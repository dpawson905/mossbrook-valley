use super::*;

#[laravel::test]
async fn neighbors_dialogue_and_deliveries_stay_private_on_public_farms(app: Application) {
    app::testing::sunny_start(&app);
    let host = start(&app).await;
    let guest = start(&app).await;
    let farm = sharing(&app, &host, "public").await;
    let member = join(&app, &guest, &farm).await;
    let events = broadcast::fake();
    let meet = "/game/neighbors/meet";
    let bea = json!({"neighbor":"bea"});
    post(&app, &member, meet, bea.clone()).await.assert_forbidden();
    app.post(meet)
        .with_cookies_from(&host)
        .header("X-Hearthstead-Player", guest.json()["player"]["id"].to_string())
        .json(bea.clone())
        .await
        .assert_conflict();
    assert_eq!(get(&app, &host, "/game/home").await["neighbors"], farm["neighbors"]);
    assert_eq!(play(&app, &host, meet, bea).await, json!({"met":true}));
    let first = find(&farm["neighbors"], "id", "rowan");
    let helped = play(&app, &host, "/game/favors/fulfill", json!({"id":first["favor"]["id"]})).await;
    let next = find(&helped["neighbors"], "id", "rowan");
    let skipped = play(&app, &host, "/game/favors/skip", json!({"id":next["favor"]["id"]})).await;
    events.assert_nothing_broadcasted();
    assert_eq!(find(&skipped["neighbors"], "id", "bea")["met"], true);
    let rowan = find(&skipped["neighbors"], "id", "rowan");
    let visit = play(&app, &member, "/game/visit/refresh", room(&farm)).await;
    let directory = get(&app, &member, "/game/directory").await;
    for public in [visit, directory] {
        let visible = public.to_string();
        assert!(!visible.contains("\"met\""));
        for private in [&rowan["request_line"], &rowan["memory"], &rowan["favor"]["id"]] {
            assert!(!visible.contains(private.as_str().unwrap()));
        }
    }
}

#[laravel::test]
async fn the_mailbox_is_private_and_binds_one_plain_text_note_to_the_authenticated_author(app: Application) {
    app.freeze_second();
    let events = broadcast::fake();
    let owner = start(&app).await;
    let traveler = start(&app).await;
    let guest = play(&app, &traveler, "/game/profile", json!({"display_name":"Juniper"})).await;
    let farm = sharing(&app, &owner, "public").await;
    let joined = join(&app, &traveler, &farm).await;
    let target = &farm["social"]["room"];
    let note = |message: &str| json!({"room":target,"message":message});
    assert_eq!(get(&app, &owner, "/game/guestbook").await["entries"], json!([]));

    for invalid in [note("  "), note("<b>Nice!</b>"), note("a\nb"), note(&"x".repeat(201))] {
        post(&app, &joined, "/game/visit/note", invalid)
            .await
            .assert_unprocessable()
            .assert_invalid(&["message"]);
    }
    post(&app, &joined, "/game/visit/note", note("Slow down"))
        .await
        .assert_too_many_requests();
    app.travel(1.minute());
    post(
        &app,
        &joined,
        "/game/visit/note",
        json!({"room":target,"message":"Hello","author_id":owner.json()["player"]["id"]}),
    )
    .await
    .assert_unprocessable();
    post(&app, &owner, "/game/visit/note", note("Self"))
        .await
        .assert_not_found();
    let text = "Love the orchard & pumpkins!";
    let result = play(&app, &joined, "/game/visit/note", note(&format!("  {text}  "))).await;
    assert!(!result.to_string().contains(text));
    assert!(result["message"].as_str().unwrap().contains("mailbox"));
    let latest = get(&app, &owner, "/game/home").await;
    assert_eq!(latest["player"], owner.json()["player"]);
    let id = &latest["social"]["latest_note_id"];
    assert!(id.is_number());
    let book = get(&app, &owner, "/game/guestbook").await;
    assert_eq!(
        book,
        json!({
            "page":1, "has_more":false,
            "entries":[{"id":id,"author":public(&guest),"message":text,"created_at":laravel::now().timestamp().as_second()}]
        })
    );
    let arrival = events.broadcast_named("guestbook.arrived");
    assert_eq!(arrival.len(), 1);
    assert_eq!(arrival[0].channels, [inbox(&farm)]);
    assert_eq!(arrival[0].payload, json!({"id":id}));
    let forged = format!("/game/guestbook?owner_id={}", farm["player"]["id"]);
    assert_eq!(get(&app, &joined, &forged).await["entries"], json!([]));
    assert_eq!(get(&app, &traveler, "/game/home").await["player"], guest["player"]);
    let another = start(&app).await;
    let view = join(&app, &another, &farm).await.json();
    assert!(!view.to_string().contains(text));
    assert_eq!(get(&app, &owner, "/game/guestbook").await, book);
    assert_eq!(progress(&latest, "welcome"), 1);
    assert_eq!(
        get(&app, &owner, "/game/home").await["progression"],
        latest["progression"]
    );
}

#[laravel::test]
async fn friends_see_the_plot_and_pet_each_species_without_seeing_private_production(app: Application) {
    app.freeze_second();
    let host = start(&app).await;
    let guest = start(&app).await;
    for kind in ["dog", "cat", "goat"] {
        play(&app, &host, "/game/animals/adopt", json!({"kind":kind,"name":"Clover"})).await;
    }
    let farm = sharing(&app, &host, "code").await;
    let events = broadcast::fake();
    let joined = join(&app, &guest, &farm).await;
    let state = joined.json();
    assert_eq!(state["player"], visiting_player(&guest.json()));
    assert_eq!(state["host"], public(&farm));
    assert_eq!(
        state["social"],
        json!({"room":farm["social"]["room"],"channel":farm["social"]["channel"]})
    );
    assert_eq!(
        state["permissions"],
        json!({"water":true,"pet":true,"note":true,"emote":true,"build":false,"harvest":false,"collect":false,"fish":false})
    );
    for key in [
        "name",
        "width",
        "depth",
        "cabin_level",
        "season",
        "festival",
        "weather",
        "weather_changes_at",
        "water",
        "side_water",
        "shoals",
        "bridge",
        "island",
        "ocean_z",
        "terraces",
        "landmarks",
        "reserved",
        "merchant_sites",
        "visitor_spawn",
        "owner_spawn",
    ] {
        assert_eq!(state["world"][key], farm["world"][key], "{key}");
    }
    for key in [
        "code",
        "coins",
        "privacy",
        "goals",
        "unlocks",
        "owner_id",
        "invite_code",
    ] {
        assert!(state["world"].get(key).is_none(), "{key}");
    }
    for key in [
        "inventory",
        "helper",
        "merchant",
        "neighbors",
        "recipes",
        "progression",
        "glen",
        "harvested_crops",
        "fishing",
        "treasure",
        "build_catalog",
        "guestbook",
    ] {
        assert!(state.get(key).is_none(), "{key}");
    }
    for key in ["objects", "animals", "crops", "orchard"] {
        let rows = state[key].as_array().unwrap();
        assert_eq!(rows.len(), farm[key].as_array().unwrap().len());
        for row in rows {
            for private in [
                "homestead_id",
                "refund",
                "gather",
                "build_cost",
                "available",
                "water_due_at",
                "rain_due_at",
                "rain_watered",
                "next_drop_at",
                "mode",
            ] {
                assert!(row.get(private).is_none(), "{private}");
            }
        }
    }
    assert_eq!(state["crop_catalog"], farm["crop_catalog"]);
    let room = &state["social"]["room"];
    for (index, kind) in ["cat", "dog", "chicken", "goat"].into_iter().enumerate() {
        let animal = find(&state["animals"], "kind", kind);
        let before = find(&farm["animals"], "kind", kind);
        for key in ["id", "x", "z", "name", "color"] {
            assert_eq!(animal[key], before[key]);
        }
        let pet = play(&app, &joined, "/game/visit/pet", json!({"id":animal["id"],"room":room})).await;
        assert_eq!(find(&pet["animals"], "kind", kind)["petted_at"], state["server_time"]);
        let events = events.broadcast_named("animal.petted");
        assert_eq!(events.len(), index + 1);
        assert_eq!(events[index].channels, [channel(&farm)]);
        assert_eq!(
            events[index].payload,
            json!({"id":animal["id"],"player_id":state["player"]["id"]})
        );
    }
    post(
        &app,
        &joined,
        "/game/visit/pet",
        json!({"id":guest.json()["animals"][0]["id"],"room":room}),
    )
    .await
    .assert_not_found();
    let updated = get(&app, &host, "/game/home").await;
    assert_eq!(updated["inventory"], farm["inventory"]);
    for (after, before) in updated["animals"]
        .as_array()
        .unwrap()
        .iter()
        .zip(farm["animals"].as_array().unwrap())
    {
        for key in ["mode", "next_drop_at", "available", "x", "z", "id", "name"] {
            assert_eq!(after[key], before[key]);
        }
    }
}
