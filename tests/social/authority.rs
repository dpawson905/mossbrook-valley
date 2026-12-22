use super::*;

#[laravel::test]
async fn only_the_owner_at_home_can_use_storage_and_gear_and_only_the_garden_change_is_public(app: Application) {
    app::testing::sunny_start(&app);
    let host = start(&app).await;
    let guest = start(&app).await;
    let placed = play(
        &app,
        &host,
        "/game/place",
        json!({"kind":"workbench","x":16,"z":0,"rotation":0}),
    )
    .await;
    let shared = sharing(&app, &host, "public").await;
    let visitor = join(&app, &guest, &shared).await;
    let events = broadcast::fake();
    let bench = &at(&placed["objects"], 16, 0)["id"];
    let crop = &at(&placed["crops"], 10, 5)["id"];
    let bank = json!({"kind":"wood","direction":"deposit","quantity":5,"expected":108});
    let make = json!({"kind":"sickle","workbench_id":bench});
    let cut = json!({"kind":"sickle","id":crop});
    let decor = json!({"kind":"bench"});
    let site = json!({"kind":"bench","x":0,"z":0,"rotation":1});
    let pack = json!({"id":find(&guest.json()["objects"],"kind","bench")["id"]});
    for (path, body) in [
        ("/game/storage", &bank),
        ("/game/workshop", &make),
        ("/game/tools/use", &cut),
        ("/game/furniture/make", &decor),
        ("/game/furniture/place", &site),
        ("/game/furniture/pack", &pack),
    ] {
        post(&app, &visitor, path, body.clone()).await.assert_forbidden();
        app.post(path)
            .with_cookies_from(&host)
            .header("x-hearthstead-player", guest.json()["player"]["id"].to_string())
            .json(body)
            .await
            .assert_conflict()
            .assert_header("x-hearthstead-session", "changed");
    }
    play(&app, &host, "/game/storage", bank).await;
    let equipped = play(&app, &host, "/game/workshop", make).await;
    assert_eq!(equipped["storage"]["chest"], json!([{"kind":"wood","quantity":5}]));
    assert_eq!(find(&equipped["workshop"]["recipes"], "id", "sickle")["owned"], true);
    events.assert_nothing_broadcasted();
    let picked = play(&app, &host, "/game/tools/use", cut).await;
    assert_eq!(progress(&picked, "harvest"), 4);
    let changes = events.broadcast_named("world.changed");
    assert_eq!(changes.len(), 1);
    assert_eq!(changes[0].channels, [channel(&shared)]);
    assert_eq!(changes[0].payload, json!({}));
    let refreshed = play(&app, &visitor, "/game/visit/refresh", room(&shared)).await;
    assert_eq!(at(&refreshed["objects"], 16, 0)["kind"], "workbench");
    assert!(
        !refreshed["crops"]
            .as_array()
            .unwrap()
            .iter()
            .any(|plant| plant["id"] == *crop)
    );
    for public in [visitor.json(), refreshed, get(&app, &guest, "/game/directory").await] {
        let visible = public.to_string();
        for field in ["storage", "chest_quantity", "workshop", "inventory", "gear", "sickle"] {
            assert!(!visible.contains(&format!("\"{field}\"")));
        }
    }
    play(&app, &visitor, "/game/visit/leave", room(&shared)).await;
    let saved = get(&app, &guest, "/game/home").await;
    for field in ["inventory", "storage", "workshop"] {
        assert_eq!(saved[field], guest.json()[field]);
    }
}

#[laravel::test]
async fn cabin_contents_and_edits_are_private_and_visiting_cannot_spend_coins(app: Application) {
    app::testing::sunny_start(&app);
    let host = start(&app).await;
    let visitor = start(&app).await;
    let shared = sharing(&app, &host, "public").await;
    let joined = join(&app, &visitor, &shared).await;
    let events = broadcast::fake();
    let buy = json!({"kind":"basket","x":8,"z":7,"rotation":0,"revision":0});
    let cabin = play(&app, &host, "/game/interior/place", buy.clone()).await;
    let private = &cabin["interior"]["pieces"][6]["id"];
    for public in [
        joined.json(),
        play(&app, &joined, "/game/visit/refresh", room(&shared)).await,
        get(&app, &visitor, "/game/directory").await,
    ] {
        let visible = public.to_string();
        assert!(!visible.contains("interior") && !visible.contains(private.as_str().unwrap()));
    }
    for (path, body) in [
        ("/game/interior/place", buy.clone()),
        (
            "/game/interior/move",
            json!({"id":private,"x":6,"z":7,"rotation":0,"revision":1}),
        ),
        (
            "/game/interior/store",
            json!({"id":visitor.json()["interior"]["pieces"][0]["id"],"revision":0}),
        ),
    ] {
        post(&app, &joined, path, body).await.assert_forbidden();
    }
    events.assert_nothing_broadcasted();
    let home = get(&app, &host, "/game/home").await;
    assert_eq!(home["interior"], cabin["interior"]);
    assert_eq!(home["world"]["coins"], 350 - 12);
    play(&app, &joined, "/game/visit/leave", room(&shared)).await;
    let returned = get(&app, &visitor, "/game/home").await;
    assert_eq!(returned["interior"], visitor.json()["interior"]);
    assert_eq!(returned["world"]["coins"], 350);
    let bought = play(&app, &visitor, "/game/interior/place", buy).await;
    assert_eq!(bought["world"]["coins"], 350 - 12);
}

#[laravel::test]
async fn a_visit_keeps_ocean_lines_and_treasure_claims_on_the_players_own_farm(app: Application) {
    app::testing::sunny_start(&app);
    let host = start(&app).await;
    let guest = start(&app).await;
    let farm = sharing(&app, &host, "public").await;
    let visitor = join(&app, &guest, &farm).await;
    let events = broadcast::fake();
    let cast = play(&app, &host, "/game/fishing/cast", json!({"x":111,"z":95})).await;
    let line = &cast["fishing"]["cast"]["id"];
    let dig = |state: &Value, index: usize| {
        let spot = &state["treasure"]["spots"][index];
        json!({"day":state["treasure"]["day"],"x":spot["x"],"z":spot["z"]})
    };
    let paid = play(&app, &host, "/game/treasure", dig(&farm, 0)).await;
    assert_eq!(paid["treasure"]["total"], 1);
    assert_eq!(paid["fishing"], cast["fishing"]);
    let changes = events.broadcast_named("world.changed");
    assert_eq!(changes.len(), 1);
    assert_eq!(changes[0].channels, [channel(&farm)]);
    assert_eq!(changes[0].payload, json!({}));
    for public in [
        visitor.json(),
        play(&app, &visitor, "/game/visit/refresh", room(&farm)).await,
        get(&app, &visitor, "/game/directory").await,
    ] {
        let visible = public.to_string();
        for private in [
            "treasure",
            "latest_find",
            "first_found_at",
            "fishing",
            "rare_bonus",
            "has_sold",
            "approach",
            "fish_returns",
            "swimmer_id",
            "bites",
            "bite_at",
            line.as_str().unwrap(),
        ] {
            assert!(!visible.contains(private));
        }
    }

    let mut forged = dig(&farm, 1);
    forged["room"] = farm["social"]["room"].clone();
    post(&app, &visitor, "/game/treasure", forged)
        .await
        .assert_unprocessable();
    app.post("/game/treasure")
        .with_cookies_from(&visitor)
        .header("X-Hearthstead-Player", farm["player"]["id"].to_string())
        .json(dig(&farm, 1))
        .await
        .assert_status(409);
    let mine = play(&app, &visitor, "/game/treasure", dig(&guest.json(), 1)).await;
    assert_eq!(mine["player"], guest.json()["player"]);
    assert_eq!(mine["treasure"]["total"], 1);
    // The guest's dig in this stretch is spent, even if both maps picked the same tile.
    post(&app, &visitor, "/game/treasure", dig(&farm, 1))
        .await
        .assert_unprocessable()
        .assert_invalid(&["position"]);
    assert_eq!(get(&app, &guest, "/game/home").await["treasure"], mine["treasure"]);
    app.travel_to(bite_time(&cast["fishing"]["cast"]));
    for path in ["/game/fishing/reel", "/game/fishing/cancel"] {
        post(&app, &visitor, path, json!({"id":line})).await.assert_not_found();
    }
    let after = get(&app, &host, "/game/home").await;
    assert_eq!(after["fishing"], after_bite(&paid["fishing"]));
    for key in ["treasure", "inventory"] {
        assert_eq!(after[key], paid[key]);
    }
    assert_eq!(after["world"]["coins"], paid["world"]["coins"]);
    let second = play(&app, &host, "/game/treasure", dig(&farm, 1)).await;
    assert_eq!(second["treasure"]["total"], 2);
    play(&app, &host, "/game/fishing/reel", json!({"id":line})).await;
}

#[laravel::test]
async fn visitors_see_the_island_but_cannot_target_the_hosts_shores(app: Application) {
    app::testing::sunny_start(&app);
    let host = start(&app).await;
    let guest = start(&app).await;
    let farm = sharing(&app, &host, "code").await;
    let member = join(&app, &guest, &farm).await;
    let events = broadcast::fake();
    let cast = play(&app, &host, "/game/fishing/cast", json!({"x":0,"z":0,"shore":"west"})).await;
    let line = &cast["fishing"]["cast"];
    let spot = &farm["treasure"]["spots"][11];
    let dig = json!({"day":farm["treasure"]["day"],"x":spot["x"],"z":spot["z"]});
    let mut forged = dig.clone();
    forged["room"] = farm["social"]["room"].clone();
    post(&app, &member, "/game/treasure", forged)
        .await
        .assert_unprocessable();
    post(
        &app,
        &member,
        "/game/fishing/cast",
        json!({"x":0,"z":0,"shore":"west","room":farm["social"]["room"]}),
    )
    .await
    .assert_unprocessable();
    app.travel_to(bite_time(line));
    for path in ["/game/fishing/reel", "/game/fishing/cancel"] {
        post(&app, &member, path, json!({"id":line["id"]}))
            .await
            .assert_not_found();
    }
    let paid = play(&app, &host, "/game/treasure", dig).await;
    assert_eq!(paid["treasure"]["total"], 1);
    assert_eq!(paid["fishing"], after_bite(&cast["fishing"]));
    let visit = play(&app, &member, "/game/visit/refresh", room(&farm)).await;
    assert_eq!(visit["world"]["island"], true);
    assert_eq!(visit["world"]["terraces"], farm["world"]["terraces"]);
    assert_eq!(visit["world"]["shoals"], cast["world"]["shoals"]);
    post(
        &app,
        &member,
        "/game/fishing/cast",
        json!({"x":0,"z":0,"shore":"west","swimmer_id":line["swimmer_id"]}),
    )
    .await
    .assert_forbidden();
    assert!(visit.get("fishing").is_none() && visit.get("treasure").is_none());
    assert!(!visit.to_string().contains(line["id"].as_str().unwrap()));
    let returned = play(&app, &host, "/game/fishing/cancel", json!({"id":line["id"]})).await;
    assert_eq!(returned["fishing"], current_fishing(&farm["fishing"]));
    assert_eq!(returned["treasure"], paid["treasure"]);
    assert_eq!(returned["world"]["shoals"], farm["world"]["shoals"]);
    let changes = events.broadcast_named("world.changed");
    assert_eq!(changes.len(), 2);
    assert!(
        changes
            .iter()
            .all(|e| e.channels == [channel(&farm)] && e.payload == json!({}))
    );
}

#[laravel::test]
async fn a_visit_never_grants_owner_rights_even_with_real_host_ids_and_casts(app: Application) {
    app::testing::sunny_start(&app);
    let host = start(&app).await;
    let guest = start(&app).await;
    play(
        &app,
        &host,
        "/game/animals/adopt",
        json!({"kind":"cat","name":"Olive","mode":"follow"}),
    )
    .await;
    play(
        &app,
        &host,
        "/game/place",
        json!({"kind":"bench","x":0,"z":0,"rotation":0}),
    )
    .await;
    let shared = sharing(&app, &host, "public").await;
    let events = broadcast::fake();
    let cast = play(&app, &host, "/game/fishing/cast", json!({"x":0,"z":16})).await;
    let mine = play(&app, &guest, "/game/fishing/cast", json!({"x":1,"z":16})).await;
    let changes = events.broadcast_named("world.changed");
    assert_eq!(changes.len(), 2);
    assert_eq!(changes[0].channels, [channel(&shared)]);
    assert_eq!(changes[1].channels, [channel(&mine)]);
    let visitor = join(&app, &guest, &shared).await;
    let state = visitor.json();
    assert!(state.get("fishing").is_none());
    let cast_id = &cast["fishing"]["cast"]["id"];
    assert!(!state.to_string().contains(cast_id.as_str().unwrap()));
    app.travel_to(bite_time(&cast["fishing"]["cast"]).max(bite_time(&mine["fishing"]["cast"])));
    let baseline = get(&app, &host, "/game/home").await;
    let before = get(&app, &guest, "/game/home").await;
    for path in ["/game/fishing/cancel", "/game/fishing/reel"] {
        post(&app, &visitor, path, json!({"id":mine["fishing"]["cast"]["id"]}))
            .await
            .assert_forbidden();
    }
    let object = &at(&state["objects"], 0, 0)["id"];
    let crop = &at(&state["crops"], 17, 9)["id"];
    let hen = &find(&state["animals"], "kind", "chicken")["id"];
    let cat = &find(&state["animals"], "kind", "cat")["id"];
    for (path, input) in [
        ("/game/remove", json!({"id":object})),
        ("/game/relocate", json!({"id":object,"x":0,"z":1,"rotation":3})),
        (
            "/game/gather",
            json!({"id":find(&state["objects"],"kind","weed")["id"]}),
        ),
        (
            "/game/transplant",
            json!({"id":crop,"from_x":17,"from_z":9,"x":0,"z":0}),
        ),
        ("/game/harvest", json!({"id":at(&state["crops"],10,5)["id"]})),
        ("/game/water", json!({"id":crop})),
        ("/game/animals/collect", json!({"id":hen})),
        (
            "/game/animals/eggs",
            json!({"id":find(&state["objects"],"kind","coop")["id"]}),
        ),
        ("/game/animals/name", json!({"id":cat,"name":"Fern"})),
        ("/game/animals/mode", json!({"id":cat,"mode":"roam"})),
        ("/game/fishing/cancel", json!({"id":cast_id})),
        ("/game/fishing/reel", json!({"id":cast_id})),
    ] {
        post(&app, &visitor, path, input).await.assert_not_found();
    }
    let target = &shared["social"]["room"];
    for (path, input) in [
        (
            "/game/place",
            json!({"kind":"lantern","x":0,"z":0,"rotation":0,"room":target}),
        ),
        ("/game/fishing/cast", json!({"x":0,"z":16,"room":target})),
        (
            "/game/helper/settings",
            json!({"collect":true,"water":true,"room":target}),
        ),
        ("/game/visit/pet", json!({"room":target,"id":cat,"mode":"roam"})),
        (
            "/game/visit/water",
            json!({"room":target,"id":crop,"x":17,"z":9,"ready_at":0}),
        ),
        ("/game/visit/water", json!({"room":target,"id":crop,"x":"17","z":9})),
    ] {
        post(&app, &visitor, path, input).await.assert_unprocessable();
    }
    assert_eq!(get(&app, &host, "/game/home").await, baseline);
    assert_eq!(get(&app, &guest, "/game/home").await, before);
    play(&app, &visitor, "/game/visit/leave", room(&shared)).await;
    let returned = get(&app, &visitor, "/game/home").await;
    assert_eq!(returned["fishing"], after_bite(&mine["fishing"]));
    assert_eq!(baseline["fishing"], after_bite(&cast["fishing"]));
    play(
        &app,
        &guest,
        "/game/fishing/reel",
        json!({"id":mine["fishing"]["cast"]["id"]}),
    )
    .await;
    assert_eq!(get(&app, &host, "/game/home").await, baseline);
    play(&app, &host, "/game/fishing/reel", json!({"id":cast_id})).await;
    let changes = events.broadcast_named("world.changed");
    assert_eq!(changes.len(), 4);
    assert_eq!(changes[2].channels, [channel(&mine)]);
    assert_eq!(changes[3].channels, [channel(&shared)]);
    assert!(changes.iter().all(|e| e.payload == json!({})));
}

#[laravel::test]
async fn all_visit_writes_require_auth_and_csrf_and_reject_impersonation(app: Application) {
    let host = start(&app).await;
    let guest = start(&app).await;
    let farm = sharing(&app, &host, "public").await;
    let member = join(&app, &guest, &farm).await;
    let target = &farm["social"]["room"];
    let stealing = farm["player"]["id"].clone();
    let events = broadcast::fake();
    for path in ["/game/directory", "/game/guestbook"] {
        app.get(path).await.assert_unauthorized();
    }
    for (path, mut input) in [
        ("/game/privacy", json!({"privacy":"public"})),
        ("/game/invite/rotate", json!({})),
        ("/game/visit", room(&farm)),
        ("/game/visit/refresh", room(&farm)),
        ("/game/visit/leave", room(&farm)),
        (
            "/game/visit/water",
            json!({"room":target,"id":at(&farm["crops"],17,9)["id"],"x":17,"z":9}),
        ),
        ("/game/visit/pet", json!({"room":target,"id":farm["animals"][0]["id"]})),
        ("/game/visit/note", json!({"room":target,"message":"Hello"})),
        ("/game/pose", json!({"room":target,"x":1,"z":3,"yaw":0,"moving":false})),
        ("/game/emote", json!({"room":target,"emote":"wave"})),
    ] {
        app.post(path).json(input.clone()).await.assert_unauthorized();
        app.post(path)
            .with_cookies_from(&member)
            .header("sec-fetch-site", "cross-site")
            .json(input.clone())
            .await
            .assert_forbidden()
            .assert_header("x-csrf-error", "token-mismatch");
        input["owner_id"] = stealing.clone();
        post(&app, &member, path, input).await.assert_unprocessable();
    }
    let request = json!({"socket_id":"271.1234","channel_name":channel(&farm)});
    app.post("/broadcasting/auth")
        .with_cookies_from(&member)
        .header("sec-fetch-site", "cross-site")
        .json(request.clone())
        .await
        .assert_forbidden()
        .assert_header("x-csrf-error", "token-mismatch");
    app.post("/broadcasting/auth")
        .with_cookies_from(&member)
        .header("sec-fetch-site", "none")
        .header("x-csrf-token", member.header("x-csrf-token").unwrap())
        .json(request)
        .await
        .assert_ok();
    post(&app, &member, "/game/privacy", json!({"privacy":"friends"}))
        .await
        .assert_unprocessable();
    for bad in [
        json!({}),
        json!({"room":42}),
        json!({"code":false}),
        json!({"room":target,"code":laravel::str::uuid()}),
    ] {
        post(&app, &member, "/game/visit", bad).await.assert_unprocessable();
    }
    events.assert_nothing_broadcasted();
}

#[laravel::test]
async fn a_stale_tab_cannot_join_speak_or_leave_as_the_current_visitor(app: Application) {
    app.freeze_second();
    let host = start(&app).await;
    let farm = sharing(&app, &host, "public").await;
    let stale_id = start(&app).await.json()["player"]["id"].to_string();
    let guest = start(&app).await;
    let current = guest.json();
    let header = "x-hearthstead-player";
    app.post("/game/visit")
        .with_cookies_from(&guest)
        .header(header, &stale_id)
        .json(room(&farm))
        .await
        .assert_conflict()
        .assert_header("x-hearthstead-session", "changed");
    app.assert_database_count("visit_grants", 0).await;
    assert_eq!(progress(&get(&app, &host, "/game/home").await, "welcome"), 0);

    let target = &farm["social"]["room"];
    let note = json!({"room":target,"message":"Lovely orchard!"});
    let current_id = current["player"]["id"].to_string();
    app.post("/game/visit/note")
        .with_cookies_from(&guest)
        .header(header, &current_id)
        .json(&note)
        .await
        .assert_forbidden()
        .assert_header_missing("x-hearthstead-session");

    let member = join(&app, &guest, &farm).await;
    let events = broadcast::fake();
    for (path, input) in [
        ("/game/visit/note", note.clone()),
        ("/game/pose", json!({"room":target,"x":11,"z":17,"yaw":0,"moving":true})),
        ("/game/visit/leave", room(&farm)),
    ] {
        app.post(path)
            .with_cookies_from(&member)
            .header(header, &stale_id)
            .json(input)
            .await
            .assert_conflict()
            .assert_header("x-hearthstead-session", "changed");
    }
    events.assert_nothing_broadcasted();
    app.assert_database_count("visit_grants", 1).await;
    app.assert_database_count("guestbook_entries", 0).await;
    app.post("/game/visit/note")
        .with_cookies_from(&member)
        .header(header, &current_id)
        .json(note)
        .await
        .assert_ok();
    let book = get(&app, &host, "/game/guestbook").await;
    assert_eq!(book["entries"][0]["author"], public(&current));
}
