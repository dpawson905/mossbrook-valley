use data_encoding::BASE64URL_NOPAD;
use laravel::db;
use laravel::hash::Password;
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::time::{Dates, ToSpan};
use laravel::validation::invalid;
use serde::Serialize;
use sha2::{Digest, Sha256};

use super::clock::Clock;
use crate::models::{AccountInvitation, Homestead, User, UserPolicy};

#[cfg(test)]
mod tests;

const PAGE_SIZE: u64 = 25;
const UNAVAILABLE: &str = "This invitation isn't available. Check the link or ask for a new one.";

#[derive(Serialize)]
pub struct Invitations {
    invitations: Vec<AccountInvitation>,
    page: u32,
    has_more: bool,
}

pub async fn list(actor: &User, page: u32) -> laravel::Result<Invitations> {
    actor.authorize(UserPolicy::invite, ()).await?;
    let mut invitations = AccountInvitation::query()
        .filter(AccountInvitation::issuer_id.eq(actor.id))
        .order_by(AccountInvitation::id.desc())
        .offset((u64::from(page) - 1) * PAGE_SIZE)
        .limit(PAGE_SIZE + 1)
        .get()
        .await?;
    let has_more = invitations.len() > PAGE_SIZE as usize;
    invitations.truncate(PAGE_SIZE as usize);
    Ok(Invitations {
        invitations,
        page,
        has_more,
    })
}

#[derive(Serialize)]
pub struct Issued {
    id: u64,
    pub token: String,
    expires_at: i64,
}

pub async fn issue(actor: &User) -> laravel::Result<Issued> {
    actor.authorize(UserPolicy::invite, ()).await?;
    create_invitation(Some(actor.id)).await
}

async fn create_invitation(issuer_id: Option<u64>) -> laravel::Result<Issued> {
    let token = BASE64URL_NOPAD.encode(&rand::random::<[u8; 32]>());
    let expires_at = Clock::read().now.plus(168.hours());
    let invitation = create!(AccountInvitation {
        issuer_id,
        token_hash: Sha256::digest(token.as_bytes()).to_vec(),
        expires_at,
    })
    .await?;
    Ok(Issued {
        id: invitation.id,
        token,
        expires_at: expires_at.as_second(),
    })
}

pub async fn revoke(actor: &User, id: u64) -> laravel::Result<()> {
    actor.authorize(UserPolicy::invite, ()).await?;
    let now = Clock::read().now;
    let active = AccountInvitation::query().filter(
        AccountInvitation::id.eq(id)
            & AccountInvitation::issuer_id.eq(actor.id)
            & AccountInvitation::used_at.is_null()
            & AccountInvitation::revoked_at.is_null()
            & AccountInvitation::expires_at.gt(now),
    );
    if update!(active { revoked_at: now }).await? == 0 {
        invalid!(id => "That invitation is no longer active.");
    }
    Ok(())
}

// Keep the lock from validation through redemption in the account transaction.
pub struct Admission(Option<AccountInvitation>);

impl Admission {
    pub async fn check(token: Option<&Password>, required: bool) -> laravel::Result<Self> {
        let Some(token) = token else {
            if required {
                invalid!(invitation => "Use a Mossbrook Valley invitation to register.");
            }
            return Ok(Self(None));
        };
        let token = token.as_str().as_bytes();
        if token.len() != 43 || BASE64URL_NOPAD.decode(token).is_err() {
            invalid!(invitation => UNAVAILABLE);
        }
        let invitation = AccountInvitation::query()
            .filter(
                AccountInvitation::token_hash.eq(Sha256::digest(token).to_vec())
                    & AccountInvitation::used_at.is_null()
                    & AccountInvitation::revoked_at.is_null(),
            )
            .lock_for_update()
            .first()
            .await?;
        if invitation
            .as_ref()
            .is_none_or(|row| row.expires_at <= Clock::read().now)
        {
            invalid!(invitation => UNAVAILABLE);
        }
        Ok(Self(invitation))
    }

    pub fn operator(&self) -> bool {
        self.0.as_ref().is_some_and(|row| row.issuer_id.is_none())
    }

    pub async fn redeem(self, player_id: u64) -> laravel::Result<()> {
        let Some(invitation) = self.0 else {
            return Ok(());
        };
        let now = Clock::read().now;
        let active = AccountInvitation::query().filter(
            AccountInvitation::id.eq(invitation.id)
                & AccountInvitation::used_at.is_null()
                & AccountInvitation::revoked_at.is_null()
                & AccountInvitation::expires_at.gt(now),
        );
        if update!(active {
            used_by: player_id,
            used_at: now
        })
        .await?
            == 0
        {
            invalid!(invitation => UNAVAILABLE);
        }
        Ok(())
    }
}

pub enum Bootstrap {
    Link(Issued),
    Assigned,
    AlreadyAssigned,
    NotRegistered,
}

pub async fn bootstrap(user_id: Option<u64>) -> laravel::Result<Bootstrap> {
    db::transaction(async |_| {
        // The first command has no existing row to lock. Serialize only this
        // local operation against other commands and in-flight redemptions.
        db::query!("LOCK TABLE account_invitations IN EXCLUSIVE MODE")
            .statement()
            .await?;
        if User::query().filter(User::can_invite.eq(true)).exists().await? {
            return Ok(Bootstrap::AlreadyAssigned);
        }

        let account = if let Some(id) = user_id {
            let Some(player) = User::find(id).await? else {
                return Ok(Bootstrap::NotRegistered);
            };
            if !player.is_registered() || !Homestead::query().filter(Homestead::owner_id.eq(id)).exists().await? {
                return Ok(Bootstrap::NotRegistered);
            }
            Some(player)
        } else {
            None
        };

        let pending = AccountInvitation::query().filter(
            AccountInvitation::issuer_id.is_null()
                & AccountInvitation::used_at.is_null()
                & AccountInvitation::revoked_at.is_null(),
        );
        update!(pending {
            revoked_at: Clock::read().now
        })
        .await?;
        if let Some(mut player) = account {
            update!(player { can_invite: true }).await?;
            Ok(Bootstrap::Assigned)
        } else {
            Ok(Bootstrap::Link(create_invitation(None).await?))
        }
    })
    .await
}
