use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::validation::{Sometimes, invalid};

use super::{FarmAxis, JsonInteger, home};
use crate::actions::{fishing, plot::Tile, snapshot::Snapshot};
use crate::models::{Approach, Shore, User};

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct Cast {
    #[validate(required, FarmAxis::X)]
    x: i16,
    #[validate(required, FarmAxis::Z)]
    z: i16,
    #[validate(required, JsonInteger)]
    aim_x: Sometimes<i16>,
    #[validate(required, JsonInteger)]
    aim_z: Sometimes<i16>,
    #[validate(required)]
    shore: Sometimes<Shore>,
    #[validate(required)]
    approach: Sometimes<Approach>,
    #[validate(required, JsonInteger)]
    swimmer_id: Sometimes<u32>,
}

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct Line {
    #[validate(required)]
    id: Uuid,
}

pub async fn store(
    Authenticated(player): Authenticated<User>,
    session: Session,
    Valid(input): Valid<Cast>,
) -> laravel::Result<Json<Snapshot>> {
    let tile = Tile { x: input.x, z: input.z };
    let aim = match (input.aim_x, input.aim_z) {
        (Sometimes::Missing, Sometimes::Missing) => None,
        (Sometimes::Present(x), Sometimes::Present(z)) => Some(fishing::Aim { x, z }),
        (Sometimes::Missing, _) => invalid!(aim_x => "Send both aim coordinates together."),
        (_, Sometimes::Missing) => invalid!(aim_z => "Send both aim coordinates together."),
    };
    let approach = input.approach.present().copied().unwrap_or_default();
    Ok(Json(
        fishing::cast(
            player,
            &session,
            tile,
            input.shore.present().copied(),
            approach,
            input.swimmer_id.present().copied(),
            aim,
        )
        .await?,
    ))
}

pub async fn destroy(
    Authenticated(player): Authenticated<User>,
    session: Session,
    Valid(input): Valid<Line>,
) -> laravel::Result<Json<Snapshot>> {
    home::play(player.clone(), |home| {
        fishing::cancel(&player, &session, home, input.id)
    })
    .await
}

pub mod catches {
    use super::*;

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        session: Session,
        Valid(input): Valid<Line>,
    ) -> laravel::Result<Json<Snapshot>> {
        Ok(Json(fishing::reel(player, &session, input.id).await?))
    }
}
