use laravel::hash::Password;
use laravel::prelude::*;
use laravel::str::Uuid;
use serde_json::{Value, json};

use super::{Confirm, FarmAxis, JsonInteger, home, visits};
use crate::actions::{
    living::{self, invitations as links, packing},
    plot::Tile,
    snapshot::Snapshot,
};
use crate::models::{Camp, User, UserPolicy};

#[laravel::input]
#[validate(authorize(UserPolicy::manage_islands))]
#[serde(deny_unknown_fields)]
pub struct Join {
    #[validate(required, max_length(43))]
    token: Password,
    #[validate(required, max_length(12))]
    site: String,
}

pub async fn store(
    Authenticated(player): Authenticated<User>,
    session: Session,
    Valid(input): Valid<Join>,
) -> laravel::Result<Json<Snapshot>> {
    Ok(Json(
        living::join(player, &session, &input.token, Camp::parse(input.site)?).await?,
    ))
}

pub mod invitations {
    use super::*;

    pub async fn index(
        Authenticated(player): Authenticated<User>,
        session: Session,
    ) -> laravel::Result<Json<links::Invitations>> {
        Ok(Json(links::list(&player, &session).await?))
    }

    #[laravel::input]
    #[validate(authorize(UserPolicy::manage_islands))]
    #[serde(deny_unknown_fields)]
    pub struct Issue {}

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        session: Session,
        Valid(_): Valid<Issue>,
    ) -> laravel::Result<Json<links::Issued>> {
        Ok(Json(links::issue(&player, &session).await?))
    }
}

pub mod revocations {
    use super::*;

    #[laravel::input]
    #[validate(authorize(UserPolicy::manage_islands))]
    #[serde(deny_unknown_fields)]
    pub struct Revoke {
        #[validate(required, JsonInteger, min_value(1), max_value(9007199254740991_u64))]
        id: u64,
    }

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        session: Session,
        Valid(input): Valid<Revoke>,
    ) -> laravel::Result<Json<Value>> {
        links::revoke(&player, &session, input.id).await?;
        Ok(Json(json!({"ok":true})))
    }
}

pub mod previews {
    use super::*;

    #[laravel::input]
    #[validate(authorize(UserPolicy::manage_islands))]
    #[serde(deny_unknown_fields)]
    pub struct Preview {
        #[validate(required, max_length(43))]
        token: Password,
    }

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        session: Session,
        Valid(input): Valid<Preview>,
    ) -> laravel::Result<Json<living::Preview>> {
        Ok(Json(living::preview(&player, &session, &input.token).await?))
    }
}

pub mod departures {
    use super::*;

    #[laravel::input]
    #[validate(authorize(UserPolicy::manage_islands))]
    #[serde(deny_unknown_fields)]
    pub struct Pack {
        #[validate(required)]
        room: Uuid,
        #[validate(required, JsonInteger, min_value(1), max_value(9007199254740991_u64))]
        player_id: u64,
        #[validate(required, Confirm("Confirm that this household should be packed."))]
        confirm: bool,
    }

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        session: Session,
        Valid(input): Valid<Pack>,
    ) -> laravel::Result<Json<Snapshot>> {
        Ok(Json(
            packing::pack(player, &session, input.room, input.player_id).await?,
        ))
    }
}

pub mod restorations {
    use super::*;

    #[laravel::input]
    #[validate(authorize(UserPolicy::manage_islands))]
    #[serde(deny_unknown_fields)]
    pub struct Restore {
        #[serde(rename = "type")]
        #[validate(required)]
        category: packing::Category,
        #[validate(required, JsonInteger, min_value(1), max_value(9007199254740991_u64))]
        id: u64,
        #[validate(required, JsonInteger, FarmAxis::X)]
        x: i16,
        #[validate(required, JsonInteger, FarmAxis::Z)]
        z: i16,
    }

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        session: Session,
        Valid(input): Valid<Restore>,
    ) -> laravel::Result<Json<Snapshot>> {
        let tile = Tile { x: input.x, z: input.z };
        home::at_home(&player, &session, |home| {
            packing::restore(home, input.category, input.id, tile)
        })
        .await
    }
}

pub mod watering {
    use super::*;

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        session: Session,
        Valid(input): Valid<visits::watering::Water>,
    ) -> laravel::Result<Json<Snapshot>> {
        let (room, action) = input.action();
        Ok(Json(action.help(player, &session, room).await?))
    }
}

pub mod pets {
    use super::*;

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        session: Session,
        Valid(input): Valid<visits::pets::Pet>,
    ) -> laravel::Result<Json<Snapshot>> {
        let (room, action) = input.action();
        Ok(Json(action.help(player, &session, room).await?))
    }
}
