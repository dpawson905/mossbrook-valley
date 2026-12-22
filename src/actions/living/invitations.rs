use data_encoding::BASE64URL_NOPAD;
use laravel::db;
use laravel::hash::Password;
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::time::{Dates, ToSpan};
use laravel::validation::invalid;
use serde::Serialize;
use sha2::{Digest, Sha256};

use crate::actions::{clock::Clock, lock_home, plot::Plot};
use crate::models::{Homestead, ResidentInvitation, User, UserPolicy};

const UNAVAILABLE: &str = "That move-in invitation isn't available. Ask the founder for a new one.";

#[derive(Serialize)]
pub struct Invitations {
    invitations: Vec<ResidentInvitation>,
}

#[derive(Serialize)]
pub struct Issued {
    id: u64,
    token: String,
    expires_at: i64,
}

async fn founder(player: &User, session: &Session) -> laravel::Result<Homestead> {
    player.authorize(UserPolicy::manage_islands, ()).await?;
    let home = lock_home(player).await?;
    home.require_founder()?;
    super::at_home(player, session).await?;
    if home.opening.is_some() && home.camp().is_none() {
        invalid!(site => "Pitch your own tent before inviting people to live here.");
    }
    Ok(home)
}

pub async fn list(player: &User, session: &Session) -> laravel::Result<Invitations> {
    db::transaction(async |_| {
        let home = founder(player, session).await?;
        let now = Clock::read().now;
        let invitations = ResidentInvitation::query()
            .filter(ResidentInvitation::homestead_id.eq(home.id))
            .order_by(db::raw!("(used_at IS NULL AND revoked_at IS NULL AND expires_at>{now})").desc())
            .order_by(ResidentInvitation::id.desc())
            .limit(50)
            .get()
            .await?;
        Ok(Invitations { invitations })
    })
    .await
}

pub async fn issue(player: &User, session: &Session) -> laravel::Result<Issued> {
    db::transaction(async |_| {
        let home = founder(player, session).await?;
        let plot = Plot::shared(&home).await?;
        let now = Clock::read().now;
        let pending = ResidentInvitation::query()
            .filter(
                ResidentInvitation::homestead_id.eq(home.id)
                    & ResidentInvitation::used_at.is_null()
                    & ResidentInvitation::revoked_at.is_null()
                    & ResidentInvitation::expires_at.gt(now),
            )
            .count()
            .await?;
        let available = if let Some(survey) = plot.camp_survey() {
            if survey.has_space() {
                crate::actions::opening::survey::HOUSEHOLDS.saturating_sub(plot.members.len())
            } else {
                0
            }
        } else {
            plot.open_sites().len()
        };
        if pending as usize >= available {
            invalid!(site => "All the clear campsites are taken or have invitations pending.");
        }
        let token = BASE64URL_NOPAD.encode(&rand::random::<[u8; 32]>());
        let expires_at = now.plus(168.hours());
        let invitation = create!(ResidentInvitation {
            homestead_id: home.id,
            token_hash: Sha256::digest(token.as_bytes()).to_vec(),
            expires_at,
        })
        .await?;
        Ok(Issued {
            id: invitation.id,
            token,
            expires_at: expires_at.as_second(),
        })
    })
    .await
}

pub async fn revoke(player: &User, session: &Session, id: u64) -> laravel::Result<()> {
    db::transaction(async |_| {
        let home = founder(player, session).await?;
        let now = Clock::read().now;
        let pending = ResidentInvitation::query().filter(
            ResidentInvitation::homestead_id.eq(home.id)
                & ResidentInvitation::id.eq(id)
                & ResidentInvitation::used_at.is_null()
                & ResidentInvitation::revoked_at.is_null()
                & ResidentInvitation::expires_at.gt(now),
        );
        if update!(pending { revoked_at: now }).await? != 1 {
            invalid!(id => UNAVAILABLE);
        }
        Ok(())
    })
    .await
}

// Resolve the destination without a lock, then validate the invitation again
// under the island lock shared with revocation, packing and other arrivals.
pub(super) async fn destination(token: &Password) -> laravel::Result<u64> {
    let bytes = token.as_str().as_bytes();
    if bytes.len() != 43 || BASE64URL_NOPAD.decode(bytes).is_err() {
        invalid!(token => UNAVAILABLE);
    }
    let Some(id) = ResidentInvitation::query()
        .filter(ResidentInvitation::token_hash.eq(Sha256::digest(bytes).to_vec()))
        .value(ResidentInvitation::homestead_id)
        .await?
    else {
        invalid!(token => UNAVAILABLE);
    };
    Ok(id)
}

pub(super) async fn active(token: &Password, root: u64) -> laravel::Result<ResidentInvitation> {
    let invitation = ResidentInvitation::query()
        .filter(
            ResidentInvitation::token_hash.eq(Sha256::digest(token.as_str().as_bytes()).to_vec())
                & ResidentInvitation::homestead_id.eq(root)
                & ResidentInvitation::used_at.is_null()
                & ResidentInvitation::revoked_at.is_null(),
        )
        .lock_for_update()
        .first()
        .await?;
    let Some(active) = invitation.filter(|i| i.expires_at > Clock::read().now) else {
        invalid!(token => UNAVAILABLE);
    };
    Ok(active)
}
