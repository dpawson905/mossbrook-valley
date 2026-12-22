use super::*;
use laravel::time::Dates;

fn swimmer<'a>(state: &'a Value, line: &Value) -> &'a Value {
    state["world"]["shoals"]
        .as_array()
        .unwrap()
        .iter()
        .find(|fish| fish["id"] == line["swimmer_id"])
        .unwrap()
}

#[laravel::test]
async fn a_precise_bite_survives_reload_and_only_the_first_catch_has_extra_time(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    app.travel(831.milliseconds());
    let (owner, initial) = start(&app).await?;
    for (x, z, duration, catches) in [(0, 16, 3_200_i64, 1), (54, 95, 2_300, 2)] {
        let state = play(
            &app,
            &owner,
            CAST,
            json!({"x":x,"z":z,"aim_x":x*100+25,"aim_z":z*100+56}),
        )
        .await;
        let fishing = &state["fishing"];
        let line = &fishing["cast"];
        let body = json!({"id":line["id"]});
        let start = laravel::now().timestamp();
        assert_eq!(line["cast_at_ms"], start.as_millisecond());
        assert_eq!(fishing["server_time_ms"], start.as_millisecond());
        assert_eq!(line["cast_at"], start.as_second());
        let bite = bite_time(line);
        let delay = bite.as_millisecond() - start.as_millisecond();
        assert!([5_000, 6_000, 7_000, 8_000].contains(&delay));
        assert_eq!(line["bite_at"], bite.as_second());
        assert_eq!(line["reel_until_ms"], bite.as_millisecond() + duration);
        let fish = swimmer(&state, line);
        assert_eq!(fish["busy"], true);
        set_bites(line, true).await?;
        app.travel_to(bite.minus(1.millisecond()));
        assert_eq!(home(&app, &owner).await["fishing"], current_fishing(fishing));
        post(&app, &owner, REEL, body.clone())
            .await
            .assert_unprocessable()
            .assert_invalid(&["cast"]);
        for field in ["cast_at_ms", "bite_at_ms", "server_time_ms", "reel_until_ms", "expired"] {
            let mut forged = body.clone();
            forged[field] = json!(0);
            post(&app, &owner, REEL, forged).await.assert_unprocessable();
        }
        app.travel_to(bite);
        let restored = post(&app, &owner, "/game/session", json!({})).await;
        restored.assert_ok().assert_json_path("fishing", after_bite(fishing));
        app.travel((duration - 1).milliseconds());
        assert_eq!(home(&app, &owner).await["fishing"], after_bite(fishing));
        let landed = play(&app, &owner, REEL, body.clone()).await;
        assert!(landed.get("fishing_miss").is_none());
        assert!(landed.get("fishing_bonus").is_none());
        assert_eq!(landed["world"]["coins"], initial["world"]["coins"]);
        assert_eq!(landed["fishing"]["skill"]["catches"], catches);
        assert_eq!(landed["fishing"]["latest_catch"]["kind"], fish["kind"]);
        assert_eq!(landed["fishing"]["latest_catch"]["length_cm"], fish["length_cm"]);
        assert_eq!(amount(&landed, fish["kind"].as_str().unwrap()), 1);
        assert!(swimmer(&landed, line)["returns_at"].is_number());
        post(&app, &owner, REEL, body).await.assert_not_found();
    }
    let before = home(&app, &owner).await;
    let late = play(&app, &owner, CAST, json!({"x":111,"z":95})).await;
    let line = &late["fishing"]["cast"];
    set_bites(line, true).await?;
    app.travel_to(bite_time(line).plus(2_300.milliseconds()));
    let expired = home(&app, &owner).await;
    assert_eq!(expired["fishing"]["cast"]["outcome"], "miss");
    assert_eq!(expired["fishing"]["cast"]["expired"], true);
    assert_eq!(swimmer(&expired, line), swimmer(&before, line));
    let missed = play(&app, &owner, REEL, json!({"id":line["id"]})).await;
    assert_eq!(missed["fishing_miss"], true);
    skill::unchanged(&before, &missed);
    Ok(())
}

#[laravel::test]
async fn an_expired_bite_releases_stock_without_a_reel_and_never_pays_out(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    app.travel(921.milliseconds());
    let (owner, initial) = start(&app).await?;
    let tile = json!({"x":0,"z":16,"aim_x":-10,"aim_z":1631});
    for offline in [false, true] {
        let cast = play(&app, &owner, CAST, tile.clone()).await;
        let line = &cast["fishing"]["cast"];
        let body = json!({"id":line["id"]});
        let bite = bite_time(line);
        app.travel_to(bite.plus(3_199.milliseconds()));
        let active = home(&app, &owner).await;
        assert_eq!(active["fishing"], after_bite(&cast["fishing"]));
        assert_eq!(swimmer(&active, line)["busy"], true);
        app.travel(1.millisecond());
        if offline {
            app.travel(430.days());
        }
        let expired = post(&app, &owner, "/game/session", json!({})).await.assert_ok().json();
        let mut expected = line.clone();
        expected["outcome"] = json!("miss");
        expected["expired"] = json!(true);
        assert_eq!(expired["fishing"]["cast"], expected);
        assert_eq!(swimmer(&expired, line), swimmer(&initial, line));
        let missed = play(&app, &owner, REEL, body.clone()).await;
        assert_eq!(missed["fishing_miss"], true);
        assert!(missed["message"].as_str().unwrap().contains("slipped away"));
        skill::unchanged(&initial, &missed);
        post(&app, &owner, REEL, body).await.assert_not_found();
    }
    app.assert_database_count("fishing_records", 0).await;
    assert!(Homestead::owned_by(&owner).await?.fish_returns.is_empty());
    Ok(())
}

#[laravel::test]
async fn a_full_bag_rolls_back_the_hook_without_extending_the_deadline(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, _) = start(&app).await?;
    storage::set_quantity(&owner, "wood", 10 * 99).await?;
    let cast = play(&app, &owner, CAST, json!({"x":0,"z":16})).await;
    let line = &cast["fishing"]["cast"];
    let body = json!({"id":line["id"]});
    app.travel_to(bite_time(line));
    post(&app, &owner, REEL, body.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["inventory"]);
    let retry = home(&app, &owner).await;
    assert_eq!(retry["fishing"], after_bite(&cast["fishing"]));
    assert_eq!(swimmer(&retry, line)["busy"], true);
    storage::set_quantity(&owner, "wood", 9 * 99).await?;
    app.travel(3_200.milliseconds());
    let missed = play(&app, &owner, REEL, body.clone()).await;
    assert_eq!(missed["fishing_miss"], true);
    assert_eq!(missed["fishing"]["skill"]["catches"], 0);
    assert!(swimmer(&missed, line).get("returns_at").is_none());
    post(&app, &owner, REEL, body).await.assert_not_found();
    Ok(())
}
