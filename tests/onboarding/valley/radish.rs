use super::*;
use app::jobs::AdvanceHomesteads;
use app::models::{Crop, CropKind, InventoryItem};
use laravel::model::update;
use laravel::time::{Dates, Timestamp};

const HARVEST: &str = "/game/harvest";
const WATER: &str = "/game/water";

fn remaining(state: &Value, count: usize) {
    let opening = &state["opening"];
    assert!(opening.get("starter_soil").is_none());
    assert_eq!(opening["starter_radishes_remaining"], count);
    let radish = item(&state["crop_catalog"], "radish");
    if count == 0 {
        assert!(opening.get("starter_radish_seconds").is_none());
        assert_eq!(
            radish["duration_seconds"],
            43_200 / state["world"]["crop_rate"].as_i64().unwrap()
        );
    } else {
        assert_eq!(opening["starter_radish_seconds"], 300);
        assert_eq!(radish["duration_seconds"], 300);
        assert_eq!(radish["water_bonus_seconds"], 60);
        assert_eq!(radish["visitor_bonus_seconds"], 30);
    }
}

fn quick(crop: &Value, seconds: i64) {
    assert_eq!(crop["kind"], "radish");
    assert_eq!(crop["starter"], true);
    assert_eq!(
        crop["growth"],
        json!({
            "duration_seconds": 300, "water_bonus_seconds": 60, "visitor_bonus_seconds": 30, "minimum_seconds": 210
        })
    );
    assert_eq!(crop["ready_at"], crop["planted_at"].as_i64().unwrap() + seconds);
}

fn ordinary(crop: &Value, seconds: i64) {
    assert!(crop.get("starter").is_none());
    assert!(crop.get("growth").is_none());
    assert_eq!(crop["ready_at"], crop["planted_at"].as_i64().unwrap() + seconds);
}

#[laravel::test]
async fn undoing_a_first_sprout_returns_both_the_seed_and_its_fast_growing_slot(app: Application) {
    app::testing::sunny_start(&app);
    let owner = register_valley(&app, signup()).await;
    let ready = garden(&app, &owner).await;
    let first = plant(&app, &owner, "radish", 55, 37).await;
    remaining(&first, 3);
    app.travel(45.seconds());
    let restored = act(&app, &owner, "/game/undo", json!({"id":first["undo"]["id"]})).await;
    remaining(&restored, 4);
    for key in ["inventory", "crops", "objects", "opening", "undo"] {
        assert_eq!(ready[key], restored[key], "{key}");
    }
    let again = plant(&app, &owner, "radish", 55, 37).await;
    remaining(&again, 3);
    quick(&again["crops"][0], 300);
}

#[laravel::test]
async fn a_first_dry_harvest_can_be_sold_for_a_finished_flowerpot_and_placed_without_materials(app: Application) {
    app::testing::sunny_start(&app);
    let owner = register_valley(&app, signup()).await;
    let start = owner.json();
    remaining(&start, 4);
    assert_eq!(start["opening"]["harvest_rewards"], true);
    let buy = json!({"rotation_id":start["merchant"]["id"],"kind":"decor_flowerpot","quantity":1});
    on_island(&app, &owner, "/game/merchant/buy", buy.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["opening"]);
    garden(&app, &owner).await;
    let planted = plant(&app, &owner, "radish", 55, 37).await;
    remaining(&planted, 3);
    quick(&planted["crops"][0], 300);
    let body = json!({"id":planted["crops"][0]["id"]});
    app.travel(299.seconds());
    on_island(&app, &owner, HARVEST, body.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["id"]);
    let pending = home(&app, &owner).await.json();
    assert_eq!(pending["harvested_crops"], json!({}));
    assert_eq!(pending["world"]["coins"], 0);
    app.travel(1.second());
    let picked = act(&app, &owner, HARVEST, body.clone()).await;
    assert_eq!(amount(&picked, "radish"), 2);
    assert_eq!(picked["harvested_crops"], json!({"radish":1}));
    assert_eq!(picked["world"]["coins"], 5);
    app.assert_database_has("homesteads", json!({"owner_id":id(&owner), "slot":1, "coins":5}))
        .await;
    remaining(&picked, 3);
    on_island(&app, &owner, HARVEST, body).await.assert_not_found();
    let sale = json!({"rotation_id":picked["merchant"]["id"],"kind":"radish","quantity":2});
    let sold = act(&app, &owner, "/game/merchant/sell", sale).await;
    assert_eq!(sold["world"]["coins"], 17);
    app.assert_database_has("homesteads", json!({"owner_id":id(&owner), "slot":1, "coins":17}))
        .await;
    assert_eq!(sold["opening"]["has_sold"], true);
    let bought = act(&app, &owner, "/game/merchant/buy", buy).await;
    assert_eq!(bought["world"]["coins"], 5);
    app.assert_database_has("homesteads", json!({"owner_id":id(&owner), "slot":1, "coins":5}))
        .await;
    assert_eq!(item(&bought["inventory"], "decor_flowerpot")["name"], "Flowerpot");
    assert_eq!(bought["objects"], sold["objects"]);
    let site = place("flowerpot", &json!({"x":56,"z":38}));
    let placed = act(&app, &owner, "/game/furniture/place", site).await;
    assert_eq!(amount(&placed, "decor_flowerpot"), 0);
    assert_eq!(placed["world"]["coins"], 5);
    let pot = item(&placed["objects"], "flowerpot");
    let packed = act(&app, &owner, "/game/furniture/pack", json!({"id":pot["id"]})).await;
    assert_eq!(packed["inventory"], bought["inventory"]);
    let deposited = act(
        &app,
        &owner,
        "/game/storage",
        json!({
            "direction":"deposit","kind":"decor_flowerpot","quantity":1,"expected":1
        }),
    )
    .await;
    assert_eq!(
        deposited["storage"]["chest"],
        json!([{"kind":"decor_flowerpot","name":"Flowerpot","quantity":1}])
    );
    assert_eq!(deposited["harvested_crops"], picked["harvested_crops"]);
}

#[laravel::test]
async fn four_plantings_survive_login_harvest_transplant_and_competing_for_the_last_spot(app: Application) {
    for rate in [1_i64, 4] {
        app::testing::sunny_start(&app);
        let mut input = signup();
        input["email"] = json!(format!("gardener{rate}@example.test"));
        input["crop_rate"] = json!(rate);
        let owner = register_valley(&app, input.clone()).await;
        let free = garden(&app, &owner).await;
        assert_eq!(free["world"]["crop_rate"], rate);
        let carrot = plant(&app, &owner, "carrot", 56, 38).await;
        ordinary(&carrot["crops"][0], 72 * 3600 / rate);
        for request in [
            json!({"kind":"radish","x":56,"z":38,"till":true}),
            json!({"kind":"radish","x":55,"z":37,"till":true,"starter":true}),
        ] {
            on_island(&app, &owner, "/game/plant", request)
                .await
                .assert_unprocessable();
        }
        remaining(&home(&app, &owner).await.json(), 4);
        let first = plant(&app, &owner, "radish", 55, 37).await;
        let body = json!({"id":item(&first["crops"], "radish")["id"]});
        let wet = act(&app, &owner, WATER, body.clone()).await;
        quick(item(&wet["crops"], "radish"), 240);
        on_island(&app, &owner, WATER, body.clone())
            .await
            .assert_unprocessable();
        let moved = act(
            &app,
            &owner,
            "/game/transplant",
            json!({
                "id":body["id"],"from_x":55,"from_z":37,"x":56,"z":37
            }),
        )
        .await;
        remaining(&moved, 3);
        quick(at(&moved["crops"], &json!({"x":56,"z":37})), 240);
        let second = plant(&app, &owner, "radish", 55, 37).await;
        let dry = at(&second["crops"], &json!({"x":55,"z":37}));
        quick(dry, 300);
        on_island(&app, &owner, "/game/logout", json!({})).await.assert_ok();
        app.travel(239.seconds());
        let login = app
            .post("/game/login")
            .json(json!({"email":input["email"],"password":input["password"]}))
            .await;
        login.assert_ok();
        remaining(&login.json(), 2);
        on_island(&app, &login, HARVEST, body.clone())
            .await
            .assert_unprocessable();
        app.travel(1.second());
        let picked = act(&app, &login, HARVEST, body).await;
        remaining(&picked, 2);
        let third = plant(&app, &login, "radish", 56, 37).await;
        remaining(&third, 1);
        construction::buy(&app, &login, &third, "radish_seed", 1).await;
        app.travel(60.seconds());
        let second = act(&app, &login, HARVEST, json!({"id":dry["id"]})).await;
        assert_eq!(second["harvested_crops"], json!({"radish":2}));
        assert_eq!(second["world"]["coins"], 2);
        let (a, b) = tokio::join!(
            plant(&app, &login, "radish", 55, 37),
            plant(&app, &login, "radish", 55, 38)
        );
        remaining(&a, 0);
        remaining(&b, 0);
        let garden = home(&app, &login).await.json();
        let rows = garden["crops"].as_array().unwrap();
        assert_eq!(rows.len(), 4);
        assert_eq!(amount(&garden, "radish_seed"), 0);
        let last: Vec<_> = rows.iter().filter(|crop| crop["x"] == 55).collect();
        assert_eq!(last.len(), 2);
        quick(last.iter().find(|crop| crop["starter"] == true).unwrap(), 300);
        ordinary(
            last.iter().find(|crop| crop.get("starter").is_none()).unwrap(),
            43_200 / rate,
        );
        quick(at(&garden["crops"], &json!({"x":56,"z":37})), 300);
        app.travel(5.days());
        let returned = home(&app, &login).await.json();
        remaining(&returned, 0);
        assert_eq!(returned["opening"]["harvest_rewards"], true);
        assert!(
            returned["crops"]
                .as_array()
                .unwrap()
                .iter()
                .all(|row| row["ripe"] == true)
        );
        assert_eq!(returned["harvested_crops"], second["harvested_crops"]);
    }
}

#[laravel::test]
async fn rain_is_replayed_at_the_actual_shower_and_kit_never_waters_after_maturity(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let owner = register_valley(&app, signup()).await;
    garden(&app, &owner).await;
    update!(Homestead::query().filter(Homestead::owner_id.eq(id(&owner))) {
        kit_hired_at: laravel::now().timestamp(), kit_water: true
    })
    .await?;
    let dry = plant(&app, &owner, "radish", 55, 37).await;
    assert!(dry["crops"][0]["water_due_at"].is_null());
    app.travel(2_300.seconds());
    let planted = plant(&app, &owner, "radish", 56, 37).await;
    let point = json!({"x":56,"z":37});
    let rain = at(&planted["crops"], &point);
    quick(rain, 300);
    assert_eq!(rain["watered"], false);
    app.travel(100.seconds());
    app.job(AdvanceHomesteads).await.assert_succeeded();
    let wet = Crop::find_or_fail(rain["id"].as_u64().unwrap()).await?;
    assert!(wet.rain_watered && wet.watered && !wet.ripe);
    assert_eq!(wet.ready_at, wet.planted_at.plus(240.seconds()));
    let shower = plant(&app, &owner, "radish", 55, 38).await;
    let instant = at(&shower["crops"], &json!({"x":55,"z":38}));
    quick(instant, 240);
    assert_eq!(instant["rain_watered"], true);
    app.travel(139.seconds());
    assert_eq!(at(&home(&app, &owner).await.json()["crops"], &point)["ripe"], false);
    app.travel(1.second());
    app.job(AdvanceHomesteads).await.assert_succeeded();
    assert!(Crop::find_or_fail(wet.id).await?.ripe);
    app.travel(90.days());
    let late = home(&app, &owner).await.json();
    remaining(&late, 1);
    assert_eq!(late["helper"]["watered"], 0);
    assert_eq!(late["harvested_crops"], json!({}));
    let first = at(&late["crops"], &json!({"x":55,"z":37}));
    quick(first, 300);
    assert_eq!(first["watered"], false);
    assert!(late["crops"].as_array().unwrap().iter().all(|row| row["ripe"] == true));
    Ok(())
}

#[laravel::test]
async fn residents_have_their_own_soil_and_help_only_changes_the_owners_crop(app: Application) {
    app::testing::sunny_start(&app);
    let host = register_valley(&app, signup()).await;
    garden(&app, &host).await;
    let first = plant(&app, &host, "radish", 55, 37).await;
    let player = living::account(&app, "Mallow").await;
    let member = living::join(&app, &host, &player, "grove").await;
    remaining(&living::resident_bench(&app, &member).await, 4);
    let planted = plant(&app, &member, "radish", 28, 11).await;
    let point = json!({"x":28,"z":11});
    let crop = at(&planted["crops"], &point);
    let pick = json!({"id":crop["id"]});
    on_island(&app, &host, WATER, pick.clone()).await.assert_not_found();
    let room = &planted["social"]["room"];
    let request = json!({"id":crop["id"], "x":28, "z":11, "room":room});
    let helped = act(&app, &host, "/game/residents/water", request.clone()).await;
    remaining(&helped, 3);
    let visible = at(&helped["crops"], &point);
    quick(visible, 270);
    assert_eq!(visible["owner_id"], id(&member));
    assert!(visible.get("water_due_at").is_none());
    assert_eq!(at(&helped["crops"], &json!({"x":55,"z":37})), &first["crops"][0]);
    on_island(&app, &host, "/game/residents/water", request)
        .await
        .assert_unprocessable();
    let wet = act(&app, &member, WATER, pick.clone()).await;
    quick(at(&wet["crops"], &point), 210);
    let shared = act(&app, &host, "/game/privacy", json!({"privacy":"public"})).await;
    let room = &shared["social"]["room"];
    let guest = support::legacy(&app).await;
    let visit = act(&app, &guest, "/game/visit", json!({"room":room})).await;
    quick(at(&visit["crops"], &point), 210);
    assert!(visit.get("harvested_crops").is_none() && visit.get("opening").is_none());
    app.travel(210.seconds());
    on_island(&app, &host, HARVEST, pick.clone()).await.assert_not_found();
    let picked = act(&app, &member, HARVEST, pick).await;
    remaining(&picked, 3);
    assert_eq!(picked["world"]["coins"], 5);
    assert_eq!(picked["harvested_crops"], json!({"radish":1}));
    let own = home(&app, &host).await.json();
    assert_eq!(own["world"]["coins"], 0);
    assert_eq!(own["harvested_crops"], json!({}));
    let left = on_island(&app, &member, "/game/residents/pack", living::pack(room, &member)).await;
    left.assert_ok();
    let back = living::join(&app, &host, &left, "heights").await.json();
    remaining(&back, 3);
    assert_eq!(back["harvested_crops"], picked["harvested_crops"]);
}

async fn old_opening(owner: &TestResponse, progress: Option<u32>) -> laravel::Result<Homestead> {
    let mut farm = Homestead::query()
        .filter(Homestead::owner_id.eq(id(owner)) & Homestead::slot.eq(1))
        .first_or_fail()
        .await?;
    let mut opening = farm.opening.clone().unwrap();
    opening.starter_soil = None;
    let mut goals = farm.goals.0.clone();
    if let Some(progress) = progress {
        goals.iter_mut().find(|goal| goal.key == "harvest").unwrap().progress = progress;
    } else {
        goals.retain(|goal| goal.key != "harvest");
    }
    update!(farm { opening, goals }).await?;
    Ok(farm)
}

#[laravel::test]
async fn resident_help_keeps_normal_radish_timing_in_an_established_garden(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let host = register_valley(&app, signup()).await;
    garden(&app, &host).await;
    old_opening(&host, Some(2)).await?;
    let planted = plant(&app, &host, "radish", 55, 37).await;
    let point = json!({"x":55, "z":37});
    let crop = at(&planted["crops"], &point);
    ordinary(crop, 12 * 3600);
    assert!(planted["opening"].get("harvest_rewards").is_none());
    let player = living::account(&app, "Mallow").await;
    let member = living::join(&app, &host, &player, "grove").await;
    let member_state = living::resident_bench(&app, &member).await;
    remaining(&member_state, 4);
    let help = json!({"id":crop["id"], "x":55, "z":37, "room":member_state["social"]["room"]});
    let helped = act(&app, &member, "/game/residents/water", help).await;
    remaining(&helped, 4);
    ordinary(at(&helped["crops"], &point), 11 * 3600);
    let watered = act(&app, &host, WATER, json!({"id":crop["id"]})).await;
    ordinary(at(&watered["crops"], &point), 9 * 3600);
    app.travel(300.seconds());
    on_island(&app, &host, HARVEST, json!({"id":crop["id"]}))
        .await
        .assert_unprocessable();
    Ok(())
}

#[laravel::test]
async fn a_pre_soil_garden_accelerates_only_its_oldest_four_and_keeps_earlier_deadlines(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let owner = register_valley(&app, signup()).await;
    garden(&app, &owner).await;
    let farm = Homestead::query()
        .filter(Homestead::owner_id.eq(id(&owner)))
        .first_or_fail()
        .await?;
    update!(InventoryItem::query().filter(
        InventoryItem::homestead_id.eq(farm.id) & InventoryItem::kind.eq("radish_seed")
    ) {quantity:5})
    .await?;
    let now = laravel::now().timestamp();
    for (x, z) in [(55, 37), (56, 37), (55, 38), (56, 38), (29, 21)] {
        plant(&app, &owner, "radish", x, z).await;
    }
    let rows = Crop::query()
        .filter(Crop::homestead_id.eq(farm.id))
        .order_by(Crop::id)
        .get()
        .await?;
    assert_eq!(rows.len(), 5);
    let selected = |i: usize| Crop::query().filter(Crop::id.eq(rows[i].id));
    update!(Crop::query().filter(Crop::homestead_id.eq(farm.id)) {
        ready_at: now.plus(12.hours()), rain_due_at: now.plus(40.minutes())
    })
    .await?;
    update!(selected(1) { watered: true, ready_at: now.plus(10.hours()), rain_due_at: None::<Timestamp> }).await?;
    update!(selected(2) { ready_at: now.plus(180.seconds()), rain_due_at: None::<Timestamp> }).await?;
    update!(selected(4) { planted_at: now.minus(30.seconds()) }).await?;
    old_opening(&owner, Some(0)).await?;
    app.travel(241.seconds());
    let restored = home(&app, &owner).await.json();
    remaining(&restored, 0);
    for (index, seconds) in [300, 240, 180, 43_200, 300].into_iter().enumerate() {
        let crop = &rows[index];
        let row = at(&restored["crops"], &json!({"x":crop.x,"z":crop.z}));
        if index == 3 {
            ordinary(row, seconds);
        } else {
            quick(row, seconds);
            assert!(Crop::find_or_fail(crop.id).await?.rain_due_at.is_none());
        }
        assert_eq!(row["ripe"], index == 1 || index == 2);
    }
    let claimed = act(&app, &owner, HARVEST, json!({"id":rows[1].id})).await;
    remaining(&claimed, 0);
    app.travel(59.seconds());
    app.job(AdvanceHomesteads).await.assert_succeeded();
    let next = home(&app, &owner).await.json();
    ordinary(at(&next["crops"], &json!({"x":56,"z":38})), 43_200);
    assert!(Crop::find_or_fail(rows[0].id).await?.ripe);
    assert_eq!(next["harvested_crops"], json!({"radish":1}));
    Ok(())
}

#[laravel::test]
async fn older_openings_need_an_explicit_zero_harvest_goal_and_only_spend_existing_radishes_once(
    app: Application,
) -> laravel::Result<()> {
    for (i, progress) in [Some(0), Some(2), None].into_iter().enumerate() {
        app::testing::sunny_start(&app);
        let mut input = signup();
        input["email"] = json!(format!("previous{i}@example.test"));
        let owner = register_valley(&app, input).await;
        garden(&app, &owner).await;
        let first = plant(&app, &owner, "radish", 55, 37).await;
        let carrot = plant(&app, &owner, "carrot", 56, 37).await;
        let farm = old_opening(&owner, progress).await?;
        let normal = laravel::now().timestamp().plus(12.hours());
        update!(Crop::query().filter(Crop::homestead_id.eq(farm.id) & Crop::kind.eq(CropKind::Radish)) {ready_at: normal}).await?;
        let restored = home(&app, &owner).await.json();
        assert_eq!(item(&restored["crops"], "carrot"), item(&carrot["crops"], "carrot"));
        let planted = plant(&app, &owner, "radish", 55, 38).await;
        let first_row = item(&restored["crops"], "radish");
        let new_row = at(&planted["crops"], &json!({"x":55,"z":38}));
        if progress == Some(0) {
            assert_eq!(restored["opening"]["harvest_rewards"], true);
            remaining(&restored, 3);
            remaining(&planted, 2);
            quick(first_row, 300);
            quick(new_row, 300);
        } else {
            assert!(restored["opening"].get("harvest_rewards").is_none());
            remaining(&restored, 0);
            remaining(&planted, 0);
            ordinary(first_row, 43_200);
            ordinary(new_row, 43_200);
        }
        assert_eq!(restored["world"]["coins"], 0);
        assert_eq!(restored["harvested_crops"], json!({}));
        assert_eq!(first_row["id"], first["crops"][0]["id"]);
        app.travel(12.hours());
        let picked = act(&app, &owner, HARVEST, json!({"id":first_row["id"]})).await;
        assert_eq!(picked["harvested_crops"], json!({"radish":1}));
        assert_eq!(picked["world"]["coins"], if progress == Some(0) { 5 } else { 0 });
        let goals = picked["world"]["goals"].as_array().unwrap();
        let harvest = goals.iter().find(|goal| goal["key"] == "harvest").unwrap();
        assert_eq!(harvest["progress"], progress.unwrap_or(0) + 1);
    }
    Ok(())
}
