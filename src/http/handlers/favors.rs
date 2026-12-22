use laravel::prelude::*;
use laravel::str::Uuid;

use super::home;
use crate::actions::{favors, snapshot::Snapshot};
use crate::models::User;

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct RequestId {
    #[validate(required)]
    id: Uuid,
}

pub async fn store(
    Authenticated(player): Authenticated<User>,
    Valid(input): Valid<RequestId>,
) -> laravel::Result<Json<Snapshot>> {
    home::play(player, |home| favors::respond(home, input.id, true)).await
}

pub async fn destroy(
    Authenticated(player): Authenticated<User>,
    Valid(input): Valid<RequestId>,
) -> laravel::Result<Json<Snapshot>> {
    home::play(player, |home| favors::respond(home, input.id, false)).await
}

pub mod introductions {
    use super::*;
    use crate::models::NeighborId;
    use serde_json::{Value, json};

    #[laravel::input]
    #[validate(authenticated)]
    #[serde(deny_unknown_fields)]
    pub struct Introduction {
        #[validate(required)]
        neighbor: NeighborId,
    }

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        session: Session,
        Valid(input): Valid<Introduction>,
    ) -> laravel::Result<Json<Value>> {
        favors::meet(&player, &session, input.neighbor).await?;
        Ok(Json(json!({"met": true})))
    }
}
