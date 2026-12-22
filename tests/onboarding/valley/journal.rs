use super::*;
use app::models::InventoryItem;
use laravel::model::update;

fn harvest_goal(state: &Value) -> u64 {
    state["world"]["goals"]
        .as_array()
        .unwrap()
        .iter()
        .find(|goal| goal["key"] == "harvest")
        .unwrap()["progress"]
        .as_u64()
        .unwrap()
}

#[laravel::test]
async fn journal_counts_picked_plants_and_repeat_fruit_but_pays_only_for_new_species_milestones(app: Application) {
    app::testing::sunny_start(&app);
    let owner = register_valley(&app, signup()).await;
    let opening = garden(&app, &owner).await;
    construction::fund(&app, &owner, &opening).await;
    construction::buy(&app, &owner, &opening, "apple_sapling", 1).await;
    let found = act(&app, &owner, "/game/glen/find", json!({"site":"wildflowers"})).await;
    assert_eq!(amount(&found, "berry"), 6);
    assert_eq!(found["harvested_crops"], json!({}));
    let coins = found["world"]["coins"].as_i64().unwrap();
    for (kind, x, z) in [
        ("radish", 55, 37),
        ("radish", 56, 37),
        ("strawberry", 55, 38),
        ("apple", 56, 38),
    ] {
        plant(&app, &owner, kind, x, z).await;
    }
    app.travel(11.days());
    let ripe = home(&app, &owner).await.json();
    assert_eq!(ripe["harvested_crops"], json!({}));
    assert_eq!(ripe["world"]["coins"], coins);
    assert_eq!(harvest_goal(&ripe), 0);
    let pick = |row: &Value| json!({"id":row["id"]});
    for (x, count) in [(55, 1), (56, 2)] {
        let radish = at(&ripe["crops"], &json!({"x":x,"z":37}));
        let picked = act(&app, &owner, "/game/harvest", pick(radish)).await;
        assert_eq!(picked["harvested_crops"], json!({"radish":count}));
        assert_eq!(picked["world"]["coins"], coins + 5);
        assert_eq!(harvest_goal(&picked), count);
        assert_eq!(picked["opening"]["starter_radishes_remaining"], 2);
        on_island(&app, &owner, "/game/harvest", pick(radish))
            .await
            .assert_not_found();
    }
    let fruit = pick(item(&ripe["crops"], "strawberry"));
    let tree = pick(item(&ripe["orchard"], "apple"));
    let second = act(&app, &owner, "/game/harvest", fruit.clone()).await;
    assert_eq!(second["harvested_crops"], json!({"radish":2,"strawberry":1}));
    assert_eq!(second["world"]["coins"], coins + 5);
    let third = act(&app, &owner, "/game/harvest", tree.clone()).await;
    assert_eq!(third["harvested_crops"], json!({"radish":2,"strawberry":1,"apple":1}));
    assert_eq!(third["world"]["coins"], coins + 15);
    assert_eq!(harvest_goal(&third), 4);
    on_island(&app, &owner, "/game/harvest", tree.clone())
        .await
        .assert_unprocessable();
    let another = act(&app, &owner, "/game/glen/find", json!({"site":"hollow_log"})).await;
    assert_eq!(another["harvested_crops"], third["harvested_crops"]);
    assert_eq!(another["glen"]["sites"][3], found["glen"]["sites"][3]);
    app.travel(3.days());
    act(&app, &owner, "/game/harvest", fruit).await;
    let repeat = act(&app, &owner, "/game/harvest", tree).await;
    assert_eq!(repeat["harvested_crops"], json!({"radish":2,"strawberry":2,"apple":2}));
    assert_eq!(repeat["world"]["coins"], coins + 15);
    assert_eq!(harvest_goal(&repeat), 4);
    assert_eq!(amount(&repeat, "apple"), 10);
    assert_eq!(amount(&repeat, "strawberry"), 8);
    assert_eq!(
        home(&app, &owner).await.json()["harvested_crops"],
        repeat["harvested_crops"]
    );
}

#[laravel::test]
async fn a_mixed_sickle_swing_and_both_journal_awards_roll_back_together_when_full(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let owner = register_valley(&app, signup()).await;
    let free = garden(&app, &owner).await;
    construction::fund(&app, &owner, &free).await;
    act(
        &app,
        &owner,
        "/game/workshop",
        json!({
            "kind":"sickle","workbench_id":item(&free["objects"],"workbench")["id"]
        }),
    )
    .await;
    construction::buy(&app, &owner, &free, "apple_sapling", 1).await;
    for (kind, x, z) in [
        ("turnip", 55, 37),
        ("carrot", 56, 37),
        ("carrot", 55, 38),
        ("apple", 56, 38),
    ] {
        plant(&app, &owner, kind, x, z).await;
    }
    app.travel(11.days());
    let ripe = home(&app, &owner).await.json();
    let swing = json!({"kind":"sickle","id":item(&ripe["crops"],"turnip")["id"]});
    let farm = Homestead::query()
        .filter(Homestead::owner_id.eq(id(&owner)))
        .first_or_fail()
        .await?;
    let wood =
        || InventoryItem::query().filter(InventoryItem::homestead_id.eq(farm.id) & InventoryItem::kind.eq("wood"));
    let full = (25 - ripe["storage"]["used"].as_i64().unwrap()) * 99;
    update!(wood() {quantity:full as i32}).await?;
    let before = home(&app, &owner).await.json();
    assert_eq!(before["storage"]["used"], 24);
    on_island(&app, &owner, "/game/tools/use", swing.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["inventory"]);
    assert_eq!(home(&app, &owner).await.json(), before);
    assert_eq!(before["harvested_crops"], json!({}));
    update!(wood() {quantity:amount(&ripe, "wood") as i32}).await?;
    let picked = act(&app, &owner, "/game/tools/use", swing.clone()).await;
    assert_eq!(picked["harvested_crops"], json!({"carrot":2,"turnip":1,"apple":1}));
    assert_eq!(picked["world"]["coins"], farm.coins + 15);
    assert_eq!(harvest_goal(&picked), 4);
    assert_eq!(amount(&picked, "carrot"), 6);
    assert_eq!(amount(&picked, "turnip"), 2);
    assert_eq!(amount(&picked, "apple"), 5);
    assert_eq!(picked["opening"]["starter_radishes_remaining"], 4);
    on_island(&app, &owner, "/game/tools/use", swing)
        .await
        .assert_not_found();
    let first_radish = plant(&app, &owner, "radish", 55, 37).await;
    assert_eq!(first_radish["crops"][0]["starter"], true);
    assert_eq!(first_radish["harvested_crops"], picked["harvested_crops"]);
    Ok(())
}
