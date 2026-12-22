use laravel::prelude::*;

use super::{JsonInteger, home};
use crate::actions::{
    inventory::{self, Direction},
    snapshot::Snapshot,
};
use crate::models::User;

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct Transfer {
    #[validate(required, max_length(40))]
    kind: String,
    #[validate(required)]
    direction: Direction,
    #[validate(required, JsonInteger, min_value(1), max_value(9007199254740991_i64))]
    quantity: i64,
    #[validate(required, JsonInteger, min_value(1), max_value(9007199254740991_i64))]
    expected: i64,
}

pub async fn store(
    Authenticated(player): Authenticated<User>,
    session: Session,
    Valid(input): Valid<Transfer>,
) -> laravel::Result<Json<Snapshot>> {
    home::at_home(&player, &session, |home| {
        inventory::transfer(home, &input.kind, input.direction, input.quantity, input.expected)
    })
    .await
}
