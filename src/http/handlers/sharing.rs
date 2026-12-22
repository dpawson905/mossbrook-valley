use laravel::prelude::*;
use serde::{Deserialize, Serialize};

use super::home;
use crate::actions::{snapshot::Snapshot, visits};
use crate::models::User;

#[derive(Deserialize, Serialize, Enum)]
#[serde(rename_all = "snake_case")]
enum Privacy {
    Private,
    Code,
    Public,
}

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct Sharing {
    #[validate(required)]
    privacy: Privacy,
}

pub async fn update(
    Authenticated(player): Authenticated<User>,
    Valid(input): Valid<Sharing>,
) -> laravel::Result<Json<Snapshot>> {
    let privacy = match input.privacy {
        Privacy::Private => "private",
        Privacy::Code => "code",
        Privacy::Public => "public",
    };
    visits::sharing(&player, Some(privacy)).await?;
    home::snapshot(player).await
}

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct Rotate {}

pub async fn store(
    Authenticated(player): Authenticated<User>,
    Valid(_): Valid<Rotate>,
) -> laravel::Result<Json<Snapshot>> {
    visits::sharing(&player, None).await?;
    home::snapshot(player).await
}
