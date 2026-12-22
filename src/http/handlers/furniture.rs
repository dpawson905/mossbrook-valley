use laravel::prelude::*;

use super::{JsonInteger, home, placements::Place};
use crate::actions::{building, plot::Tile, snapshot::Snapshot};
use crate::models::{ObjectKind, User};

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct Make {
    #[validate(required)]
    kind: ObjectKind,
}

pub async fn store(
    Authenticated(player): Authenticated<User>,
    session: Session,
    Valid(input): Valid<Make>,
) -> laravel::Result<Json<Snapshot>> {
    home::at_home(&player, &session, |home| building::make_furniture(home, input.kind)).await
}

pub mod placements {
    use super::*;

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        session: Session,
        Valid(input): Valid<Place>,
    ) -> laravel::Result<Json<Snapshot>> {
        let tile = Tile { x: input.x, z: input.z };
        home::at_home(&player, &session, |home| {
            building::place_furniture(&player, home, input.kind, tile, input.rotation)
        })
        .await
    }
}

pub mod packing {
    use super::*;

    #[laravel::input]
    #[validate(authenticated)]
    #[serde(deny_unknown_fields)]
    pub struct Pack {
        #[validate(required, JsonInteger, min_value(1), max_value(9007199254740991_u64))]
        id: u64,
    }

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        session: Session,
        Valid(input): Valid<Pack>,
    ) -> laravel::Result<Json<Snapshot>> {
        home::at_home(&player, &session, |home| {
            building::pack_furniture(&player, home, input.id)
        })
        .await
    }
}
