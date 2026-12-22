use laravel::prelude::*;
use laravel::str::Uuid;
use laravel::validation::invalid;
use serde_json::{Value, json};

use super::{FarmAxis, JsonInteger};
use crate::actions::plot::Tile;
use crate::actions::visits::{Activity, Directory, Guestbook, Visit, VisitSnapshot};
use crate::models::{User, VisitGrant};

#[laravel::query]
pub struct PageNumber {
    #[default = 1]
    #[validate(min_value(1))]
    pub(super) page: u32,
}

pub async fn index(
    Authenticated(player): Authenticated<User>,
    Query(page): Query<PageNumber>,
) -> laravel::Result<Json<Directory>> {
    Ok(Json(Directory::load(&player, page.page).await?))
}

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct Join {
    room: Option<Uuid>,
    code: Option<Uuid>,
}

pub async fn store(
    Authenticated(player): Authenticated<User>,
    session: Session,
    Valid(input): Valid<Join>,
) -> laravel::Result<Json<VisitSnapshot>> {
    let visit = match (input.room, input.code) {
        (Some(room), None) => Visit::Public(room),
        (None, Some(code)) => Visit::Invited(code),
        _ => invalid!(visit => "Choose a public farm or use one invitation code."),
    };
    Ok(Json(visit.open(&player, &session).await?))
}

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct Current {
    #[validate(required)]
    room: Uuid,
}

pub async fn show(
    Authenticated(player): Authenticated<User>,
    session: Session,
    Valid(input): Valid<Current>,
) -> laravel::Result<Json<VisitSnapshot>> {
    Ok(Json(
        Visit::Resume(input.room, Activity::Look)
            .open(&player, &session)
            .await?,
    ))
}

pub async fn destroy(
    Authenticated(player): Authenticated<User>,
    session: Session,
    Valid(input): Valid<Current>,
) -> laravel::Result<Json<Value>> {
    VisitGrant::leave(&player, &session, Some(input.room)).await?;
    Ok(Json(json!({"ok": true})))
}

pub mod watering {
    use super::*;

    #[laravel::input]
    #[validate(authenticated)]
    #[serde(deny_unknown_fields)]
    pub struct Water {
        #[validate(required)]
        room: Uuid,
        #[validate(required, JsonInteger, min_value(1), max_value(9007199254740991_u64))]
        id: u64,
        #[validate(required, JsonInteger, FarmAxis::X)]
        x: i16,
        #[validate(required, JsonInteger, FarmAxis::Z)]
        z: i16,
    }

    impl Water {
        pub(in crate::http::handlers) fn action(self) -> (Uuid, Activity) {
            (
                self.room,
                Activity::Water {
                    id: self.id,
                    tile: Tile { x: self.x, z: self.z },
                },
            )
        }
    }

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        session: Session,
        Valid(input): Valid<Water>,
    ) -> laravel::Result<Json<VisitSnapshot>> {
        let (room, action) = input.action();
        let visit = Visit::Resume(room, action);
        Ok(Json(visit.open(&player, &session).await?))
    }
}

pub mod pets {
    use super::*;

    #[laravel::input]
    #[validate(authenticated)]
    #[serde(deny_unknown_fields)]
    pub struct Pet {
        #[validate(required)]
        room: Uuid,
        #[validate(required, JsonInteger, min_value(1), max_value(9007199254740991_u64))]
        id: u64,
    }

    impl Pet {
        pub(in crate::http::handlers) fn action(self) -> (Uuid, Activity) {
            (self.room, Activity::Pet(self.id))
        }
    }

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        session: Session,
        Valid(input): Valid<Pet>,
    ) -> laravel::Result<Json<VisitSnapshot>> {
        let (room, action) = input.action();
        Ok(Json(Visit::Resume(room, action).open(&player, &session).await?))
    }
}

pub mod guestbook {
    use super::*;

    #[laravel::input]
    #[validate(authenticated)]
    #[serde(deny_unknown_fields)]
    pub struct Note {
        #[validate(required)]
        room: Uuid,
        #[validate(required, max_length(200), not_regex(r"[<>\p{Cc}\p{Cf}\p{Zl}\p{Zp}]"))]
        message: String,
    }

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        session: Session,
        Valid(input): Valid<Note>,
    ) -> laravel::Result<Json<VisitSnapshot>> {
        let visit = Visit::Resume(input.room, Activity::Note(input.message));
        Ok(Json(visit.open(&player, &session).await?))
    }

    pub async fn index(
        Authenticated(player): Authenticated<User>,
        Query(page): Query<PageNumber>,
    ) -> laravel::Result<Json<Guestbook>> {
        Ok(Json(Guestbook::load(&player, page.page).await?))
    }
}
