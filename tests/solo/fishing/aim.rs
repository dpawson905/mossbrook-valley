use super::*;

fn cast(x: i16, z: i16, shore: Option<&str>, aim_x: i16, aim_z: i16) -> Value {
    let mut input = json!({"x":x, "z":z, "aim_x":aim_x, "aim_z":aim_z});
    if let Some(shore) = shore {
        input["shore"] = json!(shore);
    }
    input
}

#[laravel::test]
async fn precise_floats_keep_signed_hundredths_on_bends_and_at_each_ocean_limit(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, _) = start(&app).await?;
    for input in [
        cast(0, 16, None, -50, 1550),
        cast(0, 16, None, 150, 1750),
        cast(33, 0, Some("north"), 3300, -800),
        cast(33, 0, Some("north"), 3400, 0),
        cast(0, 12, Some("west"), -800, 1300),
        cast(0, 12, Some("west"), 0, 1200),
        cast(111, 94, Some("east"), 11200, 9500),
        cast(111, 94, Some("east"), 12000, 9400),
        cast(111, 95, None, 11200, 10300),
        cast(0, 95, None, 0, 9500),
    ] {
        let result = play(&app, &owner, CAST, input.clone()).await;
        let line = &result["fishing"]["cast"];
        for field in ["x", "z", "shore", "aim_x", "aim_z"] {
            assert_eq!(line.get(field), input.get(field));
        }
        let saved = FishingCast::query().first_or_fail().await?;
        assert_eq!(json!(saved.aim_x), input["aim_x"]);
        assert_eq!(json!(saved.aim_z), input["aim_z"]);
        assert_eq!(line["outcome"], "waiting");
        assert!(line.get("bites").is_none() && line.get("species").is_none());
        assert_eq!(home(&app, &owner).await["fishing"]["cast"], *line);
        play(&app, &owner, CANCEL, json!({"id":line["id"]})).await;
    }
    let legacy = play(&app, &owner, CAST, json!({"x":0,"z":16})).await;
    let line = &legacy["fishing"]["cast"];
    assert!(line.get("aim_x").is_none() && line.get("aim_z").is_none());
    Ok(())
}

#[laravel::test]
async fn aim_is_one_strict_integer_pair_and_cannot_replace_a_valid_anchor(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, before) = start(&app).await?;
    let valid = cast(0, 0, Some("north"), 0, 0);
    for field in ["aim_x", "aim_z"] {
        let mut partial = valid.clone();
        partial.as_object_mut().unwrap().remove(field);
        post(&app, &owner, CAST, partial)
            .await
            .assert_unprocessable()
            .assert_invalid(&[field]);
        for bad in [
            Value::Null,
            json!(false),
            json!("0"),
            json!(""),
            json!(0.0),
            json!(0.5),
            json!([0]),
            json!({}),
            json!(-32769),
            json!(32768),
        ] {
            let mut input = valid.clone();
            input[field] = bad;
            post(&app, &owner, CAST, input)
                .await
                .assert_unprocessable()
                .assert_invalid(&[field]);
        }
    }
    post(&app, &owner, CAST, json!({"x":0,"z":16,"aim_x":null,"aim_z":null}))
        .await
        .assert_unprocessable();
    for input in [
        cast(0, 16, None, -51, 1650),
        cast(0, 16, None, 50, 1751),
        cast(111, 55, None, i16::MIN, 5550),
        cast(33, 0, Some("north"), 3299, -1),
        cast(33, 0, Some("north"), 3350, -801),
        cast(33, 0, Some("north"), 3350, 1),
        cast(0, 12, Some("west"), 1, 1250),
        cast(0, 12, Some("west"), -801, 1250),
        cast(0, 12, Some("west"), -500, 1301),
        cast(111, 94, Some("east"), 11199, 9450),
        cast(111, 94, Some("east"), 12001, 9450),
        cast(111, 94, Some("east"), 11999, 9399),
        cast(111, 95, None, 11201, 9500),
        cast(111, 95, None, 11150, 9499),
        cast(111, 95, None, 11150, 10301),
        cast(0, 16, Some("west"), -200, 1650),
        cast(0, 0, None, 50, 50),
        cast(11, 17, None, 1050, 1750),
        cast(53, 21, None, 5350, 2050),
    ] {
        post(&app, &owner, CAST, input)
            .await
            .assert_unprocessable()
            .assert_invalid(&["position"]);
    }
    app.assert_database_count("fishing_casts", 0).await;
    assert_eq!(home(&app, &owner).await, before);
    Ok(())
}

#[laravel::test]
async fn float_offsets_cannot_extend_stock_range_preview_a_bite_or_reuse_a_resting_fish(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, before) = start(&app).await?;
    let fish = at(&before["world"]["shoals"], 0, 16);
    let mut distant = cast(6, 16, None, 550, 1650);
    distant["swimmer_id"] = fish["id"].clone();
    post(&app, &owner, CAST, distant)
        .await
        .assert_unprocessable()
        .assert_invalid(&["swimmer_id"]);
    let mut target = cast(0, 16, None, 17, 1691);
    target["swimmer_id"] = fish["id"].clone();
    let mut preview = target.clone();
    preview["preview"] = json!(true);
    post(&app, &owner, CAST, preview).await.assert_unprocessable();
    assert_eq!(home(&app, &owner).await, before);
    let state = play(&app, &owner, CAST, target.clone()).await;
    let line = &state["fishing"]["cast"];
    assert_eq!(line["swimmer_id"], fish["id"]);
    let body = json!({"id":line["id"]});
    post(&app, &owner, REEL, body.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["cast"]);
    app.travel_to(bite_time(line));
    post(&app, &owner, "/game/session", json!({}))
        .await
        .assert_ok()
        .assert_json_path("fishing.cast", ready(line));
    let kept = play(&app, &owner, REEL, body).await;
    assert_eq!(kept["fishing"]["latest_catch"]["kind"], fish["kind"]);
    target["aim_x"] = json!(120);
    post(&app, &owner, CAST, target.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["swimmer_id"]);
    target["swimmer_id"] = json!(0);
    let empty = play(&app, &owner, CAST, target).await;
    assert_eq!(empty["world"]["shoals"], kept["world"]["shoals"]);
    app.travel_to(bite_time(&empty["fishing"]["cast"]));
    let missed = play(&app, &owner, REEL, json!({"id":empty["fishing"]["cast"]["id"]})).await;
    assert_eq!(missed["fishing_miss"], true);
    assert_eq!(missed["inventory"], kept["inventory"]);
    Ok(())
}
