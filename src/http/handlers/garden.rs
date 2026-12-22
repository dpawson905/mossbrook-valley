use laravel::prelude::*;

use super::{ById, Confirm, Coordinates, FarmAxis, JsonInteger, home};
use crate::actions::{
    garden, live,
    plot::{Footprint, Tile},
    snapshot::Snapshot,
};
use crate::models::{CropKind, User};

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct Plant {
    #[validate(required)]
    kind: CropKind,
    #[validate(required, FarmAxis::X)]
    x: i16,
    #[validate(required, FarmAxis::Z)]
    z: i16,
    #[serde(default)]
    till: bool,
}

pub mod soil {
    use super::*;

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        Valid(input): Valid<Coordinates>,
    ) -> laravel::Result<Json<Snapshot>> {
        home::change_plot(player, |home| garden::till(home, input.tile())).await
    }
}

pub mod beds {
    use super::*;
    use laravel::validation::Sometimes;

    #[laravel::input]
    #[validate(authenticated)]
    #[serde(deny_unknown_fields)]
    pub struct Patch {
        #[validate(required, JsonInteger, FarmAxis::X)]
        x: i16,
        #[validate(required, JsonInteger, FarmAxis::Z)]
        z: i16,
        #[validate(required, JsonInteger, min_value(1))]
        width: i16,
        #[validate(required, JsonInteger, min_value(1))]
        depth: i16,
        #[validate(required, JsonInteger, min_value(1))]
        expected_count: i32,
        #[validate(required, JsonInteger, min_value(1), max_value(9007199254740991_u64))]
        soil_id: Sometimes<u64>,
    }

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        session: Session,
        Valid(input): Valid<Patch>,
    ) -> laravel::Result<Json<Snapshot>> {
        let area = Footprint {
            x: input.x,
            z: input.z,
            width: input.width,
            depth: input.depth,
        };
        home::at_home(&player, &session, |home| async {
            let room = home.room;
            let message =
                garden::beds::build(home, area, input.expected_count, input.soil_id.present().copied()).await?;
            live::owner_changed(&player, room).await?;
            Ok(message)
        })
        .await
    }
}

pub mod planting {
    use super::*;

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        Valid(input): Valid<Plant>,
    ) -> laravel::Result<Json<Snapshot>> {
        let tile = Tile { x: input.x, z: input.z };
        home::change_plot(player, |home| garden::plant(home, tile, input.kind, input.till)).await
    }

    #[laravel::input]
    #[validate(authenticated)]
    #[serde(deny_unknown_fields)]
    pub struct Lift {
        #[validate(required, JsonInteger, min_value(1), max_value(9007199254740991_u64))]
        id: u64,
        #[validate(required, Confirm("Confirm lifting this plant and returning one seed."))]
        confirm: bool,
    }

    pub async fn destroy(
        Authenticated(player): Authenticated<User>,
        session: Session,
        Valid(input): Valid<Lift>,
    ) -> laravel::Result<Json<Snapshot>> {
        home::at_home(&player, &session, |home| async {
            let room = home.room;
            let message = garden::lift(home, input.id).await?;
            live::owner_changed(&player, room).await?;
            Ok(message)
        })
        .await
    }
}

pub mod transplants {
    use super::*;

    #[laravel::input]
    #[validate(authenticated)]
    #[serde(deny_unknown_fields)]
    pub struct Transplant {
        #[validate(required, JsonInteger, min_value(1), max_value(9007199254740991_u64))]
        id: u64,
        #[validate(required, JsonInteger, FarmAxis::X)]
        from_x: i16,
        #[validate(required, JsonInteger, FarmAxis::Z)]
        from_z: i16,
        #[validate(required, JsonInteger, FarmAxis::X)]
        x: i16,
        #[validate(required, JsonInteger, FarmAxis::Z)]
        z: i16,
    }

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        Valid(input): Valid<Transplant>,
    ) -> laravel::Result<Json<Snapshot>> {
        let from = Tile {
            x: input.from_x,
            z: input.from_z,
        };
        let to = Tile { x: input.x, z: input.z };
        home::change_plot(player, |home| garden::transplant(home, input.id, from, to)).await
    }
}

pub mod watering {
    use super::*;

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        Valid(input): Valid<ById>,
    ) -> laravel::Result<Json<Snapshot>> {
        home::change_plot(player, |home| garden::water(home, input.id)).await
    }
}

pub mod harvests {
    use super::*;

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        Valid(input): Valid<ById>,
    ) -> laravel::Result<Json<Snapshot>> {
        home::change_plot(player, |home| garden::harvest(home, input.id)).await
    }
}

pub mod brush {
    use super::*;

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        session: Session,
        Valid(input): Valid<Coordinates>,
    ) -> laravel::Result<Json<Snapshot>> {
        home::at_home(&player, &session, |home| async {
            let room = home.room;
            let message = garden::clear_brush(home, input.tile()).await?;
            if !player.is_demo() {
                live::changed(room).await?;
            }
            Ok(message)
        })
        .await
    }
}

pub mod gathering {
    use super::*;

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        Valid(input): Valid<ById>,
    ) -> laravel::Result<Json<Snapshot>> {
        home::change_plot(player, |home| garden::gather(home, input.id)).await
    }
}

pub mod lanterns {
    use super::*;

    pub async fn store(
        Authenticated(player): Authenticated<User>,
        Valid(input): Valid<ById>,
    ) -> laravel::Result<Json<Snapshot>> {
        home::change_plot(player, |home| garden::light(home, input.id)).await
    }
}
