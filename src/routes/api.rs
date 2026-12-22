use laravel::container::Inject;
use laravel::http::Method;
use laravel::prelude::*;
use serde_json::json;

use crate::game_release::GameRelease;

pub fn routes(route: &mut Router) {
    route.get("/version", async || Json(json!({ "laravel": laravel::VERSION })));
    route.get("/game-release", game_release);
}

async fn game_release(release: Inject<GameRelease>, request: Request) -> laravel::Result<Response> {
    if request.method() != Method::GET {
        return Err(laravel::abort(405).with_header("allow", "GET"));
    }
    Ok(Json(&*release).with_header("cache-control", "no-store"))
}
