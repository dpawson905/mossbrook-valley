use laravel::prelude::*;
use laravel::str::Uuid;

use super::JsonInteger;
use crate::actions::interior::{Edit, edit};
use crate::actions::snapshot::Snapshot;
use crate::models::{FurnitureKind, User};

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct Purchase {
    #[validate(required, JsonInteger, min_value(0))]
    revision: i64,
    #[validate(required)]
    kind: FurnitureKind,
    #[validate(required, JsonInteger, between(0, 8))]
    x: i16,
    #[validate(required, JsonInteger, between(0, 7))]
    z: i16,
    #[validate(required, JsonInteger, between(0, 3))]
    rotation: i16,
}

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct Move {
    #[validate(required, JsonInteger, min_value(0))]
    revision: i64,
    #[validate(required)]
    id: Uuid,
    #[validate(required, JsonInteger, between(0, 8))]
    x: i16,
    #[validate(required, JsonInteger, between(0, 7))]
    z: i16,
    #[validate(required, JsonInteger, between(0, 3))]
    rotation: i16,
}

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct PutAway {
    #[validate(required, JsonInteger, min_value(0))]
    revision: i64,
    #[validate(required)]
    id: Uuid,
}

pub async fn store(
    Authenticated(player): Authenticated<User>,
    session: Session,
    Valid(input): Valid<Purchase>,
) -> laravel::Result<Json<Snapshot>> {
    let Purchase {
        revision,
        kind,
        x,
        z,
        rotation,
    } = input;
    Ok(Json(
        edit(player, &session, revision, Edit::Place { kind, x, z, rotation }).await?,
    ))
}

pub async fn update(
    Authenticated(player): Authenticated<User>,
    session: Session,
    Valid(input): Valid<Move>,
) -> laravel::Result<Json<Snapshot>> {
    let Move {
        revision,
        id,
        x,
        z,
        rotation,
    } = input;
    Ok(Json(
        edit(player, &session, revision, Edit::Move { id, x, z, rotation }).await?,
    ))
}

pub async fn destroy(
    Authenticated(player): Authenticated<User>,
    session: Session,
    Valid(input): Valid<PutAway>,
) -> laravel::Result<Json<Snapshot>> {
    Ok(Json(
        edit(player, &session, input.revision, Edit::Store(input.id)).await?,
    ))
}
