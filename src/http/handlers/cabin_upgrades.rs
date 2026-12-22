use laravel::prelude::*;

use super::home;
use crate::actions::{building, snapshot::Snapshot};
use crate::models::User;

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct Upgrade {
    #[validate(required, between(2, 3))]
    level: i16,
}

pub async fn store(
    Authenticated(player): Authenticated<User>,
    Valid(input): Valid<Upgrade>,
) -> laravel::Result<Json<Snapshot>> {
    building::upgrade_cabin(&player, input.level).await?;
    home::snapshot(player).await
}
