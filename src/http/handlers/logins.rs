use laravel::auth::Auth;
use laravel::hash::Password;
use laravel::prelude::*;
use laravel::rate_limit::{self, Limit};
use laravel::validation::{Sometimes, ValidRequest, invalid};
use serde_json::json;
use sha2::{Digest, Sha256};

use super::home;
use crate::actions::{chat, security, starter};
use crate::models::{User, VisitGrant};

#[laravel::input]
#[validate(anyone)]
pub struct Login {
    #[transform(lowercase)]
    #[validate(required, email, max_length(254))]
    email: String,
    #[validate(required)]
    password: Password,
    code: Sometimes<Option<Password>>,
}

pub async fn store(auth: Auth<User>, session: Session, input: ValidRequest<Login>) -> laravel::Result<Response> {
    let login = Sha256::digest(input.email.ascii().to_lowercase().as_bytes());
    let key = format!(
        "login:{}|{}",
        data_encoding::HEXLOWER.encode(&login),
        input.request().ip()
    );
    if rate_limit::attempt(&key, Limit::per_minute(5)).await?.is_err() {
        invalid!(email => "Too many login attempts. Please try again in a minute.");
    }
    let code = input.code.present().and_then(Option::as_ref);
    let (player, protected) = match security::authenticate(&auth, &input.email, &input.password, code).await {
        Err(error) if error.is::<security::AuthenticatorRequired>() => {
            let challenge = input.request().headers().get_all("x-hearthstead-challenge");
            if input.code.is_missing() && challenge.iter().eq(["inline"]) {
                return Ok(Json(json!({"challenge": "authenticator"})).into_response());
            }
            invalid!(code => security::AuthenticatorRequired.to_string());
        }
        result => result?,
    };
    let previous = VisitGrant::fingerprint(&session);
    if protected {
        super::sessions::sign_in_without_remembering(&auth, &player).await?;
    } else {
        auth.login(&player).remember(true).await?;
    }
    rate_limit::clear(&key).await?;
    session.forget(super::sessions::GUEST_KEY);
    crate::actions::islands::reset(&session);
    chat::leave_session(&previous).await?;
    VisitGrant::query()
        .filter(VisitGrant::session_hash.eq(previous))
        .delete()
        .await?;
    starter::ensure_home(&player).await?;
    Ok(home::entry(player).await?.into_response())
}
