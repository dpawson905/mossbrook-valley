use super::*;
use app::models::{Animal, Crop, PlacedObject};
use laravel::model::update;

const CAST: &str = "/game/fishing/cast";

fn assert_covered(state: &Value, covered: &[(i32, i32)]) {
    let world = &state["world"];
    let water = world["side_water"].as_array().unwrap();
    assert_eq!(water.len() + covered.len(), 134);
    for &(x, z) in covered {
        let point = json!({"x":x,"z":z});
        assert!(!water.contains(&point));
        assert!(world["reserved"].as_array().unwrap().contains(&point));
    }
}

#[laravel::test]
async fn an_older_bench_and_hen_cover_only_their_own_pond_tiles_in_both_views(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let host = start(&app).await;
    let guest = start(&app).await;
    let bench = json!({"kind":"bench","x":28,"z":28,"rotation":1});
    let before = play(&app, &host, "/game/place", bench).await;
    let mut expected = at(&before["objects"], 28, 28).clone();
    let id = expected["id"].as_u64().unwrap();
    let hen = before["animals"][0]["id"].as_u64().unwrap();
    // Simulate placements saved when the pond was still grass.
    update!(PlacedObject::query().filter(PlacedObject::id.eq(id)) { x:37, z:42 }).await?;
    update!(Animal::query().filter(Animal::id.eq(hen)) { x:39, z:42 }).await?;
    expected["x"] = json!(37);
    expected["z"] = json!(42);
    let farm = sharing(&app, &host, "public").await;
    let joined = join(&app, &guest, &farm).await;
    let view = joined.json();
    assert_eq!(at(&farm["objects"], 37, 42), &expected);
    assert_eq!(at(&view["animals"], 39, 42)["id"], hen);
    assert_eq!(view["world"]["side_water"], farm["world"]["side_water"]);
    assert_covered(&view, &[(37, 42), (38, 42), (39, 42)]);
    assert_covered(&guest.json(), &[]);
    for x in 37..=39 {
        post(&app, &host, CAST, json!({"x":x,"z":42,"aim_x":x*100+50,"aim_z":4150}))
            .await
            .assert_unprocessable()
            .assert_invalid(&["position"]);
    }
    let moving = json!({"id":id,"x":28,"z":28,"rotation":1});
    post(&app, &joined, "/game/relocate", moving.clone())
        .await
        .assert_not_found();
    post(
        &app,
        &joined,
        CAST,
        json!({"x":38,"z":42,"room":farm["social"]["room"]}),
    )
    .await
    .assert_unprocessable();
    let moved = play(&app, &host, "/game/relocate", moving).await;
    assert_eq!(moved["objects"], before["objects"]);
    assert_eq!(moved["inventory"], before["inventory"]);
    assert_eq!(moved["world"]["coins"], before["world"]["coins"]);
    assert_covered(&moved, &[(39, 42)]);
    post(
        &app,
        &host,
        "/game/place",
        json!({"x":37,"z":42,"kind":"bench","rotation":1}),
    )
    .await
    .assert_unprocessable()
    .assert_invalid(&["position"]);
    let cast = play(&app, &host, CAST, json!({"x":38,"z":42})).await;
    let line = json!({"id":cast["fishing"]["cast"]["id"]});
    let refreshed = play(&app, &joined, "/game/visit/refresh", room(&farm)).await;
    assert_eq!(refreshed["world"]["side_water"], moved["world"]["side_water"]);
    assert!(refreshed.get("fishing").is_none());
    app.travel_to(bite_time(&cast["fishing"]["cast"]));
    post(&app, &joined, "/game/fishing/reel", line.clone())
        .await
        .assert_not_found();
    let caught = play(&app, &host, "/game/fishing/reel", line).await;
    let fish = &caught["fishing"];
    let kind = fish["latest_catch"]["kind"].as_str().unwrap();
    assert_eq!(find(&fish["journal"], "kind", kind)["habitat"], "creek");
    Ok(())
}

#[laravel::test]
async fn a_saved_structure_hides_its_swimmer_until_the_water_is_clear_again(app: Application) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let host = start(&app).await;
    let guest = start(&app).await;
    let before = play(
        &app,
        &host,
        "/game/place",
        json!({"kind":"fence","x":28,"z":28,"rotation":0}),
    )
    .await;
    let fence = at(&before["objects"], 28, 28)["id"].as_u64().unwrap();
    let fish = before["world"]["shoals"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["kind"] == "golden_koi" && (35..=41).contains(&s["x"].as_i64().unwrap()))
        .unwrap();
    let x = fish["x"].as_i64().unwrap() as i16;
    let z = fish["z"].as_i64().unwrap() as i16;
    update!(PlacedObject::query().filter(PlacedObject::id.eq(fence)) { x, z }).await?;
    let farm = sharing(&app, &host, "public").await;
    let visit = join(&app, &guest, &farm).await;
    assert_eq!(visit.json()["world"]["shoals"], farm["world"]["shoals"]);
    assert!(
        farm["world"]["shoals"]
            .as_array()
            .unwrap()
            .iter()
            .all(|s| s["id"] != fish["id"])
    );
    let nearby = json!({"x":if x == 38 {39} else {38}, "z":42, "swimmer_id":fish["id"]});
    post(&app, &host, CAST, nearby.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["swimmer_id"]);
    let cleared = play(&app, &host, "/game/remove", json!({"id":fence})).await;
    assert_eq!(cleared["world"]["shoals"], before["world"]["shoals"]);
    let cast = play(&app, &host, CAST, nearby).await;
    assert_eq!(cast["fishing"]["cast"]["swimmer_id"], fish["id"]);
    Ok(())
}

#[laravel::test]
async fn a_saved_spring_planting_can_be_helped_and_moved_but_no_new_seeds_go_in_water(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let host = start(&app).await;
    let guest = start(&app).await;
    let planted = play(
        &app,
        &host,
        "/game/plant",
        json!({"kind":"carrot","x":28,"z":28,"till":true}),
    )
    .await;
    let mut carrot = at(&planted["crops"], 28, 28).clone();
    let id = carrot["id"].as_u64().unwrap();
    let soil = at(&planted["objects"], 28, 28)["id"].as_u64().unwrap();
    let empty = at(&planted["objects"], 16, 8)["id"].as_u64().unwrap();
    update!(Crop::query().filter(Crop::id.eq(id)) { x:53, z:19 }).await?;
    update!(PlacedObject::query().filter(PlacedObject::id.eq(soil)) { x:53, z:19 }).await?;
    update!(PlacedObject::query().filter(PlacedObject::id.eq(empty)) { x:54, z:19 }).await?;
    carrot["x"] = json!(53);
    carrot["z"] = json!(19);
    let farm = sharing(&app, &host, "code").await;
    assert_eq!(at(&farm["crops"], 53, 19), &carrot);
    assert_covered(&farm, &[(53, 19), (54, 19)]);
    let joined = join(&app, &guest, &farm).await;
    let help = json!({"id":id,"x":53,"z":19,"room":farm["social"]["room"]});
    play(&app, &joined, "/game/visit/water", help).await;
    let watered = play(&app, &host, "/game/water", json!({"id":id})).await;
    let helped = at(&watered["crops"], 53, 19);
    assert_eq!(helped["ready_at"], carrot["planted_at"].as_i64().unwrap() + 54 * 3600);
    let moving = json!({"id":id,"from_x":53,"from_z":19,"x":28,"z":28});
    post(&app, &joined, "/game/transplant", moving.clone())
        .await
        .assert_not_found();
    let moved = play(&app, &host, "/game/transplant", moving).await;
    assert_covered(&moved, &[(54, 19)]);
    assert_eq!(at(&moved["objects"], 28, 28)["id"], soil);
    assert_eq!(at(&moved["crops"], 28, 28)["ready_at"], helped["ready_at"]);
    for (x, kind) in [(53, "apple"), (54, "carrot")] {
        post(
            &app,
            &host,
            "/game/plant",
            json!({"kind":kind,"x":x,"z":19,"till":true}),
        )
        .await
        .assert_unprocessable()
        .assert_invalid(&["position"]);
    }
    let cleared = play(&app, &host, "/game/remove", json!({"id":empty})).await;
    assert_eq!(cleared["inventory"], planted["inventory"]);
    assert_eq!(cleared["world"]["side_water"], planted["world"]["side_water"]);
    let reload = get(&app, &host, "/game/home").await;
    assert_eq!(reload["crops"], moved["crops"]);
    assert_covered(&reload, &[]);
    Ok(())
}
