use laravel::auth::Auth;
use laravel::db;
use laravel::hash::Password;
use laravel::model::create;
use laravel::prelude::*;
use laravel::validation::{Sometimes, ValidRequest, invalid};

use super::home;
use super::islands::{Rate, manager_entry, rate, requested_layout};
use crate::actions::{
    invitations::Admission,
    islands::{self, NewIsland},
};
use crate::mail::{Welcome, queue_welcome};
use crate::models::User;

pub(super) fn invite_required(request: &Request) -> bool {
    let config = laravel::config();
    let local = cfg!(debug_assertions)
        && matches!(config.app.env.as_str(), "local" | "testing")
        && request.ip().is_loopback()
        && matches!(request.host().as_str(), "localhost" | "127.0.0.1" | "[::1]" | "::1");
    !local
        || config
            .section::<crate::config::services::Registration>()
            .invite_required
}

#[laravel::input]
#[validate(anyone)]
#[serde(deny_unknown_fields)]
pub struct Registration {
    #[validate(required, max_length(24), not_regex(r"\p{Cc}"))]
    name: String,
    #[transform(lowercase)]
    #[validate(bail, required, email, max_length(254))]
    email: String,
    #[validate(required, password(min = 12, letters, numbers))]
    password: Password,
    #[validate(required, max_length(43))]
    invitation: Sometimes<Password>,
    #[validate(required, max_length(40), not_regex(r"\p{Cc}"))]
    island_name: Sometimes<String>,
    #[validate(required, Rate)]
    construction_rate: Sometimes<i16>,
    #[validate(required, Rate)]
    crop_rate: Sometimes<i16>,
    #[validate(required, Rate)]
    animal_rate: Sometimes<i16>,
}

pub async fn store(
    auth: Auth<User>,
    session: Session,
    input: ValidRequest<Registration>,
) -> laravel::Result<Json<home::Entry>> {
    let (input, request) = input.into_parts();
    let required = invite_required(&request);
    let layout = requested_layout(&request)?;
    let waiting_for_island = manager_entry(&request, layout)?;
    if waiting_for_island
        && (!input.island_name.is_missing()
            || !input.construction_rate.is_missing()
            || !input.crop_rate.is_missing()
            || !input.animal_rate.is_missing())
    {
        invalid!(entry => "Choose the island name and speeds when you start a new game.");
    }
    let registered = db::transaction(async |_| {
        let admission = Admission::check(input.invitation.present(), required).await?;
        // Check uniqueness only after admission so the signup form cannot
        // disclose registered addresses to callers without an invitation.
        if User::query().filter(User::email.eq(&input.email)).exists().await? {
            invalid!(email => "This email address is already taken.");
        }
        let player = create!(User {
            name: input.name,
            email: input.email,
            password: input.password,
            can_invite: admission.operator(),
            waiting_for_island,
            ..
        })
        .await?;
        admission.redeem(player.id).await?;
        if !waiting_for_island {
            NewIsland {
                layout,
                character_pending: false,
                name: match input.island_name {
                    Sometimes::Present(name) => name,
                    Sometimes::Missing => layout.default_name().to_owned(),
                },
                construction_rate: rate(input.construction_rate),
                crop_rate: rate(input.crop_rate),
                animal_rate: rate(input.animal_rate),
            }
            .create(&player, 1)
            .await?;
        }
        Ok(player)
    })
    .await;
    let player = match registered {
        Err(error) if db::is_unique_violation(&error) => invalid!(email => "This email address is already taken."),
        result => result?,
    };
    session.forget(super::sessions::GUEST_KEY);
    islands::reset(&session);
    auth.login(&player).remember(true).await?;
    let welcome = if waiting_for_island {
        Welcome::Manager
    } else {
        Welcome::Island(layout)
    };
    queue_welcome(&player, welcome).await;
    home::entry(player).await
}
