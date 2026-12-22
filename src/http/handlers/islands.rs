use laravel::prelude::*;
use laravel::validation::{Field, RuleError, Sometimes, ValidRequest, ValidationRule, invalid};

use super::JsonInteger;
use crate::actions::{
    islands::{self, Islands, NewIsland},
    snapshot::Snapshot,
};
use crate::models::{Layout, User, UserPolicy};

pub(super) fn requested_layout(request: &Request) -> laravel::Result<Layout> {
    let mut values = request.headers().get_all("x-hearthstead-layout").iter();
    match (values.next().map(|value| value.as_bytes()), values.next()) {
        (None | Some(b"classic"), None) => Ok(Layout::Classic),
        (Some(b"valley"), None) => Ok(Layout::Valley),
        _ => invalid!(layout => "Choose one island layout, classic or valley."),
    }
}

pub(super) fn manager_entry(request: &Request, layout: Layout) -> laravel::Result<bool> {
    let mut values = request.headers().get_all("x-hearthstead-entry").iter();
    match (values.next().map(|value| value.as_bytes()), values.next()) {
        (None, None) => Ok(false),
        (Some(b"manager"), None) if layout == Layout::Valley => Ok(true),
        (Some(b"manager"), None) => invalid!(layout => "Choose Valley to start from the world manager."),
        _ => invalid!(entry => "Choose a supported game entry mode."),
    }
}

pub(super) struct Rate;

impl ValidationRule for Rate {
    async fn validate(&self, field: &Field<'_>) -> Result<(), RuleError> {
        match field
            .value
            .and_then(|value| value.as_number())
            .and_then(|number| number.as_i64())
        {
            Some(1 | 4) => Ok(()),
            _ => Err(field.reject("Choose 1 or 4 for this speed.")),
        }
    }
}

pub(super) fn rate(input: Sometimes<i16>) -> i16 {
    match input {
        Sometimes::Missing => 1,
        Sometimes::Present(value) => value,
    }
}

#[laravel::input]
#[validate(authorize(UserPolicy::manage_islands))]
#[serde(deny_unknown_fields)]
pub struct Create {
    #[validate(required, JsonInteger, between(1, 3))]
    slot: i16,
    #[validate(required, max_length(40), not_regex(r"\p{Cc}"))]
    name: String,
    #[validate(required, Rate)]
    construction_rate: Sometimes<i16>,
    #[validate(required, Rate)]
    crop_rate: Sometimes<i16>,
    #[validate(required, Rate)]
    animal_rate: Sometimes<i16>,
}

pub async fn index(Authenticated(player): Authenticated<User>) -> laravel::Result<Json<Islands>> {
    Ok(Json(islands::list(&player).await?))
}

pub async fn store(
    Authenticated(player): Authenticated<User>,
    session: Session,
    input: ValidRequest<Create>,
) -> laravel::Result<Json<Snapshot>> {
    let (input, request) = input.into_parts();
    let layout = requested_layout(&request)?;
    let island = NewIsland {
        layout,
        character_pending: manager_entry(&request, layout)? || player.waiting_for_island,
        name: input.name,
        construction_rate: rate(input.construction_rate),
        crop_rate: rate(input.crop_rate),
        animal_rate: rate(input.animal_rate),
    };
    Ok(Json(islands::choose(player, &session, input.slot, Some(island)).await?))
}

pub mod selection {
    use super::*;

    #[laravel::input]
    #[validate(authorize(UserPolicy::manage_islands))]
    #[serde(deny_unknown_fields)]
    pub struct Select {
        #[validate(required, JsonInteger, between(1, 32767))]
        slot: i16,
    }

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        session: Session,
        Valid(input): Valid<Select>,
    ) -> laravel::Result<Json<Snapshot>> {
        Ok(Json(islands::choose(player, &session, input.slot, None).await?))
    }
}
