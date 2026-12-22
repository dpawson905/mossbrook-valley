use std::collections::BTreeSet;

use app::models::{Favor, Gear, Homestead, InventoryItem};
use laravel::model::{row, update};
use laravel::time::Timestamp;

use super::*;

const FULFILL: &str = "/game/favors/fulfill";
const SKIP: &str = "/game/favors/skip";
const MEET: &str = "/game/neighbors/meet";
const SUPPLIES: [&str; 4] = ["wood", "stone", "fiber", "berry"];
const NEIGHBORS: [&str; 4] = ["rowan", "bea", "finch", "kit"];

fn neighbor<'a>(state: &'a Value, id: &str) -> &'a Value {
    find(&state["neighbors"], "id", id)
}

fn favor<'a>(state: &'a Value, id: &str) -> &'a Value {
    &neighbor(state, id)["favor"]
}

fn input<'a>(state: &'a Value, id: &str) -> &'a str {
    favor(state, id)["input"]["kind"].as_str().unwrap()
}

fn assert_payment(before: &Value, after: &Value, task: &Value) {
    assert_eq!(
        after["world"]["coins"],
        before["world"]["coins"].as_i64().unwrap() + task["coins"].as_i64().unwrap()
    );
    for (field, direction) in [("input", -1), ("reward", 1)] {
        let item = task[field]["kind"].as_str().unwrap();
        let quantity = task[field]["quantity"].as_i64().unwrap();
        assert_eq!(amount(after, item), amount(before, item) + direction * quantity);
    }
}

#[laravel::test]
async fn introductions_only_mark_the_chosen_neighbor_and_survive_new_requests(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, mut expected) = start(&app).await?;
    for npc in expected["neighbors"].as_array().unwrap() {
        assert_eq!(npc["met"], false);
    }
    for body in [
        json!({}),
        json!({"neighbor":"kit"}),
        json!({"neighbor":"stranger"}),
        json!({"neighbor":1}),
        json!({"neighbor":"bea","met":false}),
    ] {
        post(&app, &owner, MEET, body).await.assert_unprocessable();
    }
    assert_eq!(home(&app, &owner).await, expected);
    for _ in 0..2 {
        post(&app, &owner, MEET, json!({"neighbor":"bea"}))
            .await
            .assert_ok()
            .assert_exact_json(json!({"met":true}));
    }
    let bea = expected["neighbors"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|npc| npc["id"] == "bea")
        .unwrap();
    bea["met"] = json!(true);
    assert_eq!(home(&app, &owner).await, expected);
    let skipped = play(&app, &owner, SKIP, json!({"id":favor(&expected, "bea")["id"]})).await;
    assert_eq!(neighbor(&skipped, "bea")["met"], true);
    let paid = play(&app, &owner, FULFILL, json!({"id":favor(&expected, "rowan")["id"]})).await;
    assert_eq!(neighbor(&paid, "rowan")["met"], true);
    app.travel(3.days());
    let later = home(&app, &owner).await;
    assert_eq!(neighbor(&later, "bea"), neighbor(&skipped, "bea"));
    assert_eq!(neighbor(&later, "finch"), neighbor(&expected, "finch"));
    Ok(())
}

#[laravel::test]
async fn only_rowans_introduction_and_favors_wait_for_the_market_to_open(app: Application) -> laravel::Result<()> {
    app.travel_to("2026-07-01T22:59:59Z".parse::<Timestamp>().unwrap());
    let (owner, _) = start(&app).await?;
    stock_for_a_full_round(&owner).await?;
    let first = home(&app, &owner).await;
    assert_eq!(first["merchant"]["hours"]["time_zone"], "Australia/Brisbane");
    let rowan = json!({"neighbor":"rowan"});
    let ticket = json!({"id":favor(&first, "rowan")["id"]});
    for (path, body) in [(MEET, rowan.clone()), (FULFILL, ticket.clone()), (SKIP, ticket.clone())] {
        post(&app, &owner, path, body)
            .await
            .assert_unprocessable()
            .assert_invalid(&["merchant"]);
    }
    assert_eq!(home(&app, &owner).await, first);

    post(&app, &owner, MEET, json!({"neighbor":"bea"})).await.assert_ok();
    let bea = favor(&first, "bea");
    let helped = play(&app, &owner, FULFILL, json!({"id":bea["id"]})).await;
    assert_payment(&first, &helped, bea);
    let finch = favor(&first, "finch");
    let skipped = play(&app, &owner, SKIP, json!({"id":finch["id"]})).await;
    assert_ne!(favor(&skipped, "finch")["id"], finch["id"]);
    assert_eq!(neighbor(&skipped, "rowan"), neighbor(&first, "rowan"));

    app.travel(1.second());
    post(&app, &owner, MEET, rowan).await.assert_ok();
    let paid = play(&app, &owner, FULFILL, ticket).await;
    assert_payment(&skipped, &paid, favor(&first, "rowan"));
    Ok(())
}

#[laravel::test]
async fn favors_wait_for_the_owner_and_only_pay_the_current_request_once(app: Application) -> laravel::Result<()> {
    app.travel_to("2027-04-10T23:59:59Z".parse::<Timestamp>().unwrap());
    let (owner, first) = start(&app).await?;
    let (other, theirs) = start(&app).await?;
    assert_eq!(first["merchant"]["name"], "Rowan");
    assert_eq!(first["neighbors"].as_array().unwrap().len(), 3);
    for (id, role) in [("rowan", "merchant"), ("bea", "baker"), ("finch", "naturalist")] {
        let npc = neighbor(&first, id);
        assert_eq!(npc["role"], role);
        assert_eq!(npc["roaming"], id != "rowan");
        assert!(npc["memory"].is_null());
        assert_ne!(favor(&first, id)["id"], favor(&theirs, id)["id"]);
    }
    let task = favor(&first, "rowan");
    assert!(SUPPLIES.contains(&input(&first, "rowan")));
    assert!(amount(&first, input(&first, "rowan")) >= task["input"]["quantity"].as_i64().unwrap());
    let ticket = json!({"id":task["id"]});
    for path in [FULFILL, SKIP] {
        post(&app, &other, path, ticket.clone())
            .await
            .assert_unprocessable()
            .assert_invalid(&["id"]);
    }
    assert_eq!(home(&app, &other).await, theirs);
    app.travel(31.days());
    let current = home(&app, &owner).await;
    assert_eq!(current["neighbors"], first["neighbors"]);
    let paid = play(&app, &owner, FULFILL, ticket.clone()).await;
    assert_payment(&current, &paid, task);
    let memory = &neighbor(&paid, "rowan")["memory"];
    assert!(!memory.as_str().unwrap().is_empty());
    let next = favor(&paid, "rowan");
    assert_ne!(next["id"], task["id"]);
    assert_ne!(next["input"], task["input"]);
    assert_eq!(next["available_at"], paid["server_time"].as_i64().unwrap() + 1);
    assert_eq!(next["fulfilled"], 1);
    assert_eq!(goal(&paid, "favor"), 1);
    for path in [FULFILL, SKIP] {
        post(&app, &owner, path, ticket.clone()).await.assert_unprocessable();
    }
    let stale = json!({"id":next["id"]});
    let mut skipped = play(&app, &owner, SKIP, stale.clone()).await;
    assert_ne!(favor(&skipped, "rowan")["input"], next["input"]);
    for path in [SKIP, FULFILL] {
        post(&app, &owner, path, stale.clone())
            .await
            .assert_unprocessable()
            .assert_invalid(&["id"]);
    }
    for _ in 0..3 {
        if SUPPLIES.contains(&input(&skipped, "rowan")) {
            break;
        }
        skipped = play(&app, &owner, SKIP, json!({"id":favor(&skipped, "rowan")["id"]})).await;
    }
    assert!(SUPPLIES.contains(&input(&skipped, "rowan")));
    assert_eq!(favor(&skipped, "rowan")["available_at"], next["available_at"]);
    let new_ticket = json!({"id":favor(&skipped, "rowan")["id"]});
    post(&app, &owner, FULFILL, new_ticket.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["id"]);
    let today = home(&app, &owner).await;
    assert_eq!(today["neighbors"], skipped["neighbors"]);
    assert_eq!(neighbor(&today, "rowan")["memory"], *memory);
    for field in ["world", "inventory", "progression"] {
        assert_eq!(today[field], paid[field]);
    }
    app.travel(1.second());
    assert!(favor(&home(&app, &owner).await, "rowan")["available_at"].is_null());
    let tomorrow = play(&app, &owner, FULFILL, new_ticket).await;
    assert_eq!(favor(&tomorrow, "rowan")["fulfilled"], 2);
    assert_ne!(neighbor(&tomorrow, "rowan")["memory"], *memory);
    assert_eq!(neighbor(&tomorrow, "bea"), neighbor(&first, "bea"));
    assert_eq!(goal(&tomorrow, "favor"), 1);
    Ok(())
}

async fn stock_for_a_full_round(owner: &User) -> laravel::Result<()> {
    let mut farm = Homestead::owned_by(owner).await?;
    // Carrying every request for all four neighbors at once takes 29 slots.
    update!(farm {
        gear: vec![Gear::Satchel],
        kit_hired_at: laravel::now().timestamp()
    })
    .await?;
    let goods = [
        "egg",
        "bluegill",
        "brook_trout",
        "perch",
        "turnip",
        "carrot",
        "strawberry",
        "pumpkin",
        "apple",
        "jam",
        "cheese",
        "bouquet",
        "orchard_tart",
        "harvest_soup",
    ];
    InventoryItem::insert(goods.map(|kind| {
        row!(InventoryItem {
            homestead_id: farm.id,
            kind,
            quantity: 6
        })
    }))
    .await?;
    Ok(())
}

fn check_terms(state: &Value, task: &Value) {
    let offers = &state["merchant"]["offers"];
    let input = task["input"]["kind"].as_str().unwrap();
    let reward = task["reward"]["kind"].as_str().unwrap();
    let quantity = task["input"]["quantity"].as_i64().unwrap();
    assert!((1..=2).contains(&quantity));
    assert!((1..=5).contains(&task["reward"]["quantity"].as_i64().unwrap()));
    assert_ne!(input, reward);
    assert_ne!(input, "golden_koi");
    let item = find(offers, "kind", input);
    let mut sale = item["sell"].as_i64().unwrap();
    if item["category"] == "craft" {
        if item["featured"] == false {
            sale = sale * 6 / 5;
        }
        assert!(
            !find(&state["recipes"], "kind", input)["ingredients"]
                .as_array()
                .unwrap()
                .is_empty()
        );
    }
    assert!(task["coins"].as_i64().unwrap() > sale * quantity);
    let bonus = find(offers, "kind", reward);
    assert!(matches!(bonus["category"].as_str(), Some("material" | "seed")));
    assert!(bonus["buy"].as_i64().unwrap() > 0);
}

fn check_spacing(order: &[String]) {
    let quick = |kind: &str| SUPPLIES.contains(&kind) || matches!(kind, "egg" | "brook_trout" | "bluegill");
    for pair in order.windows(2) {
        assert_ne!(pair[0], pair[1]);
        assert!(pair.iter().any(|kind| quick(kind)));
    }
    for group in order.windows(4) {
        assert!(group.iter().any(|kind| SUPPLIES.contains(&kind.as_str())));
    }
}

#[laravel::test]
async fn consecutive_daily_visits_cycle_through_every_request_before_repeating(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, _) = start(&app).await?;
    stock_for_a_full_round(&owner).await?;
    let mut state = home(&app, &owner).await;
    let openings: BTreeSet<_> = NEIGHBORS.map(|id| input(&state, id)).into_iter().collect();
    assert_eq!(openings.len(), 4);
    let mut lines = BTreeSet::new();
    let mut memories = BTreeSet::new();
    let mut orders = NEIGHBORS.map(|_| Vec::new());
    for day in 1..=12 {
        for (id, order) in NEIGHBORS.into_iter().zip(&mut orders) {
            let task = favor(&state, id);
            check_terms(&state, task);
            let kind = input(&state, id).to_owned();
            assert!(!order.contains(&kind));
            order.push(kind);
            let line = neighbor(&state, id)["request_line"].as_str().unwrap();
            assert!(!line.is_empty() && lines.insert(line.to_owned()));
            let paid = play(&app, &owner, FULFILL, json!({"id":task["id"]})).await;
            assert_payment(&state, &paid, task);
            assert_eq!(favor(&paid, id)["fulfilled"], day);
            assert_ne!(favor(&paid, id)["id"], task["id"]);
            let memory = neighbor(&paid, id)["memory"].as_str().unwrap();
            assert!(!memory.is_empty() && memories.insert(memory.to_owned()));
            state = paid;
        }
        app.travel(24.hours());
        state = home(&app, &owner).await;
    }
    assert_eq!(lines.len(), 48);
    assert_eq!(memories.len(), 48);
    assert_eq!(goal(&state, "favor"), 1);
    assert_eq!(goal(&state, "neighborly"), 10);
    let paid = state.clone();
    for (id, mut first) in NEIGHBORS.into_iter().zip(orders) {
        let mut second = Vec::new();
        for _ in 0..12 {
            second.push(input(&state, id).to_owned());
            let ticket = json!({"id":favor(&state, id)["id"]});
            state = play(&app, &owner, SKIP, ticket).await;
        }
        assert_eq!(favor(&state, id)["fulfilled"], 12);
        assert_eq!(neighbor(&state, id)["memory"], neighbor(&paid, id)["memory"]);
        assert_ne!(first[0], second[0]);
        assert_ne!(second[0], input(&state, id));
        assert_ne!(second[11], input(&state, id));
        check_spacing(&[first.clone(), second.clone()].concat());
        first.sort();
        second.sort();
        assert_eq!(first, second);
    }
    assert_eq!(state["inventory"], paid["inventory"]);
    assert_eq!(state["world"], paid["world"]);
    Ok(())
}

#[laravel::test]
async fn skipping_is_free_and_missing_goods_leave_the_favor_untouched(app: Application) -> laravel::Result<()> {
    app.freeze_second();
    let (owner, initial) = start(&app).await?;
    let mut current = initial.clone();
    let mut missing = BTreeSet::new();
    for _ in 0..12 {
        let task = favor(&current, "bea");
        let ticket = json!({"id":task["id"]});
        let kind = input(&current, "bea");
        if !SUPPLIES.contains(&kind) {
            assert!(missing.insert(kind.to_owned()));
            post(&app, &owner, FULFILL, ticket.clone())
                .await
                .assert_unprocessable()
                .assert_invalid(&["cost"]);
            assert_eq!(home(&app, &owner).await["neighbors"], current["neighbors"]);
        }
        let skipped = play(&app, &owner, SKIP, ticket).await;
        assert_ne!(favor(&skipped, "bea")["input"], task["input"]);
        assert!(neighbor(&skipped, "bea")["memory"].is_null());
        current = skipped;
    }
    assert_eq!(missing.len(), 8);
    assert_eq!(current["inventory"], initial["inventory"]);
    assert_eq!(current["world"], initial["world"]);
    assert_eq!(favor(&current, "bea")["fulfilled"], 0);
    assert_ne!(favor(&current, "bea")["id"], favor(&initial, "bea")["id"]);
    Ok(())
}

#[laravel::test]
async fn legacy_request_keeps_its_ticket_and_terms_and_starts_a_full_cycle(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, initial) = start(&app).await?;
    let mut farm = Homestead::owned_by(&owner).await?;
    let midnight = (initial["server_time"].as_i64().unwrap().div_euclid(DAY) + 1) * DAY;
    let old = json!({
        "id":favor(&initial,"rowan")["id"], "neighbor":"rowan", "fulfilled":7, "available_at":midnight,
        "input":{"kind":"wood","quantity":2}, "coins":8, "reward":{"kind":"turnip_seed","quantity":2}
    });
    let saved: Favor = serde_json::from_value(old.clone()).unwrap();
    assert_eq!(serde_json::to_value(&saved).unwrap(), old);
    update!(farm { favors: vec![saved] }).await?;
    let restored = home(&app, &owner).await;
    let rowan = neighbor(&restored, "rowan");
    assert_eq!(rowan["met"], true);
    assert_eq!(rowan["favor"], old);
    assert!(rowan["request_line"].as_str().unwrap().contains("wheel"));
    assert!(rowan["memory"].is_null());
    post(&app, &owner, FULFILL, json!({"id":old["id"]}))
        .await
        .assert_unprocessable()
        .assert_invalid(&["id"]);
    app.travel_to(Timestamp::from_second(midnight).unwrap());
    let mut state = play(&app, &owner, FULFILL, json!({"id":old["id"]})).await;
    assert_payment(&restored, &state, &old);
    let mut seen = BTreeSet::from(["wood".to_string()]);
    for _ in 1..12 {
        assert!(seen.insert(input(&state, "rowan").to_owned()));
        state = play(&app, &owner, SKIP, json!({"id":favor(&state, "rowan")["id"]})).await;
    }
    app.travel(100.days());
    let later = home(&app, &owner).await;
    assert_eq!(favor(&later, "rowan")["id"], favor(&state, "rowan")["id"]);
    assert_eq!(favor(&later, "rowan")["fulfilled"], 8);
    assert_eq!(
        neighbor(&later, "rowan")["memory"],
        "The wheel's quiet now. First mile, I kept looking back."
    );
    Ok(())
}
