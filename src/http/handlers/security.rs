use laravel::auth::Auth;
use laravel::hash::Password;
use laravel::prelude::*;
use serde_json::{Value, json};

use super::sessions;
use crate::actions::islands;
use crate::actions::security::{self, Pairing, RecoveryCodes};
use crate::models::{User, UserPolicy};

#[laravel::input]
#[validate(authorize(UserPolicy::manage_security))]
#[serde(deny_unknown_fields)]
pub struct Setup {
    #[validate(required, current_password)]
    password: Password,
}

#[laravel::input]
#[validate(authorize(UserPolicy::manage_security))]
#[serde(deny_unknown_fields)]
pub struct Confirmation {
    #[validate(required)]
    code: Password,
}

#[laravel::input]
#[validate(authorize(UserPolicy::manage_security))]
#[serde(deny_unknown_fields)]
pub struct Change {
    #[validate(required, current_password)]
    password: Password,
    #[validate(required)]
    code: Password,
}

pub async fn store(
    Authenticated(player): Authenticated<User>,
    session: Session,
    Valid(input): Valid<Setup>,
) -> laravel::Result<Json<Pairing>> {
    Ok(Json(security::setup(&player, &session, &input.password).await?))
}

async fn refresh_login(auth: &Auth<User>, session: &Session, player: &User) -> laravel::Result<()> {
    // Security changes rotate the entire session. Restore only this request's verified island.
    let slot = islands::current_slot(player);
    sessions::sign_in_without_remembering(auth, player).await?;
    islands::remember(session, player.id, slot);
    Ok(())
}

pub mod confirmations {
    use super::*;

    pub async fn store(
        auth: Auth<User>,
        Authenticated(player): Authenticated<User>,
        session: Session,
        Valid(input): Valid<Confirmation>,
    ) -> laravel::Result<Json<RecoveryCodes>> {
        let (updated, codes) = security::confirm(&player, &session, &input.code).await?;
        refresh_login(&auth, &session, &updated).await?;
        Ok(Json(codes))
    }
}

pub mod recovery {
    use super::*;

    pub async fn store(
        auth: Auth<User>,
        Authenticated(player): Authenticated<User>,
        session: Session,
        Valid(input): Valid<Change>,
    ) -> laravel::Result<Json<RecoveryCodes>> {
        let (updated, codes) = security::replace_recovery(&player, &session, &input.password, &input.code).await?;
        refresh_login(&auth, &session, &updated).await?;
        Ok(Json(codes))
    }
}

pub async fn destroy(
    auth: Auth<User>,
    Authenticated(player): Authenticated<User>,
    session: Session,
    Valid(input): Valid<Change>,
) -> laravel::Result<Json<Value>> {
    let updated = security::disable(&player, &session, &input.password, &input.code).await?;
    refresh_login(&auth, &session, &updated).await?;
    Ok(Json(json!({"ok":true})))
}
