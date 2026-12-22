use super::*;

const ADOPT: &str = "/game/animals/adopt";
const COLLECT: &str = "/game/animals/collect";
const EGGS: &str = "/game/animals/eggs";

#[laravel::test]
async fn coops_share_one_nest_without_moving_animal_deadlines_or_taking_milk(app: Application) -> laravel::Result<()> {
    app.freeze_second();
    let (owner, initial) = start(&app).await?;
    let (other, theirs) = start(&app).await?;
    let now = initial["server_time"].as_i64().unwrap();
    let coop = json!({"id":find(&initial["objects"], "kind", "coop")["id"]});
    let first = play(&app, &owner, EGGS, coop.clone()).await;
    assert_eq!(amount(&first, "egg"), 2);
    assert!(first["message"].as_str().unwrap().contains("2 eggs"));
    assert_eq!(home(&app, &other).await, theirs);
    let site = json!({"kind":"coop","x":16,"z":0,"rotation":0});
    let built = post(&app, &owner, "/game/place", site).await.assert_ok().json();
    let second = json!({"id":at(&built["objects"],16,0)["id"]});
    post(&app, &owner, EGGS, second.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["id"]);
    for (kind, name) in [("goat", "Beech"), ("cat", "Pearl"), ("dog", "Peach")] {
        play(&app, &owner, ADOPT, json!({"kind":kind,"name":name})).await;
    }
    app.travel(6.hours());
    let flock = play(&app, &owner, ADOPT, json!({"kind":"chicken","name":"Poppy"})).await;
    app.travel(69.hours());
    let picked = play(&app, &owner, EGGS, second.clone()).await;
    assert_eq!(amount(&picked, "egg"), 2 + 3 + 3 + 2);
    assert_eq!(amount(&picked, "milk"), amount(&initial, "milk"));
    assert_eq!(picked["helper"], initial["helper"]);
    for hen in picked["animals"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|row| row["kind"] == "chicken")
    {
        assert_eq!(hen["available"], 0);
        let hours = if hen["name"] == "Poppy" { 78 } else { 96 };
        assert_eq!(hen["next_drop_at"], now + hours * 3600);
    }
    for pet in ["cat", "dog"] {
        assert_eq!(
            find(&picked["animals"], "kind", pet),
            find(&flock["animals"], "kind", pet)
        );
    }
    let goat = find(&picked["animals"], "kind", "goat");
    assert_eq!(goat["available"], 3);
    assert_eq!(goat["next_drop_at"], now + 4 * DAY);
    post(&app, &owner, EGGS, second).await.assert_unprocessable();
    post(&app, &owner, COLLECT, json!({"id":initial["animals"][0]["id"]}))
        .await
        .assert_unprocessable();
    app.travel((3 * 3600 - 1).seconds());
    post(&app, &owner, EGGS, coop.clone()).await.assert_unprocessable();
    app.travel(1.second());
    let next = play(&app, &owner, EGGS, coop).await;
    assert_eq!(amount(&next, "egg"), 11);
    assert_eq!(next["message"], "Collected 1 egg from the coop.");
    let milk = play(&app, &owner, COLLECT, json!({"id":goat["id"]})).await;
    assert_eq!(amount(&milk, "milk"), amount(&initial, "milk") + 3);
    assert_eq!(amount(&milk, "egg"), 11);
    Ok(())
}

#[laravel::test]
async fn only_a_real_coop_id_can_empty_the_nest(app: Application) -> laravel::Result<()> {
    app.freeze_second();
    let (owner, initial) = start(&app).await?;
    let coop = &find(&initial["objects"], "kind", "coop")["id"];
    let cabin = &find(&initial["objects"], "kind", "cabin")["id"];
    app.post(EGGS)
        .acting_as(&owner)
        .header("x-hearthstead-player", (owner.id + 1).to_string())
        .json(json!({"id":coop}))
        .await
        .assert_conflict()
        .assert_header("x-hearthstead-session", "changed");
    for id in [
        json!(0),
        json!(-1),
        json!(1.5),
        json!(coop.to_string()),
        json!(9007199254740992_u64),
        cabin.clone(),
    ] {
        post(&app, &owner, EGGS, json!({"id":id}))
            .await
            .assert_unprocessable()
            .assert_invalid(&["id"]);
    }
    for input in [
        json!({}),
        json!({"id":coop,"quantity":77}),
        json!({"id":coop,"kind":"goat"}),
    ] {
        post(&app, &owner, EGGS, input).await.assert_unprocessable();
    }
    assert_eq!(home(&app, &owner).await, initial);
    Ok(())
}

#[laravel::test]
async fn a_nest_that_wont_fit_in_the_bag_keeps_every_egg(app: Application) -> laravel::Result<()> {
    use app::models::Animal;
    use laravel::model::update;

    app.freeze_second();
    let (owner, initial) = start(&app).await?;
    let coop = json!({"id":find(&initial["objects"], "kind", "coop")["id"]});
    let mut hen = Animal::find_or_fail(initial["animals"][0]["id"].as_u64().unwrap()).await?;
    update!(hen { available: i32::MAX }).await?;
    let full = home(&app, &owner).await;
    post(&app, &owner, EGGS, coop.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["id"]);
    assert_eq!(home(&app, &owner).await, full);

    let one = play(&app, &owner, COLLECT, json!({"id":initial["animals"][1]["id"]})).await;
    assert_eq!(amount(&one, "egg"), 1);
    post(&app, &owner, EGGS, coop)
        .await
        .assert_unprocessable()
        .assert_invalid(&["id"]);
    let saved = home(&app, &owner).await;
    assert_eq!(saved["animals"], one["animals"]);
    assert_eq!(saved["inventory"], one["inventory"]);
    Ok(())
}

#[laravel::test]
async fn companions_keep_their_coat_and_mode_and_never_produce_drops(app: Application) -> laravel::Result<()> {
    app.freeze_second();
    let (owner, start) = start(&app).await?;
    for kind in ["cat", "dog"] {
        let plan = find(&start["animal_catalog"], "kind", kind);
        assert_eq!(plan["capacity"], 1);
        assert_eq!(plan["per_coop"], 0);
        assert_eq!(plan["per_barn"], 0);
        assert!(plan["produce"].is_null() && plan["interval_seconds"].is_null());
        assert_eq!(plan["modes"], json!(["roam", "follow"]));
        assert!(plan["colors"].as_array().unwrap().len() >= 2);
        let input = json!({"kind":kind,"name":"Puff","color":plan["colors"][1],"mode":"follow"});
        let saved = play(&app, &owner, ADOPT, input.clone()).await;
        let pet = find(&saved["animals"], "kind", kind);
        assert_eq!(pet["mode"], "follow");
        assert_eq!(pet["color"], plan["colors"][1]);
        assert!(pet["next_drop_at"].is_null());
        assert_eq!(goal(&saved, "pet"), 1);
        post(&app, &owner, ADOPT, input)
            .await
            .assert_unprocessable()
            .assert_invalid(&["kind"]);
        play(
            &app,
            &owner,
            "/game/animals/mode",
            json!({"id":pet["id"], "mode":"roam"}),
        )
        .await;
        play(
            &app,
            &owner,
            "/game/animals/name",
            json!({"id":pet["id"], "name":"Sunny"}),
        )
        .await;
        play(&app, &owner, "/game/animals/pet", json!({"id":pet["id"]})).await;
    }
    app.travel(90.days());
    let saved = home(&app, &owner).await;
    assert_eq!(saved["world"]["coins"], 350 - 65 - 75);
    assert_eq!(saved["progression"]["completed_goals"], 1);
    assert_eq!(saved["world"]["reserved"], start["world"]["reserved"]);
    for kind in ["cat", "dog"] {
        let animal = find(&saved["animals"], "kind", kind);
        assert_eq!(animal["name"], "Sunny");
        assert_eq!(animal["mode"], "roam");
        assert_eq!(animal["petted_at"], start["server_time"]);
        assert_eq!(animal["available"], 0);
        assert!(animal["next_drop_at"].is_null());
        let tile = json!({"x":animal["x"], "z":animal["z"]});
        assert!(!saved["world"]["reserved"].as_array().unwrap().contains(&tile));
        let distance: u64 = ["x", "z"]
            .iter()
            .map(|&axis| {
                tile[axis]
                    .as_i64()
                    .unwrap()
                    .abs_diff(saved["world"]["owner_spawn"][axis].as_i64().unwrap())
            })
            .sum();
        assert!((1..=3).contains(&distance));
        post(&app, &owner, COLLECT, json!({"id":animal["id"]}))
            .await
            .assert_unprocessable()
            .assert_invalid(&["id"]);
    }
    assert_eq!(saved["inventory"], start["inventory"]);
    assert_eq!(saved["animals"][0]["available"], 91);
    Ok(())
}

#[laravel::test]
async fn pet_choices_are_species_specific_and_scoped_to_the_owner(app: Application) -> laravel::Result<()> {
    app.freeze_second();
    let (owner, original) = start(&app).await?;
    let (other, theirs) = start(&app).await?;
    for input in [
        json!({"kind":"cat","name":"Fig","color":"spotted"}),
        json!({"kind":"dog","name":"Fig","mode":"herd"}),
        json!({"kind":"goat","name":"Fig","mode":"follow"}),
        json!({"kind":"dog","name":"Fig","available":10}),
    ] {
        post(&app, &owner, ADOPT, input).await.assert_unprocessable();
    }
    post(
        &app,
        &owner,
        "/game/animals/mode",
        json!({"id":original["animals"][0]["id"],"mode":"follow"}),
    )
    .await
    .assert_unprocessable()
    .assert_invalid(&["mode"]);
    assert_eq!(home(&app, &owner).await, original);
    let saved = play(&app, &owner, ADOPT, json!({"kind":"cat","name":"Peach"})).await;
    let cat = find(&saved["animals"], "kind", "cat");
    assert_eq!(cat["mode"], "roam");
    assert_eq!(cat["color"], "ginger");
    post(
        &app,
        &other,
        "/game/animals/mode",
        json!({"id":cat["id"],"mode":"follow"}),
    )
    .await
    .assert_not_found();
    assert_eq!(home(&app, &other).await, theirs);
    assert_eq!(home(&app, &owner).await["animals"], saved["animals"]);
    Ok(())
}

#[laravel::test]
async fn starter_eggs_are_ready_and_missed_days_keep_the_partial_day(app: Application) -> laravel::Result<()> {
    app.freeze_second();
    let (owner, snapshot) = start(&app).await?;
    let now = snapshot["server_time"].as_i64().unwrap();
    let hen = &snapshot["animals"][0];
    assert_eq!(hen["available"], 1);
    let id = json!({"id":hen["id"]});
    let first = play(&app, &owner, COLLECT, id.clone()).await;
    assert_eq!(amount(&first, "egg"), 1);
    assert_eq!(first["animals"][0]["next_drop_at"], now + DAY);
    post(&app, &owner, COLLECT, id.clone()).await.assert_unprocessable();
    app.travel(83.hours());
    let saved = home(&app, &owner).await;
    assert_eq!(saved["animals"][0]["available"], 3);
    assert_eq!(saved["animals"][1]["available"], 4);
    let three = play(&app, &owner, COLLECT, id.clone()).await;
    assert_eq!(amount(&three, "egg"), 4);
    assert_eq!(three["animals"][0]["next_drop_at"], now + 4 * DAY);
    app.travel((13 * 3600 - 1).seconds());
    post(&app, &owner, COLLECT, id.clone()).await.assert_unprocessable();
    app.travel(1.second());
    let next = play(&app, &owner, COLLECT, id).await;
    assert_eq!(amount(&next, "egg"), 5);
    Ok(())
}

#[laravel::test]
async fn adoption_naming_pet_and_milk_preserve_the_server_site_and_deadline(app: Application) -> laravel::Result<()> {
    app.freeze_second();
    let (owner, initial) = start(&app).await?;
    let now = initial["server_time"].as_i64().unwrap();
    let goat = find(&initial["animal_catalog"], "kind", "goat");
    assert_eq!(goat["interval_seconds"], DAY);
    assert_eq!(goat["produce"], "milk");
    let doe = play(&app, &owner, ADOPT, json!({"kind":"goat","name":"Briar"})).await;
    let briar = find(&doe["animals"], "name", "Briar");
    assert_eq!(briar["available"], 0);
    assert_eq!(briar["next_drop_at"], now + DAY);
    let id = json!({"id":briar["id"]});
    let hen = play(&app, &owner, ADOPT, json!({"kind":"chicken","name":"Rose"})).await;
    assert_eq!(hen["world"]["coins"], 350 - 80 - 35);
    let rose = find(&hen["animals"], "name", "Rose");
    assert!(rose["x"] != briar["x"] || rose["z"] != briar["z"]);
    let blocked = json!({"kind":"path","x":briar["x"],"z":briar["z"],"rotation":0});
    post(&app, &owner, "/game/place", blocked).await.assert_unprocessable();
    let rename = json!({"id":briar["id"],"name":"Hazel"});
    play(&app, &owner, "/game/animals/name", rename).await;
    app.travel(8.hours());
    let pet = play(&app, &owner, "/game/animals/pet", id.clone()).await;
    let hazel = find(&pet["animals"], "name", "Hazel");
    assert_eq!(hazel["petted_at"], pet["server_time"]);
    for key in ["id", "kind", "x", "z", "next_drop_at", "available"] {
        assert_eq!(hazel[key], briar[key]);
    }
    post(&app, &owner, COLLECT, id.clone()).await.assert_unprocessable();
    app.travel(16.hours());
    let milk = play(&app, &owner, COLLECT, id.clone()).await;
    assert_eq!(amount(&milk, "milk"), amount(&initial, "milk") + 1);
    post(&app, &owner, COLLECT, id.clone()).await.assert_unprocessable();
    app.travel(45.days());
    let milk = play(&app, &owner, COLLECT, id).await;
    assert_eq!(amount(&milk, "milk"), amount(&initial, "milk") + 46);
    Ok(())
}

#[laravel::test]
async fn a_far_coop_adds_normal_capacity_and_places_new_hens_on_open_ground(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, initial) = start(&app).await?;
    for (kind, capacity) in [("chicken", 4), ("goat", 2), ("cat", 1), ("dog", 1)] {
        assert_eq!(find(&initial["animal_catalog"], "kind", kind)["capacity"], capacity);
    }
    let coop = json!({"kind":"coop","x":110,"z":89,"rotation":0});
    let built = post(&app, &owner, "/game/place", coop).await.assert_ok().json();
    let pending = at(&built["objects"], 110, 89);
    assert_eq!(
        pending["construction_ready_at"],
        initial["server_time"].as_i64().unwrap() + 14_400
    );
    assert_eq!(pending["under_construction"], true);
    assert_eq!(built["animal_catalog"], initial["animal_catalog"]);
    app.travel(14_399.seconds());
    post(&app, &owner, EGGS, json!({"id":pending["id"]}))
        .await
        .assert_unprocessable()
        .assert_invalid(&["id"]);
    let before = home(&app, &owner).await;
    assert_eq!(before["animals"], initial["animals"]);
    assert_eq!(before["inventory"], built["inventory"]);
    assert_eq!(before["animal_catalog"], initial["animal_catalog"]);
    app.travel(1.second());
    let completed = home(&app, &owner).await;
    assert_eq!(find(&completed["animal_catalog"], "kind", "chicken")["capacity"], 8);
    assert_eq!(find(&completed["animal_catalog"], "kind", "goat")["capacity"], 4);
    for name in ["Lou", "Flo", "Bell", "Twig", "Fern", "Blue"] {
        play(&app, &owner, ADOPT, json!({"kind":"chicken","name":name})).await;
    }
    let saved = home(&app, &owner).await;
    let flock = saved["animals"].as_array().unwrap();
    assert_eq!(flock.len(), 8);
    assert!(flock.starts_with(initial["animals"].as_array().unwrap()));
    let mut sites = std::collections::BTreeSet::new();
    for hen in &flock[4..] {
        let x = hen["x"].as_i64().unwrap();
        let z = hen["z"].as_i64().unwrap();
        assert!((108..=111).contains(&x) && (89..=91).contains(&z));
        assert!(sites.insert((x, z)));
    }
    assert!(sites.contains(&(111, 91)));
    post(&app, &owner, ADOPT, json!({"kind":"chicken","name":"Bob"}))
        .await
        .assert_unprocessable()
        .assert_invalid(&["kind"]);
    let collected = play(&app, &owner, EGGS, json!({"id":at(&saved["objects"],110,89)["id"]})).await;
    assert_eq!(amount(&collected, "egg"), 2);
    Ok(())
}

#[laravel::test]
async fn a_pondside_coop_finds_dry_ground_when_its_usual_arrival_tile_is_water(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let (owner, _) = start(&app).await?;
    let coop = json!({"kind":"coop","x":37,"z":37,"rotation":0});
    let built = post(&app, &owner, "/game/place", coop).await.assert_ok().json();
    assert_eq!(at(&built["world"]["side_water"], 37, 39), &json!({"x":37,"z":39}));
    app.travel(4.hours());
    for name in ["Sage", "Bay", "Mint"] {
        play(&app, &owner, ADOPT, json!({"kind":"chicken","name":name})).await;
    }
    let state = home(&app, &owner).await;
    let arrival = find(&state["animals"], "name", "Mint");
    let (x, z) = (arrival["x"].as_i64().unwrap(), arrival["z"].as_i64().unwrap());
    assert_eq!(x.abs_diff(37) + z.abs_diff(39), 2);
    assert!(
        !state["world"]["reserved"]
            .as_array()
            .unwrap()
            .contains(&json!({"x":x,"z":z}))
    );
    assert_eq!(state["world"]["side_water"], built["world"]["side_water"]);
    Ok(())
}

#[laravel::test]
async fn housing_capacity_and_coins_limit_adoption_and_protect_occupied_shelters(
    app: Application,
) -> laravel::Result<()> {
    app.freeze_second();
    let (owner, _) = start(&app).await?;
    for name in ["Fig", "Pear"] {
        play(&app, &owner, ADOPT, json!({"kind":"goat","name":name})).await;
    }
    let third = json!({"kind":"goat","name":"Pearl"});
    post(&app, &owner, ADOPT, third.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["kind"]);
    let site = json!({"kind":"coop","x":16,"z":0,"rotation":0});
    post(&app, &owner, "/game/place", site).await.assert_ok();
    app.travel(14_399.seconds());
    post(&app, &owner, ADOPT, third.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["kind"]);
    app.travel(1.second());
    let saved = play(&app, &owner, ADOPT, third.clone()).await;
    let extra = at(&saved["objects"], 16, 0);
    assert_eq!(extra["removable"], false);
    assert_eq!(saved["world"]["coins"], 70);
    post(&app, &owner, "/game/remove", json!({"id":extra["id"]}))
        .await
        .assert_unprocessable()
        .assert_invalid(&["id"]);
    post(&app, &owner, ADOPT, third)
        .await
        .assert_unprocessable()
        .assert_invalid(&["cost"]);
    assert_eq!(home(&app, &owner).await["animals"], saved["animals"]);
    Ok(())
}
