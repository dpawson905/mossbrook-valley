use app::models::User;
use laravel::model::create;
use laravel::testing::{TestResponse, prelude::*};

// A pre-demo guest already exists for this server-owned session key.
pub async fn legacy_page(app: &Application) -> TestResponse {
    let page = app.get("/").await;
    let key: laravel::str::Uuid = serde_json::from_value(page.session("new_player_key").unwrap().clone()).unwrap();
    create!(User {
        name: "Farmer",
        guest_key: key,
        ..
    })
    .await
    .unwrap();
    page
}

pub async fn legacy(app: &Application) -> TestResponse {
    let page = legacy_page(app).await;
    app.post("/game/session").with_cookies_from(&page).json(json!({})).await
}
