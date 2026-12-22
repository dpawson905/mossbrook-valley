use laravel::auth::{Authenticatable, RememberToken, policy};
use laravel::hash::PasswordHash;
use laravel::model::{Faker, IntoCreate, create, factory, model};
use laravel::str::Uuid;
use laravel::time::Timestamp;

use super::Look;

#[model]
#[derive(Authenticatable)]
pub struct User {
    pub id: u64,
    pub name: String,
    #[serde(skip)]
    pub guest_key: Option<Uuid>,
    #[serde(skip)]
    pub demo_expires_at: Option<Timestamp>,
    #[default]
    pub coat: String,
    #[default]
    pub hat: String,
    #[default]
    pub skin: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub look: Option<Look>,
    #[default]
    #[serde(skip)]
    pub can_invite: bool,
    #[default]
    #[serde(skip)]
    pub waiting_for_island: bool,
    #[serde(skip)]
    pub email: Option<String>,
    #[serde(skip)]
    pub email_verified_at: Option<Timestamp>,
    #[serde(skip)]
    pub password: Option<PasswordHash>,
    #[serde(skip)]
    pub remember_token: Option<RememberToken>,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

impl User {
    pub fn is_guest(&self) -> bool {
        self.guest_key.is_some()
    }

    pub fn is_demo(&self) -> bool {
        self.demo_expires_at.is_some()
    }

    pub(crate) fn is_registered(&self) -> bool {
        !self.is_guest() && !self.is_demo() && self.email.is_some() && self.password.is_some()
    }

    pub fn demo_expired(&self) -> bool {
        self.demo_expires_at
            .is_some_and(|end| end <= laravel::now().timestamp())
    }

    pub(crate) fn ensure_active(&self) -> laravel::Result<()> {
        if self.demo_expired() {
            return Err(laravel::abort_with(
                401,
                "Your 30-minute demo has ended. Start another demo or sign up for a lasting homestead.",
            )
            .with_header("x-hearthstead-session", "expired"));
        }
        Ok(())
    }

    pub async fn prune_expired_demos() -> laravel::Result<()> {
        use laravel::time::{Dates, ToSpan};

        let cutoff = laravel::now().timestamp().minus(24.hours());
        Self::query()
            .filter(
                Self::demo_expires_at.le(cutoff)
                    & Self::guest_key.is_not_null()
                    & Self::email.is_null()
                    & Self::password.is_null(),
            )
            .delete()
            .await?;
        Ok(())
    }
}

pub struct UserPolicy;

#[policy]
impl UserPolicy {
    pub fn invite(user: &User) -> bool {
        user.is_registered() && user.can_invite
    }

    pub fn manage_islands(user: &User) -> bool {
        user.is_registered()
    }

    pub fn manage_security(user: &User) -> bool {
        user.is_registered()
    }

    pub fn claim(user: &User) -> bool {
        user.is_guest() && !user.is_demo()
    }

    pub fn socialize(user: &User) -> bool {
        !user.is_demo()
    }

    pub fn chat(user: &User) -> bool {
        user.is_registered()
    }
}

#[factory(User)]
pub struct UserFactory;

impl UserFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<User> {
        create!(User {
            name: fake.name(),
            email: fake.unique().email(),
            email_verified_at: laravel::now(),
            password: laravel::str::random(48),
        })
    }

    pub fn unverified(self) -> Self {
        self.state(|user, _| user.email_verified_at(None::<Timestamp>))
    }
}
