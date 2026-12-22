use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::validation::{Field, RuleError, Sometimes, ValidationRule, invalid};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::{FarmAxis, JsonInteger};
use crate::actions::live::{self, Signal};
use crate::models::User;

struct JsonNumber;

impl ValidationRule for JsonNumber {
    async fn validate(&self, field: &Field<'_>) -> Result<(), RuleError> {
        if field
            .value
            .and_then(|value| value.as_number())
            .and_then(|n| n.as_f64())
            .is_some_and(f64::is_finite)
        {
            Ok(())
        } else {
            Err(field.reject("Send :attribute as a finite number."))
        }
    }
}

struct JsonBoolean;

impl ValidationRule for JsonBoolean {
    async fn validate(&self, field: &Field<'_>) -> Result<(), RuleError> {
        if field.value.is_some_and(|value| value.is_bool()) {
            Ok(())
        } else {
            Err(field.reject("Send true or false for :attribute."))
        }
    }
}

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct Pose {
    #[validate(required)]
    room: Uuid,
    #[validate(required, FarmAxis::X)]
    x: f64,
    #[validate(required, FarmAxis::Z)]
    z: f64,
    #[validate(required, JsonNumber)]
    yaw: f64,
    #[validate(required)]
    moving: bool,
    #[validate(required, JsonInteger, min_value(1), max_value(9007199254740991_u64))]
    resting_on: Sometimes<u64>,
    #[validate(required, JsonBoolean)]
    holding_line: Sometimes<bool>,
}

pub async fn update(
    Authenticated(player): Authenticated<User>,
    session: Session,
    Valid(input): Valid<Pose>,
) -> laravel::Result<Json<Value>> {
    if input.yaw.abs() > std::f64::consts::TAU {
        invalid!(yaw => "Send a heading within one turn in radians.");
    }
    let holding_line = matches!(input.holding_line, Sometimes::Present(true));
    if holding_line && (input.moving || !input.resting_on.is_missing()) {
        invalid!(holding_line => "Stand still to hold your fishing line.");
    }
    let mut data = json!({"x":input.x,"z":input.z,"yaw":input.yaw,"moving":input.moving});
    if let Sometimes::Present(id) = input.resting_on {
        if input.moving {
            invalid!(resting_on => "Stop moving before you sit or lie down.");
        }
        data["resting_on"] = json!(id);
    }
    let sent = live::signal(&player, &session, input.room, Signal::Pose { holding_line }, data).await?;
    Ok(Json(json!({"sent": sent})))
}

#[derive(Deserialize, Serialize, Enum)]
#[serde(rename_all = "snake_case")]
enum Gesture {
    Wave,
    Heart,
    Clap,
}

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct Emote {
    #[validate(required)]
    room: Uuid,
    #[validate(required)]
    emote: Gesture,
}

pub async fn store(
    Authenticated(player): Authenticated<User>,
    session: Session,
    Valid(input): Valid<Emote>,
) -> laravel::Result<Json<Value>> {
    let sent = live::signal(
        &player,
        &session,
        input.room,
        Signal::Emote,
        json!({"emote":input.emote}),
    )
    .await?;
    Ok(Json(json!({"sent": sent})))
}
