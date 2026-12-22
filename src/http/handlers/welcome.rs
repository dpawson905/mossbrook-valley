use laravel::config::Section;
use laravel::container::Inject;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use serde_json::json;

use super::{profiles, sessions};
use crate::config::services::Web;
use crate::game_release::GameRelease;

pub async fn show(session: Session, web: Section<Web>, release: Inject<GameRelease>) -> Page {
    if !session.has(sessions::GUEST_KEY) {
        session.put(sessions::GUEST_KEY, laravel::str::uuid());
    }

    let options = json!({ "coat": profiles::COATS, "hat": profiles::HATS, "skin": profiles::SKINS });
    let reverb_key = web.reverb_key.as_deref().filter(|key| !key.trim().is_empty());
    inertia::render(
        "Hearthstead",
        props! {
            csrfToken => session.token(),
            avatarOptions => options,
            reverbKey => reverb_key,
            gameRelease => &release.version,
        },
    )
    .with_header("cache-control", "private, no-store")
}
