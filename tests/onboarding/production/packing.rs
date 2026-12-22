use super::*;
use crate::living::{account, join, pack, resident_bench};

const PACK: &str = "/game/residents/pack";
const RESTORE: &str = "/game/residents/restore";

fn restore(entry: &Value, x: i16, z: i16) -> Value {
    json!({"type":entry["type"],"id":entry["id"],"x":x,"z":z})
}

async fn neighbors(app: &Application) -> (TestResponse, TestResponse, Value) {
    app::testing::sunny_start(app);
    let host = fast_island(app, 4).await;
    let free = prepared(app, &host).await;
    gather(app, &host, &free, "stone", 1).await;
    let player = account(app, "Hazel").await;
    let member = join(app, &host, &player, "grove").await;
    let camp = resident_bench(app, &member).await;
    settled(app, &member, &camp).await;
    saw(app, &member, 12).await;
    let farm = build(app, &member, "barn", 24, 0).await;
    (host, member, farm)
}

async fn clear_barn_site(app: &Application, host: &TestResponse) {
    let state = home(app, host).await.json();
    let path = at(&state["objects"], &json!({"x":29,"z":4}));
    assert_eq!(path["kind"], "path");
    act(app, host, "/game/remove", json!({"id":path["id"]})).await;
}

#[laravel::test]
async fn displaced_construction_and_a_packed_batch_retain_their_deadlines_and_receipts(app: Application) {
    let (host, member, farm) = neighbors(&app).await;
    let barn = item(&farm["objects"], "barn");
    let order = act(&app, &member, MILL, order(&farm["production"]["yards"][0], 3)).await;
    let yard = &order["production"]["yards"][0];
    let left = on_island(&app, &member, PACK, pack(&farm["social"]["room"], &member)).await;
    left.assert_ok();
    build(&app, &host, "path", 29, 4).await;
    build(&app, &host, "path", 105, 79).await;
    app.travel(1.minute());
    let back = join(&app, &host, &left, "cove").await;
    let state = back.json();
    let stored = item(&state["packed"], "barn");
    let station = item(&state["packed"], "lumber_yard");
    assert_eq!(stored["construction_ready_at"], barn["construction_ready_at"]);
    assert_eq!(stored["width"], 6);
    assert_eq!(stored["depth"], 5);
    assert!(station.get("construction_ready_at").is_none());
    assert_eq!(stored["id"], barn["id"]);
    assert_eq!(station["id"], yard["id"]);
    assert_eq!(state["inventory"], order["inventory"]);
    assert_eq!(state["production"]["yards"], json!([]));
    assert_eq!(item(&state["animal_catalog"], "cow")["capacity"], 0);
    let claim = collect(yard);
    on_island(&app, &back, PICK_UP, claim.clone()).await.assert_not_found();
    on_island(&app, &member, PICK_UP, claim.clone()).await.assert_conflict();
    let restored = act(&app, &back, RESTORE, restore(station, 105, 81)).await;
    assert_eq!(restored["production"], order["production"]);
    on_island(&app, &back, PICK_UP, claim.clone())
        .await
        .assert_unprocessable();
    clear_barn_site(&app, &host).await;
    let site = restore(stored, 24, 0);
    on_island(&app, &back, RESTORE, site.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["id"]);
    app.travel(75.seconds());
    let paid = act(&app, &back, PICK_UP, claim.clone()).await;
    assert_eq!(amount(&paid, "lumber"), 3);
    on_island(&app, &back, PICK_UP, claim).await.assert_conflict();
    let events = laravel::broadcast::fake();
    app.travel((27_000 - 135).seconds());
    job(&app).await;
    let finished = home(&app, &back).await.json();
    events.assert_nothing_broadcasted();
    assert!(item(&finished["packed"], "barn").get("construction_ready_at").is_none());
    assert_eq!(item(&finished["animal_catalog"], "cow")["capacity"], 0);
    let live = act(&app, &back, RESTORE, site.clone()).await;
    on_island(&app, &back, RESTORE, site).await.assert_not_found();
    let complete = item(&live["objects"], "barn");
    for field in [
        "id",
        "width",
        "depth",
        "construction_started_at",
        "construction_ready_at",
        "refund",
    ] {
        assert_eq!(complete[field], barn[field]);
    }
    assert_eq!(item(&live["animal_catalog"], "cow")["capacity"], 3);
    assert_eq!(live["world"]["coins"], farm["world"]["coins"]);
    assert_eq!(live["inventory"], paid["inventory"]);
}

#[laravel::test]
async fn a_rotated_legacy_barn_keeps_its_six_hour_deadline_and_fits_a_three_wide_gap_after_return(
    app: Application,
) -> laravel::Result<()> {
    let (host, member, farm) = neighbors(&app).await;
    let barn = item(&farm["objects"], "barn");
    let id = barn["id"].as_u64().unwrap();
    let ready = laravel::time::Timestamp::from_second(farm["server_time"].as_i64().unwrap() + 21_600)?;
    // Reproduce a previously paid fast barn with the old rotated footprint.
    update!(PlacedObject::query().filter(PlacedObject::id.eq(id)) {
        width: 3, depth: 4, rotation: 1, work_ready_at: ready
    })
    .await?;
    let left = on_island(&app, &member, PACK, pack(&farm["social"]["room"], &member)).await;
    left.assert_ok();
    build(&app, &host, "path", 26, 3).await;
    app.travel(21_599.seconds());
    let back = join(&app, &host, &left, "cove").await;
    let state = back.json();
    let saved = item(&state["packed"], "barn");
    assert_eq!(saved["width"], 3);
    assert_eq!(saved["depth"], 4);
    assert_eq!(saved["rotation"], 1);
    assert_eq!(saved["construction_ready_at"], ready.as_second());
    let site = restore(saved, 109, 79);
    on_island(&app, &back, RESTORE, site.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["id"]);
    app.travel(1.second());
    job(&app).await;
    on_island(&app, &back, RESTORE, restore(saved, 110, 79))
        .await
        .assert_unprocessable()
        .assert_invalid(&["position"]);
    let returned = act(&app, &back, RESTORE, site).await;
    let restored = item(&returned["objects"], "barn");
    for key in ["id", "width", "depth", "rotation", "construction_ready_at"] {
        assert_eq!(restored[key], saved[key]);
    }
    assert_eq!(restored["refund"], barn["refund"]);
    assert_eq!(restored["construction_started_at"], barn["construction_started_at"]);
    assert_eq!(item(&returned["animal_catalog"], "cow")["capacity"], 3);
    assert_eq!(returned["inventory"], farm["inventory"]);
    assert_eq!(returned["world"]["coins"], farm["world"]["coins"]);
    Ok(())
}

#[laravel::test]
async fn displaced_stalls_protect_packed_cattle_and_bank_milk_until_restored(app: Application) {
    let (host, member, farm) = neighbors(&app).await;
    app.travel(27_000.seconds());
    let farmhand = act(&app, &member, ADOPT, json!({"kind":"cow","name":"Lilac"})).await;
    let cow = item(&farmhand["animals"], "cow");
    let left = on_island(&app, &host, PACK, pack(&farm["social"]["room"], &member)).await;
    left.assert_ok();
    let personal = home(&app, &member).await;
    assert_eq!(personal.json()["world"]["slot"], 1);
    build(&app, &host, "path", 29, 4).await;
    app.travel(13.hours());
    job(&app).await;
    let returned = join(&app, &host, &personal, "grove").await;
    let back = returned.json();
    let shelter = item(&back["packed"], "barn");
    let animal = item(&back["packed"], "cow");
    assert_eq!(animal["id"], cow["id"]);
    assert_eq!(back["animals"], json!([]));
    assert_eq!(item(&back["animal_catalog"], "cow")["capacity"], 0);
    assert_eq!(item(&back["animal_catalog"], "cow")["owned"], 1);
    let move_in = restore(animal, 108, 82);
    let remove = json!({"id":shelter["id"]});
    let collect = json!({"id":cow["id"]});
    on_island(&app, &returned, RESTORE, move_in.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["id"]);
    on_island(&app, &returned, SALE, sale(cow)).await.assert_not_found();
    on_island(&app, &returned, MILK, collect.clone())
        .await
        .assert_not_found();
    clear_barn_site(&app, &host).await;
    let housed = act(&app, &returned, RESTORE, restore(shelter, 24, 0)).await;
    assert_eq!(item(&housed["objects"], "barn")["removable"], false);
    assert_eq!(item(&housed["animal_catalog"], "cow")["capacity"], 3);
    on_island(&app, &returned, "/game/remove", remove.clone())
        .await
        .assert_unprocessable();
    app.travel(6.hours());
    let outside = act(&app, &returned, RESTORE, move_in.clone()).await;
    on_island(&app, &returned, RESTORE, move_in).await.assert_not_found();
    let lilac = item(&outside["animals"], "cow");
    assert_eq!(lilac["name"], "Lilac");
    assert_eq!(lilac["id"], cow["id"]);
    assert_eq!(lilac["available"], 3);
    assert_eq!(lilac["next_drop_at"], cow["next_drop_at"].as_i64().unwrap() + 3 * 21600);
    on_island(&app, &returned, SALE, sale(lilac))
        .await
        .assert_unprocessable();
    let milk = act(&app, &returned, MILK, collect.clone()).await;
    assert_eq!(amount(&milk, "milk"), 3);
    on_island(&app, &returned, MILK, collect).await.assert_unprocessable();
    act(&app, &returned, SALE, sale(lilac)).await;
    let refund = act(&app, &returned, "/game/remove", remove).await;
    assert_eq!(amount(&refund, "milk"), 3);
    assert_eq!(amount(&refund, "lumber"), 12);
}
