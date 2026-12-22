use laravel::prelude::*;

use super::{JsonInteger, home};
use crate::actions::{live, snapshot::Snapshot, workshop};
use crate::models::{Gear, User};

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct Craft {
    #[validate(required)]
    kind: Gear,
    #[validate(required, JsonInteger, min_value(1), max_value(9007199254740991_u64))]
    workbench_id: u64,
}

pub async fn store(
    Authenticated(player): Authenticated<User>,
    session: Session,
    Valid(input): Valid<Craft>,
) -> laravel::Result<Json<Snapshot>> {
    home::at_home(&player, &session, |home| {
        workshop::make(home, input.kind, input.workbench_id)
    })
    .await
}

pub mod tools {
    use super::*;

    #[laravel::input]
    #[validate(authenticated)]
    #[serde(deny_unknown_fields)]
    pub struct UseTool {
        #[validate(required, one_of([Gear::WideCan, Gear::Sickle]))]
        kind: Gear,
        #[validate(required, JsonInteger, min_value(1), max_value(9007199254740991_u64))]
        id: u64,
    }

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        session: Session,
        Valid(input): Valid<UseTool>,
    ) -> laravel::Result<Json<Snapshot>> {
        home::at_home(&player, &session, |home| async {
            let room = home.room;
            let message = workshop::use_tool(home, input.kind, input.id).await?;
            live::owner_changed(&player, room).await?;
            Ok(message)
        })
        .await
    }
}
