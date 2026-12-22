use laravel::auth::{Auth, RememberToken};
use laravel::db;
use laravel::hash::Password;
use laravel::model::update;
use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::validation::{Sometimes, invalid};

use crate::actions::{invitations::Admission, snapshot::Snapshot};
use crate::models::{User, UserPolicy, VisitGrant};

#[laravel::input]
#[validate(authorize(UserPolicy::claim))]
#[serde(deny_unknown_fields)]
pub struct Claim {
    #[transform(lowercase)]
    #[validate(bail, required, email, max_length(254), unique(User::email))]
    email: String,
    #[validate(required, password)]
    password: Password,
    #[validate(required, max_length(43))]
    invitation: Sometimes<Password>,
}

pub async fn store(
    auth: Auth<User>,
    Authenticated(player): Authenticated<User>,
    session: Session,
    Valid(input): Valid<Claim>,
) -> laravel::Result<Json<Snapshot>> {
    let claimed = db::transaction(async |_| {
        crate::actions::lock_home(&player).await?;
        let admission = Admission::check(input.invitation.present(), false).await?;
        let guest = User::query()
            .filter(User::id.eq(player.id) & User::guest_key.is_not_null() & User::demo_expires_at.is_null());
        let changed = update!(guest {
            guest_key: None::<Uuid>,
            remember_token: None::<RememberToken>,
            email: input.email,
            password: input.password,
            can_invite: admission.operator()
        })
        .await?;
        laravel::abort_if(changed == 0, 403)?;
        admission.redeem(player.id).await?;
        VisitGrant::leave(&player, &session, None).await?;
        User::find_or_fail(player.id).await
    })
    .await;

    let player = match claimed {
        Err(error) if db::is_unique_violation(&error) => invalid!(email => "This email address is already taken."),
        result => result?,
    };
    session.forget(super::sessions::GUEST_KEY);
    auth.login(&player).remember(true).await?;
    crate::mail::queue_welcome(&player, crate::mail::Welcome::Claimed).await;
    Ok(Json(Snapshot::load(player).await?))
}
