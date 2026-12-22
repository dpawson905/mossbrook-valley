use super::*;

const MAKE: &str = "/game/workshop";
const USE: &str = "/game/tools/use";

fn place(kind: &str, x: i32, z: i32, rotation: i32) -> Value {
    json!({"kind":kind,"x":x,"z":z,"rotation":rotation})
}

async fn bench(app: &Application, owner: &User) -> Value {
    post(app, owner, "/game/place", place("workbench", 16, 0, 0))
        .await
        .assert_ok()
        .json()
}

fn recipe<'a>(state: &'a Value, id: &str) -> &'a Value {
    find(&state["workshop"]["recipes"], "id", id)
}

fn craft(state: &Value, id: &str) -> Value {
    json!({"kind":id,"workbench_id":find(&state["objects"],"kind","workbench")["id"]})
}

#[laravel::test]
async fn standing_workbench_gates_two_builds_but_removing_it_preserves_purchases_and_refunds_wood(
    app: Application,
) -> laravel::Result<()> {
    app.freeze_second();
    let (owner, first) = start(&app).await?;
    assert_eq!(first["workshop"]["has_workbench"], false);
    for (kind, width, depth, wood, fiber) in [
        ("workbench", 2, 1, 12, 0),
        ("hammock", 3, 1, 8, 10),
        ("picnic_table", 2, 2, 14, 4),
    ] {
        let plan = find(&first["build_catalog"], "id", kind);
        assert_eq!(plan["width"], width);
        assert_eq!(plan["depth"], depth);
        assert_eq!(plan["cost"], json!({"wood":wood,"stone":0,"fiber":fiber,"coins":0}));
        if kind == "workbench" {
            assert!(plan["unlock_source"].is_null());
        } else {
            assert_eq!(plan["unlock_source"], "workbench");
            post(&app, &owner, "/game/place", place(kind, 105, 79, 0))
                .await
                .assert_unprocessable()
                .assert_invalid(&["kind"]);
        }
    }
    let built = bench(&app, &owner).await;
    let id = &at(&built["objects"], 16, 0)["id"];
    assert_eq!(amount(&built, "wood"), 108);
    assert_eq!(built["world"]["coins"], 350);
    assert_eq!(built["workshop"]["has_workbench"], true);
    post(&app, &owner, "/game/place", place("hammock", 17, 0, 1))
        .await
        .assert_unprocessable();
    let moved = post(
        &app,
        &owner,
        "/game/relocate",
        json!({"id":id,"x":16,"z":0,"rotation":1}),
    )
    .await
    .assert_ok()
    .json();
    let rotated = at(&moved["objects"], 16, 0);
    assert_eq!(rotated["id"], *id);
    assert_eq!(rotated["width"], 1);
    assert_eq!(rotated["depth"], 2);
    post(&app, &owner, "/game/place", place("hammock", 105, 79, 1))
        .await
        .assert_ok();
    let decorated = post(&app, &owner, "/game/place", place("picnic_table", 106, 79, 0))
        .await
        .assert_ok()
        .json();
    let hammock = at(&decorated["objects"], 105, 79);
    assert_eq!(hammock["depth"], 3);
    assert_eq!(amount(&decorated, "wood"), 86);
    assert_eq!(amount(&decorated, "fiber"), 46);
    let removed = post(&app, &owner, "/game/remove", json!({"id":id}))
        .await
        .assert_ok()
        .json();
    assert_eq!(removed["workshop"], first["workshop"]);
    assert_eq!(amount(&removed, "wood"), 98);
    assert_eq!(at(&removed["objects"], 105, 79), hammock);
    assert_eq!(at(&removed["objects"], 106, 79)["kind"], "picnic_table");
    post(&app, &owner, "/game/place", place("hammock", 16, 0, 0))
        .await
        .assert_unprocessable()
        .assert_invalid(&["kind"]);
    post(&app, &owner, MAKE, craft(&built, "satchel"))
        .await
        .assert_not_found();
    post(
        &app,
        &owner,
        "/game/relocate",
        json!({"id":hammock["id"],"x":105,"z":82,"rotation":0}),
    )
    .await
    .assert_ok();
    for kind in ["picnic_table", "hammock"] {
        post(
            &app,
            &owner,
            "/game/remove",
            json!({"id":find(&removed["objects"],"kind",kind)["id"]}),
        )
        .await
        .assert_ok();
    }
    assert_eq!(home(&app, &owner).await["inventory"], first["inventory"]);
    Ok(())
}

#[laravel::test]
async fn gear_needs_a_real_owned_bench_and_carried_ingredients_and_can_only_be_paid_for_once(
    app: Application,
) -> laravel::Result<()> {
    app.freeze_second();
    let (owner, first) = start(&app).await?;
    let (other, theirs) = start(&app).await?;
    let built = bench(&app, &owner).await;
    let buy = craft(&built, "satchel");
    assert_eq!(built["workshop"]["recipes"].as_array().unwrap().len(), 3);
    for (id, wood, stone, fiber, coins) in [
        ("satchel", 6, 0, 12, 15),
        ("wide_can", 8, 6, 4, 10),
        ("sickle", 6, 8, 4, 12),
    ] {
        let plan = recipe(&built, id);
        assert_eq!(plan["owned"], false);
        assert_eq!(recipe(&first, id)["available"], false);
        assert_eq!(plan["available"], true);
        assert_eq!(
            plan["cost"],
            json!({"wood":wood,"stone":stone,"fiber":fiber,"coins":coins})
        );
    }
    post(&app, &other, MAKE, buy.clone()).await.assert_not_found();
    assert_eq!(home(&app, &other).await, theirs);
    let target = &first["crops"][0]["id"];
    post(&app, &owner, USE, json!({"kind":"sickle","id":target}))
        .await
        .assert_unprocessable()
        .assert_invalid(&["kind"]);
    for (path, body) in [
        (
            MAKE,
            json!({"kind":"sickle","workbench_id":find(&built["objects"],"kind","cabin")["id"]}),
        ),
        (
            MAKE,
            json!({"kind":"sickle","workbench_id":buy["workbench_id"],"cost":0}),
        ),
        (MAKE, json!({"kind":"pickaxe","workbench_id":buy["workbench_id"]})),
        (MAKE, json!({"kind":"wide_can","workbench_id":"1"})),
        (MAKE, json!({"kind":"wide_can","workbench_id":0})),
        (USE, json!({"kind":"sickle","id":target,"radius":42})),
        (USE, json!({"kind":"sickle","id":-1})),
        (USE, json!({"kind":"sickle","id":"7"})),
    ] {
        post(&app, &owner, path, body).await.assert_unprocessable();
    }
    assert_eq!(home(&app, &owner).await, built);
    let storage = "/game/storage";
    let banked = play(
        &app,
        &owner,
        storage,
        json!({"direction":"deposit","kind":"fiber","quantity":50,"expected":60}),
    )
    .await;
    assert_eq!(recipe(&banked, "satchel")["available"], false);
    assert_eq!(recipe(&banked, "sickle")["available"], true);
    post(&app, &owner, MAKE, buy.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["cost"]);
    let unchanged = home(&app, &owner).await;
    assert_eq!(unchanged["inventory"], banked["inventory"]);
    assert_eq!(unchanged["world"]["coins"], 350);
    play(
        &app,
        &owner,
        storage,
        json!({"direction":"withdraw","kind":"fiber","quantity":50,"expected":50}),
    )
    .await;
    let (a, b) = tokio::join!(post(&app, &owner, MAKE, buy.clone()), post(&app, &owner, MAKE, buy));
    let (winner, duplicate) = if a.status().is_success() { (a, b) } else { (b, a) };
    duplicate.assert_unprocessable().assert_invalid(&["kind"]);
    let equipped = winner.assert_ok().json();
    assert_eq!(equipped["storage"]["slots"], 36);
    assert_eq!(recipe(&equipped, "satchel")["owned"], true);
    assert_eq!(recipe(&equipped, "satchel")["available"], false);
    assert_eq!(amount(&equipped, "wood"), 102);
    assert_eq!(amount(&equipped, "fiber"), 48);
    assert_eq!(equipped["world"]["coins"], 335);
    post(&app, &owner, USE, json!({"kind":"satchel","id":target}))
        .await
        .assert_unprocessable();
    storage::set_quantity(&owner, "wood", 10 * 99).await?;
    let expanded = play(
        &app,
        &owner,
        "/game/gather",
        json!({"id":find(&built["objects"],"kind","fallen_timber")["id"]}),
    )
    .await;
    assert_eq!(expanded["storage"]["used"], 25);
    assert_eq!(expanded["storage"]["slots"], 36);
    assert_eq!(expanded["workshop"], equipped["workshop"]);
    Ok(())
}

#[laravel::test]
async fn area_tools_skip_ineligible_tiles_and_preserve_drops_goals_and_fruit_cycles(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, first) = start(&app).await?;
    let (_, foreign) = start(&app).await?;
    let built = bench(&app, &owner).await;
    let now = first["server_time"].as_i64().unwrap();
    for kind in ["wide_can", "sickle"] {
        play(&app, &owner, MAKE, craft(&built, kind)).await;
        post(&app, &owner, USE, json!({"kind":kind,"id":foreign["crops"][0]["id"]}))
            .await
            .assert_not_found();
    }
    let packed = post(
        &app,
        &owner,
        "/game/remove",
        json!({"id":at(&built["objects"],16,0)["id"]}),
    )
    .await
    .assert_ok()
    .json();
    assert_eq!(packed["workshop"]["has_workbench"], false);
    assert_eq!(amount(&packed, "wood"), 120 - 8 - 6);
    assert_eq!(amount(&packed, "stone"), 80 - 6 - 8);
    assert_eq!(amount(&packed, "fiber"), 60 - 4 - 4);
    assert_eq!(packed["world"]["coins"], 350 - 10 - 12);
    for (kind, x, z) in [
        ("apple", 106, 80),
        ("carrot", 105, 79),
        ("turnip", 107, 81),
        ("turnip", 107, 80),
        ("pumpkin", 108, 80),
    ] {
        play(
            &app,
            &owner,
            "/game/plant",
            json!({"kind":kind,"x":x,"z":z,"till":true}),
        )
        .await;
    }
    let planted = home(&app, &owner).await;
    let center = &at(&planted["orchard"], 106, 80)["id"];
    let water = json!({"kind":"wide_can","id":center});
    let harvest = json!({"kind":"sickle","id":center});
    let manual = play(
        &app,
        &owner,
        "/game/water",
        json!({"id":at(&planted["crops"],107,81)["id"]}),
    )
    .await;
    let wet = play(&app, &owner, USE, water.clone()).await;
    assert!(wet["message"].as_str().unwrap().contains("3 plants"));
    assert_eq!(at(&wet["orchard"], 106, 80)["ready_at"], now + 228 * HOUR);
    assert_eq!(at(&wet["crops"], 105, 79)["ready_at"], now + 60 * HOUR);
    assert_eq!(at(&wet["crops"], 107, 80)["ready_at"], now + 40 * HOUR);
    assert_eq!(at(&wet["crops"], 107, 81), at(&manual["crops"], 107, 81));
    assert_eq!(at(&wet["crops"], 108, 80), at(&planted["crops"], 108, 80));
    assert_eq!(goal(&wet, "water"), 4);
    for request in [water.clone(), harvest.clone()] {
        post(&app, &owner, USE, request)
            .await
            .assert_unprocessable()
            .assert_invalid(&["id"]);
    }
    app.travel(230.days());
    let ready = play(
        &app,
        &owner,
        "/game/plant",
        json!({"kind":"carrot","x":106,"z":81,"till":true}),
    )
    .await;
    assert_eq!(at(&ready["orchard"], 106, 80)["ripe"], true);
    assert_eq!(at(&ready["crops"], 108, 80)["ripe"], true);
    storage::set_quantity(&owner, "wood", 9 * 99).await?;
    let tight = home(&app, &owner).await;
    assert_eq!(tight["storage"]["used"], 23);
    post(&app, &owner, USE, harvest.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["inventory"]);
    assert_eq!(home(&app, &owner).await, tight);
    play(
        &app,
        &owner,
        "/game/storage",
        json!({"kind":"wood","direction":"deposit","quantity":198,"expected":891}),
    )
    .await;
    let picked = play(&app, &owner, USE, harvest.clone()).await;
    assert_eq!(picked["storage"]["used"], 24);
    assert_eq!(amount(&picked, "apple"), 5);
    assert_eq!(amount(&picked, "turnip"), 4);
    assert_eq!(amount(&picked, "carrot"), 3);
    assert_eq!(goal(&picked, "harvest"), 4);
    assert_eq!(at(&picked["crops"], 106, 81), at(&ready["crops"], 106, 81));
    assert_eq!(at(&picked["crops"], 108, 80), at(&ready["crops"], 108, 80));
    assert_eq!(at(&picked["objects"], 105, 79)["removable"], true);
    let regrowing = at(&picked["orchard"], 106, 80);
    assert_eq!(regrowing["id"], *center);
    assert_eq!(regrowing["planted_at"], now);
    assert_eq!(regrowing["regrowth_at"], now + 230 * DAY);
    assert_eq!(regrowing["ready_at"], now + 230 * DAY + 72 * HOUR);
    assert_eq!(regrowing["visitor_boosted"], false);
    post(&app, &owner, USE, harvest)
        .await
        .assert_unprocessable()
        .assert_invalid(&["id"]);
    let watered = play(&app, &owner, USE, water).await;
    assert_eq!(
        at(&watered["orchard"], 106, 80)["ready_at"],
        now + 230 * DAY + 60 * HOUR
    );
    assert_eq!(goal(&watered, "water"), 4);
    assert_eq!(watered["inventory"], picked["inventory"]);
    Ok(())
}
