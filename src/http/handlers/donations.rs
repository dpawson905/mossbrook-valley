use laravel::prelude::*;
use laravel::str::Uuid;

use super::JsonInteger;
use crate::actions::donations::{Direction, Receipt, Transfer};
use crate::models::{User, UserPolicy};

#[laravel::input]
#[validate(authorize(UserPolicy::socialize))]
#[serde(deny_unknown_fields)]
pub struct Donation {
    #[validate(required)]
    room: Uuid,
    #[validate(required, JsonInteger, min_value(0), max_value(9007199254740991_i64))]
    revision: i64,
    #[validate(required)]
    direction: Direction,
    #[validate(required, max_length(40))]
    kind: String,
    #[validate(required, JsonInteger, between(1, 9999))]
    quantity: i32,
    #[validate(required, JsonInteger, min_value(0), max_value(2147483647))]
    expected: i32,
}

pub async fn store(
    Authenticated(player): Authenticated<User>,
    session: Session,
    Valid(input): Valid<Donation>,
) -> laravel::Result<Json<Receipt>> {
    let transfer = Transfer {
        room: input.room,
        revision: input.revision,
        direction: input.direction,
        kind: input.kind,
        quantity: input.quantity,
        expected: input.expected,
    };
    Ok(Json(transfer.apply(&player, &session).await?))
}
