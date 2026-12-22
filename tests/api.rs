use laravel::http::Method;
use laravel::testing::prelude::*;

#[laravel::test]
async fn the_api_reports_laravels_version(app: Application) {
    app.get("/api/version")
        .await
        .assert_ok()
        .assert_exact_json(json!({ "laravel": laravel::VERSION }));
}

#[laravel::test]
async fn the_release_is_public_uncached_and_matches_the_game_page(app: Application) {
    let response = app.get("/api/game-release").await;
    let release = response
        .assert_ok()
        .assert_header_contains("content-type", "application/json")
        .assert_header("cache-control", "no-store")
        .assert_header_missing("set-cookie")
        .assert_exact_json_structure(json!(["version", "assets"]))
        .json();
    let version = release["version"].as_str().unwrap();
    assert_eq!(version.len(), 64);
    assert!(
        version
            .bytes()
            .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
    );
    let page = app.get("/").await;
    page.assert_ok()
        .assert_inertia()
        .component("Hearthstead")
        .equals("gameRelease", version);
    app.get("/api/game-release?file=ignored")
        .with_cookies_from(&page)
        .await
        .assert_ok()
        .assert_header_missing("set-cookie")
        .assert_exact_json(&release);
    for method in [Method::POST, Method::HEAD] {
        app.request(method, "/api/game-release").await.assert_status(405);
    }
    app.get(format!("/valley-worker.js?v={version}"))
        .await
        .assert_ok()
        .assert_header("cache-control", "no-store")
        .assert_header_missing("set-cookie");
}

#[laravel::test]
async fn the_deployed_game_bundles_can_be_warmed_and_reused(app: Application) {
    let release = app.get("/api/game-release").await.assert_ok().json();
    let assets = release["assets"].as_array().unwrap();
    if !app.config().app.public_path("build/manifest.json").is_file() || app.config().app.public_path("hot").is_file() {
        assert!(assets.is_empty());
        return;
    }
    assert!(!assets.is_empty());
    let mut previous = "";
    for asset in assets {
        let path = asset.as_str().unwrap();
        assert!(path > previous);
        assert!(path.starts_with("/build/assets/") && (path.ends_with(".js") || path.ends_with(".css")));
        app.request(Method::HEAD, path)
            .await
            .assert_ok()
            .assert_header("cache-control", "public, max-age=31536000, immutable")
            .assert_header_missing("set-cookie");
        previous = path;
    }
    app.get(previous)
        .await
        .assert_ok()
        .assert_header("cache-control", "public, max-age=31536000, immutable");
    app.get("/build/manifest.json")
        .await
        .assert_ok()
        .assert_header_missing("cache-control");
}
