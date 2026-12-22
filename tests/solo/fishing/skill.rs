use super::*;
use app::models::{Approach, FishingRecord};
use laravel::model::create;
use laravel::time::Dates;

pub(super) fn unchanged(before: &Value, after: &Value) {
    assert_eq!(after["fishing"], current_fishing(&before["fishing"]));
    for key in ["inventory", "storage", "progression"] {
        assert_eq!(after[key], before[key], "{key}");
    }
    for key in ["coins", "goals", "unlocks"] {
        assert_eq!(after["world"][key], before["world"][key], "{key}");
    }
}

#[laravel::test]
async fn cast_accepts_only_the_three_approaches_and_no_client_results(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, initial) = start(&app).await?;
    for approach in [
        json!("Quiet"),
        json!("calm"),
        json!(""),
        json!(null),
        json!(false),
        json!(1),
        json!(["quiet"]),
        json!({"quiet":null}),
        json!(" quiet "),
        json!("spooked\u{0}"),
    ] {
        let invalid = post(&app, &owner, CAST, json!({"x":0,"z":16,"approach":approach})).await;
        assert_eq!(invalid.status().as_u16(), 422, "invalid approach {approach}");
        invalid.assert_invalid(&["approach"]);
    }
    for (field, value) in [
        ("roll", json!(0)),
        ("bites", json!(true)),
        ("outcome", json!("bite")),
        ("level", json!(10)),
        ("skill", json!({"catches":300})),
        ("rare_bonus", json!(100)),
        ("species", json!("golden_koi")),
        ("length_cm", json!(88)),
        ("has_sold", json!(true)),
    ] {
        let mut request = json!({"x":0,"z":16,"approach":"quiet"});
        request[field] = value;
        post(&app, &owner, CAST, request).await.assert_unprocessable();
    }
    assert_eq!(home(&app, &owner).await, initial);
    for approach in ["quiet", "shadow", "spooked"] {
        let state = play(
            &app,
            &owner,
            CAST,
            json!({"x":0,"z":0,"shore":"north","approach":approach}),
        )
        .await;
        let line = &state["fishing"]["cast"];
        assert!(line["swimmer_id"].as_u64().unwrap() > 0);
        assert_eq!(
            *line,
            json!({
                "id":line["id"],"x":0,"z":0,"shore":"north","approach":approach,
                "swimmer_id":line["swimmer_id"],
                "cast_at":state["server_time"],"bite_at":line["bite_at"],"outcome":"waiting",
                "cast_at_ms":state["fishing"]["server_time_ms"],"bite_at_ms":line["bite_at"].as_i64().unwrap()*1000,
                "reel_until_ms":line["bite_at"].as_i64().unwrap()*1000+3200
            })
        );
        let stored = FishingCast::query().first_or_fail().await?;
        assert_eq!(line["approach"], json!(stored.approach));
        assert!(state.get("fishing_miss").is_none());
        let cancelled = play(&app, &owner, CANCEL, json!({"id":line["id"]})).await;
        unchanged(&initial, &cancelled);
        assert!(cancelled.get("fishing_miss").is_none());
    }
    Ok(())
}

#[laravel::test]
async fn a_shadow_miss_is_hidden_until_the_deadline_and_never_starts_the_journal(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, before) = start(&app).await?;
    let (other, _) = start(&app).await?;
    let state = play(&app, &owner, CAST, json!({"x":111,"z":95,"approach":"shadow"})).await;
    let line = &state["fishing"]["cast"];
    let body = json!({"id":line["id"]});
    set_bites(line, false).await?;
    let delay = line["bite_at"].as_i64().unwrap() - line["cast_at"].as_i64().unwrap();
    app.travel((delay - 1).seconds());
    let waiting = home(&app, &owner).await;
    assert_eq!(waiting["fishing"], current_fishing(&state["fishing"]));
    assert_eq!(line["outcome"], "waiting");
    post(&app, &owner, REEL, body.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["cast"]);
    post(&app, &owner, CAST, json!({"x":1,"z":16,"approach":"quiet"}))
        .await
        .assert_unprocessable()
        .assert_invalid(&["cast"]);
    app.travel(1.second());
    let mut revealed = line.clone();
    revealed["outcome"] = json!("miss");
    post(&app, &owner, "/game/session", json!({}))
        .await
        .assert_ok()
        .assert_json_path("server_time", &line["bite_at"])
        .assert_json_path("fishing.cast", &revealed)
        .assert_json_missing_path("fishing_miss");
    for path in [REEL, CANCEL] {
        post(&app, &other, path, body.clone()).await.assert_not_found();
    }
    post(&app, &owner, REEL, json!({"id":line["id"],"approach":"quiet"}))
        .await
        .assert_unprocessable();
    post(&app, &owner, REEL, json!({"id":line["id"],"outcome":"bite"}))
        .await
        .assert_unprocessable();
    assert_eq!(home(&app, &owner).await["fishing"]["cast"], revealed);
    let missed = play(&app, &owner, REEL, body.clone()).await;
    assert_eq!(missed["fishing_miss"], true);
    assert!(missed["message"].as_str().unwrap().contains("shadow"));
    unchanged(&before, &missed);
    app.assert_database_count("fishing_records", 0).await;
    app.assert_database_count("fishing_casts", 0).await;
    post(&app, &owner, REEL, body).await.assert_not_found();
    let refreshed = home(&app, &owner).await;
    unchanged(&before, &refreshed);
    assert!(refreshed.get("fishing_miss").is_none());
    Ok(())
}

#[laravel::test]
async fn the_first_quiet_bite_and_an_offline_miss_each_resolve_once_without_polling(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, initial) = start(&app).await?;
    assert_eq!(
        initial["fishing"]["skill"],
        json!({"level":1,"catches":0,"next_at":3,"rare_bonus":0})
    );
    let first = play(&app, &owner, CAST, json!({"x":0,"z":16})).await;
    let cast = FishingCast::query().first_or_fail().await?;
    assert!(cast.bites);
    assert_eq!(cast.approach, Approach::Quiet);
    app.travel_to(cast.bite_at);
    let first_id = json!({"id":first["fishing"]["cast"]["id"]});
    let (a, b) = tokio::join!(
        post(&app, &owner, REEL, first_id.clone()),
        post(&app, &owner, REEL, first_id)
    );
    let (won, duplicate) = if a.status().is_success() { (a, b) } else { (b, a) };
    duplicate.assert_not_found();
    let caught = won
        .assert_ok()
        .assert_json_missing_path("fishing_miss")
        .assert_json_path("fishing.skill.catches", 1)
        .json();
    assert_eq!(caught["fishing"]["latest_catch"]["kind"], json!(cast.species));
    assert_eq!(
        amount(&caught, caught["fishing"]["latest_catch"]["kind"].as_str().unwrap()),
        1
    );
    let next = play(&app, &owner, CAST, json!({"x":35,"z":95,"approach":"spooked"})).await;
    let line = &next["fishing"]["cast"];
    set_bites(line, false).await?;
    app.travel(370.days());
    let body = json!({"id":line["id"]});
    let (a, b) = tokio::join!(post(&app, &owner, REEL, body.clone()), post(&app, &owner, REEL, body));
    let (miss, duplicate) = if a.status().is_success() { (a, b) } else { (b, a) };
    duplicate.assert_not_found();
    let missed = miss.assert_ok().assert_json_path("fishing_miss", true).json();
    unchanged(&caught, &missed);
    assert!(missed["message"].as_str().unwrap().contains("scattered"));
    let reloaded = home(&app, &owner).await;
    unchanged(&caught, &reloaded);
    assert!(reloaded.get("fishing_miss").is_none());
    Ok(())
}

#[laravel::test]
async fn earlier_journal_totals_and_a_pre_upgrade_line_keep_their_value(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, _) = start(&app).await?;
    let (other, _) = start(&app).await?;
    let farm = Homestead::owned_by(&owner).await?;
    let now = laravel::now().timestamp();
    // Model an existing line with only the columns available before approach and bites.
    let stored = create!(FishingCast {
        homestead_id: farm.id,
        layout: farm.layout,
        line_id: laravel::str::uuid(),
        x: 0,
        z: 16,
        cast_at: now,
        bite_at: now.plus(7.seconds()),
        species: FishKind::BrookTrout,
        length_cm: 36
    })
    .await?;
    assert_eq!(stored.approach, Approach::Quiet);
    assert!(stored.bites);
    for (species, caught) in [(FishKind::Bluegill, 94), (FishKind::SeaBass, 105)] {
        create!(FishingRecord {
            homestead_id: farm.id,
            species,
            caught,
            best_cm: 30,
            last_cm: 30,
            last_cast_id: stored.id - 1,
            caught_at: now.minus(30.days())
        })
        .await?;
    }
    let before = home(&app, &owner).await;
    assert_eq!(
        before["fishing"]["skill"],
        json!({"level":9,"catches":199,"next_at":200,"rare_bonus":8})
    );
    assert_eq!(home(&app, &other).await["fishing"]["skill"]["catches"], 0);
    assert_eq!(before["fishing"]["cast"]["outcome"], "waiting");
    assert!(before["fishing"]["cast"].get("swimmer_id").is_none());
    app.travel(7.seconds());
    let caught = play(&app, &owner, REEL, json!({"id":stored.line_id})).await;
    assert_eq!(
        caught["fishing"]["skill"],
        json!({"level":10,"catches":200,"next_at":null,"rare_bonus":9})
    );
    assert_eq!(caught["fishing"]["latest_catch"]["kind"], "brook_trout");
    assert_eq!(caught["fishing"]["latest_catch"]["length_cm"], 36);
    assert_eq!(caught["world"]["shoals"], before["world"]["shoals"]);
    let sold = play(
        &app,
        &owner,
        "/game/merchant/sell",
        json!({
            "rotation_id":caught["merchant"]["id"],"kind":"brook_trout","quantity":1
        }),
    )
    .await;
    assert_eq!(sold["fishing"], caught["fishing"]);
    assert_eq!(amount(&sold, "brook_trout"), 0);
    assert!(sold["opening"].is_null());
    let next = play(&app, &owner, CAST, json!({"x":1,"z":16})).await;
    assert_eq!(next["fishing"]["skill"], caught["fishing"]["skill"]);
    set_bites(&next["fishing"]["cast"], false).await?;
    app.travel_to(bite_time(&next["fishing"]["cast"]));
    let cancelled = play(&app, &owner, CANCEL, json!({"id":next["fishing"]["cast"]["id"]})).await;
    assert_eq!(cancelled["fishing"], current_fishing(&caught["fishing"]));
    assert!(cancelled.get("fishing_miss").is_none());
    Ok(())
}
