use laravel::testing::prelude::*;
use serde_json::Value;

fn look() -> Value {
    json!({"face":"bright","hair":"waves","tone":"auburn","outfit":"sailor","glasses":"round","beard":false})
}

#[laravel::test]
async fn the_whole_look_is_validated_and_preserves_the_old_color_palette(app: Application) {
    app.freeze_second();
    let demo = app.post("/game/session").json(json!({})).await;
    let original = demo.json();
    assert!(original["player"].get("look").is_none());
    let profile = |value: Value| {
        app.post("/game/profile")
            .with_cookies_from(&demo)
            .json(json!({"look":value,"display_name":"Sage"}))
    };
    for field in ["face", "hair", "tone", "outfit", "glasses", "beard"] {
        let mut invalid = look();
        invalid[field] = json!("unknown");
        profile(invalid.clone()).await.assert_unprocessable();
        invalid.as_object_mut().unwrap().remove(field);
        profile(invalid).await.assert_unprocessable();
    }
    for beard in [json!(null), json!(0), json!(1), json!("true"), json!("false")] {
        let mut invalid = look();
        invalid["beard"] = beard;
        profile(invalid)
            .await
            .assert_unprocessable()
            .assert_invalid(&["look.beard"]);
    }
    let mut forged = look();
    forged["can_invite"] = json!(true);
    profile(forged).await.assert_unprocessable();
    profile(Value::Null).await.assert_unprocessable();
    app.get("/game/home")
        .with_cookies_from(&demo)
        .await
        .assert_exact_json(&original);

    let mut expected = original;
    expected["player"]["display_name"] = json!("Sage");
    for (i, (hair, tone)) in [
        ("crop", "black"),
        ("bob", "umber"),
        ("tail", "auburn"),
        ("twins", "honey"),
        ("long", "silver"),
        ("cap", "coral"),
        ("waves", "teal"),
    ]
    .into_iter()
    .enumerate()
    {
        let choices = json!({
            "face":(["sunny","bright","calm"][i%3]), "hair":hair, "tone":tone,
            "outfit":(["trail","dungarees","sailor","skater"][i%4]),
            "glasses":(["none","round","square"][i%3]), "beard":i%2==1
        });
        expected["player"]["look"] = choices.clone();
        profile(choices).await.assert_ok().assert_exact_json(&expected);
    }
    app.get("/game/home")
        .with_cookies_from(&demo)
        .await
        .assert_ok()
        .assert_exact_json(&expected);
}

#[laravel::test]
async fn an_account_can_choose_a_look_before_the_cinematic_and_keep_it_on_another_island(app: Application) {
    let credentials = json!({"email":"palm@example.test", "password":format!("N3{}",laravel::str::random(24))});
    let mut signup = credentials.clone();
    signup["name"] = json!("Piper");
    let start = app.post("/game/register").json(signup).await;
    start.assert_ok().assert_json_path("opening.phase", "cinematic");
    let avatar = json!({"coat":"#B85A43","hat":"#95633F","skin":"#885438"});
    let saved = app
        .post("/game/profile")
        .with_cookies_from(&start)
        .json(json!({"look":look(), "avatar":avatar}))
        .await;
    saved
        .assert_ok()
        .assert_json_path("player.avatar", &avatar)
        .assert_json_path("player.look", look())
        .assert_json_path("opening", &start.json()["opening"]);
    app.post("/game/islands")
        .with_cookies_from(&saved)
        .json(json!({"name":"South Shore","slot":2}))
        .await
        .assert_ok()
        .assert_json_path("player", &saved.json()["player"]);
    app.post("/game/login")
        .json(credentials)
        .await
        .assert_ok()
        .assert_json_path("player", &saved.json()["player"]);
}

#[laravel::test]
async fn a_player_can_change_only_their_own_public_profile(app: Application) {
    app.freeze_second();
    let first = app.post("/game/session").json(json!({})).await;
    let second = app.post("/game/session").json(json!({})).await;
    first.assert_ok();
    second.assert_ok();
    let avatar = json!({ "coat": "#B85A43", "hat": "#95633F", "skin": "#885438" });
    let changes = json!({
        "display_name": "  Aspen  ",
        "farm_name": "River's Edge",
        "avatar": avatar,
        "owner_id": second.json()["player"]["id"],
        "code": second.json()["world"]["code"],
        "is_guest": false,
        "coins": 9999,
        "privacy": "public",
        "email": "other@example.com"
    });
    let mut saved = first.json();
    saved["player"]["display_name"] = json!("Aspen");
    saved["player"]["avatar"] = avatar;
    saved["world"]["name"] = json!("River's Edge");
    saved["world"]["landmarks"][0]["name"] = json!("River's Edge");
    let edited = app.post("/game/profile").with_cookies_from(&first).json(changes).await;
    edited.assert_ok().assert_exact_json(&saved);
    app.get("/game/home")
        .with_cookies_from(&edited)
        .await
        .assert_ok()
        .assert_exact_json(&saved);
    app.get("/game/home")
        .with_cookies_from(&second)
        .await
        .assert_ok()
        .assert_exact_json(second.json());
    saved["world"]["name"] = json!("Cedar Creek");
    saved["world"]["landmarks"][0]["name"] = json!("Cedar Creek");
    app.post("/game/profile")
        .with_cookies_from(&edited)
        .json(json!({ "farm_name": "Cedar Creek" }))
        .await
        .assert_ok()
        .assert_exact_json(&saved);
    app.post("/game/session")
        .with_cookies_from(&edited)
        .json(json!({}))
        .await
        .assert_ok()
        .assert_exact_json(saved);
}

#[laravel::test]
async fn invalid_names_and_colors_cannot_partially_change_a_profile(app: Application) {
    app.freeze_second();
    let guest = app.post("/game/session").json(json!({})).await;
    guest.assert_ok();

    for (fields, errors) in [
        (json!({}), vec!["profile"]),
        (
            json!({ "display_name": "  ", "farm_name": null }),
            vec!["display_name", "farm_name"],
        ),
        (
            json!({ "display_name": "x".repeat(25), "farm_name": "y".repeat(41) }),
            vec!["display_name", "farm_name"],
        ),
        (
            json!({ "display_name": "two\nlines", "farm_name": "new name" }),
            vec!["display_name"],
        ),
        (
            json!({ "display_name": "New name", "avatar": { "coat": "#000000", "hat": "blue", "skin": "#ABC" } }),
            vec!["avatar.coat", "avatar.hat", "avatar.skin"],
        ),
        (
            json!({ "avatar": { "coat": "#447A68" } }),
            vec!["avatar.hat", "avatar.skin"],
        ),
        (json!({ "avatar": null }), vec!["avatar"]),
    ] {
        app.post("/game/profile")
            .with_cookies_from(&guest)
            .json(fields)
            .await
            .assert_unprocessable()
            .assert_invalid(&errors);
    }
    app.get("/game/home")
        .with_cookies_from(&guest)
        .await
        .assert_ok()
        .assert_exact_json(guest.json());
}

#[laravel::test]
async fn all_advertised_colors_are_available_and_normalized(app: Application) {
    let page = app.get("/").await;
    let guest = app.post("/game/session").with_cookies_from(&page).json(json!({})).await;
    let inertia = page.assert_inertia();
    let options = inertia.prop("avatarOptions").unwrap();
    for part in ["coat", "hat", "skin"] {
        assert!(
            options[part]
                .as_array()
                .unwrap()
                .contains(&guest.json()["player"]["avatar"][part])
        );
    }
    for index in 0..6 {
        let avatar = json!({
            "coat": options["coat"][index],
            "hat": options["hat"][index],
            "skin": options["skin"][index]
        });
        let input = avatar
            .as_object()
            .unwrap()
            .iter()
            .map(|(key, value)| (key, value.as_str().unwrap().to_ascii_lowercase()))
            .collect::<std::collections::HashMap<_, _>>();
        app.post("/game/profile")
            .with_cookies_from(&guest)
            .json(json!({ "avatar": input }))
            .await
            .assert_ok()
            .assert_json_path("player.avatar", avatar);
    }
}
