use super::*;
use app::models::{Gear, Homestead, InventoryItem};
use laravel::model::update;

const STORAGE: &str = "/game/storage";

fn transfer(kind: &str, direction: &str, quantity: i64, expected: i64) -> Value {
    json!({"kind":kind,"direction":direction,"quantity":quantity,"expected":expected})
}

fn stored(state: &Value, kind: &str) -> i64 {
    find(&state["storage"]["chest"], "kind", kind)["quantity"]
        .as_i64()
        .unwrap()
}

pub(super) async fn set_quantity(owner: &User, kind: &str, amount: i32) -> laravel::Result<()> {
    let farm = Homestead::owned_by(owner).await?;
    update!(InventoryItem::query().filter(
        InventoryItem::homestead_id.eq(farm.id) & InventoryItem::kind.eq(kind)
    ) { quantity: amount })
    .await?;
    Ok(())
}

#[laravel::test]
async fn chest_moves_whole_or_partial_stacks_once_and_keeps_stored_items_out_of_trade_and_builds(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, start) = start(&app).await?;
    assert_eq!(
        start["storage"],
        json!({"slots":24,"used":16,"stack_size":99,"chest":[]})
    );
    let deposit = transfer("wood", "deposit", 21, 120);
    let (a, b) = tokio::join!(
        post(&app, &owner, STORAGE, deposit.clone()),
        post(&app, &owner, STORAGE, deposit),
    );
    let (winner, stale) = if a.status().is_success() { (a, b) } else { (b, a) };
    stale.assert_conflict().assert_header_missing("x-hearthstead-session");
    let first = winner.assert_ok().json();
    assert_eq!(amount(&first, "wood"), 99);
    assert_eq!(first["storage"]["used"], 15);
    assert_eq!(stored(&first, "wood"), 21);
    let empty = play(&app, &owner, STORAGE, transfer("wood", "deposit", 99, 99)).await;
    assert_eq!(amount(&empty, "wood"), 0);
    assert_eq!(empty["storage"]["used"], 14);
    assert_eq!(stored(&empty, "wood"), 120);
    assert_eq!(
        find(&empty["inventory"], "kind", "wood"),
        &json!({"kind":"wood","quantity":0})
    );
    let trade = json!({"kind":"wood","quantity":1,"rotation_id":start["merchant"]["id"]});
    post(&app, &owner, "/game/merchant/sell", trade.clone())
        .await
        .assert_unprocessable();
    post(
        &app,
        &owner,
        "/game/place",
        json!({"kind":"workbench","x":16,"z":0,"rotation":0}),
    )
    .await
    .assert_unprocessable()
    .assert_invalid(&["cost"]);
    assert_eq!(home(&app, &owner).await["storage"], empty["storage"]);
    let bought = play(&app, &owner, "/game/merchant/buy", trade).await;
    assert_eq!(amount(&bought, "wood"), 1);
    assert_eq!(stored(&bought, "wood"), 120);
    let withdraw = transfer("wood", "withdraw", 120, 120);
    let returned = play(&app, &owner, STORAGE, withdraw.clone()).await;
    assert_eq!(amount(&returned, "wood"), 121);
    assert_eq!(returned["storage"], start["storage"]);
    post(&app, &owner, STORAGE, withdraw).await.assert_conflict();
    let saved = home(&app, &owner).await;
    assert_eq!(saved["inventory"], returned["inventory"]);
    assert_eq!(saved["world"]["coins"], bought["world"]["coins"]);
    Ok(())
}

#[laravel::test]
async fn transfer_input_is_strict_and_legacy_excess_can_be_banked_without_loss(
    app: Application,
) -> laravel::Result<()> {
    app.freeze_second();
    let (owner, first) = start(&app).await?;
    let valid = transfer("wood", "deposit", 1, 120);
    for (field, invalid) in [
        ("quantity", json!(0)),
        ("quantity", json!(-2)),
        ("quantity", json!(1.5)),
        ("quantity", json!("2")),
        ("quantity", json!(121)),
        ("expected", json!(0)),
        ("expected", json!("120")),
        ("expected", Value::Null),
        ("direction", json!("gift")),
        ("kind", json!("coins")),
        ("kind", json!("wide_can")),
        ("chest_quantity", json!(1)),
        ("homestead_id", json!(1)),
    ] {
        let mut body = valid.clone();
        body[field] = invalid;
        post(&app, &owner, STORAGE, body).await.assert_unprocessable();
    }
    assert_eq!(home(&app, &owner).await, first);
    set_quantity(&owner, "wood", i32::MAX).await?;
    let overfull = home(&app, &owner).await;
    let total = i64::from(i32::MAX);
    assert_eq!(amount(&overfull, "wood"), total);
    assert_eq!(overfull["storage"]["used"], 14 + (total + 98) / 99);
    let banked = play(&app, &owner, STORAGE, transfer("wood", "deposit", total, total)).await;
    assert_eq!(banked["storage"]["used"], 14);
    assert_eq!(stored(&banked, "wood"), total);
    post(&app, &owner, STORAGE, transfer("wood", "withdraw", total, total))
        .await
        .assert_unprocessable()
        .assert_invalid(&["inventory"]);
    assert_eq!(home(&app, &owner).await["storage"], banked["storage"]);
    let filled = play(&app, &owner, STORAGE, transfer("wood", "withdraw", 10 * 99, total)).await;
    assert_eq!(filled["storage"]["used"], 24);
    assert_eq!(amount(&filled, "wood"), 10 * 99);
    assert_eq!(stored(&filled, "wood"), total - 10 * 99);
    assert_eq!(filled["world"]["coins"], first["world"]["coins"]);
    Ok(())
}

#[laravel::test]
async fn a_full_bag_rolls_back_every_pickup_and_keeps_the_hooked_fish_for_a_retry(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, _) = start(&app).await?;
    let farm = Homestead::owned_by(&owner).await?;
    update!(InventoryItem::query().filter(InventoryItem::homestead_id.eq(farm.id)) {quantity:99}).await?;
    set_quantity(&owner, "wood", 10 * 99).await?;
    let cast = play(&app, &owner, "/game/fishing/cast", json!({"x":0,"z":16})).await;
    let target = &cast["fishing"]["cast"]["swimmer_id"];
    let hook = |state: &Value| {
        state["world"]["shoals"]
            .as_array()
            .unwrap()
            .iter()
            .find(|fish| fish["id"] == *target)
            .unwrap()
            .clone()
    };
    let reel = json!({"id":cast["fishing"]["cast"]["id"]});
    app.travel_to(bite_time(&cast["fishing"]["cast"]));
    let state = home(&app, &owner).await;
    assert_eq!(state["storage"]["used"], 24);
    assert_eq!(state["harvested_crops"], json!({}));
    let site = find(&state["treasure"]["spots"], "area", "trail");
    let object = |kind| json!({"id":find(&state["objects"],"kind",kind)["id"]});
    let favor = &find(&state["neighbors"], "id", "rowan")["favor"];
    for (path, input) in [
        (
            "/game/merchant/buy",
            json!({"kind":"wood","quantity":1,"rotation_id":state["merchant"]["id"]}),
        ),
        ("/game/animals/eggs", object("coop")),
        ("/game/animals/collect", json!({"id":state["animals"][0]["id"]})),
        ("/game/harvest", json!({"id":at(&state["crops"],10,5)["id"]})),
        ("/game/harvest", json!({"id":at(&state["orchard"],103,71)["id"]})),
        ("/game/gather", object("fallen_timber")),
        ("/game/gather", object("berry_bush")),
        ("/game/glen/find", json!({"site":"hollow_log"})),
        ("/game/favors/fulfill", json!({"id":favor["id"]})),
        ("/game/craft", json!({"kind":"jam","quantity":1})),
        (
            "/game/treasure",
            json!({"day":state["treasure"]["day"],"x":site["x"],"z":site["z"]}),
        ),
        ("/game/fishing/reel", reel.clone()),
    ] {
        post(&app, &owner, path, input)
            .await
            .assert_unprocessable()
            .assert_invalid(&["inventory"]);
    }
    assert_eq!(home(&app, &owner).await, state);
    assert_eq!(hook(&state)["busy"], true);
    assert!(hook(&state).get("returns_at").is_none());
    assert!(Homestead::owned_by(&owner).await?.fish_returns.is_empty());
    play(&app, &owner, STORAGE, transfer("wood", "deposit", 99, 10 * 99)).await;
    let caught = play(&app, &owner, "/game/fishing/reel", reel.clone()).await;
    assert_eq!(caught["storage"]["used"], 24);
    assert_eq!(stored(&caught, "wood"), 99);
    assert!(caught["fishing"]["cast"].is_null());
    let fish = caught["fishing"]["latest_catch"]["kind"].as_str().unwrap();
    assert_eq!(hook(&caught)["kind"], fish);
    assert!(hook(&caught)["returns_at"].is_i64());
    assert!(hook(&caught).get("busy").is_none());
    assert_eq!(amount(&caught, fish), 1);
    post(&app, &owner, "/game/fishing/reel", reel).await.assert_not_found();
    Ok(())
}

#[laravel::test]
async fn crafting_reuses_freed_slots_and_a_full_bag_preserves_a_refundable_build(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, _) = start(&app).await?;
    let built = post(
        &app,
        &owner,
        "/game/place",
        json!({"kind":"workbench","x":16,"z":0,"rotation":0}),
    )
    .await
    .assert_ok()
    .json();
    let remove = json!({"id":at(&built["objects"],16,0)["id"]});
    set_quantity(&owner, "wood", 10 * 99).await?;
    let full = home(&app, &owner).await;
    assert_eq!(full["storage"]["used"], 24);
    post(&app, &owner, "/game/remove", remove.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["inventory"]);
    assert_eq!(home(&app, &owner).await, full);
    let crafted = play(&app, &owner, "/game/craft", json!({"kind":"cheese","quantity":1})).await;
    assert_eq!(amount(&crafted, "milk"), 0);
    assert_eq!(amount(&crafted, "cheese"), 1);
    assert_eq!(crafted["storage"], full["storage"]);
    let learned = play(
        &app,
        &owner,
        "/game/merchant/buy",
        json!({"kind":"blueprint","quantity":1,"rotation_id":full["merchant"]["id"]}),
    )
    .await;
    assert_eq!(learned["storage"], full["storage"]);
    assert_eq!(learned["inventory"], crafted["inventory"]);
    let banked = play(&app, &owner, STORAGE, transfer("wood", "deposit", 12, 10 * 99)).await;
    assert_eq!(banked["storage"]["used"], 24);
    let refunded = post(&app, &owner, "/game/remove", remove.clone())
        .await
        .assert_ok()
        .json();
    assert_eq!(refunded["workshop"]["has_workbench"], false);
    assert_eq!(amount(&refunded, "wood"), 10 * 99);
    assert_eq!(refunded["storage"], banked["storage"]);
    post(&app, &owner, "/game/remove", remove).await.assert_not_found();
    Ok(())
}

#[laravel::test]
async fn kit_uses_the_last_partial_stacks_and_banks_excess_once_on_worker_and_access(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, _) = start(&app).await?;
    let (other, _) = start(&app).await?;
    play(
        &app,
        &owner,
        "/game/animals/adopt",
        json!({"kind":"goat","name":"Bramble"}),
    )
    .await;
    set_quantity(&owner, "milk", 98).await?;
    for (player, gear) in [(&owner, vec![]), (&other, vec![Gear::Satchel])] {
        set_quantity(player, "wood", 9 * 99).await?;
        assert_eq!(home(&app, player).await["storage"]["used"], 23);
        let mut farm = Homestead::owned_by(player).await?;
        update!(farm {
            gear,
            kit_hired_at: laravel::now().timestamp(),
            kit_collect: true
        })
        .await?;
    }
    app.travel(50.days());
    for _ in 0..2 {
        app.job(app::jobs::AdvanceHomesteads).await.assert_succeeded();
        let farm = Homestead::owned_by(&owner).await?;
        assert_eq!((farm.kit_eggs, farm.kit_milk), (102, 50));
        for (kind, overflow) in [("egg", 3), ("milk", 49)] {
            let row = InventoryItem::query()
                .filter(InventoryItem::homestead_id.eq(farm.id) & InventoryItem::kind.eq(kind))
                .first_or_fail()
                .await?;
            assert_eq!((row.quantity, row.chest_quantity), (99, overflow));
        }
    }
    let theirs = home(&app, &other).await;
    assert_eq!(amount(&theirs, "egg"), 102);
    assert_eq!(theirs["storage"]["used"], 25);
    assert_eq!(theirs["storage"]["slots"], 36);
    assert_eq!(theirs["storage"]["chest"], json!([]));
    app.travel(1.day());
    let saved = home(&app, &owner).await;
    assert_eq!(saved["storage"]["used"], 24);
    assert_eq!(saved["helper"]["eggs"], 104);
    assert_eq!(saved["helper"]["milk"], 51);
    assert_eq!(stored(&saved, "egg"), 5);
    assert_eq!(stored(&saved, "milk"), 50);
    assert_eq!(amount(&saved, "egg"), 99);
    assert_eq!(amount(&saved, "milk"), 99);
    assert!(saved["animals"].as_array().unwrap().iter().all(|a| a["available"] == 0));
    assert_eq!(home(&app, &owner).await, saved);
    Ok(())
}
