use laravel::prelude::*;

use super::{FarmAxis, JsonInteger};
use crate::actions::{plot::Tile, snapshot::Snapshot, treasure};
use crate::models::User;

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct Dig {
    #[validate(required, JsonInteger, min_value(0))]
    day: i64,
    #[validate(required, JsonInteger, FarmAxis::X)]
    x: i16,
    #[validate(required, JsonInteger, FarmAxis::Z)]
    z: i16,
}

pub async fn store(
    Authenticated(player): Authenticated<User>,
    Valid(input): Valid<Dig>,
) -> laravel::Result<Json<Snapshot>> {
    let tile = Tile { x: input.x, z: input.z };
    Ok(Json(treasure::collect(player, input.day, tile).await?))
}
