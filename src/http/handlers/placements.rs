use laravel::prelude::*;

use super::{FarmAxis, home};
use crate::actions::{building, snapshot::Snapshot};
use crate::models::{ObjectKind, User};

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct Place {
    #[validate(required)]
    pub(super) kind: ObjectKind,
    #[validate(required, FarmAxis::X)]
    pub(super) x: i16,
    #[validate(required, FarmAxis::Z)]
    pub(super) z: i16,
    #[validate(required, between(0, 3))]
    pub(super) rotation: i16,
}

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct Relocate {
    #[validate(required, min_value(1))]
    id: u64,
    #[validate(required, FarmAxis::X)]
    x: i16,
    #[validate(required, FarmAxis::Z)]
    z: i16,
    #[validate(required, between(0, 3))]
    rotation: i16,
}

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct Remove {
    #[validate(required, min_value(1))]
    id: u64,
}

pub async fn store(
    Authenticated(player): Authenticated<User>,
    Valid(input): Valid<Place>,
) -> laravel::Result<Json<Snapshot>> {
    building::place(&player, input.kind, input.x, input.z, input.rotation).await?;
    home::snapshot(player).await
}

pub async fn update(
    Authenticated(player): Authenticated<User>,
    Valid(input): Valid<Relocate>,
) -> laravel::Result<Json<Snapshot>> {
    building::relocate(&player, input.id, input.x, input.z, input.rotation).await?;
    home::snapshot(player).await
}

pub async fn destroy(
    Authenticated(player): Authenticated<User>,
    Valid(input): Valid<Remove>,
) -> laravel::Result<Json<Snapshot>> {
    building::remove(&player, input.id).await?;
    home::snapshot(player).await
}

pub mod edits {
    use super::*;
    use crate::actions::{live, undo};
    use crate::http::handlers::ById;

    pub async fn destroy(
        Authenticated(player): Authenticated<User>,
        session: Session,
        Valid(input): Valid<ById>,
    ) -> laravel::Result<Json<Snapshot>> {
        home::at_home(&player, &session, |home| async {
            let room = home.room;
            let message = undo::apply(home, input.id).await?;
            live::owner_changed(&player, room).await?;
            Ok(message)
        })
        .await
    }
}
