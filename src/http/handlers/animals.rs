use laravel::prelude::*;

use super::{ById, JsonInteger, home};
use crate::actions::{animals, snapshot::Snapshot};
use crate::models::{AnimalKind, PetMode, User};

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct Adopt {
    #[validate(required)]
    kind: AnimalKind,
    #[validate(required, max_length(32), not_regex(r"\p{Cc}"))]
    name: String,
    #[validate(max_length(20))]
    color: Option<String>,
    mode: Option<PetMode>,
}

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct Rename {
    #[validate(required, min_value(1), max_value(9007199254740991_u64))]
    id: u64,
    #[validate(required, max_length(32), not_regex(r"\p{Cc}"))]
    name: String,
}

pub async fn store(
    Authenticated(player): Authenticated<User>,
    Valid(input): Valid<Adopt>,
) -> laravel::Result<Json<Snapshot>> {
    home::change_plot(player, |home| {
        animals::adopt(home, input.kind, input.name, input.color, input.mode)
    })
    .await
}

pub async fn update(
    Authenticated(player): Authenticated<User>,
    Valid(input): Valid<Rename>,
) -> laravel::Result<Json<Snapshot>> {
    home::change_plot(player, |home| animals::rename(home, input.id, input.name)).await
}

pub mod modes {
    use super::*;

    #[laravel::input]
    #[validate(authenticated)]
    #[serde(deny_unknown_fields)]
    pub struct SetMode {
        #[validate(required, min_value(1), max_value(9007199254740991_u64))]
        id: u64,
        #[validate(required)]
        mode: PetMode,
    }

    pub async fn update(
        Authenticated(player): Authenticated<User>,
        Valid(input): Valid<SetMode>,
    ) -> laravel::Result<Json<Snapshot>> {
        home::play(player, |home| animals::set_mode(home, input.id, input.mode)).await
    }
}

pub mod pets {
    use super::*;

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        Valid(input): Valid<ById>,
    ) -> laravel::Result<Json<Snapshot>> {
        let player_id = (!player.is_demo()).then_some(player.id);
        home::play(player, async |home| animals::pet(&home, input.id, player_id).await).await
    }
}

pub mod collections {
    use super::*;

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        Valid(input): Valid<ById>,
    ) -> laravel::Result<Json<Snapshot>> {
        home::play(player, |home| animals::collect(home, input.id)).await
    }
}

pub mod eggs {
    use super::*;

    #[laravel::input]
    #[validate(authenticated)]
    #[serde(deny_unknown_fields)]
    pub struct Coop {
        #[validate(required, JsonInteger, min_value(1), max_value(9007199254740991_u64))]
        id: u64,
    }

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        Valid(input): Valid<Coop>,
    ) -> laravel::Result<Json<Snapshot>> {
        home::play(player, |home| animals::collect_eggs(home, input.id)).await
    }
}

pub mod sales {
    use super::*;
    use crate::actions::live;
    use crate::http::handlers::Confirm;

    #[laravel::input]
    #[validate(authenticated)]
    #[serde(deny_unknown_fields)]
    pub struct Sale {
        #[validate(required, JsonInteger, min_value(1), max_value(9007199254740991_u64))]
        id: u64,
        #[validate(required, Confirm("Confirm this cattle sale to proceed."))]
        confirm: bool,
        #[validate(required, max_length(32), not_regex(r"\p{Cc}"))]
        expected_name: String,
        #[validate(required, JsonInteger, min_value(1))]
        expected_price: i32,
    }

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        session: Session,
        Valid(input): Valid<Sale>,
    ) -> laravel::Result<Json<Snapshot>> {
        home::at_home(&player, &session, async |home| {
            let room = home.room;
            let message = animals::sell(home, input.id, &input.expected_name, input.expected_price).await?;
            live::owner_changed(&player, room).await?;
            Ok(message)
        })
        .await
    }
}
