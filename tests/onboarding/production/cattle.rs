use super::*;

async fn dairy(app: &Application, animal_rate: i16) -> TestResponse {
    app::testing::sunny_start(app);
    let owner = fast_island(app, animal_rate).await;
    let free = prepared(app, &owner).await;
    settled(app, &owner, &free).await;
    saw(app, &owner, 12).await;
    build(app, &owner, "barn", 24, 0).await;
    app.travel(27_000.seconds());
    owner
}

#[laravel::test]
async fn unattended_dairy_waits_and_selling_milk_never_sells_a_cow(app: Application) {
    let owner = dairy(&app, 1).await;
    let farmer = act(
        &app,
        &owner,
        ADOPT,
        json!({"kind":"cow","name":"Rose","color":"piebald"}),
    )
    .await;
    let cow = item(&farmer["animals"], "cow");
    let start = farmer["server_time"].as_i64().unwrap();
    assert_eq!(cow["next_drop_at"], start + DAY);
    assert_eq!(cow["available"], 0);
    assert!(cow["mode"].is_null());
    let body = json!({"id":cow["id"]});
    app.travel((DAY - 1).seconds());
    on_island(&app, &owner, MILK, body.clone()).await.assert_unprocessable();
    app.travel(1.second());
    on_island(&app, &owner, SALE, sale(cow))
        .await
        .assert_unprocessable()
        .assert_invalid(&["id"]);
    let dairy = home(&app, &owner).await.json();
    assert_eq!(item(&dairy["animals"], "cow")["available"], 1);
    app.travel((9 * DAY + 600).seconds());
    let present = home(&app, &owner).await.json();
    let rose = item(&present["animals"], "cow");
    assert_eq!(rose["available"], 10);
    assert_eq!(rose["next_drop_at"], start + 11 * DAY);
    wait_for_rowan(&app, &present);
    let fresh = act(&app, &owner, MILK, body.clone()).await;
    assert_eq!(amount(&fresh, "milk"), 10);
    on_island(&app, &owner, MILK, body).await.assert_unprocessable();
    let sold = act(
        &app,
        &owner,
        "/game/merchant/sell",
        json!({"kind":"milk","quantity":10,"rotation_id":fresh["merchant"]["id"]}),
    )
    .await;
    assert_eq!(amount(&sold, "milk"), 0);
    assert_eq!(sold["animals"], fresh["animals"]);
    assert_eq!(sold["world"]["coins"], fresh["world"]["coins"].as_i64().unwrap() + 180);
    assert_eq!(item(&sold["animal_catalog"], "cow")["owned"], 1);
}

#[laravel::test]
async fn cattle_sales_require_a_live_offer_exact_name_and_explicit_confirmation(app: Application) {
    let owner = dairy(&app, 1).await;
    let state = home(&app, &owner).await.json();
    let plan = item(&state["animal_catalog"], "cow");
    assert_eq!(plan["colors"], json!(["chestnut", "buttercream", "piebald"]));
    assert_eq!(plan["price"], 165);
    assert_eq!(plan["sale_price"], 110);
    assert_eq!(plan["produce"], "milk");
    assert_eq!(plan["interval_seconds"], DAY);
    assert_eq!(plan["per_barn"], 3);
    assert_eq!(plan["per_coop"], 0);
    for data in [
        json!({"kind":"cow","name":"Molly","color":"ginger"}),
        json!({"kind":"cow","name":"Molly","mode":"follow"}),
        json!({"kind":"cow","name":"Molly","price":1}),
    ] {
        on_island(&app, &owner, ADOPT, data).await.assert_unprocessable();
    }
    let fresh = act(
        &app,
        &owner,
        ADOPT,
        json!({"kind":"cow","name":"Molly","color":"buttercream"}),
    )
    .await;
    let molly = item(&fresh["animals"], "cow");
    assert_eq!(molly["color"], "buttercream");
    assert_eq!(fresh["world"]["coins"], state["world"]["coins"].as_i64().unwrap() - 165);
    let renamed = act(
        &app,
        &owner,
        "/game/animals/name",
        json!({"id":molly["id"],"name":"Millie"}),
    )
    .await;
    let cow = item(&renamed["animals"], "cow");
    let offer = sale(cow);
    on_island(&app, &owner, SALE, sale(molly)).await.assert_conflict();
    let mut stale = offer.clone();
    stale["expected_price"] = json!(111);
    on_island(&app, &owner, SALE, stale).await.assert_conflict();
    for (key, value) in [
        ("confirm", json!("true")),
        ("confirm", json!(1)),
        ("confirm", json!(false)),
        ("expected_price", json!("110")),
        ("expected_price", json!(-1)),
        ("expected_name", json!("")),
        ("id", json!("1")),
        ("price", json!(1000)),
        ("owner_id", json!(id(&owner))),
    ] {
        let mut data = offer.clone();
        data[key] = value;
        on_island(&app, &owner, SALE, data).await.assert_unprocessable();
    }
    for key in ["id", "expected_price", "expected_name", "confirm"] {
        let mut data = offer.clone();
        data.as_object_mut().unwrap().remove(key);
        on_island(&app, &owner, SALE, data).await.assert_unprocessable();
    }
    app.post(SALE).json(offer.clone()).await.assert_unauthorized();
    let untouched = home(&app, &owner).await.json();
    assert_eq!(untouched["animals"], renamed["animals"]);
    assert_eq!(untouched["world"]["coins"], renamed["world"]["coins"]);
    let (a, b) = tokio::join!(
        on_island(&app, &owner, SALE, offer.clone()),
        on_island(&app, &owner, SALE, offer)
    );
    let (paid, retry) = if a.status().is_success() { (a, b) } else { (b, a) };
    retry.assert_not_found();
    let receipt = paid.assert_ok().json();
    assert!(receipt["message"].as_str().unwrap().contains("110"));
    assert_eq!(
        receipt["world"]["coins"],
        state["world"]["coins"].as_i64().unwrap() - 55
    );
    assert_eq!(receipt["inventory"], state["inventory"]);
    assert_eq!(item(&receipt["animal_catalog"], "cow")["owned"], 0);
    assert_eq!(receipt["animals"], json!([]));
    assert_eq!(
        home(&app, &owner).await.json()["world"]["coins"],
        receipt["world"]["coins"]
    );
}

#[laravel::test]
async fn livestock_buyer_cannot_take_pets_other_species_or_a_cow_without_room_for_payment(
    app: Application,
) -> laravel::Result<()> {
    let owner = dairy(&app, 1).await;
    build(&app, &owner, "coop", 105, 81).await;
    app.travel(1.hour());
    for kind in ["cat", "dog", "goat", "chicken"] {
        let adopted = act(&app, &owner, ADOPT, json!({"kind":kind,"name":"Pip"})).await;
        assert!(item(&adopted["animal_catalog"], kind)["sale_price"].is_null());
        let other = item(&adopted["animals"], kind);
        on_island(&app, &owner, SALE, sale(other))
            .await
            .assert_unprocessable()
            .assert_invalid(&["id"]);
    }
    let adopted = act(&app, &owner, ADOPT, json!({"kind":"cow","name":"Buttercup"})).await;
    let cow = item(&adopted["animals"], "cow");
    assert_eq!(cow["color"], "chestnut");
    let petted = act(&app, &owner, "/game/animals/pet", json!({"id":cow["id"]})).await;
    assert_eq!(item(&petted["animals"], "cow")["petted_at"], petted["server_time"]);
    update!(Homestead::query().filter(Homestead::owner_id.eq(id(&owner))) {coins:i32::MAX-109}).await?;
    on_island(&app, &owner, SALE, sale(cow))
        .await
        .assert_unprocessable()
        .assert_invalid(&["coins"]);
    let intact = home(&app, &owner).await.json();
    assert_eq!(intact["animals"], petted["animals"]);
    assert_eq!(intact["world"]["coins"], i32::MAX - 109);
    assert_eq!(intact["animals"].as_array().unwrap().len(), 5);
    Ok(())
}

#[laravel::test]
async fn accelerated_milk_is_banked_on_full_bag_and_kit_puts_it_in_the_chest_once(
    app: Application,
) -> laravel::Result<()> {
    let owner = dairy(&app, 4).await;
    act(&app, &owner, ADOPT, json!({"kind":"goat","name":"Mint"})).await;
    let state = act(&app, &owner, ADOPT, json!({"kind":"cow","name":"Cinnamon"})).await;
    let start = state["server_time"].as_i64().unwrap();
    let cow = item(&state["animals"], "cow");
    assert_eq!(cow["next_drop_at"], start + 21600);
    assert_eq!(item(&state["animal_catalog"], "cow")["interval_seconds"], 21600);
    update!(InventoryItem::query().filter(InventoryItem::kind.eq("wood")) {quantity:3000}).await?;
    app.travel(21600.seconds());
    on_island(&app, &owner, MILK, json!({"id":cow["id"]}))
        .await
        .assert_unprocessable()
        .assert_invalid(&["inventory"]);
    let waiting = home(&app, &owner).await.json();
    assert_eq!(item(&waiting["animals"], "cow")["available"], 1);
    update!(Homestead::query().filter(Homestead::owner_id.eq(id(&owner))) {
        kit_hired_at:laravel::now().timestamp(),kit_collect:true
    })
    .await?;
    app.travel((DAY * 365 + 200).seconds());
    job(&app).await;
    job(&app).await;
    let done = home(&app, &owner).await.json();
    for kind in ["cow", "goat"] {
        let animal = item(&done["animals"], kind);
        assert_eq!(animal["available"], 0);
        assert_eq!(animal["next_drop_at"], start + DAY * 365 + 43200);
    }
    let total = 2 * (365 * 4 + 1);
    assert_eq!(done["helper"]["milk"], total);
    assert_eq!(item(&done["storage"]["chest"], "milk")["quantity"], total);
    assert_eq!(amount(&done, "milk"), 0);
    let sold = act(&app, &owner, SALE, sale(cow)).await;
    assert_eq!(sold["helper"], done["helper"]);
    assert_eq!(sold["storage"], done["storage"]);
    app.travel((21600 - 200).seconds());
    let later = home(&app, &owner).await.json();
    assert_eq!(later["helper"]["milk"], total + 1);
    assert_eq!(item(&later["storage"]["chest"], "milk")["quantity"], total + 1);
    Ok(())
}
