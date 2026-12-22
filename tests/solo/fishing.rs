use super::*;
use app::models::{FishKind, FishingCast, Homestead, MerchantRotation};
use laravel::model::update;

const CAST: &str = "/game/fishing/cast";
const REEL: &str = "/game/fishing/reel";
const CANCEL: &str = "/game/fishing/cancel";

mod aim;
mod skill;
mod stock;
mod timing;

fn ready(line: &Value) -> Value {
    assert_eq!(line["outcome"], "waiting");
    let mut expected = line.clone();
    expected["outcome"] = json!("bite");
    expected
}

async fn set_bites(line: &Value, bites: bool) -> laravel::Result<()> {
    let id = line["id"].as_str().unwrap().parse::<laravel::str::Uuid>().unwrap();
    let mut cast = FishingCast::query()
        .filter(FishingCast::line_id.eq(id))
        .first_or_fail()
        .await?;
    update!(cast { bites }).await?;
    Ok(())
}

#[laravel::test]
async fn fishing_requires_open_water_and_one_private_line_with_free_cancellation(
    app: Application,
) -> laravel::Result<()> {
    app.freeze_second();
    let (owner, before) = start(&app).await?;
    let (other, visitor) = start(&app).await?;
    assert_eq!(before["fishing"]["rod"], true);
    assert!(before["fishing"]["cast"].is_null());
    assert!(before["fishing"]["latest_catch"].is_null());
    let journal = before["fishing"]["journal"].as_array().unwrap();
    assert_eq!(journal.len(), 10);
    assert_eq!(journal.iter().filter(|fish| fish["habitat"] == "creek").count(), 6);
    assert_eq!(journal.iter().filter(|fish| fish["habitat"] == "ocean").count(), 4);
    assert_eq!(journal.iter().filter(|fish| fish["season"] == "winter").count(), 3);
    for tile in [
        json!({"x":0,"z":0}),
        json!({"x":-1,"z":16}),
        json!({"x":112,"z":16}),
        json!({"x":12,"z":17}),
        json!({"x":11,"z":18}),
        json!({"x":0,"z":16,"bite_at":0}),
        json!({"x":0,"z":16,"cost":0}),
        json!({"x":0,"z":16,"owner_id":other.id}),
    ] {
        post(&app, &owner, CAST, tile).await.assert_unprocessable();
    }
    let state = play(&app, &owner, CAST, json!({"x":3,"z":15})).await;
    let line = &state["fishing"]["cast"];
    assert!(line["id"].as_str().unwrap().parse::<laravel::str::Uuid>().is_ok());
    assert_eq!(line["x"], 3);
    assert_eq!(line["z"], 15);
    assert_eq!(line["cast_at"], state["server_time"]);
    assert_eq!(line.as_object().unwrap().len(), 11);
    assert!(line["swimmer_id"].as_u64().unwrap() > 0);
    assert_eq!(line["approach"], "quiet");
    assert_eq!(line["outcome"], "waiting");
    let duration = line["bite_at"].as_i64().unwrap() - line["cast_at"].as_i64().unwrap();
    assert!((5..=8).contains(&duration));
    assert_eq!(state["inventory"], before["inventory"]);
    assert_eq!(state["world"]["coins"], 350);
    let body = json!({"id":line["id"]});
    post(&app, &owner, CAST, json!({"x":0,"z":16}))
        .await
        .assert_unprocessable()
        .assert_invalid(&["cast"]);
    post(&app, &owner, REEL, body.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["cast"]);
    post(&app, &other, CANCEL, body.clone()).await.assert_not_found();
    app.travel((duration - 1).seconds());
    post(&app, &owner, REEL, body.clone()).await.assert_unprocessable();
    app.travel(1.second());
    post(&app, &other, REEL, body.clone()).await.assert_not_found();
    assert_eq!(
        home(&app, &other).await["fishing"],
        current_fishing(&visitor["fishing"])
    );
    assert_eq!(home(&app, &owner).await["fishing"]["cast"], ready(line));
    app.travel(90.days());
    let cancelled = play(&app, &owner, CANCEL, body.clone()).await;
    assert_eq!(cancelled["fishing"], current_fishing(&before["fishing"]));
    assert_eq!(cancelled["inventory"], before["inventory"]);
    let new_cast = play(&app, &owner, CAST, json!({"x":0,"z":16})).await;
    assert_ne!(new_cast["fishing"]["cast"]["id"], line["id"]);
    post(&app, &owner, REEL, body).await.assert_not_found();
    play(&app, &owner, CANCEL, json!({"id":new_cast["fishing"]["cast"]["id"]})).await;
    app.assert_database_count("fishing_casts", 0).await;
    Ok(())
}

#[laravel::test]
async fn open_creek_and_ocean_accept_casts_while_bridges_and_dry_sand_do_not(app: Application) -> laravel::Result<()> {
    app.freeze_second();
    let (owner, world) = start(&app).await?;
    for tile in world["world"]["bridge"].as_array().unwrap().iter().cloned().chain([
        json!({"x":0,"z":94}),
        json!({"x":111,"z":94}),
        json!({"x":52,"z":30}),
        json!({"x":38,"z":47}),
        json!({"x":56,"z":24}),
        json!({"x":53,"z":21}),
        json!({"x":54,"z":21}),
        json!({"x":53,"z":22}),
        json!({"x":54,"z":22}),
    ]) {
        post(&app, &owner, CAST, tile)
            .await
            .assert_unprocessable()
            .assert_invalid(&["position"]);
    }
    for tile in [json!({"x":-1,"z":95}), json!({"x":112,"z":95}), json!({"x":63,"z":96})] {
        post(&app, &owner, CAST, tile).await.assert_unprocessable();
    }
    for (x, z) in [
        (24, 16),
        (29, 21),
        (38, 46),
        (53, 19),
        (55, 23),
        (49, 28),
        (34, 25),
        (52, 29),
        (54, 29),
        (55, 30),
        (69, 38),
        (96, 45),
        (111, 55),
        (111, 56),
        (0, 95),
        (61, 95),
        (111, 95),
    ] {
        let result = play(&app, &owner, CAST, json!({"x":x,"z":z})).await;
        let line = &result["fishing"]["cast"];
        assert_eq!(line["x"], x);
        assert_eq!(line["z"], z);
        assert_eq!(home(&app, &owner).await["fishing"]["cast"], *line);
        play(&app, &owner, CANCEL, json!({"id":line["id"]})).await;
    }
    Ok(())
}

#[laravel::test]
async fn a_line_already_under_a_new_bridge_still_reels_its_original_catch(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    for (x, z) in [(25, 16), (46, 30)] {
        reel_saved_line(&app, x, z).await?;
    }
    Ok(())
}

async fn reel_saved_line(app: &Application, x: i16, z: i16) -> laravel::Result<()> {
    let (owner, _) = start(app).await?;
    let (other, _) = start(app).await?;
    let state = play(app, &owner, CAST, json!({"x":24,"z":16})).await;
    let mut line = state["fishing"]["cast"].clone();
    // Recreate a saved line from when this crossing was still open creek.
    let mut stored = FishingCast::query().first_or_fail().await?;
    update!(stored {
        x,
        z,
        swimmer_id: None::<u32>
    })
    .await?;
    line.as_object_mut().unwrap().remove("swimmer_id");
    line["x"] = json!(x);
    line["z"] = json!(z);
    let body = json!({"id":line["id"]});
    assert_eq!(home(app, &owner).await["fishing"]["cast"], line);
    post(app, &owner, REEL, body.clone()).await.assert_unprocessable();
    app.travel_to(stored.bite_at);
    post(app, &other, REEL, body.clone()).await.assert_not_found();
    assert_eq!(home(app, &owner).await["fishing"]["cast"], ready(&line));
    let caught = play(app, &owner, REEL, body.clone()).await;
    let fish = &caught["fishing"]["latest_catch"];
    assert_eq!(fish["kind"], json!(stored.species));
    assert_eq!(fish["length_cm"], stored.length_cm.unwrap());
    assert_eq!(amount(&caught, fish["kind"].as_str().unwrap()), 1);
    post(app, &owner, REEL, body).await.assert_not_found();
    post(app, &owner, CAST, json!({"x":x,"z":z}))
        .await
        .assert_unprocessable()
        .assert_invalid(&["position"]);
    assert_eq!(home(app, &owner).await["fishing"], caught["fishing"]);
    Ok(())
}

#[laravel::test]
async fn a_shore_requires_a_named_dry_edge_and_never_replaces_a_creek_cast(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, initial) = start(&app).await?;
    for shore in [
        json!("south"),
        json!("North"),
        json!("inland"),
        json!(""),
        json!(null),
        json!(true),
        json!(1),
    ] {
        post(&app, &owner, CAST, json!({"x":0,"z":0,"shore":shore}))
            .await
            .assert_unprocessable()
            .assert_invalid(&["shore"]);
    }
    for input in [
        json!({"x":0,"z":0,"shore":"west","species":"sea_bass"}),
        json!({"x":111,"z":-1,"shore":"east"}),
        json!({"x":112,"z":0,"shore":"north"}),
        json!({"x":-1,"z":0,"shore":"north"}),
        json!({"x":111,"z":96,"shore":"east"}),
        json!({"x":"0","z":0,"shore":"west"}),
        json!({"x":0.5,"z":0,"shore":"north"}),
        json!({"z":0,"shore":"north"}),
        json!({"x":0,"shore":"west"}),
    ] {
        post(&app, &owner, CAST, input).await.assert_unprocessable();
    }
    for (x, z, shore) in [
        (0, 1, "north"),
        (1, 0, "west"),
        (110, 0, "east"),
        (0, 0, "east"),
        (111, 0, "west"),
        (0, 95, "west"),
        (111, 95, "east"),
        (45, 95, "north"),
        (11, 17, "west"),
        (111, 55, "north"),
    ] {
        post(&app, &owner, CAST, json!({"x":x,"z":z,"shore":shore}))
            .await
            .assert_unprocessable()
            .assert_invalid(&["position"]);
    }
    assert_eq!(home(&app, &owner).await, initial);
    for (x, z, shore) in [(0, 16, "west"), (0, 17, "west"), (111, 55, "east"), (111, 56, "east")] {
        post(&app, &owner, CAST, json!({"x":x,"z":z,"shore":shore}))
            .await
            .assert_unprocessable()
            .assert_invalid(&["position"]);
        let cast = play(&app, &owner, CAST, json!({"x":x,"z":z})).await;
        let line = &cast["fishing"]["cast"];
        assert!(line.get("shore").is_none());
        post(&app, &owner, CAST, json!({"x":0,"z":0,"shore":"north"}))
            .await
            .assert_unprocessable()
            .assert_invalid(&["cast"]);
        set_bites(line, true).await?;
        app.travel_to(bite_time(line));
        assert_eq!(home(&app, &owner).await["fishing"]["cast"], ready(line));
        let caught = play(&app, &owner, REEL, json!({"id":line["id"]})).await;
        let kind = caught["fishing"]["latest_catch"]["kind"].as_str().unwrap();
        assert_eq!(find(&caught["fishing"]["journal"], "kind", kind)["habitat"], "creek");
    }
    Ok(())
}

#[laravel::test]
async fn all_three_coasts_store_the_exact_direction_including_both_northern_corners(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, first) = start(&app).await?;
    let mut previous = first;
    for (x, z, shore) in [
        (0, 0, "north"),
        (0, 0, "west"),
        (111, 0, "east"),
        (111, 0, "north"),
        (58, 0, "north"),
        (0, 15, "west"),
        (0, 18, "west"),
        (111, 54, "east"),
        (111, 57, "east"),
        (0, 94, "west"),
        (111, 94, "east"),
    ] {
        post(&app, &owner, CAST, json!({"x":x,"z":z}))
            .await
            .assert_unprocessable()
            .assert_invalid(&["position"]);
        let state = play(&app, &owner, CAST, json!({"x":x,"z":z,"shore":shore})).await;
        let line = &state["fishing"]["cast"];
        assert_eq!(line["x"], x);
        assert_eq!(line["z"], z);
        assert_eq!(line["shore"], shore);
        assert_eq!(line.as_object().unwrap().len(), 12);
        assert!(line["swimmer_id"].as_u64().unwrap() > 0);
        assert_eq!(line["approach"], "quiet");
        assert_eq!(line["cast_at"], state["server_time"]);
        assert!((5..=8).contains(&(line["bite_at"].as_i64().unwrap() - line["cast_at"].as_i64().unwrap())));
        assert_eq!(state["inventory"], previous["inventory"]);
        let body = json!({"id":line["id"]});
        post(&app, &owner, REEL, body.clone())
            .await
            .assert_unprocessable()
            .assert_invalid(&["cast"]);
        post(&app, &owner, CAST, json!({"x":111,"z":95}))
            .await
            .assert_unprocessable()
            .assert_invalid(&["cast"]);
        set_bites(line, true).await?;
        app.travel_to(bite_time(line));
        post(&app, &owner, "/game/session", json!({}))
            .await
            .assert_ok()
            .assert_json_path("fishing.cast", ready(line));
        let caught = play(&app, &owner, REEL, body.clone()).await;
        let fish = &caught["fishing"];
        assert!(fish["cast"].is_null());
        let kind = fish["latest_catch"]["kind"].as_str().unwrap();
        let entry = find(&fish["journal"], "kind", kind);
        assert_eq!(entry["habitat"], "ocean");
        let before = find(&previous["fishing"]["journal"], "kind", kind)["caught"]
            .as_i64()
            .unwrap();
        assert_eq!(entry["caught"], before + 1);
        assert_eq!(amount(&caught, kind), before + 1);
        assert_eq!(goal(&caught, "first_catch"), 1);
        assert_eq!(goal(&caught, "angler"), 0);
        assert_eq!(caught["world"]["coins"], 350);
        post(&app, &owner, REEL, body).await.assert_not_found();
        previous = caught;
        app.travel(1.day());
    }
    Ok(())
}

#[laravel::test]
async fn a_reloaded_bite_can_be_landed_and_the_sale_cannot_erase_the_journal(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, _) = start(&app).await?;
    let state = play(&app, &owner, CAST, json!({"x":23,"z":17})).await;
    let cast = &state["fishing"]["cast"];
    let body = json!({"id":cast["id"]});
    app.travel_to(bite_time(cast));
    let resumed = post(&app, &owner, "/game/session", json!({})).await;
    resumed.assert_ok().assert_json_path("fishing.cast", ready(cast));
    for key in ["x", "length_cm", "species", "owner_id", "price", "caught_at"] {
        let mut forged = body.clone();
        forged[key] = json!(1);
        post(&app, &owner, REEL, forged).await.assert_unprocessable();
    }
    let caught = play(&app, &owner, REEL, body.clone()).await;
    assert!(caught["fishing"]["cast"].is_null());
    let latest = &caught["fishing"]["latest_catch"];
    let kind = latest["kind"].as_str().unwrap();
    assert!(["brook_trout", "bluegill", "perch", "golden_koi"].contains(&kind));
    assert_eq!(latest["caught_at"], caught["server_time"]);
    assert!((10..=88).contains(&latest["length_cm"].as_i64().unwrap()));
    assert_eq!(amount(&caught, kind), 1);
    let entry = find(&caught["fishing"]["journal"], "kind", kind);
    assert_eq!(entry["caught"], 1);
    assert_eq!(entry["habitat"], "creek");
    assert_eq!(entry["best_cm"], latest["length_cm"]);
    assert_eq!(goal(&caught, "first_catch"), 1);
    assert_eq!(goal(&caught, "angler"), 1);
    post(&app, &owner, REEL, body).await.assert_not_found();
    let price = find(&caught["merchant"]["offers"], "kind", kind)["sell"]
        .as_i64()
        .unwrap();
    let sale = json!({"rotation_id":caught["merchant"]["id"],"kind":kind,"quantity":1});
    let sold = play(&app, &owner, "/game/merchant/sell", sale.clone()).await;
    assert_eq!(sold["world"]["coins"], 350 + price);
    assert_eq!(sold["fishing"], caught["fishing"]);
    assert_eq!(amount(&sold, kind), 0);
    post(&app, &owner, "/game/merchant/sell", sale)
        .await
        .assert_unprocessable();
    assert_eq!(home(&app, &owner).await["fishing"], caught["fishing"]);
    Ok(())
}

#[laravel::test]
async fn a_midnight_ocean_cast_survives_reload_and_never_grants_a_creek_discovery(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, initial) = start(&app).await?;
    let (other, _) = start(&app).await?;
    let cast = play(&app, &owner, CAST, json!({"x":111,"z":95})).await;
    assert_eq!(cast["inventory"], initial["inventory"]);
    assert_eq!(cast["world"]["coins"], 350);
    let line = &cast["fishing"]["cast"];
    assert_eq!(line.as_object().unwrap().len(), 11);
    assert!(line["swimmer_id"].as_u64().unwrap() > 0);
    assert_eq!(line["approach"], "quiet");
    let body = json!({"id":line["id"]});
    post(&app, &owner, CAST, json!({"x":3,"z":15}))
        .await
        .assert_unprocessable()
        .assert_invalid(&["cast"]);
    post(&app, &owner, REEL, body.clone()).await.assert_unprocessable();
    app.travel_to(bite_time(line));
    post(&app, &other, REEL, body.clone()).await.assert_not_found();
    post(&app, &other, CANCEL, body.clone()).await.assert_not_found();
    post(&app, &owner, "/game/session", json!({}))
        .await
        .assert_ok()
        .assert_json_path("fishing.cast", ready(line));
    let caught = play(&app, &owner, REEL, body.clone()).await;
    let latest = &caught["fishing"]["latest_catch"];
    let kind = latest["kind"].as_str().unwrap();
    let (lengths, price) = match kind {
        "sea_bass" => (29..=82, 6),
        "red_snapper" => (25..=78, 12),
        "butterflyfish" => (8..=22, 32),
        _ => panic!("creek fish in the ocean"),
    };
    assert!(lengths.contains(&latest["length_cm"].as_i64().unwrap()));
    assert_eq!(amount(&caught, kind), 1);
    let entry = find(&caught["fishing"]["journal"], "kind", kind);
    assert_eq!(entry["habitat"], "ocean");
    assert_eq!(entry["best_cm"], latest["length_cm"]);
    assert_eq!(goal(&caught, "first_catch"), 1);
    assert_eq!(goal(&caught, "angler"), 0);
    post(&app, &owner, REEL, body).await.assert_not_found();
    let sale = json!({"rotation_id":caught["merchant"]["id"],"kind":kind,"quantity":1});
    let sold = play(&app, &owner, "/game/merchant/sell", sale).await;
    assert_eq!(sold["world"]["coins"], 350 + price);
    assert_eq!(amount(&sold, kind), 0);
    assert_eq!(home(&app, &owner).await["fishing"], caught["fishing"]);
    Ok(())
}

#[laravel::test]
async fn existing_goals_lines_and_stall_quotes_survive_the_new_journal(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, initial) = start(&app).await?;
    let mut stall = MerchantRotation::query().first_or_fail().await?;
    let mut offers = stall.offers.0.clone();
    offers.retain(|offer| !matches!(offer.kind.as_str(), "sea_bass" | "red_snapper" | "butterflyfish"));
    offers.iter_mut().find(|o| o.kind == "perch").unwrap().sell = Some(17);
    update!(stall { offers: &offers }).await?;
    let cast = play(&app, &owner, CAST, json!({"x":0,"z":16})).await;
    let line = &cast["fishing"]["cast"];
    let mut farm = Homestead::owned_by(&owner).await?;
    let mut goals = farm.goals.0.clone();
    let angler = goals.iter_mut().find(|goal| goal.key == "angler").unwrap();
    angler.label = "Discover all four fish to unlock the riverside gazebo".into();
    angler.progress = 2;
    update!(farm { goals }).await?;

    let reopened = post(&app, &owner, "/game/session", json!({})).await.assert_ok().json();
    assert_eq!(reopened["fishing"]["cast"], *line);
    assert_eq!(goal(&reopened, "angler"), 2);
    assert_eq!(goal(&reopened, "first_catch"), 0);
    let label = &find(&reopened["world"]["goals"], "key", "angler")["label"];
    assert!(label.as_str().unwrap().contains("four creek fish"));
    assert_eq!(*label, find(&initial["world"]["goals"], "key", "angler")["label"]);
    assert_eq!(reopened["merchant"]["id"], stall.id);
    assert_eq!(find(&reopened["merchant"]["offers"], "kind", "perch")["sell"], 17);
    play(&app, &owner, CANCEL, json!({"id":line["id"]})).await;

    let mut coins = 350;
    for (species, kind, length, price) in [
        (FishKind::SeaBass, "sea_bass", 58, 6),
        (FishKind::RedSnapper, "red_snapper", 74, 12),
        (FishKind::Butterflyfish, "butterflyfish", 21, 32),
        (FishKind::Butterflyfish, "butterflyfish", 11, 32),
    ] {
        let cast = play(&app, &owner, CAST, json!({"x":0,"z":95})).await;
        let mut stored = FishingCast::query().first_or_fail().await?;
        update!(stored {
            swimmer_id: None::<u32>,
            bites: true,
            species,
            length_cm: length
        })
        .await?;
        app.travel_to(stored.bite_at);
        let caught = play(&app, &owner, REEL, json!({"id":cast["fishing"]["cast"]["id"]})).await;
        assert_eq!(goal(&caught, "first_catch"), 1);
        assert_eq!(goal(&caught, "angler"), 2);
        assert_eq!(amount(&caught, kind), 1);
        let sale = json!({"rotation_id":stall.id,"kind":kind,"quantity":1});
        let sold = play(&app, &owner, "/game/merchant/sell", sale).await;
        coins += price;
        assert_eq!(sold["world"]["coins"], coins);
        assert_eq!(amount(&sold, kind), 0);
        assert_eq!(sold["fishing"], caught["fishing"]);
    }
    assert_eq!(MerchantRotation::find_or_fail(stall.id).await?.offers.0, offers);
    let saved = home(&app, &owner).await;
    let rare = find(&saved["fishing"]["journal"], "kind", "butterflyfish");
    assert_eq!(rare["best_cm"], 21);
    assert_eq!(rare["caught"], 2);
    assert_eq!(saved["world"]["unlocks"], json!([]));
    Ok(())
}

#[laravel::test]
async fn all_four_discoveries_unlock_a_permanent_gazebo_and_smaller_fish_keep_the_best(
    app: Application,
) -> laravel::Result<()> {
    app.freeze_second();
    let (owner, _) = start(&app).await?;
    let gazebo = json!({"kind":"riverside_gazebo","x":16,"z":0,"rotation":0});
    post(&app, &owner, "/game/place", gazebo.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["kind"]);
    for (species, length, discoveries) in [
        (FishKind::BrookTrout, 36, 1),
        (FishKind::SeaBass, 48, 1),
        (FishKind::Bluegill, 24, 2),
        (FishKind::BrookTrout, 22, 2),
        (FishKind::Perch, 29, 3),
        (FishKind::ArcticChar, 40, 3),
        (FishKind::SnowKoi, 60, 3),
        (FishKind::GoldenKoi, 67, 4),
        (FishKind::GoldenKoi, 51, 4),
        (FishKind::SeaBass, 61, 4),
    ] {
        let z = if species == FishKind::SeaBass { 95 } else { 16 };
        let state = play(&app, &owner, CAST, json!({"x":0,"z":z})).await;
        // Legacy lines already had a promised catch before swimmer IDs existed.
        let mut cast = FishingCast::query().first_or_fail().await?;
        update!(cast {
            swimmer_id: None::<u32>,
            bites: true,
            species,
            length_cm: length
        })
        .await?;
        app.travel_to(cast.bite_at);
        let caught = play(&app, &owner, REEL, json!({"id":state["fishing"]["cast"]["id"]})).await;
        assert_eq!(goal(&caught, "angler"), discoveries);
        assert_eq!(goal(&caught, "first_catch"), 1);
        assert_eq!(
            caught["world"]["unlocks"].as_array().unwrap().len(),
            usize::from(discoveries == 4)
        );
        assert_eq!(caught["fishing"]["latest_catch"]["length_cm"], length);
    }
    let saved = home(&app, &owner).await;
    let trout = find(&saved["fishing"]["journal"], "kind", "brook_trout");
    assert_eq!(trout["caught"], 2);
    assert_eq!(trout["best_cm"], 36);
    assert_eq!(saved["world"]["unlocks"], json!(["riverside_gazebo"]));
    let placed = post(&app, &owner, "/game/place", gazebo).await;
    placed.assert_ok();
    let built = placed.json();
    assert_eq!(at(&built["objects"], 16, 0)["kind"], "riverside_gazebo");
    app.assert_database_count("fishing_records", 7).await;
    Ok(())
}
