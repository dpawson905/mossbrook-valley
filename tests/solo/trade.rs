use super::*;
use app::models::{Homestead, InventoryItem};
use laravel::model::create;
use laravel::time::Timestamp;

const BUY: &str = "/game/merchant/buy";
const SELL: &str = "/game/merchant/sell";
const CRAFT: &str = "/game/craft";

fn trade(snapshot: &Value, kind: &str, quantity: i32) -> Value {
    json!({"rotation_id":snapshot["merchant"]["id"],"kind":kind,"quantity":quantity})
}

fn price(snapshot: &Value, kind: &str, side: &str) -> i64 {
    find(&snapshot["merchant"]["offers"], "kind", kind)[side]
        .as_i64()
        .unwrap()
}

#[laravel::test]
async fn finished_garden_pieces_merge_into_open_stalls_and_never_refund_more_than_their_price(
    app: Application,
) -> laravel::Result<()> {
    use app::models::MerchantRotation;
    use laravel::model::update;

    app::testing::sunny_start(&app);
    let (owner, fresh) = start(&app).await?;
    let mut stall = MerchantRotation::find_or_fail(fresh["merchant"]["id"].as_u64().unwrap()).await?;
    let mut old = stall.offers.0.clone();
    old.retain(|offer| offer.category != "decor");
    assert_eq!(old.len() + 3, stall.offers.len());
    old.iter_mut().find(|offer| offer.kind == "carrot_seed").unwrap().buy = Some(13);
    update!(stall { offers: &old }).await?;
    let reopened = home(&app, &owner).await;
    assert_eq!(reopened["merchant"]["id"], stall.id);
    assert_eq!(price(&reopened, "carrot_seed", "buy"), 13);
    let buy = trade(&reopened, "decor_bench", 1);
    post(&app, &owner, BUY, buy.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["kind"]);
    let built = post(
        &app,
        &owner,
        "/game/place",
        json!({"kind":"workbench","x":16,"z":0,"rotation":0}),
    )
    .await
    .assert_ok()
    .json();
    storage::set_quantity(&owner, "wood", 10 * 99).await?;
    let full = home(&app, &owner).await;
    assert_eq!(full["storage"]["used"], 24);
    post(&app, &owner, BUY, buy)
        .await
        .assert_unprocessable()
        .assert_invalid(&["inventory"]);
    assert_eq!(home(&app, &owner).await, full);
    storage::set_quantity(&owner, "wood", amount(&built, "wood") as i32).await?;

    for (piece, cost, resale) in [("flowerpot", 12, 10), ("lantern", 18, 12), ("bench", 24, 18)] {
        let kind = format!("decor_{piece}");
        let plan = find(&fresh["build_catalog"], "id", piece);
        let expected = json!({
            "kind":kind, "name":plan["name"], "category":"decor", "buy":cost,
            "sell":null, "unlock":null, "featured":false
        });
        for market in [&fresh, &reopened] {
            assert_eq!(find(&market["merchant"]["offers"], "kind", &kind), &expected);
        }
        let before = home(&app, &owner).await;
        let request = trade(&before, &kind, 1);
        let bought = play(&app, &owner, BUY, request.clone()).await;
        assert_eq!(
            bought["world"]["coins"],
            before["world"]["coins"].as_i64().unwrap() - cost
        );
        assert_eq!(
            find(&bought["inventory"], "kind", &kind),
            &json!({"kind":kind,"name":plan["name"],"quantity":1})
        );
        post(&app, &owner, SELL, request)
            .await
            .assert_unprocessable()
            .assert_invalid(&["kind"]);
        let placed = play(
            &app,
            &owner,
            "/game/furniture/place",
            json!({"kind":piece,"x":105,"z":79,"rotation":1}),
        )
        .await;
        let object = at(&placed["objects"], 105, 79);
        assert_eq!(object["refund"], plan["cost"]);
        assert_eq!(placed["world"]["coins"], bought["world"]["coins"]);
        assert_eq!(amount(&placed, &kind), 0);
        let removed = post(&app, &owner, "/game/remove", json!({"id":object["id"]}))
            .await
            .assert_ok()
            .json();
        let mut value = removed["world"]["coins"].as_i64().unwrap() - bought["world"]["coins"].as_i64().unwrap();
        for material in ["wood", "stone", "fiber"] {
            let refund = amount(&removed, material) - amount(&before, material);
            assert_eq!(refund, plan["cost"][material]);
            value += refund * price(&removed, material, "sell");
        }
        assert_eq!(value, resale);
        assert!(value < cost);
    }
    assert_eq!(MerchantRotation::find_or_fail(stall.id).await?.offers.0, old);
    app.travel(6.hours());
    let next = home(&app, &owner).await;
    assert_ne!(next["merchant"]["id"], stall.id);
    for kind in ["decor_flowerpot", "decor_lantern", "decor_bench"] {
        assert_eq!(price(&next, kind, "buy"), price(&fresh, kind, "buy"));
    }
    Ok(())
}

#[laravel::test]
async fn new_seeds_and_harvests_trade_even_at_a_stall_opened_before_the_rollout(
    app: Application,
) -> laravel::Result<()> {
    use app::models::MerchantRotation;
    use laravel::model::update;

    app::testing::sunny_start(&app);
    let (owner, fresh) = start(&app).await?;
    let additions = [
        ("radish", 3, 2, 6),
        ("basil", 4, 3, 5),
        ("lettuce", 4, 2, 9),
        ("spinach", 5, 3, 11),
        ("potato", 6, 3, 14),
        ("tomato", 8, 4, 10),
        ("pepper", 9, 4, 12),
        ("blueberry", 18, 6, 10),
    ];
    let mut stall = MerchantRotation::find_or_fail(fresh["merchant"]["id"].as_u64().unwrap()).await?;
    let mut old = stall.offers.0.clone();
    old.retain(|row| {
        !additions
            .iter()
            .any(|(kind, ..)| row.kind == *kind || row.kind == format!("{kind}_seed"))
    });
    assert_eq!(old.len() + 16, stall.offers.len());
    old.iter_mut().find(|o| o.kind == "carrot_seed").unwrap().buy = Some(13);
    update!(stall { offers: &old }).await?;

    let reopened = home(&app, &owner).await;
    assert_eq!(reopened["merchant"]["id"], stall.id);
    assert_eq!(price(&reopened, "carrot_seed", "buy"), 13);
    let mut coins = fresh["world"]["coins"].as_i64().unwrap();
    for (index, (kind, buy, _, sell)) in additions.into_iter().enumerate() {
        let seed = format!("{kind}_seed");
        for stall in [&fresh, &reopened] {
            assert_eq!(price(stall, &seed, "buy"), buy);
            assert_eq!(price(stall, kind, "sell"), sell);
        }
        let bought = play(&app, &owner, BUY, trade(&reopened, &seed, 1)).await;
        coins -= buy;
        assert_eq!(bought["world"]["coins"], coins);
        let request = json!({"kind":kind,"till":true,"x":105+index%4,"z":79+index/4});
        let planted = play(&app, &owner, "/game/plant", request).await;
        assert_eq!(amount(&planted, &seed), amount(&bought, &seed) - 1);
    }
    assert_eq!(MerchantRotation::find_or_fail(stall.id).await?.offers.0, old);

    app.travel(7.days());
    let ripe = home(&app, &owner).await;
    for (index, (kind, _, quantity, sell)) in additions.into_iter().enumerate() {
        let (x, z) = (105 + index as i32 % 4, 79 + index as i32 / 4);
        let crop = at(&ripe["crops"], x, z);
        assert_eq!(crop["kind"], kind);
        assert_eq!(at(&ripe["objects"], x, z)["kind"], "soil");
        let picked = play(&app, &owner, "/game/harvest", json!({"id":crop["id"]})).await;
        assert_eq!(amount(&picked, kind), i64::from(quantity));
        let repeat = matches!(kind, "tomato" | "pepper" | "blueberry");
        assert_eq!(
            picked["crops"]
                .as_array()
                .unwrap()
                .iter()
                .any(|c| c["id"] == crop["id"]),
            repeat
        );
        assert_eq!(at(&picked["objects"], x, z)["removable"], !repeat);
        let paid = play(&app, &owner, SELL, trade(&ripe, kind, quantity)).await;
        coins += sell * i64::from(quantity);
        assert_eq!(paid["world"]["coins"], coins);
        assert_eq!(amount(&paid, kind), 0);
    }
    Ok(())
}

#[laravel::test]
async fn merchant_offers_are_shared_persisted_and_stale_quotes_cannot_trade(app: Application) -> laravel::Result<()> {
    app.travel_to("2027-03-01T05:59:59Z".parse::<Timestamp>().unwrap());
    let (owner, initial) = start(&app).await?;
    let (other, second) = start(&app).await?;
    assert_eq!(initial["merchant"], second["merchant"]);
    assert_eq!(initial["world"]["season"], "spring");
    app.assert_database_count("merchant_rotations", 1).await;
    let bought = play(&app, &owner, BUY, trade(&initial, "carrot_seed", 5)).await;
    let cost = 5 * price(&initial, "carrot_seed", "buy");
    assert_eq!(bought["world"]["coins"], 350 - cost);
    assert_eq!(amount(&bought, "carrot_seed"), amount(&initial, "carrot_seed") + 5);
    app.travel(1.second());
    for (path, kind) in [(BUY, "wood"), (SELL, "berry")] {
        post(&app, &owner, path, trade(&initial, kind, 1))
            .await
            .assert_unprocessable()
            .assert_invalid(&["rotation_id"]);
    }
    let next = home(&app, &owner).await;
    assert_eq!(next["inventory"], bought["inventory"]);
    assert_eq!(next["world"]["coins"], bought["world"]["coins"]);
    assert_eq!(initial["merchant"]["ends_at"], next["merchant"]["starts_at"]);
    assert_ne!(initial["merchant"]["offers"], next["merchant"]["offers"]);
    assert_eq!(home(&app, &other).await["merchant"], next["merchant"]);
    app.assert_database_count("merchant_rotations", 2).await;
    for snapshot in [&initial, &next] {
        for kind in [
            "wood",
            "stone",
            "fiber",
            "berry",
            "carrot_seed",
            "turnip_seed",
            "strawberry_seed",
            "pumpkin_seed",
            "lavender_seed",
            "sunflower_seed",
            "apple_sapling",
        ] {
            assert!(price(snapshot, kind, "buy") > 0);
        }
        for kind in [
            "wood",
            "stone",
            "fiber",
            "berry",
            "egg",
            "milk",
            "carrot",
            "turnip",
            "strawberry",
            "sunflower",
            "lavender",
            "pumpkin",
            "apple",
            "brook_trout",
            "bluegill",
            "perch",
            "golden_koi",
            "sea_bass",
            "red_snapper",
            "butterflyfish",
            "arctic_char",
            "snow_koi",
            "cod",
        ] {
            assert!(price(snapshot, kind, "sell") > 0);
        }
    }
    let sold = play(&app, &owner, SELL, trade(&next, "wood", 4)).await;
    assert_eq!(amount(&sold, "wood"), amount(&initial, "wood") - 4);
    assert_eq!(sold["world"]["coins"], 350 - cost + 4 * price(&next, "wood", "sell"));
    Ok(())
}

#[laravel::test]
async fn evening_material_discounts_cover_all_four_supplies_without_repricing_open_stalls(
    app: Application,
) -> laravel::Result<()> {
    let evening = "2027-07-01T19:15:00Z".parse::<Timestamp>().unwrap();
    app.travel_to(evening);
    let (owner, initial) = start(&app).await?;
    let mut seen = std::collections::BTreeSet::new();
    for _ in 0..4 {
        let current = home(&app, &owner).await;
        let stall = &current["merchant"];
        assert_eq!(
            stall["ends_at"].as_i64().unwrap() - stall["starts_at"].as_i64().unwrap(),
            6 * 3600
        );
        let mut discounts = 0;
        for (kind, buy, sell) in [("wood", 4, 1), ("stone", 5, 2), ("fiber", 3, 1), ("berry", 8, 3)] {
            let offer = find(&stall["offers"], "kind", kind);
            let featured = offer["featured"].as_bool().unwrap();
            assert_eq!(offer["buy"], buy - i32::from(featured));
            assert_eq!(offer["sell"], sell);
            if featured {
                discounts += 1;
                assert!(seen.insert(kind));
            }
        }
        assert_eq!(discounts, 1);
        app.travel(24.hours());
    }
    app.travel_to(evening);
    assert_eq!(home(&app, &owner).await["merchant"], initial["merchant"]);
    app.assert_database_count("merchant_rotations", 4).await;
    Ok(())
}

#[laravel::test]
async fn starter_harvest_makes_every_recipe_and_each_sells_for_more_than_its_ingredients(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, initial) = start(&app).await?;
    for (group, kind) in [
        ("crops", "carrot"),
        ("crops", "turnip"),
        ("crops", "pumpkin"),
        ("crops", "strawberry"),
        ("orchard", "apple"),
    ] {
        let crop = initial[group]
            .as_array()
            .unwrap()
            .iter()
            .find(|row| row["kind"] == kind && row["ripe"] == true)
            .unwrap();
        play(&app, &owner, "/game/harvest", json!({"id":crop["id"]})).await;
    }
    let mut state = play(
        &app,
        &owner,
        "/game/animals/collect",
        json!({"id":initial["animals"][0]["id"]}),
    )
    .await;
    assert_eq!(goal(&state, "harvest"), 4);
    for kind in ["jam", "cheese", "bouquet", "harvest_soup", "orchard_tart"] {
        let recipe = find(&initial["recipes"], "kind", kind);
        let crafted = play(&app, &owner, CRAFT, json!({"kind":kind,"quantity":1})).await;
        assert_eq!(amount(&crafted, kind), 1);
        let mut value = 0;
        for ingredient in recipe["ingredients"].as_array().unwrap() {
            let key = ingredient["kind"].as_str().unwrap();
            let quantity = ingredient["quantity"].as_i64().unwrap();
            value += quantity * price(&initial, key, "sell");
            assert_eq!(amount(&crafted, key), amount(&state, key) - quantity);
        }
        let sale = price(&initial, kind, "sell");
        assert!(sale > value);
        let sold = play(&app, &owner, SELL, trade(&initial, kind, 1)).await;
        assert_eq!(amount(&sold, kind), 0);
        assert_eq!(sold["world"]["coins"], state["world"]["coins"].as_i64().unwrap() + sale);
        state = sold;
    }
    Ok(())
}

#[laravel::test]
async fn blueprint_and_seasonal_decor_are_permanent_build_recipes(app: Application) -> laravel::Result<()> {
    app.travel_to("2026-12-01T00:00:00Z".parse::<Timestamp>().unwrap());
    let (owner, initial) = start(&app).await?;
    for (kind, unlock, x) in [("blueprint", "trellis", 0), ("seasonal", "winter_wreath", 2)] {
        let site = json!({"kind":unlock,"x":x,"z":0,"rotation":0});
        assert_eq!(find(&initial["merchant"]["offers"], "kind", kind)["unlock"], unlock);
        post(&app, &owner, "/game/place", site.clone())
            .await
            .assert_unprocessable()
            .assert_invalid(&["kind"]);
        post(&app, &owner, BUY, trade(&initial, kind, 2))
            .await
            .assert_unprocessable()
            .assert_invalid(&["quantity"]);
        let purchase = play(&app, &owner, BUY, trade(&initial, kind, 1)).await;
        assert!(
            purchase["world"]["unlocks"]
                .as_array()
                .unwrap()
                .contains(&json!(unlock))
        );
        post(&app, &owner, BUY, trade(&initial, kind, 1))
            .await
            .assert_unprocessable()
            .assert_invalid(&["kind"]);
        let placed = post(&app, &owner, "/game/place", site).await;
        placed.assert_ok();
        let object = at(&placed.json()["objects"], x, 0).clone();
        assert_eq!(object["kind"], unlock);
        post(&app, &owner, "/game/remove", json!({"id":object["id"]}))
            .await
            .assert_ok();
    }
    for (month, decor) in [(4, "spring_blossom"), (7, "summer_parasol"), (10, "autumn_maple")] {
        let time = format!("2027-{month:02}-01T00:00:00Z").parse::<Timestamp>().unwrap();
        app.travel_to(time);
        let saved = home(&app, &owner).await;
        assert_eq!(find(&saved["merchant"]["offers"], "kind", "seasonal")["unlock"], decor);
        assert_eq!(saved["world"]["unlocks"], json!(["trellis", "winter_wreath"]));
    }
    Ok(())
}

#[laravel::test]
async fn paper_lanterns_are_sold_only_during_the_festival_and_kept_for_good(app: Application) -> laravel::Result<()> {
    app.travel_to("2026-12-19T00:00:00Z".parse::<Timestamp>().unwrap());
    let (owner, before) = start(&app).await?;
    let offered = |state: &Value| {
        state["merchant"]["offers"]
            .as_array()
            .unwrap()
            .iter()
            .any(|offer| offer["kind"] == "festival")
    };
    assert_eq!(before["world"]["festival"], Value::Null);
    assert!(!offered(&before));

    app.travel_to("2026-12-20T00:00:00Z".parse::<Timestamp>().unwrap());
    let open = home(&app, &owner).await;
    assert_eq!(open["world"]["festival"], "lantern");
    let bought = play(&app, &owner, BUY, trade(&open, "festival", 1)).await;
    assert_eq!(bought["world"]["unlocks"], json!(["paper_lanterns"]));
    assert_eq!(
        bought["world"]["coins"],
        open["world"]["coins"].as_i64().unwrap() - price(&open, "festival", "buy")
    );

    app.travel_to("2027-01-04T00:00:00Z".parse::<Timestamp>().unwrap());
    let after = home(&app, &owner).await;
    assert_eq!(after["world"]["festival"], Value::Null);
    assert!(!offered(&after));
    post(
        &app,
        &owner,
        "/game/place",
        json!({"kind":"paper_lanterns","x":0,"z":0,"rotation":0}),
    )
    .await
    .assert_ok();
    Ok(())
}

#[laravel::test]
async fn selling_a_selected_stack_leaves_any_later_additions_in_the_bag(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, initial) = start(&app).await?;
    assert_eq!(amount(&initial, "wood"), 120);
    let selected = trade(&initial, "wood", 120);
    let timber = find(&initial["objects"], "kind", "fallen_timber");
    let gathered = play(&app, &owner, "/game/gather", json!({"id":timber["id"]})).await;
    let extra = amount(&gathered, "wood") - 120;
    assert!(extra > 0);
    let sold = play(&app, &owner, SELL, selected.clone()).await;
    assert_eq!(amount(&sold, "wood"), extra);
    assert_eq!(sold["world"]["coins"], 350 + 120 * price(&initial, "wood", "sell"));
    post(&app, &owner, SELL, selected).await.assert_unprocessable();
    let one = play(&app, &owner, SELL, trade(&initial, "wood", 1)).await;
    assert_eq!(amount(&one, "wood"), extra - 1);
    assert_eq!(one["world"]["coins"], 350 + 121 * price(&initial, "wood", "sell"));
    Ok(())
}

#[laravel::test]
async fn offline_eggs_can_be_sold_in_large_batches_only_at_the_current_quote(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, initial) = start(&app).await?;
    app.travel(150.days());
    let coop = json!({"id":find(&initial["objects"], "kind", "coop")["id"]});
    let collected = play(&app, &owner, "/game/animals/eggs", coop).await;
    assert_eq!(amount(&collected, "egg"), 302);
    post(&app, &owner, SELL, trade(&initial, "egg", 302))
        .await
        .assert_unprocessable()
        .assert_invalid(&["rotation_id"]);
    post(&app, &owner, SELL, trade(&collected, "egg", 303))
        .await
        .assert_unprocessable();
    let part = play(&app, &owner, SELL, trade(&collected, "egg", 100)).await;
    assert_eq!(amount(&part, "egg"), 202);
    let remaining = trade(&part, "egg", 202);
    let sold = play(&app, &owner, SELL, remaining.clone()).await;
    assert_eq!(amount(&sold, "egg"), 0);
    assert_eq!(sold["world"]["coins"], 350 + 302 * price(&collected, "egg", "sell"));
    post(&app, &owner, SELL, remaining).await.assert_unprocessable();
    let saved = home(&app, &owner).await;
    assert_eq!(saved["inventory"], sold["inventory"]);
    assert_eq!(saved["world"]["coins"], sold["world"]["coins"]);
    Ok(())
}

#[laravel::test]
async fn sale_proceeds_and_final_balance_must_both_fit_before_the_stack_changes(
    app: Application,
) -> laravel::Result<()> {
    use app::models::InventoryItem;
    use laravel::model::update;

    app::testing::sunny_start(&app);
    let (owner, _) = start(&app).await?;
    let mut stone = InventoryItem::query()
        .filter(InventoryItem::kind.eq("stone"))
        .first_or_fail()
        .await?;
    update!(stone { quantity: i32::MAX }).await?;
    let before = home(&app, &owner).await;
    assert_eq!(price(&before, "stone", "sell"), 2);
    for quantity in [i32::MAX, i32::MAX / 2] {
        post(&app, &owner, SELL, trade(&before, "stone", quantity))
            .await
            .assert_unprocessable()
            .assert_invalid(&["quantity"]);
    }
    assert_eq!(home(&app, &owner).await, before);
    let allowed = (i32::MAX - 350) / 2;
    let large = play(&app, &owner, SELL, trade(&before, "stone", allowed)).await;
    assert_eq!(amount(&large, "stone"), i64::from(i32::MAX - allowed));
    assert_eq!(large["world"]["coins"], i32::MAX - 1);
    let last = trade(&large, "wood", 1);
    let full = play(&app, &owner, SELL, last.clone()).await;
    assert_eq!(full["world"]["coins"], i32::MAX);
    post(&app, &owner, SELL, last)
        .await
        .assert_unprocessable()
        .assert_invalid(&["quantity"]);
    let saved = home(&app, &owner).await;
    assert_eq!(saved["inventory"], full["inventory"]);
    assert_eq!(saved["world"]["coins"], i32::MAX);
    Ok(())
}

#[laravel::test]
async fn prices_quantities_and_crafting_are_authoritative_and_atomic(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, initial) = start(&app).await?;
    let crop = find(&initial["crops"], "kind", "carrot");
    play(&app, &owner, "/game/harvest", json!({"id":crop["id"]})).await;
    let before = home(&app, &owner).await;
    for (path, mut input) in [
        (BUY, trade(&initial, "wood", 1)),
        (SELL, trade(&initial, "wood", 1)),
        (CRAFT, json!({"kind":"jam","quantity":1})),
    ] {
        for quantity in [-1, 0, 100, i32::MAX] {
            if path == SELL && quantity == 100 {
                continue;
            }
            input["quantity"] = json!(quantity);
            post(&app, &owner, path, input.clone())
                .await
                .assert_unprocessable()
                .assert_invalid(&["quantity"]);
        }
        input["quantity"] = json!(1);
        input["price"] = json!(-1);
        post(&app, &owner, path, input).await.assert_unprocessable();
    }
    for quantity in [
        json!(2147483648_i64),
        json!("120"),
        json!(2.5),
        json!("all"),
        Value::Null,
    ] {
        let mut input = trade(&initial, "wood", 1);
        input["quantity"] = quantity;
        post(&app, &owner, SELL, input)
            .await
            .assert_unprocessable()
            .assert_invalid(&["quantity"]);
    }
    for (path, input) in [
        (BUY, trade(&initial, "golden_koi", 1)),
        (BUY, trade(&initial, "apple_sapling", 99)),
        (SELL, trade(&initial, "berry", 13)),
        (SELL, trade(&initial, "carrot_seed", 1)),
        (SELL, trade(&initial, "blueprint", 1)),
        (SELL, trade(&initial, "seasonal", 1)),
        (SELL, trade(&initial, "invented", 1)),
        (CRAFT, json!({"kind":"harvest_soup","quantity":1})),
        (CRAFT, json!({"kind":"blueprint","quantity":1})),
    ] {
        post(&app, &owner, path, input).await.assert_unprocessable();
    }
    assert_eq!(home(&app, &owner).await, before);
    Ok(())
}

#[laravel::test]
async fn every_kitchen_dish_sells_for_more_than_its_ingredients_and_stocks_the_pantry(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, _) = start(&app).await?;
    post(
        &app,
        &owner,
        "/game/place",
        json!({"kind":"workbench","x":16,"z":0,"rotation":0}),
    )
    .await
    .assert_ok();
    let farm = Homestead::owned_by(&owner).await?;
    let dishes = [
        ("garden_salad", vec![("lettuce", 1), ("spinach", 1), ("radish", 1)]),
        ("tomato_soup", vec![("tomato", 2), ("pepper", 1), ("basil", 1)]),
        ("creek_chowder", vec![("brook_trout", 1), ("potato", 1), ("milk", 1)]),
        ("blueberry_pie", vec![("blueberry", 3), ("egg", 1)]),
    ];
    for (made, (dish, ingredients)) in dishes.into_iter().enumerate() {
        for &(kind, quantity) in &ingredients {
            InventoryItem::query()
                .filter(InventoryItem::homestead_id.eq(farm.id) & InventoryItem::kind.eq(kind))
                .delete()
                .await?;
            create!(InventoryItem {
                homestead_id: farm.id,
                kind,
                quantity: quantity * 3
            })
            .await?;
        }
        let cooked = play(&app, &owner, CRAFT, json!({"kind":dish,"quantity":3})).await;
        assert_eq!(amount(&cooked, dish), 3);
        assert!(ingredients.iter().all(|(kind, _)| amount(&cooked, kind) == 0));
        assert_eq!(goal(&cooked, "pantry"), 3 * (made as u64 + 1));
        let raw: i64 = ingredients
            .iter()
            .map(|&(kind, quantity)| price(&cooked, kind, "sell") * i64::from(quantity))
            .sum();
        assert!(price(&cooked, dish, "sell") > raw, "{dish}");
    }
    Ok(())
}
