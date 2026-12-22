mod handle_inertia_requests;

use laravel::auth::Auth;
use laravel::container::Inject;
use laravel::db;
use laravel::http::{HeaderMap, Method, Next, middleware};
use laravel::model::update;
use laravel::prelude::*;
use laravel::validation::InvalidInput;
use serde_json::json;

use crate::game_release::GameRelease;
use crate::models::{PlaySession, User, UserPolicy, VisitGrant};

pub use handle_inertia_requests::HandleInertiaRequests;

#[middleware]
pub async fn cache_game_assets(release: Inject<GameRelease>, request: Request, next: Next) -> Response {
    let asset = matches!(*request.method(), Method::GET | Method::HEAD) && release.immutable.contains(request.path());
    let worker = request.path() == "/valley-worker.js";
    let response = next.run(request).await;
    if worker {
        response.with_header("cache-control", "no-store")
    } else if asset && response.status().is_success() {
        response.with_header("cache-control", "public, max-age=31536000, immutable")
    } else {
        response
    }
}

#[middleware]
pub async fn game_json(session: Session, mut request: Request, next: Next) -> laravel::Result<Response> {
    if request.method() == Method::POST {
        require_json_body(&mut request).await?;
    }

    Ok(next
        .run(request)
        .await
        .with_header("cache-control", "private, no-store")
        .with_header("x-csrf-token", session.token()))
}

#[middleware]
pub async fn ensure_game_player(
    player: Authenticated<User>,
    session: Session,
    request: Request,
    next: Next,
) -> laravel::Result<Response> {
    if !request.resembles("game/logout") {
        player.ensure_active()?;
    }
    if !request.method().is_safe() && !player_header_matches(request.headers(), player.id) {
        return Ok(changed_player());
    }
    let guarded = !request.method().is_safe()
        || request.resembles("game/guestbook")
        || request.resembles("game/residents/invitations");
    crate::actions::islands::bind(&player, &session, request.headers(), guarded).await?;
    if player.waiting_for_island
        && ![
            "game/home",
            "game/islands",
            "game/play",
            "game/logout",
            "game/security/*",
            "game/invitations",
            "game/invitations/*",
        ]
        .iter()
        .any(|path| request.resembles(path))
    {
        laravel::abort!(409, "Create your first island before playing.");
    }

    if !player.is_registered()
        || request.method().is_safe()
        || request.resembles("game/play")
        || request.resembles("game/play/pulse")
        || request.resembles("game/logout")
    {
        return Ok(next.run(request).await);
    }

    // Keep the play lock until the nested game action commits. Switching devices waits for
    // a purchase or harvest in progress and prevents a delayed request from spending twice.
    Box::pin(db::transaction(async |_| {
        let mut play = PlaySession::lock(&player, &session).await?;
        if !play.controls(&session, request.headers()) {
            return Ok(crate::http::handlers::play::paused(&play));
        }
        let response = next.run(request).await;
        let now = VisitGrant::fingerprint(&session);
        if play.screen.is_some() && play.session_hash != now {
            // Changing authenticator settings rotates the current login.
            update!(play { session_hash: now }).await?;
        }
        Ok(response)
    }))
    .await
}

#[middleware]
pub async fn allow_registration(auth: Auth<User>, request: Request, next: Next) -> laravel::Result<Response> {
    let player = auth.user().await?;
    if !player_header_matches(request.headers(), player.as_ref().map_or(0, |user| user.id)) {
        return Ok(changed_player());
    }
    if player.is_some_and(|user| !user.is_demo()) {
        laravel::abort!(
            409,
            "You already have a homestead. Sign out before creating a different one."
        );
    }
    Ok(next.run(request).await)
}

#[middleware]
pub async fn require_social(player: Authenticated<User>, request: Request, next: Next) -> laravel::Result<Response> {
    player.authorize(UserPolicy::socialize, ()).await?;
    Ok(next.run(request).await)
}

fn changed_player() -> Response {
    Json(json!({
        "message": "Your signed-in player changed in another tab. We’ll reopen the right homestead."
    }))
    .with_status(StatusCode::CONFLICT)
    .with_header("x-hearthstead-session", "changed")
}

fn player_header_matches(headers: &HeaderMap, player_id: u64) -> bool {
    let mut values = headers.get_all("x-hearthstead-player").iter();
    let Some(expected) = values.next() else {
        return true;
    };
    // Exact bytes also reject signs, non-text values and comma-joined duplicates.
    values.next().is_none() && player_id > 0 && expected.as_bytes() == player_id.to_string().as_bytes()
}

async fn require_json_body(request: &mut Request) -> laravel::Result<()> {
    let media_type = request.header("content-type").and_then(|value| value.split(';').next());
    if media_type.is_some_and(|value| !value.trim().eq_ignore_ascii_case("application/json")) {
        laravel::abort!(415, "Send a JSON request.");
    }
    request.load_input().await?;
    if request.content().is_some_and(|body| body.is_empty()) {
        return Ok(());
    }
    laravel::abort_if(request.header("content-type").is_none(), 415)?;
    if !request.json::<serde_json::Value>()?.is_object() {
        laravel::abort!(400, "Send a JSON object.");
    }
    Ok(())
}

pub fn game_error(mut response: Response, error: &laravel::Error, request: &Request) -> Response {
    if !request.resembles("game/*") {
        return response;
    }

    let status = error.status();
    let mut body = if status.is_server_error() {
        json!({ "message": "Server error." })
    } else {
        json!({ "message": laravel::errors::public_message(error) })
    };
    if let Some(invalid) = error.downcast_ref::<InvalidInput>() {
        body["errors"] = json!(invalid);
    }
    response.headers_mut().remove("location");
    response
        .with_status(status)
        .with_body(Json(body))
        .with_header("cache-control", "private, no-store")
}

#[test]
fn a_repeated_or_non_text_player_header_is_never_treated_as_absent() {
    use laravel::http::HeaderValue;

    let mut headers = HeaderMap::new();
    headers.append("x-hearthstead-player", HeaderValue::from_static("42"));
    headers.append("x-hearthstead-player", HeaderValue::from_static("42"));
    assert!(!player_header_matches(&headers, 42));
    headers.insert("x-hearthstead-player", HeaderValue::from_bytes(&[0xff]).unwrap());
    assert!(!player_header_matches(&headers, 42));
}
