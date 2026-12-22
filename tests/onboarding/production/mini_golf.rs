use super::*;
use crate::living::{account, join, pack, presence, resident_bench};
use laravel::model::create;
use laravel::time::Dates;

const PLAY: &str = "/game/mini-golf";
const COURSE: &str = "mini_golf";

fn round(id: &Value, strokes: [u8; 3]) -> Value {
    json!({"course_id":id,"strokes":strokes})
}

async fn complete_goals(owner: &TestResponse, count: usize) -> laravel::Result<()> {
    let state = owner.json();
    let mut home = Homestead::query()
        .filter(Homestead::code.eq(state["world"]["code"].as_str().unwrap()))
        .first_or_fail()
        .await?;
    let mut goals = home.goals.0.clone();
    for goal in goals.iter_mut().take(count) {
        goal.progress = goal.target;
    }
    update!(home { goals }).await
}

#[laravel::test]
async fn a_course_needs_eight_goals_a_bench_and_full_payment_then_builds_for_36_hours(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let owner = register(&app).await;
    let camp = prepared(&app, &owner).await;
    assert_eq!(camp[COURSE], json!({"rounds":0,"best":null}));
    let cost = json!({"wood":36,"stone":14,"fiber":12,"lumber":6,"coins":165});
    assert_eq!(
        *plan(&camp, COURSE),
        json!({"id":COURSE,"name":"Mini golf","width":6,"depth":6,"cost":cost,
               "required_cabin_level":1,"required_level":4,"unlock_source":"workbench"})
    );
    stock(&app, &owner, &camp).await;
    complete_goals(&owner, 7).await?;
    let supplied = saw(&app, &owner, 6).await;
    assert_eq!(supplied["progression"]["level"], 3);
    let build = json!({"kind":COURSE,"x":106,"z":0,"rotation":1});
    on_island(&app, &owner, "/game/place", build.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["kind"]);
    complete_goals(&owner, 8).await?;
    let bench = item(&supplied["objects"], "workbench");
    act(&app, &owner, "/game/remove", json!({"id":bench["id"]})).await;
    on_island(&app, &owner, "/game/place", build.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["kind"]);
    act(&app, &owner, "/game/place", place("workbench", bench)).await;
    let short = act(
        &app,
        &owner,
        "/game/storage",
        json!({"kind":"lumber","direction":"deposit","quantity":1,"expected":6}),
    )
    .await;
    assert_eq!(short["world"]["cabin_level"], 0);
    assert_eq!(short["progression"]["level"], 4);
    on_island(&app, &owner, "/game/place", build.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["cost"]);
    let unchanged = home(&app, &owner).await.json();
    for key in ["inventory", "storage", "world", "objects"] {
        assert_eq!(unchanged[key], short[key]);
    }
    let before = act(
        &app,
        &owner,
        "/game/storage",
        json!({"kind":"lumber","direction":"withdraw","quantity":1,"expected":1}),
    )
    .await;
    on_island(&app, &owner, "/game/place", placement(COURSE, 107, 0))
        .await
        .assert_unprocessable()
        .assert_invalid(&["position"]);
    let built = act(&app, &owner, "/game/place", build).await;
    let course = item(&built["objects"], COURSE);
    let id = &course["id"];
    let start = built["server_time"].as_i64().unwrap();
    assert_eq!(course["width"], 6);
    assert_eq!(course["depth"], 6);
    assert_eq!(course["rotation"], 1);
    assert_eq!(course["construction_started_at"], start);
    assert_eq!(course["construction_ready_at"], start + 36 * 3600);
    assert_eq!(course["under_construction"], true);
    assert_eq!(course["movable"], false);
    assert_eq!(course["removable"], false);
    assert_eq!(course["refund"], cost);
    for kind in ["wood", "stone", "fiber", "lumber"] {
        assert_eq!(amount(&before, kind) - amount(&built, kind), cost[kind]);
    }
    assert_eq!(
        built["world"]["coins"],
        before["world"]["coins"].as_i64().unwrap() - 165
    );
    let move_to = json!({"id":id,"x":105,"z":81,"rotation":2});
    let remove = json!({"id":id});
    let card = round(id, [3, 2, 4]);
    app.travel((36 * 3600 - 1).seconds());
    for (path, data, field) in [
        ("/game/relocate", move_to.clone(), "id"),
        ("/game/remove", remove.clone(), "id"),
        ("/game/place", placement("bench", 111, 5), "position"),
        (PLAY, card.clone(), "course_id"),
    ] {
        on_island(&app, &owner, path, data)
            .await
            .assert_unprocessable()
            .assert_invalid(&[field]);
    }
    home(&app, &owner).await.assert_json_path("mini_golf.rounds", 0);
    app.travel(1.second());
    let played = act(&app, &owner, PLAY, card.clone()).await;
    assert_eq!(played[COURSE], json!({"rounds":1,"best":[3,2,4]}));
    let moved = act(&app, &owner, "/game/relocate", move_to).await;
    let relocated = at(&moved["objects"], &json!({"x":105,"z":81}));
    assert_eq!(relocated["rotation"], 2);
    for key in [
        "id",
        "width",
        "depth",
        "construction_started_at",
        "construction_ready_at",
        "refund",
    ] {
        assert_eq!(relocated[key], course[key]);
    }
    let returned = act(&app, &owner, "/game/remove", remove.clone()).await;
    assert_eq!(returned["inventory"], before["inventory"]);
    assert_eq!(returned["world"]["coins"], before["world"]["coins"]);
    assert_eq!(returned[COURSE], played[COURSE]);
    on_island(&app, &owner, "/game/remove", remove).await.assert_not_found();
    on_island(&app, &owner, PLAY, card).await.assert_not_found();
    Ok(())
}

#[laravel::test]
async fn only_three_integer_scores_count_and_the_first_lowest_total_wins_even_with_two_tabs(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let demo = app.post("/game/session").json(json!({})).await;
    demo.assert_ok()
        .assert_json_path(COURSE, json!({"rounds":0,"best":null}));
    let farm = Homestead::query()
        .filter(Homestead::owner_id.eq(id(&demo)))
        .first_or_fail()
        .await?;
    assert!(serde_json::to_value(&farm)?.get(COURSE).is_none());
    // A real trial is shorter than construction. Supply a finished course in this fixture only.
    let now = laravel::now().timestamp();
    let course = create!(PlacedObject {
        homestead_id: farm.id,
        kind: ObjectKind::MiniGolf,
        x: 106,
        z: 0,
        width: 6,
        depth: 6,
        work_started_at: now.minus(36.hours()),
        work_ready_at: now,
    })
    .await?;
    let course_id = json!(course.id);
    let before = home(&app, &demo).await.json();
    let valid = round(&course_id, [1, 2, 3]);
    for invalid in [
        json!({}),
        json!({"course_id":course_id}),
        json!({"strokes":[1,2,3]}),
        json!({"course_id":course_id,"strokes":[1,2,3],"best":[1,1,1]}),
        json!({"course_id":course_id,"strokes":[1,2,3],"homestead_id":farm.id}),
    ] {
        on_island(&app, &demo, PLAY, invalid).await.assert_unprocessable();
    }
    for bad in [
        json!(0),
        json!(-1),
        json!(1.5),
        json!(course.id.to_string()),
        json!(true),
    ] {
        let mut body = valid.clone();
        body["course_id"] = bad;
        on_island(&app, &demo, PLAY, body)
            .await
            .assert_unprocessable()
            .assert_invalid(&["course_id"]);
    }
    for bad in [
        json!(null),
        json!(1),
        json!([]),
        json!([1, 2]),
        json!([1, 2, 3, 4]),
        json!([0, 1, 1]),
        json!([1, -1, 2]),
        json!([1, 2, 100]),
        json!([256, 1, 1]),
        json!([1, 2.5, 3]),
        json!([1, "2", 3]),
        json!([1, true, 3]),
        json!([1, 2, null]),
        json!({"0":1,"1":2,"2":3}),
    ] {
        let mut body = valid.clone();
        body["strokes"] = bad.clone();
        let result = on_island(&app, &demo, PLAY, body).await;
        assert_eq!(result.status().as_u16(), 422, "accepted {bad}");
    }
    for wrong in [item(&before["objects"], "cabin")["id"].clone(), json!(course.id + 1)] {
        on_island(&app, &demo, PLAY, round(&wrong, [2, 2, 2]))
            .await
            .assert_not_found();
    }
    assert_eq!(home(&app, &demo).await.json(), before);
    for (n, (strokes, best)) in [
        ([99, 99, 99], [99, 99, 99]),
        ([20, 20, 20], [20, 20, 20]),
        ([3, 1, 4], [3, 1, 4]),
        ([1, 2, 5], [3, 1, 4]),
        ([6, 7, 8], [3, 1, 4]),
    ]
    .into_iter()
    .enumerate()
    {
        let state = act(&app, &demo, PLAY, round(&course_id, strokes)).await;
        assert_eq!(state[COURSE], json!({"rounds":n+1,"best":best}));
    }
    let (a, b) = tokio::join!(
        on_island(&app, &demo, PLAY, round(&course_id, [2, 2, 1])),
        on_island(&app, &demo, PLAY, round(&course_id, [1, 1, 1])),
    );
    a.assert_ok();
    b.assert_ok();
    let mut expected = before;
    expected[COURSE] = json!({"rounds":7,"best":[1,1,1]});
    assert_eq!(home(&app, &demo).await.json(), expected);
    Ok(())
}

#[laravel::test]
async fn a_shared_course_finishes_in_nine_hours_and_scores_stay_private_through_packing(
    app: Application,
) -> laravel::Result<()> {
    app::testing::sunny_start(&app);
    let host = fast_island(&app, 1).await;
    let free = prepared(&app, &host).await;
    gather(&app, &host, &free, "stone", 1).await;
    let player = account(&app, "Maple").await;
    let member = join(&app, &host, &player, "grove").await;
    let camp = resident_bench(&app, &member).await;
    complete_goals(&member, 8).await?;
    stock(&app, &member, &camp).await;
    saw(&app, &member, 6).await;
    let farm = act(&app, &host, "/game/privacy", json!({"privacy":"public"})).await;
    let room = &farm["social"]["room"];
    let start = build(&app, &member, COURSE, 106, 0).await;
    let course = item(&start["objects"], COURSE);
    let card = round(&course["id"], [4, 3, 2]);
    assert_eq!(
        course["construction_ready_at"],
        start["server_time"].as_i64().unwrap() + 32_400
    );

    let guest = support::legacy(&app).await;
    on_island(&app, &guest, PLAY, card.clone()).await.assert_not_found();
    let visit = act(&app, &guest, "/game/visit", json!({"room":room})).await;
    assert!(visit.get(COURSE).is_none());
    let founder = home(&app, &host).await.json();
    for state in [&visit, &founder] {
        let visible = item(&state["objects"], COURSE);
        for key in [
            "id",
            "owner_id",
            "width",
            "depth",
            "construction_started_at",
            "construction_ready_at",
        ] {
            assert_eq!(visible[key], course[key]);
        }
        assert_eq!(visible["under_construction"], true);
        assert!(visible.get("refund").is_none());
    }
    let events = laravel::broadcast::fake();
    app.travel(32_399.seconds());
    job(&app).await;
    on_island(&app, &host, PLAY, card.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["course_id"]);
    events.assert_nothing_broadcasted();
    app.travel(1.second());
    job(&app).await;
    job(&app).await;
    on_island(&app, &guest, PLAY, card.clone()).await.assert_forbidden();
    post(&app, &member, PLAY, card.clone()).await.assert_conflict();
    on_island(&app, &host, "/game/remove", json!({"id":course["id"]}))
        .await
        .assert_not_found();
    let played = act(&app, &member, PLAY, card.clone()).await;
    assert_eq!(played[COURSE], json!({"rounds":1,"best":[4,3,2]}));
    assert_eq!(home(&app, &host).await.json()[COURSE], farm[COURSE]);
    let other = act(&app, &host, PLAY, round(&course["id"], [1, 1, 1])).await;
    assert_eq!(other[COURSE], json!({"rounds":1,"best":[1,1,1]}));
    let after = act(&app, &guest, "/game/visit/refresh", json!({"room":room})).await;
    assert!(after.get(COURSE).is_none());
    let visible = item(&after["objects"], COURSE);
    assert!(visible.get("under_construction").is_none());
    assert!(visible.get("best").is_none() && visible.get("rounds").is_none());
    let changes = events.broadcast_named("world.changed");
    assert_eq!(changes.len(), 1);
    assert_eq!(changes[0].channels, [presence(&farm)]);
    assert_eq!(changes[0].payload, json!({}));

    let left = on_island(&app, &member, "/game/residents/pack", pack(room, &member)).await;
    left.assert_ok()
        .assert_json_path(COURSE, json!({"rounds":0,"best":null}));
    on_island(&app, &host, PLAY, card.clone()).await.assert_not_found();
    build(&app, &host, "path", 111, 5).await;
    let back = join(&app, &host, &left, "cove").await;
    let state = back.json();
    let packed = item(&state["packed"], COURSE);
    assert_eq!(packed["id"], course["id"]);
    assert_eq!(state[COURSE], played[COURSE]);
    on_island(&app, &member, PLAY, card.clone()).await.assert_conflict();
    on_island(&app, &back, PLAY, card.clone()).await.assert_not_found();
    let restored = act(
        &app,
        &back,
        "/game/residents/restore",
        json!({"type":packed["type"],"id":packed["id"],"x":105,"z":81}),
    )
    .await;
    let live = item(&restored["objects"], COURSE);
    for key in ["id", "width", "depth", "construction_ready_at", "refund"] {
        assert_eq!(live[key], course[key]);
    }
    let replay = act(&app, &back, PLAY, card).await;
    assert_eq!(replay[COURSE], json!({"rounds":2,"best":[4,3,2]}));
    assert_eq!(home(&app, &host).await.json()[COURSE], other[COURSE]);
    Ok(())
}
