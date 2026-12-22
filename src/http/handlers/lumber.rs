use laravel::prelude::*;

use super::{JsonInteger, home};
use crate::actions::{production, snapshot::Snapshot};
use crate::models::User;

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct Order {
    #[validate(required, JsonInteger, min_value(1), max_value(9007199254740991_u64))]
    id: u64,
    #[validate(required, JsonInteger, min_value(0), max_value(9007199254740991_i64))]
    revision: i64,
    #[validate(required, JsonInteger, min_value(1))]
    quantity: i16,
}

pub async fn store(
    Authenticated(player): Authenticated<User>,
    session: Session,
    Valid(input): Valid<Order>,
) -> laravel::Result<Json<Snapshot>> {
    home::at_home(&player, &session, |home| {
        production::start(home, input.id, input.revision, input.quantity)
    })
    .await
}

pub mod collections {
    use super::*;

    #[laravel::input]
    #[validate(authenticated)]
    #[serde(deny_unknown_fields)]
    pub struct Collect {
        #[validate(required, JsonInteger, min_value(1), max_value(9007199254740991_u64))]
        id: u64,
        #[validate(required, JsonInteger, min_value(0), max_value(9007199254740991_i64))]
        revision: i64,
    }

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        session: Session,
        Valid(input): Valid<Collect>,
    ) -> laravel::Result<Json<Snapshot>> {
        home::at_home(&player, &session, |home| {
            production::collect(home, input.id, input.revision)
        })
        .await
    }
}
