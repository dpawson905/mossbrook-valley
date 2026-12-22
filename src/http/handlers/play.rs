use laravel::db;
use laravel::model::update;
use laravel::prelude::*;
use laravel::str::{Uuid, uuid};
use laravel::validation::{ValidRequest, invalid};
use serde_json::{Value, json};

use super::{FarmAxis, JsonInteger};
use crate::actions::{chat, islands, live};
use crate::models::{PlaySession, SavedPosition, User, UserPolicy, VisitGrant};

#[laravel::input]
#[validate(authorize(UserPolicy::manage_islands))]
#[serde(deny_unknown_fields)]
pub struct Start {
    take_over: Option<Uuid>,
}

pub(crate) fn paused(play: &PlaySession) -> Response {
    Json(json!({
        "message": "This farmer is playing on another screen.",
        "revision": play.revision,
    }))
    .with_status(StatusCode::CONFLICT)
    .with_header("x-hearthstead-play", "paused")
}

pub async fn store(
    Authenticated(player): Authenticated<User>,
    session: Session,
    input: ValidRequest<Start>,
) -> laravel::Result<Response> {
    let current = VisitGrant::fingerprint(&session);
    db::transaction(async |_| {
        let mut play = PlaySession::lock(&player, &session).await?;
        let same = play.screen.is_none() || play.controls(&session, input.request().headers());
        // The confirmation applies only to the screen the player was asked about.
        match input.take_over {
            Some(rev) if rev != play.revision => return Ok(paused(&play)),
            None if !same && play.recent() => return Ok(Json(json!({"confirm": play.revision})).into_response()),
            _ => {}
        }
        if !same {
            VisitGrant::query()
                .filter(VisitGrant::visitor_id.eq(player.id) & VisitGrant::session_hash.ne(current.clone()))
                .delete()
                .await?;
        }
        let previous = play.revision;
        let notify = play.screen.is_some();
        let screen = uuid();
        let revision = uuid();
        let slot = islands::session_slot(&player, &session);
        let reload = same && input.take_over.is_none() && play.active_slot == Some(slot);
        let position = play.position.filter(|p| p.slot == slot);
        update!(play {
            session_hash: current,
            screen: Some(screen),
            active_slot: Some(slot),
            revision
        })
        .await?;
        if notify {
            if !reload || !chat::reload(&player, previous).await? {
                chat::leave(player.id).await?;
            }
            live::control_moved(player.id, previous, revision).await?;
        }
        Ok(Json(json!({"screen": screen, "revision": revision, "position": position})).into_response())
    })
    .await
}

pub mod pulse {
    use super::*;
    use laravel::validation::Sometimes;

    #[laravel::input]
    #[validate(authorize(UserPolicy::manage_islands))]
    #[serde(deny_unknown_fields)]
    pub struct Heartbeat {
        #[validate(FarmAxis::X)]
        x: Option<f64>,
        #[validate(FarmAxis::Z)]
        z: Option<f64>,
        yaw: Option<f64>,
        #[validate(required, JsonInteger, min_value(1), max_value(9007199254740991_u64))]
        resting_on: Sometimes<u64>,
        #[validate(required, JsonInteger, FarmAxis::X)]
        seat_x: Sometimes<i16>,
        #[validate(required, JsonInteger, FarmAxis::Z)]
        seat_z: Sometimes<i16>,
        #[validate(required, JsonInteger, between(0, 3))]
        seat_rotation: Sometimes<i16>,
    }

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        session: Session,
        input: ValidRequest<Heartbeat>,
    ) -> laravel::Result<Response> {
        let resting_on = input.resting_on.present().copied();
        let seat_x = input.seat_x.present().copied();
        let seat_z = input.seat_z.present().copied();
        let seat_rotation = input.seat_rotation.present().copied();
        if !matches!(
            (resting_on, seat_x, seat_z, seat_rotation),
            (None, None, None, None) | (Some(_), Some(_), Some(_), Some(_))
        ) {
            invalid!(resting_on => "Send the seat, its tile and rotation together.");
        }
        let position = match (input.x, input.z, input.yaw) {
            (Some(x), Some(z), Some(yaw)) if yaw.abs() <= std::f64::consts::TAU => Some(SavedPosition {
                slot: islands::session_slot(&player, &session),
                x,
                z,
                yaw,
                resting_on,
                seat_x,
                seat_z,
                seat_rotation,
            }),
            (None, None, None) if resting_on.is_none() => None,
            _ => invalid!(yaw => "Send the complete outdoor position and heading."),
        };
        db::transaction(async |_| {
            let play = PlaySession::query()
                .filter(PlaySession::user_id.eq(player.id))
                .lock_for_update()
                .first_or_fail()
                .await?;
            if play.screen.is_none() || !play.controls(&session, input.request().headers()) {
                return Ok(paused(&play));
            }
            // An idle farmer can be watching the scenery. Refresh even an unchanged position.
            let position = position.or(play.position);
            update!(PlaySession::query().filter(PlaySession::id.eq(play.id)) { position }).await?;
            Ok(Json(Value::Bool(true)).into_response())
        })
        .await
    }
}
