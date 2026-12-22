use laravel::prelude::*;
use serde_json::{Value, json};

use super::{JsonInteger, visits::PageNumber};
use crate::actions::invitations::{self, Invitations, Issued};
use crate::models::{User, UserPolicy};

pub async fn index(
    Authenticated(player): Authenticated<User>,
    Query(page): Query<PageNumber>,
) -> laravel::Result<Json<Invitations>> {
    Ok(Json(invitations::list(&player, page.page).await?))
}

#[laravel::input]
#[validate(authorize(UserPolicy::invite))]
#[serde(deny_unknown_fields)]
pub struct Issue {}

pub async fn store(
    Authenticated(player): Authenticated<User>,
    Valid(_): Valid<Issue>,
) -> laravel::Result<Json<Issued>> {
    Ok(Json(invitations::issue(&player).await?))
}

pub mod revocations {
    use super::*;

    #[laravel::input]
    #[validate(authorize(UserPolicy::invite))]
    #[serde(deny_unknown_fields)]
    pub struct Revoke {
        #[validate(required, JsonInteger, min_value(1), max_value(9007199254740991_u64))]
        id: u64,
    }

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        Valid(input): Valid<Revoke>,
    ) -> laravel::Result<Json<Value>> {
        invitations::revoke(&player, input.id).await?;
        Ok(Json(json!({"ok": true})))
    }
}
