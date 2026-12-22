use super::*;
use app::models::{Cost, Homestead, ObjectKind, PlacedObject};
use laravel::model::update;

const MAKE: &str = "/game/furniture/make";
const PLACE: &str = "/game/furniture/place";
const PACK: &str = "/game/furniture/pack";
const STORE: &str = "/game/storage";

fn site(kind: &str, x: i32, z: i32, rotation: i32) -> Value {
    json!({"kind":kind,"x":x,"z":z,"rotation":rotation})
}

fn transfer(direction: &str, quantity: i32, expected: i32) -> Value {
    json!({"kind":"decor_bench","direction":direction,"quantity":quantity,"expected":expected})
}

#[laravel::test]
async fn only_portable_plans_make_named_stock_and_each_piece_dismantles_for_its_price(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, initial) = start(&app).await?;
    let portable = [
        "bench",
        "lantern",
        "campfire",
        "flowerpot",
        "trellis",
        "spring_blossom",
        "summer_parasol",
        "autumn_maple",
        "winter_wreath",
        "paper_lanterns",
        "wind_chime_arbor",
        "hammock",
        "picnic_table",
    ];
    for plan in initial["build_catalog"].as_array().unwrap() {
        let kind = plan["id"].as_str().unwrap();
        if portable.contains(&kind) {
            assert_eq!(plan["portable"], true);
        } else {
            assert!(plan.get("portable").is_none());
            post(&app, &owner, PLACE, site(kind, 0, 0, 0))
                .await
                .assert_unprocessable()
                .assert_invalid(&["kind"]);
        }
        if !portable.contains(&kind) || !plan["unlock_source"].is_null() {
            post(&app, &owner, MAKE, json!({"kind":kind}))
                .await
                .assert_unprocessable()
                .assert_invalid(&["kind"]);
        }
    }
    assert_eq!(home(&app, &owner).await, initial);
    let mut farm = Homestead::owned_by(&owner).await?;
    let unlocks = vec![
        ObjectKind::Trellis,
        ObjectKind::SpringBlossom,
        ObjectKind::SummerParasol,
        ObjectKind::AutumnMaple,
        ObjectKind::WinterWreath,
        ObjectKind::PaperLanterns,
        ObjectKind::WindChimeArbor,
    ];
    update!(farm { unlocks }).await?;
    let before = post(&app, &owner, "/game/place", site("workbench", 16, 0, 0))
        .await
        .assert_ok()
        .json();
    for kind in portable {
        let plan = find(&before["build_catalog"], "id", kind);
        let stock = format!("decor_{kind}");
        let made = play(&app, &owner, MAKE, json!({"kind":kind})).await;
        assert_eq!(made["objects"], before["objects"]);
        assert_eq!(
            find(&made["inventory"], "kind", &stock),
            &json!({"kind":stock,"name":plan["name"],"quantity":1})
        );
        let placed = play(&app, &owner, PLACE, site(kind, 105, 79, 1)).await;
        let object = at(&placed["objects"], 105, 79);
        assert_eq!(object["kind"], kind);
        assert_eq!(object["width"], plan["depth"]);
        assert_eq!(object["depth"], plan["width"]);
        assert_eq!(object["refund"], plan["cost"]);
        assert_eq!(amount(&placed, &stock), 0);
        let removed = post(&app, &owner, "/game/remove", json!({"id":object["id"]}))
            .await
            .assert_ok()
            .json();
        for resource in ["wood", "stone", "fiber"] {
            assert_eq!(
                amount(&before, resource) - amount(&made, resource),
                plan["cost"][resource]
            );
            assert_eq!(amount(&placed, resource), amount(&made, resource));
            assert_eq!(amount(&removed, resource), amount(&before, resource));
        }
        assert_eq!(
            before["world"]["coins"].as_i64().unwrap() - made["world"]["coins"].as_i64().unwrap(),
            plan["cost"]["coins"]
        );
        assert_eq!(placed["world"]["coins"], made["world"]["coins"]);
        assert_eq!(removed["world"]["coins"], before["world"]["coins"]);
    }
    Ok(())
}

#[laravel::test]
async fn a_chest_stack_must_be_withdrawn_and_placement_and_packing_spend_exactly_one(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, initial) = start(&app).await?;
    let events = laravel::broadcast::fake();
    let bench = json!({"kind":"bench"});
    let destination = site("bench", 0, 0, 1);
    post(&app, &owner, PLACE, destination.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["inventory"]);
    assert_eq!(home(&app, &owner).await, initial);
    play(&app, &owner, MAKE, bench.clone()).await;
    let made = play(&app, &owner, MAKE, bench).await;
    assert_eq!(amount(&made, "decor_bench"), 2);
    assert_eq!(amount(&made, "wood"), 104);
    assert_eq!(amount(&made, "fiber"), 56);
    assert_eq!(made["world"]["coins"], 334);
    assert_eq!(made["storage"]["used"], 17);
    let deposit = transfer("deposit", 2, 2);
    let stored = play(&app, &owner, STORE, deposit.clone()).await;
    assert_eq!(
        stored["storage"]["chest"],
        json!([{"kind":"decor_bench","quantity":2,"name":"Garden bench"}])
    );
    assert_eq!(stored["storage"]["used"], 16);
    assert_eq!(amount(&stored, "decor_bench"), 0);
    post(&app, &owner, STORE, deposit).await.assert_conflict();
    post(&app, &owner, PLACE, destination.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["inventory"]);
    let ready = play(&app, &owner, STORE, transfer("withdraw", 1, 2)).await;
    assert_eq!(amount(&ready, "decor_bench"), 1);
    assert_eq!(ready["storage"]["chest"][0]["quantity"], 1);
    for (x, z) in [(14, 0), (34, 42), (111, 91), (12, 12), (16, 13)] {
        post(&app, &owner, PLACE, site("bench", x, z, 1))
            .await
            .assert_unprocessable()
            .assert_invalid(&["position"]);
    }
    let refreshed = home(&app, &owner).await;
    for field in ["inventory", "objects", "world", "storage"] {
        assert_eq!(refreshed[field], ready[field]);
    }
    events.assert_nothing_broadcasted();
    let placed = play(&app, &owner, PLACE, destination.clone()).await;
    let seat = at(&placed["objects"], 0, 0);
    assert_eq!(seat["width"], 2);
    assert_eq!(seat["depth"], 1);
    assert_eq!(amount(&placed, "decor_bench"), 0);
    post(&app, &owner, PLACE, site("bench", 105, 79, 0))
        .await
        .assert_unprocessable()
        .assert_invalid(&["inventory"]);
    let pack = json!({"id":seat["id"]});
    let packed = play(&app, &owner, PACK, pack.clone()).await;
    for field in ["inventory", "objects", "world", "storage"] {
        assert_eq!(packed[field], ready[field]);
    }
    post(&app, &owner, PACK, pack.clone()).await.assert_not_found();
    post(&app, &owner, "/game/remove", pack).await.assert_not_found();
    let restored = play(&app, &owner, PLACE, destination).await;
    let new_seat = at(&restored["objects"], 0, 0);
    assert_ne!(new_seat["id"], seat["id"]);
    assert_eq!(new_seat["refund"], seat["refund"]);
    let removed = post(&app, &owner, "/game/remove", json!({"id":new_seat["id"]}))
        .await
        .assert_ok()
        .json();
    assert_eq!(amount(&removed, "wood"), 112);
    assert_eq!(amount(&removed, "fiber"), 58);
    assert_eq!(removed["world"]["coins"], 342);
    assert_eq!(removed["storage"]["chest"], ready["storage"]["chest"]);
    assert_eq!(amount(&removed, "decor_bench"), 0);
    let notices = events.broadcast_named("world.changed");
    assert_eq!(notices.len(), 4);
    assert!(notices.iter().all(|event| event.payload == json!({})));
    Ok(())
}

#[laravel::test]
async fn competing_placements_and_packs_cannot_duplicate_the_last_piece(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, _) = start(&app).await?;
    let made = play(&app, &owner, MAKE, json!({"kind":"bench"})).await;
    let (a, b) = tokio::join!(
        post(&app, &owner, PLACE, site("bench", 0, 0, 1)),
        post(&app, &owner, PLACE, site("bench", 105, 79, 0)),
    );
    let (winner, loser, x, z) = if a.status().is_success() {
        (a, b, 0, 0)
    } else {
        (b, a, 105, 79)
    };
    loser.assert_unprocessable().assert_invalid(&["inventory"]);
    let placed = winner.assert_ok().json();
    assert_eq!(amount(&placed, "decor_bench"), 0);
    let pack = json!({"id":at(&placed["objects"], x, z)["id"]});
    let (a, b) = tokio::join!(post(&app, &owner, PACK, pack.clone()), post(&app, &owner, PACK, pack));
    let (winner, loser) = if a.status().is_success() { (a, b) } else { (b, a) };
    winner.assert_ok();
    loser.assert_not_found();
    let returned = home(&app, &owner).await;
    for field in ["objects", "world", "inventory", "storage"] {
        assert_eq!(returned[field], made[field]);
    }
    Ok(())
}

#[laravel::test]
async fn full_bags_preserve_paid_objects_and_roll_back_every_ingredient_and_coin(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, _) = start(&app).await?;
    let built = post(&app, &owner, "/game/place", site("bench", 0, 0, 1))
        .await
        .assert_ok()
        .json();
    let pack = json!({"id":at(&built["objects"], 0, 0)["id"]});
    storage::set_quantity(&owner, "wood", 10 * 99).await?;
    let full = home(&app, &owner).await;
    assert_eq!(full["storage"]["used"], 24);
    let events = laravel::broadcast::fake();
    for (path, body) in [(MAKE, json!({"kind":"bench"})), (PACK, pack.clone())] {
        post(&app, &owner, path, body)
            .await
            .assert_unprocessable()
            .assert_invalid(&["inventory"]);
        assert_eq!(home(&app, &owner).await, full);
    }
    // A full Bag can still take a piece when making it empties a material stack.
    storage::set_quantity(&owner, "wood", 9 * 99 + 8).await?;
    assert_eq!(home(&app, &owner).await["storage"]["used"], 24);
    let stack = play(&app, &owner, MAKE, json!({"kind":"bench"})).await;
    assert_eq!(amount(&stack, "wood"), 9 * 99);
    assert_eq!(amount(&stack, "decor_bench"), 1);
    assert_eq!(stack["storage"]["used"], 24);
    storage::set_quantity(&owner, "decor_bench", 99).await?;
    let complete = home(&app, &owner).await;
    post(&app, &owner, PACK, pack.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["inventory"]);
    assert_eq!(home(&app, &owner).await, complete);
    play(&app, &owner, STORE, transfer("deposit", 1, 99)).await;
    events.assert_nothing_broadcasted();
    let packed = play(&app, &owner, PACK, pack).await;
    assert_eq!(amount(&packed, "decor_bench"), 99);
    assert_eq!(packed["world"]["coins"], stack["world"]["coins"]);
    assert_eq!(packed["storage"]["used"], 24);
    assert_eq!(packed["storage"]["chest"][0]["quantity"], 1);
    post(&app, &owner, STORE, transfer("withdraw", 1, 1))
        .await
        .assert_unprocessable()
        .assert_invalid(&["inventory"]);
    assert_eq!(home(&app, &owner).await["storage"], packed["storage"]);
    Ok(())
}

#[laravel::test]
async fn paid_direct_builds_can_move_through_stock_after_the_workbench_is_gone(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, before) = start(&app).await?;
    let station = post(&app, &owner, "/game/place", site("workbench", 16, 0, 0))
        .await
        .assert_ok()
        .json();
    let workbench = json!({"id":at(&station["objects"], 16, 0)["id"]});
    post(&app, &owner, PACK, workbench.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["id"]);
    let built = post(&app, &owner, "/game/place", site("hammock", 105, 79, 0))
        .await
        .assert_ok()
        .json();
    let object = at(&built["objects"], 105, 79);
    post(&app, &owner, "/game/remove", workbench).await.assert_ok();
    post(&app, &owner, MAKE, json!({"kind":"hammock"}))
        .await
        .assert_unprocessable()
        .assert_invalid(&["kind"]);
    let packed = play(&app, &owner, PACK, json!({"id":object["id"]})).await;
    assert_eq!(amount(&packed, "decor_hammock"), 1);
    assert_eq!(amount(&packed, "wood"), 112);
    assert_eq!(amount(&packed, "fiber"), 50);
    let placed = play(&app, &owner, PLACE, site("hammock", 105, 79, 1)).await;
    let saved = at(&placed["objects"], 105, 79);
    assert_eq!(saved["depth"], 3);
    assert_eq!(saved["refund"], object["refund"]);
    let removed = post(&app, &owner, "/game/remove", json!({"id":saved["id"]}))
        .await
        .assert_ok()
        .json();
    assert_eq!(amount(&removed, "wood"), amount(&before, "wood"));
    assert_eq!(amount(&removed, "fiber"), amount(&before, "fiber"));
    Ok(())
}

#[laravel::test]
async fn free_partial_protected_and_unfinished_pieces_cannot_become_refundable_stock(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, before) = start(&app).await?;
    for kind in ["bench", "lantern", "campfire", "bed", "cabin", "berry_bush"] {
        let id = &find(&before["objects"], "kind", kind)["id"];
        post(&app, &owner, PACK, json!({"id":id}))
            .await
            .assert_unprocessable()
            .assert_invalid(&["id"]);
    }
    for (route, body) in [
        (MAKE, json!({})),
        (MAKE, json!({"kind":null})),
        (MAKE, json!({"kind":"decor_bench"})),
        (MAKE, json!({"kind":"bench","quantity":2})),
        (MAKE, json!({"kind":"bench","cost":0})),
        (PLACE, site("bench", 0, 0, 4)),
        (PLACE, site("bench", -1, 0, 0)),
        (PLACE, json!({"kind":"bench","x":0,"z":0})),
        (PLACE, json!({"kind":"bench","x":0,"z":0,"rotation":0,"build_cost":{}})),
        (PACK, json!({"id":"1"})),
        (PACK, json!({"id":0})),
        (PACK, json!({"id":null})),
        (PACK, json!({"id":before["objects"][0]["id"],"kind":"bench"})),
    ] {
        post(&app, &owner, route, body).await.assert_unprocessable();
    }
    assert_eq!(home(&app, &owner).await, before);
    let built = post(&app, &owner, "/game/place", site("coop", 105, 79, 0))
        .await
        .assert_ok()
        .json();
    let coop = at(&built["objects"], 105, 79);
    assert_eq!(coop["under_construction"], true);
    post(&app, &owner, PACK, json!({"id":coop["id"]}))
        .await
        .assert_unprocessable()
        .assert_invalid(&["id"]);
    let id = find(&before["objects"], "kind", "bench")["id"].as_u64().unwrap();
    for cost in [
        Cost::default(),
        Cost {
            wood: 1,
            ..Cost::default()
        },
    ] {
        update!(PlacedObject::query().filter(PlacedObject::id.eq(id)) { build_cost: cost }).await?;
        post(&app, &owner, PACK, json!({"id":id}))
            .await
            .assert_unprocessable()
            .assert_invalid(&["id"]);
    }
    storage::set_quantity(&owner, "fiber", 1).await?;
    let short = home(&app, &owner).await;
    post(&app, &owner, MAKE, json!({"kind":"bench"}))
        .await
        .assert_unprocessable()
        .assert_invalid(&["cost"]);
    assert_eq!(home(&app, &owner).await, short);
    assert_eq!(short["storage"], built["storage"]);
    Ok(())
}
