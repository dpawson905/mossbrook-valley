use laravel::db;
use laravel::model::update;
use laravel::prelude::*;
use laravel::validation::{Field, RuleError, Sometimes, ValidationRule, invalid};

use crate::actions::snapshot::Snapshot;
use crate::models::{Look, User};

pub(super) const COATS: [&str; 6] = ["#447A68", "#4775A3", "#B85A43", "#D9A449", "#855E94", "#384456"];
pub(super) const HATS: [&str; 6] = ["#D9A449", "#95633F", "#B85A43", "#447A68", "#4775A3", "#EADBC2"];
pub(super) const SKINS: [&str; 6] = ["#F4D3B4", "#E8B48D", "#D89B72", "#B87952", "#885438", "#593526"];

#[laravel::input]
#[validate(authenticated)]
pub struct Profile {
    #[validate(required, max_length(24), not_regex(r"\p{Cc}"))]
    display_name: Sometimes<String>,
    #[validate(required, max_length(40), not_regex(r"\p{Cc}"))]
    farm_name: Sometimes<String>,
    #[validate(required)]
    avatar: Sometimes<Avatar>,
    #[validate(required)]
    look: Sometimes<Look>,
}

#[laravel::input(fills = User)]
pub struct Avatar {
    #[transform(uppercase)]
    #[validate(required, Palette(&COATS))]
    coat: String,
    #[transform(uppercase)]
    #[validate(required, Palette(&HATS))]
    hat: String,
    #[transform(uppercase)]
    #[validate(required, Palette(&SKINS))]
    skin: String,
}

struct Palette(&'static [&'static str]);

impl ValidationRule for Palette {
    async fn validate(&self, field: &Field<'_>) -> Result<(), RuleError> {
        match field.value.and_then(|value| value.as_str()) {
            Some(color) if self.0.contains(&color) => Ok(()),
            _ => Err(field.reject("Select an available :attribute color.")),
        }
    }
}

pub async fn update(
    Authenticated(mut player): Authenticated<User>,
    session: Session,
    Valid(input): Valid<Profile>,
) -> laravel::Result<Json<Snapshot>> {
    let named = !input.display_name.is_missing();
    let appearance = !input.avatar.is_missing() || !input.look.is_missing();
    let changed = named || appearance;
    if !changed && input.farm_name.is_missing() {
        invalid!(profile => "Choose a display name, farm name or appearance to update.");
    }

    db::transaction(async |_| {
        let mut home = crate::actions::lock_home(&player).await?;
        if let Sometimes::Present(name) = input.display_name {
            update!(player { name }).await?;
        }
        if let Sometimes::Present(avatar) = input.avatar {
            update!(player { ..avatar }).await?;
        }
        if let Sometimes::Present(look) = input.look {
            update!(player { look }).await?;
        }
        if let Sometimes::Present(name) = input.farm_name {
            home.require_founder()?;
            update!(home { name }).await?;
            crate::actions::live::owner_changed(&player, home.room).await?;
        }
        if named
            && appearance
            && let Some(mut opening) = home.opening.clone()
            && opening.character_pending
        {
            opening.character_pending = false;
            update!(home { opening }).await?;
        }
        if changed && !player.is_demo() {
            crate::actions::live::appearance(&player, &session).await?;
        }
        Ok(())
    })
    .await?;
    Ok(Json(Snapshot::load(player).await?))
}
