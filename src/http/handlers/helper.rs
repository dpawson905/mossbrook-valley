use laravel::prelude::*;

use super::home;
use crate::actions::{helper, snapshot::Snapshot};
use crate::models::User;

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct Hire {}

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct Settings {
    #[validate(required)]
    collect: bool,
    #[validate(required)]
    water: bool,
}

pub async fn store(
    Authenticated(player): Authenticated<User>,
    Valid(_): Valid<Hire>,
) -> laravel::Result<Json<Snapshot>> {
    home::play(player, helper::hire).await
}

pub async fn update(
    Authenticated(player): Authenticated<User>,
    Valid(input): Valid<Settings>,
) -> laravel::Result<Json<Snapshot>> {
    home::play(player, |home| helper::settings(home, input.collect, input.water)).await
}
