use laravel::prelude::*;

use crate::actions::{
    opening::{Step, progress, scout, survey::Survey},
    snapshot::Snapshot,
};
use crate::models::{Camp, User};

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct Empty {}

pub mod cinematic {
    use super::*;

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        session: Session,
        Valid(_): Valid<Empty>,
    ) -> laravel::Result<Json<Snapshot>> {
        Ok(Json(progress(player, &session, Step::Finish).await?))
    }
}

pub mod salvage {
    use super::*;

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        session: Session,
        Valid(_): Valid<Empty>,
    ) -> laravel::Result<Json<Snapshot>> {
        Ok(Json(progress(player, &session, Step::Salvage).await?))
    }
}

pub mod tent {
    use super::*;

    #[laravel::input]
    #[validate(authenticated)]
    #[serde(deny_unknown_fields)]
    pub struct Pitch {
        #[validate(required, max_length(12))]
        site: String,
    }

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        session: Session,
        Valid(input): Valid<Pitch>,
    ) -> laravel::Result<Json<Snapshot>> {
        Ok(Json(
            progress(player, &session, Step::Pitch(Camp::parse(input.site)?)).await?,
        ))
    }
}

pub mod relocation {
    use super::*;

    #[laravel::input]
    #[validate(authenticated)]
    #[serde(deny_unknown_fields)]
    pub struct Relocation {
        #[validate(required, max_length(12))]
        from: String,
        #[validate(required, max_length(12))]
        site: String,
    }

    pub async fn create(
        Authenticated(player): Authenticated<User>,
        session: Session,
        Valid(_): Valid<Empty>,
    ) -> laravel::Result<Json<Survey>> {
        Ok(Json(scout(&player, &session).await?))
    }

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        session: Session,
        Valid(input): Valid<Relocation>,
    ) -> laravel::Result<Json<Snapshot>> {
        let step = Step::Move {
            from: Camp::parse(input.from)?,
            site: Camp::parse(input.site)?,
        };
        Ok(Json(progress(player, &session, step).await?))
    }
}

pub mod construction {
    use super::*;

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        session: Session,
        Valid(_): Valid<Empty>,
    ) -> laravel::Result<Json<Snapshot>> {
        Ok(Json(progress(player, &session, Step::Build).await?))
    }
}
