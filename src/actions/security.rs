mod codes;

use data_encoding::BASE32_NOPAD;
use laravel::auth::{Auth, RememberToken};
use laravel::crypt::Encrypted;
use laravel::db;
use laravel::hash::{self, Password, PasswordHash};
use laravel::model::{create, update};
use laravel::prelude::Session;
use laravel::time::{Dates, ToSpan};
use laravel::validation::invalid;
use serde::Serialize;

use crate::models::two_factor::{Authenticator, Enrollment};
use crate::models::{TwoFactor, User, VisitGrant};
use codes::Proof;

const ENCODED_ISSUER: &str = "Mossbrook%20Valley";

#[derive(Serialize)]
pub struct Pairing {
    secret: String,
    uri: String,
}

#[derive(Serialize)]
pub struct RecoveryCodes {
    recovery_codes: Vec<String>,
}

pub async fn setup(actor: &User, session: &Session, password: &Password) -> laravel::Result<Pairing> {
    db::transaction(async |_| {
        let user = locked_owner(actor, session).await?;
        if TwoFactor::enabled(&user).await? {
            invalid!(code => "Your authenticator is already set up.");
        }
        let password_rehash = hash::make(password).await?.into_string();
        let pending = Enrollment {
            key: rand::random(),
            session_hash: VisitGrant::fingerprint(session),
            expires_at: laravel::now().timestamp().plus(10.minutes()).as_second(),
            password_rehash,
        };
        let secret = BASE32_NOPAD.encode(&pending.key);
        TwoFactor::query().filter(TwoFactor::user_id.eq(user.id)).delete().await?;
        create!(TwoFactor { user_id: user.id, pending }).await?;
        let uri = format!(
            "otpauth://totp/{ENCODED_ISSUER}:Player%20{}?secret={secret}&issuer={ENCODED_ISSUER}&algorithm=SHA1&digits=6&period=30",
            user.id
        );
        Ok(Pairing { secret, uri })
    })
    .await
}

pub async fn confirm(actor: &User, session: &Session, code: &Password) -> laravel::Result<(User, RecoveryCodes)> {
    let result = db::transaction(async |_| {
        let mut user = locked_owner(actor, session).await?;
        let Some(mut factor) = TwoFactor::query()
            .filter(TwoFactor::user_id.eq(user.id) & TwoFactor::pending.is_not_null())
            .first()
            .await?
        else {
            return Ok(None);
        };
        let pending = factor.pending.as_deref().expect("filtered to pending setup");
        if pending.expires_at <= laravel::now().timestamp().as_second() {
            factor.delete().await?;
            return Ok(None);
        }
        if pending.session_hash != VisitGrant::fingerprint(session) {
            return Ok(None);
        }
        let Some(last_step) = codes::matching_step(&pending.key, code.as_str()) else {
            invalid!(code => "Enter the six-digit code for this setup from your authenticator app.");
        };
        let mut active = Authenticator {
            key: pending.key,
            last_step,
            recovery_hashes: Vec::new(),
        };
        let password = PasswordHash::from(pending.password_rehash.as_str());
        let recovery_codes = active.replace_recovery_codes();
        update!(factor {
            pending: None::<Encrypted<Enrollment>>,
            active
        })
        .await?;
        revoke_sessions(&mut user, password).await?;
        Ok(Some((user, RecoveryCodes { recovery_codes })))
    })
    .await?;
    let Some(confirmed) = result else {
        invalid!(code => "Start authenticator setup again in this browser.");
    };
    Ok(confirmed)
}

pub async fn replace_recovery(
    actor: &User,
    session: &Session,
    password: &Password,
    code: &Password,
) -> laravel::Result<(User, RecoveryCodes)> {
    db::transaction(async |_| {
        let (user, mut factor, mut active) = authorize_change(actor, session, password, code).await?;
        let recovery_codes = active.replace_recovery_codes();
        update!(factor { active }).await?;
        Ok((user, RecoveryCodes { recovery_codes }))
    })
    .await
}

pub async fn disable(actor: &User, session: &Session, password: &Password, code: &Password) -> laravel::Result<User> {
    db::transaction(async |_| {
        let (user, factor, _) = authorize_change(actor, session, password, code).await?;
        factor.delete().await?;
        Ok(user)
    })
    .await
}

async fn authorize_change(
    actor: &User,
    session: &Session,
    password: &Password,
    code: &Password,
) -> laravel::Result<(User, TwoFactor, Authenticator)> {
    let mut user = locked_owner(actor, session).await?;
    let Some((factor, mut active)) = active_factor(user.id).await? else {
        invalid!(code => "Set up an authenticator first.");
    };
    active.verify(code.as_str())?;
    revoke_sessions(&mut user, hash::make(password).await?).await?;
    Ok((user, factor, active))
}

// Lock the account even if it has no factor yet. Logins and every security change
// take this same lock before looking at the enrollment or spending a code.
async fn locked_owner(actor: &User, session: &Session) -> laravel::Result<User> {
    let user = User::query()
        .filter(User::id.eq(actor.id))
        .lock_for_update()
        .first_or_fail()
        .await?;
    laravel::abort_if(user.password != actor.password, 401)?;
    if VisitGrant::current(&user, session).await?.is_some() {
        laravel::abort!(403, "Return home before changing your sign-in settings.");
    }
    Ok(user)
}

async fn active_factor(user_id: u64) -> laravel::Result<Option<(TwoFactor, Authenticator)>> {
    let factor = TwoFactor::query()
        .filter(TwoFactor::user_id.eq(user_id) & TwoFactor::active.is_not_null())
        .first()
        .await?;
    Ok(factor.map(|row| {
        let active = row.active.as_deref().expect("filtered to active authenticator").clone();
        (row, active)
    }))
}

async fn revoke_sessions(user: &mut User, password: PasswordHash) -> laravel::Result<()> {
    update!(user {
        password,
        remember_token: None::<RememberToken>
    })
    .await?;
    VisitGrant::query()
        .filter(VisitGrant::visitor_id.eq(user.id))
        .delete()
        .await?;
    Ok(())
}

#[derive(Debug, thiserror::Error)]
#[error("Enter your authenticator code or an unused recovery code.")]
pub(crate) struct AuthenticatorRequired;

pub async fn authenticate(
    auth: &Auth<User>,
    email: &str,
    password: &Password,
    code: Option<&Password>,
) -> laravel::Result<(User, bool)> {
    db::transaction(async |_| {
        let account = User::query()
            .filter(User::email.eq(email))
            .lock_for_update()
            .first()
            .await?;
        // Keep the guard's password check even for unknown logins.
        let Some(mut user) = auth
            .validate(email, password)
            .await?
            .filter(|user| account.as_ref().is_some_and(|locked| locked.id == user.id))
        else {
            invalid!(email => "These credentials do not match our records.");
        };
        let Some((mut factor, mut active)) = active_factor(user.id).await? else {
            return Ok((user, false));
        };
        let Some(code) = code else {
            // Roll back any password rehash before the handler offers the challenge.
            return Err(AuthenticatorRequired.into());
        };
        let proof = active.verify(code.as_str())?;
        update!(factor { active }).await?;
        if matches!(proof, Proof::Recovery) {
            revoke_sessions(&mut user, hash::make(password).await?).await?;
        }
        Ok((user, true))
    })
    .await
}
