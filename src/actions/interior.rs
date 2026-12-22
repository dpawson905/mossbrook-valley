mod catalog;

use std::collections::BTreeSet;

use laravel::db;
use laravel::model::update;
use laravel::prelude::{OrAbort, Session};
use laravel::str::Uuid;
use laravel::validation::invalid;
use serde::Serialize;

use super::plot::{Footprint, Plot, Tile};
use super::{inventory, snapshot::Snapshot};
use crate::models::{CabinLayout, Cost, Furnishing, FurnitureKind, Homestead, User, VisitGrant};

const WIDTH: i16 = 9;
const DEPTH: i16 = 8;
const LIMIT: usize = 64;
const ENTRANCE: Tile = Tile { x: 4, z: 7 };
const FIREPLACE: [Tile; 2] = [Tile { x: 0, z: 2 }, Tile { x: 0, z: 3 }];
const RESERVED: [Tile; 5] = [
    ENTRANCE,
    Tile { x: 4, z: 6 },
    FIREPLACE[0],
    FIREPLACE[1],
    Tile { x: 1, z: 3 },
];

#[derive(Serialize)]
pub struct Interior {
    width: i16,
    depth: i16,
    entrance: Tile,
    fireplace: [Tile; 2],
    reserved: [Tile; 5],
    limit: usize,
    catalog: Vec<catalog::Listing>,
    #[serde(flatten)]
    layout: CabinLayout,
}

impl Interior {
    pub(super) async fn load(home: &mut Homestead) -> laravel::Result<Self> {
        // Only a null layout needs furnishing. Stored pieces keep their IDs even in an empty room.
        if home.interior.is_none() {
            update!(home {
                interior: CabinLayout::starter()
            })
            .await?;
        }
        Ok(Self {
            width: WIDTH,
            depth: DEPTH,
            entrance: ENTRANCE,
            fireplace: FIREPLACE,
            reserved: RESERVED,
            limit: LIMIT,
            catalog: catalog::catalog(home),
            layout: home.interior.take().expect("furnished cabin"),
        })
    }
}

pub enum Edit {
    Place {
        kind: FurnitureKind,
        x: i16,
        z: i16,
        rotation: i16,
    },
    Move {
        id: Uuid,
        x: i16,
        z: i16,
        rotation: i16,
    },
    Store(Uuid),
}

pub async fn edit(player: User, session: &Session, revision: i64, edit: Edit) -> laravel::Result<Snapshot> {
    db::transaction(async |_| {
        let (mut home, time) = super::lock_and_advance(&player).await?;
        home.require_cabin()?;
        if VisitGrant::current(&player, session).await?.is_some() {
            laravel::abort!(403, "Return home before decorating your cabin.");
        }
        let mut layout = home.interior.take().unwrap_or_else(CabinLayout::starter);
        if revision != layout.revision {
            laravel::abort!(409, "Your cabin has changed. Refresh the room before editing it again.");
        }
        let (message, coins) = layout.apply(edit, &home)?;
        layout.check_floor()?;
        inventory::spend(
            &mut home,
            Cost {
                coins,
                ..Cost::default()
            },
        )
        .await?;
        layout.revision += 1;
        update!(home { interior: layout }).await?;

        let plot = Plot::shared(&home).await?;
        let mut snapshot = Snapshot::read(player, home, time, plot).await?;
        snapshot.message = Some(message);
        Ok(snapshot)
    })
    .await
}

impl Furnishing {
    fn new(kind: FurnitureKind, x: i16, z: i16, rotation: i16) -> Self {
        Self {
            id: laravel::str::uuid(),
            kind,
            x: Some(x),
            z: Some(z),
            rotation,
        }
    }
}

impl CabinLayout {
    fn starter() -> Self {
        use FurnitureKind::*;
        Self {
            revision: 0,
            pieces: vec![
                Furnishing::new(Bed, 6, 0, 0),
                Furnishing::new(Fern, 0, 0, 0),
                Furnishing::new(Rug, 3, 3, 0),
                Furnishing::new(Table, 2, 1, 0),
                Furnishing::new(Chair, 3, 2, 2),
                Furnishing::new(Lamp, 8, 0, 0),
            ],
        }
    }

    fn apply(&mut self, edit: Edit, home: &Homestead) -> laravel::Result<(String, i32)> {
        match edit {
            Edit::Place { kind, x, z, rotation } => {
                let plan = kind.plan();
                if let Some(reason) = plan.lock_reason(home, home.progression().level) {
                    invalid!(kind => reason.to_string());
                }
                if self.pieces.len() >= LIMIT {
                    invalid!(kind => format!("Your cabin already has {LIMIT} pieces, including storage."));
                }
                self.pieces.push(Furnishing::new(kind, x, z, rotation));
                Ok((format!("{} placed for {} coins.", plan.name, plan.coins), plan.coins))
            }
            Edit::Move { id, x, z, rotation } => {
                let piece = self.piece(id)?;
                piece.x = Some(x);
                piece.z = Some(z);
                piece.rotation = rotation;
                Ok((format!("{} in place.", piece.kind.plan().name), 0))
            }
            Edit::Store(id) => {
                let piece = self.piece(id)?;
                if piece.x.is_none() {
                    invalid!(id => "This piece is already in storage.");
                }
                piece.x = None;
                piece.z = None;
                Ok((format!("{} put away.", piece.kind.plan().name), 0))
            }
        }
    }

    fn piece(&mut self, id: Uuid) -> laravel::Result<&mut Furnishing> {
        self.pieces.iter_mut().find(|piece| piece.id == id).or_abort(404)
    }

    fn check_floor(&self) -> laravel::Result<()> {
        let room = Footprint {
            x: 0,
            z: 0,
            width: WIDTH,
            depth: DEPTH,
        };
        let mut floor: BTreeSet<_> = room.tiles().filter(|tile| !FIREPLACE.contains(tile)).collect();
        let mut rugs = BTreeSet::new();
        for piece in &self.pieces {
            let (Some(x), Some(z)) = (piece.x, piece.z) else {
                continue;
            };
            let plan = piece.kind.plan();
            for tile in plan.footprint(x, z, piece.rotation).tiles() {
                if !(0..WIDTH).contains(&tile.x) || !(0..DEPTH).contains(&tile.z) {
                    invalid!(position => "The whole piece needs to fit inside your cabin.");
                }
                if RESERVED.contains(&tile) {
                    invalid!(position => "Keep the doorway, fireplace and their approaches clear.");
                }
                if plan.floor {
                    if !rugs.insert(tile) {
                        invalid!(position => "Rugs cannot overlap each other.");
                    }
                } else if !floor.remove(&tile) {
                    invalid!(position => "Another piece is already here.");
                }
            }
        }

        // Every walkable tile must be reachable from the entrance without crossing a corner.
        floor.remove(&ENTRANCE);
        let mut path = vec![ENTRANCE];
        while let Some(Tile { x, z }) = path.pop() {
            for (x, z) in [(x - 1, z), (x + 1, z), (x, z - 1), (x, z + 1)] {
                let next = Tile { x, z };
                if floor.remove(&next) {
                    path.push(next);
                }
            }
        }
        if !floor.is_empty() {
            invalid!(position => "Leave a walking path from the door to the hearth and every open tile.");
        }
        Ok(())
    }
}
