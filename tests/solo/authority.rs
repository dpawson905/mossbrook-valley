use super::*;

#[laravel::test]
async fn all_solo_routes_require_session_and_csrf_and_reject_an_owner_override(
    app: Application,
) -> laravel::Result<()> {
    app.freeze_second();
    let (owner, state) = start(&app).await?;
    let (other, theirs) = start(&app).await?;
    let hen = &state["animals"][0]["id"];
    let trade = json!({"rotation_id":state["merchant"]["id"],"kind":"wood","quantity":1});
    let line = json!({"id":laravel::str::uuid()});
    let piece = &state["interior"]["pieces"][0]["id"];
    for (path, mut input) in [
        (
            "/game/storage",
            json!({"kind":"wood","quantity":2,"direction":"deposit","expected":120}),
        ),
        ("/game/workshop", json!({"kind":"sickle","workbench_id":1})),
        ("/game/furniture/make", json!({"kind":"bench"})),
        (
            "/game/furniture/place",
            json!({"kind":"bench","x":0,"z":0,"rotation":0}),
        ),
        (
            "/game/furniture/pack",
            json!({"id":find(&state["objects"],"kind","bench")["id"]}),
        ),
        (
            "/game/tools/use",
            json!({"kind":"wide_can","id":state["crops"][0]["id"]}),
        ),
        (
            "/game/interior/place",
            json!({"kind":"fern","x":7,"z":7,"rotation":0,"revision":0}),
        ),
        (
            "/game/interior/move",
            json!({"id":piece,"x":7,"z":6,"rotation":0,"revision":0}),
        ),
        ("/game/interior/store", json!({"id":piece,"revision":0})),
        ("/game/till", json!({"x":0,"z":0})),
        (
            "/game/beds",
            json!({"x":0,"z":0,"width":1,"depth":1,"expected_count":1}),
        ),
        ("/game/lift-plant", json!({"id":state["crops"][0]["id"],"confirm":true})),
        ("/game/plant", json!({"kind":"turnip","x":16,"z":8})),
        (
            "/game/transplant",
            json!({"id":at(&state["crops"],10,5)["id"],"from_x":10,"from_z":5,"x":0,"z":0}),
        ),
        (
            "/game/gather",
            json!({"id":find(&state["objects"],"kind","weed")["id"]}),
        ),
        (
            "/game/water",
            json!({"id":find(&state["crops"],"kind","lavender")["id"]}),
        ),
        (
            "/game/harvest",
            json!({"id":find(&state["crops"],"kind","pumpkin")["id"]}),
        ),
        (
            "/game/lantern/light",
            json!({"id":find(&state["objects"],"kind","lantern")["id"]}),
        ),
        ("/game/animals/adopt", json!({"kind":"goat","name":"Blue"})),
        ("/game/animals/name", json!({"id":hen,"name":"Frost"})),
        ("/game/animals/pet", json!({"id":hen})),
        ("/game/animals/collect", json!({"id":hen})),
        (
            "/game/animals/eggs",
            json!({"id":find(&state["objects"],"kind","coop")["id"]}),
        ),
        ("/game/animals/mode", json!({"id":hen,"mode":"follow"})),
        ("/game/helper/hire", json!({})),
        ("/game/helper/settings", json!({"collect":true,"water":true})),
        ("/game/neighbors/meet", json!({"neighbor":"bea"})),
        (
            "/game/mini-golf",
            json!({"course_id":state["objects"][0]["id"],"strokes":[1,2,3]}),
        ),
        (
            "/game/favors/fulfill",
            json!({"id":state["neighbors"][0]["favor"]["id"]}),
        ),
        ("/game/favors/skip", json!({"id":state["neighbors"][0]["favor"]["id"]})),
        ("/game/glen/find", json!({"site":"hollow_log"})),
        (
            "/game/treasure",
            json!({"day":state["treasure"]["day"], "x":state["treasure"]["spots"][0]["x"], "z":state["treasure"]["spots"][0]["z"]}),
        ),
        ("/game/glen/solve", json!({"symbols":["ripple","leaf","sun","moon"]})),
        ("/game/merchant/buy", trade.clone()),
        ("/game/merchant/sell", trade),
        ("/game/craft", json!({"kind":"jam","quantity":1})),
        ("/game/fishing/cast", json!({"x":0,"z":16})),
        ("/game/fishing/cast", json!({"x":0,"z":0,"shore":"west"})),
        ("/game/fishing/cancel", line.clone()),
        ("/game/fishing/reel", line),
    ] {
        app.post(path)
            .json(input.clone())
            .await
            .assert_unauthorized()
            .assert_header_contains("content-type", "application/json");
        app.post(path)
            .acting_as(&owner)
            .header("sec-fetch-site", "cross-site")
            .json(input.clone())
            .await
            .assert_forbidden()
            .assert_header("x-csrf-error", "token-mismatch");
        input["owner_id"] = json!(other.id);
        post(&app, &owner, path, input)
            .await
            .assert_unprocessable()
            .assert_header_contains("content-type", "application/json");
    }
    assert_eq!(home(&app, &owner).await, state);
    assert_eq!(home(&app, &other).await, theirs);
    Ok(())
}

#[laravel::test]
async fn a_second_owner_cannot_change_or_collect_another_farms_resources(app: Application) -> laravel::Result<()> {
    app.freeze_second();
    let (owner, state) = start(&app).await?;
    let (other, theirs) = start(&app).await?;
    let hen = &state["animals"][0]["id"];
    let piece = &state["interior"]["pieces"][0]["id"];
    for (path, input) in [
        (
            "/game/interior/move",
            json!({"id":piece,"x":7,"z":6,"rotation":0,"revision":0}),
        ),
        ("/game/interior/store", json!({"id":piece,"revision":0})),
        (
            "/game/gather",
            json!({"id":find(&state["objects"],"kind","fallen_timber")["id"]}),
        ),
        (
            "/game/water",
            json!({"id":find(&state["crops"],"kind","lavender")["id"]}),
        ),
        (
            "/game/harvest",
            json!({"id":find(&state["crops"],"kind","turnip")["id"]}),
        ),
        ("/game/harvest", json!({"id":at(&state["orchard"],3,7)["id"]})),
        (
            "/game/lift-plant",
            json!({"id":at(&state["crops"],13,5)["id"],"confirm":true}),
        ),
        (
            "/game/transplant",
            json!({"id":at(&state["orchard"],3,7)["id"],"from_x":3,"from_z":7,"x":0,"z":0}),
        ),
        (
            "/game/lantern/light",
            json!({"id":find(&state["objects"],"kind","lantern")["id"]}),
        ),
        ("/game/animals/name", json!({"id":hen,"name":"Frost"})),
        ("/game/animals/pet", json!({"id":hen})),
        ("/game/animals/collect", json!({"id":hen})),
    ] {
        post(&app, &other, path, input)
            .await
            .assert_not_found()
            .assert_header_contains("content-type", "application/json");
    }
    assert_eq!(home(&app, &owner).await, state);
    assert_eq!(home(&app, &other).await, theirs);
    Ok(())
}

#[laravel::test]
async fn client_values_cannot_grant_items_accelerate_growth_or_move_animals(app: Application) -> laravel::Result<()> {
    app.freeze_second();
    let (owner, state) = start(&app).await?;
    let id = &state["animals"][0]["id"];
    let seed = json!({"kind":"carrot","x":16,"z":9});
    for field in [
        "watered",
        "rain_due_at",
        "rain_watered",
        "visitor_boosted",
        "seconds",
        "ready_at",
        "regrowth_at",
        "planted_at",
        "goals",
        "resources",
        "inventory",
        "homestead_id",
    ] {
        let mut input = seed.clone();
        input[field] = json!(0);
        post(&app, &owner, "/game/plant", input).await.assert_unprocessable();
    }
    for (path, input) in [
        ("/game/till", json!({"x":-1,"z":96})),
        ("/game/plant", json!({"kind":"egg","x":16,"z":9})),
        ("/game/water", json!({"id":state["crops"][0]["id"],"seconds":3600})),
        ("/game/harvest", json!({"id":state["crops"][0]["id"],"quantity":500})),
        (
            "/game/gather",
            json!({"id":find(&state["objects"],"kind","cabin")["id"]}),
        ),
        (
            "/game/lantern/light",
            json!({"id":find(&state["objects"],"kind","bench")["id"]}),
        ),
        ("/game/animals/adopt", json!({"name":"Kit","kind":"fox"})),
        ("/game/animals/adopt", json!({"name":"Kit","kind":"goat","x":0,"z":0})),
        ("/game/animals/adopt", json!({"name":"Kit","kind":"goat","price":0})),
        ("/game/animals/name", json!({"id":id,"name":"   "})),
        ("/game/animals/name", json!({"id":id,"name":"N".repeat(33)})),
        ("/game/animals/name", json!({"id":id,"name":"Kit","z":23})),
        ("/game/animals/pet", json!({"id":id,"next_drop_at":0})),
        ("/game/animals/collect", json!({"id":id,"available":900})),
        ("/game/helper/hire", json!({"level":3,"price":0})),
        ("/game/helper/settings", json!({"collect":true})),
        (
            "/game/helper/settings",
            json!({"collect":true,"water":false,"eggs":500}),
        ),
        (
            "/game/favors/fulfill",
            json!({"id":state["neighbors"][0]["favor"]["id"],"coins":900}),
        ),
        ("/game/favors/skip", json!({"id":"rowan"})),
        ("/game/glen/find", json!({"site":"castle"})),
        ("/game/glen/find", json!({"site":"hollow_log","x":1,"z":2})),
        ("/game/glen/find", json!({"site":"hollow_log","reward":"egg"})),
        (
            "/game/glen/solve",
            json!({"symbols":["ripple","leaf","moon","sun"],"reward":"barn"}),
        ),
        ("/game/glen/solve", json!({"symbols":["ripple"]})),
        ("/game/fishing/reel", json!({"id":1})),
        ("/game/fishing/cancel", json!({"id":"unknown"})),
    ] {
        post(&app, &owner, path, input).await.assert_unprocessable();
    }
    assert_eq!(home(&app, &owner).await, state);
    Ok(())
}
