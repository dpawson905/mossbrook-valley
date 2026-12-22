use laravel::prelude::*;

use super::{JsonInteger, home};
use crate::actions::{crafting, merchant, snapshot::Snapshot};
use crate::models::User;

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct Purchase {
    #[validate(required, min_value(1))]
    rotation_id: u64,
    #[validate(required, max_length(40))]
    kind: String,
    #[validate(required, between(1, 99))]
    quantity: i32,
}

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct Sale {
    #[validate(required, min_value(1))]
    rotation_id: u64,
    #[validate(required, max_length(40))]
    kind: String,
    #[validate(required, JsonInteger, min_value(1))]
    quantity: i32,
}

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct Craft {
    #[validate(required, max_length(40))]
    kind: String,
    #[validate(required, between(1, 99))]
    quantity: i32,
}

pub mod purchases {
    use super::*;

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        Valid(input): Valid<Purchase>,
    ) -> laravel::Result<Json<Snapshot>> {
        home::play(player, |home| {
            merchant::buy(home, input.rotation_id, &input.kind, input.quantity)
        })
        .await
    }
}

pub mod sales {
    use super::*;

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        Valid(input): Valid<Sale>,
    ) -> laravel::Result<Json<Snapshot>> {
        home::play(player, |home| {
            merchant::sell(home, input.rotation_id, &input.kind, input.quantity)
        })
        .await
    }

    pub mod after_hours {
        use super::*;

        pub async fn store(
            Authenticated(player): Authenticated<User>,
            Valid(input): Valid<Sale>,
        ) -> laravel::Result<Json<Snapshot>> {
            home::play(player, |home| {
                merchant::sell_after_hours(home, input.rotation_id, &input.kind, input.quantity)
            })
            .await
        }
    }
}

pub mod crafts {
    use super::*;

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        Valid(input): Valid<Craft>,
    ) -> laravel::Result<Json<Snapshot>> {
        home::play(player, |home| crafting::make(home, &input.kind, input.quantity)).await
    }
}
