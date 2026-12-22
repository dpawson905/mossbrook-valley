use super::*;
use app::models::InventoryItem;
use laravel::model::create;
use laravel::time::Timestamp;

const BUY: &str = "/game/merchant/buy";
const SELL: &str = "/game/merchant/sell";
const BOX: &str = "/game/merchant/box";

fn new_york_market() -> Application {
    app::testing::configure()
        .with_env("HEARTHSTEAD_MARKET_TIMEZONE", "America/New_York")
        .create()
}

fn instant(utc: &str) -> Timestamp {
    utc.parse().unwrap()
}

fn hours(opens: &str, closes: &str, tomorrow: &str) -> Value {
    json!({
        "time_zone": "America/New_York",
        "opens_at": instant(opens).as_second(),
        "closes_at": instant(closes).as_second(),
        "next_opens_at": instant(tomorrow).as_second()
    })
}

#[laravel::test(app = new_york_market)]
async fn guests_and_fast_islands_trade_only_from_nine_until_five_on_the_same_clock(app: Application) {
    app.travel_to(instant("2026-07-01T12:59:59Z"));
    let guest = trial(&app).await;
    let mut input = signup();
    for rate in ["crop_rate", "construction_rate", "animal_rate"] {
        input[rate] = json!(4);
    }
    let owner = register_valley(&app, input).await;
    let registered = owner.json();
    assert_eq!(registered["world"]["crop_rate"], 4);
    assert_eq!(guest.json()["player"]["is_guest"], true);
    let morning = &registered["merchant"];
    assert_eq!(guest.json()["merchant"], *morning);
    assert_eq!(
        morning["hours"],
        hours("2026-07-01T13:00:00Z", "2026-07-01T21:00:00Z", "2026-07-02T13:00:00Z")
    );
    let sale = json!({"rotation_id":morning["id"],"kind":"wood","quantity":8});
    for player in [&guest, &owner] {
        let start = player.json();
        let log = at(&start["objects"], &start["opening"]["sites"][0]["wood"]);
        let ready = act(&app, player, "/game/gather", json!({"id":log["id"]})).await;
        let denied = on_island(&app, player, SELL, sale.clone()).await;
        denied.assert_unprocessable().assert_invalid(&["merchant"]);
        let response = denied.json();
        let error = response["errors"]["merchant"][0].as_str().unwrap();
        assert!(error.contains("9 AM") && error.contains("5 PM") && error.contains("America/New_York"));
        let waiting = home(&app, player).await.json();
        assert_eq!(waiting["inventory"], ready["inventory"]);
        assert_eq!(waiting["world"]["coins"], 0);
        assert_eq!(waiting["opening"]["has_sold"], false);
        assert_eq!(waiting["neighbors"], ready["neighbors"]);
    }

    app.travel(1.second());
    for player in [&guest, &owner] {
        let sold = act(&app, player, SELL, sale.clone()).await;
        assert_eq!(sold["merchant"], *morning);
        assert_eq!(sold["world"]["coins"], 8);
        assert_eq!(sold["opening"]["has_sold"], true);
    }

    app.travel_to(instant("2026-07-01T20:59:59Z"));
    let afternoon = home(&app, &owner).await.json();
    assert_ne!(afternoon["merchant"]["id"], morning["id"]);
    assert_eq!(afternoon["merchant"]["hours"], morning["hours"]);
    let quote = json!({"rotation_id":afternoon["merchant"]["id"],"kind":"wood","quantity":1});
    let bought = act(&app, &owner, BUY, quote.clone()).await;
    assert_eq!(amount(&bought, "wood"), amount(&afternoon, "wood") + 1);
    app.travel(1.second());
    for (path, body) in [(BUY, quote.clone()), (SELL, quote), (SELL, sale)] {
        on_island(&app, &owner, path, body)
            .await
            .assert_unprocessable()
            .assert_invalid(&["merchant"]);
    }
    let closed = home(&app, &owner).await.json();
    assert_eq!(closed["merchant"], bought["merchant"]);
    assert_eq!(closed["inventory"], bought["inventory"]);
    assert_eq!(closed["world"]["coins"], bought["world"]["coins"]);
}

#[laravel::test(app = new_york_market)]
async fn the_trellis_sale_visits_each_six_hour_slot_and_can_be_bought_at_noon(app: Application) {
    app.travel_to(instant("2026-06-30T16:00:00Z"));
    let owner = register_valley(&app, signup()).await;
    let camp = garden(&app, &owner).await;
    construction::fund(&app, &owner, &camp).await;

    // Sample each rotation at midnight, 6 AM, noon and 6 PM in New York.
    app.travel(12.hours());
    let mut sales = [0; 4];
    for _ in 0..4 {
        let mut daily_sales = 0;
        for (slot, count) in sales.iter_mut().enumerate() {
            let state = home(&app, &owner).await.json();
            let plan = item(&state["merchant"]["offers"], "blueprint");
            assert_eq!(plan["unlock"], "trellis");
            let sale = plan["featured"].as_bool().unwrap();
            assert_eq!(plan["buy"], if sale { 60 } else { 85 });
            if sale {
                *count += 1;
                daily_sales += 1;
            }
            if sale && slot == 2 {
                let bought = construction::buy(&app, &owner, &state, "blueprint", 1).await;
                assert_eq!(bought["world"]["coins"], state["world"]["coins"].as_i64().unwrap() - 60);
                let unlocks = bought["world"]["unlocks"].as_array().unwrap();
                assert!(unlocks.contains(&json!("trellis")));
            }
            app.travel(6.hours());
        }
        assert_eq!(daily_sales, 1);
    }
    assert_eq!(sales, [1, 1, 1, 1]);
}

#[laravel::test(app = new_york_market)]
async fn a_saved_trellis_quote_is_honored_even_when_a_new_stall_would_discount_it(
    app: Application,
) -> laravel::Result<()> {
    use app::models::MerchantRotation;
    use laravel::model::update;

    app.travel_to(instant("2026-07-04T16:00:00Z"));
    let owner = support::legacy(&app).await;
    owner.assert_ok();
    let state = owner.json();
    let mut stall = MerchantRotation::find_or_fail(state["merchant"]["id"].as_u64().unwrap()).await?;
    let mut quotes = stall.offers.0.clone();
    let plan = quotes.iter_mut().find(|offer| offer.kind == "blueprint").unwrap();
    assert_eq!(plan.buy, Some(60));
    plan.buy = Some(85);
    plan.featured = false;
    update!(stall { offers: &quotes }).await?;

    let reopened = home(&app, &owner).await.json();
    assert_eq!(reopened["merchant"]["id"], stall.id);
    assert_eq!(reopened["merchant"]["offers"], json!(quotes));
    let bought = construction::buy(&app, &owner, &reopened, "blueprint", 1).await;
    assert_eq!(bought["merchant"], reopened["merchant"]);
    assert_eq!(
        bought["world"]["coins"],
        reopened["world"]["coins"].as_i64().unwrap() - 85
    );
    Ok(())
}

#[laravel::test(app = new_york_market)]
async fn tomorrow_opens_at_local_nine_across_both_daylight_saving_changes(app: Application) {
    // The UTC date has already advanced, but it is still Saturday in New York.
    app.travel_to(instant("2026-03-08T03:30:00Z"));
    let spring = trial(&app).await;
    assert_eq!(
        spring.json()["merchant"]["hours"],
        hours("2026-03-07T14:00:00Z", "2026-03-07T22:00:00Z", "2026-03-08T13:00:00Z")
    );
    app.travel_to(instant("2026-11-01T03:30:00Z"));
    let autumn = trial(&app).await;
    assert_eq!(
        autumn.json()["merchant"]["hours"],
        hours("2026-10-31T13:00:00Z", "2026-10-31T21:00:00Z", "2026-11-01T14:00:00Z")
    );
}

#[laravel::test(app = new_york_market)]
async fn the_sale_box_takes_goods_for_less_only_while_the_stall_is_closed(app: Application) -> laravel::Result<()> {
    app.travel_to(instant("2026-07-01T12:59:58Z"));
    let owner = register_valley(&app, signup()).await;
    let player = User::find_or_fail(id(&owner)).await?;
    let farm = Homestead::owned_by(&player).await?;
    create!(InventoryItem {
        homestead_id: farm.id,
        kind: "carrot",
        quantity: 5
    })
    .await?;
    let before = home(&app, &owner).await.json();
    let sale = json!({"rotation_id":before["merchant"]["id"],"kind":"carrot","quantity":2});

    let mut stale = sale.clone();
    stale["rotation_id"] = json!(before["merchant"]["id"].as_u64().unwrap() + 1);
    on_island(&app, &owner, BOX, stale)
        .await
        .assert_unprocessable()
        .assert_invalid(&["rotation_id"]);
    on_island(&app, &owner, BUY, sale.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["merchant"]);
    let sold = act(&app, &owner, BOX, sale.clone()).await;
    assert_eq!(amount(&sold, "carrot"), 3);
    assert_eq!(sold["world"]["coins"], 32);
    assert_eq!(sold["opening"]["has_sold"], true);

    app.travel(2.seconds());
    on_island(&app, &owner, BOX, sale.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["merchant"]);
    let counter = act(&app, &owner, SELL, sale).await;
    assert_eq!(counter["world"]["coins"], 72);
    Ok(())
}
