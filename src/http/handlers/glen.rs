use laravel::prelude::*;

use super::home;
use crate::actions::{glen, snapshot::Snapshot};
use crate::models::{GlenSite, User};

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct Landmark {
    #[validate(required)]
    site: GlenSite,
    #[validate(min_value(0))]
    day: Option<i64>,
}

pub async fn store(
    Authenticated(player): Authenticated<User>,
    Valid(input): Valid<Landmark>,
) -> laravel::Result<Json<Snapshot>> {
    home::play(player, |home| glen::find(home, input.site, input.day)).await
}

pub mod stones {
    use super::*;

    #[laravel::input]
    #[validate(authenticated)]
    #[serde(deny_unknown_fields)]
    pub struct Sequence {
        #[validate(required, min_items(4), max_items(4), distinct)]
        symbols: Vec<glen::Symbol>,
    }

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        Valid(input): Valid<Sequence>,
    ) -> laravel::Result<Json<Snapshot>> {
        home::play(player, |home| glen::solve(home, &input.symbols)).await
    }
}
