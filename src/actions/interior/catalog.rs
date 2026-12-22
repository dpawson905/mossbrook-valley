use serde::Serialize;

use crate::actions::plot::Footprint;
use crate::models::{FurnitureKind, FurnitureKind::*, Homestead};

#[derive(Serialize)]
pub(super) struct Listing {
    #[serde(flatten)]
    plan: &'static Plan,
    unlocked: bool,
}

pub(super) fn catalog(home: &Homestead) -> Vec<Listing> {
    let level = home.progression().level;
    PLANS
        .iter()
        .map(|plan| Listing {
            plan,
            unlocked: plan.lock_reason(home, level).is_none(),
        })
        .collect()
}

#[derive(Serialize)]
pub(super) struct Plan {
    id: FurnitureKind,
    pub name: &'static str,
    pub coins: i32,
    width: i16,
    depth: i16,
    required_cabin_level: i16,
    required_level: usize,
    required_goal: Option<&'static str>,
    pub floor: bool,
}

impl FurnitureKind {
    pub(super) fn plan(self) -> &'static Plan {
        PLANS
            .iter()
            .find(|plan| plan.id == self)
            .expect("furniture catalogue entry")
    }
}

#[derive(Debug, thiserror::Error)]
pub(super) enum Locked {
    #[error("Upgrade your cabin to level {0} first.")]
    Cabin(i16),
    #[error("Reach homestead level {0} first.")]
    Homestead(usize),
    #[error("Reel in your first fish to unlock the little stream tank.")]
    FirstCatch,
}

impl Plan {
    pub fn lock_reason(&self, home: &Homestead, level: usize) -> Option<Locked> {
        if home.cabin_level < self.required_cabin_level {
            return Some(Locked::Cabin(self.required_cabin_level));
        }
        if level < self.required_level {
            return Some(Locked::Homestead(self.required_level));
        }
        if let Some(key) = self.required_goal
            && !home
                .goals
                .iter()
                .any(|goal| goal.key == key && goal.progress >= goal.target)
        {
            return Some(Locked::FirstCatch);
        }
        None
    }

    pub fn footprint(&self, x: i16, z: i16, rotation: i16) -> Footprint {
        let (width, depth) = if rotation % 2 == 0 {
            (self.width, self.depth)
        } else {
            (self.depth, self.width)
        };
        Footprint { x, z, width, depth }
    }
}

const fn plan(
    id: FurnitureKind,
    name: &'static str,
    width: i16,
    depth: i16,
    coins: i32,
    required_cabin_level: i16,
    required_level: usize,
) -> Plan {
    Plan {
        id,
        name,
        coins,
        width,
        depth,
        required_cabin_level,
        required_level,
        required_goal: if matches!(id, Aquarium) {
            Some("first_catch")
        } else {
            None
        },
        floor: matches!(id, Rug),
    }
}

const PLANS: &[Plan] = &[
    plan(Bed, "Quilted maple bed", 2, 2, 48, 1, 1),
    plan(Table, "Breakfast table", 2, 1, 26, 1, 1),
    plan(Chair, "Oak chair", 1, 1, 10, 1, 1),
    plan(Fern, "Potted Boston fern", 1, 1, 8, 1, 1),
    plan(Rug, "Braided oval rug", 3, 2, 24, 1, 1),
    plan(Lamp, "Reading lamp", 1, 1, 14, 1, 1),
    plan(Bookcase, "Story shelf", 2, 1, 44, 1, 1),
    plan(Armchair, "Tufted armchair", 1, 1, 36, 1, 1),
    plan(Desk, "Writing desk", 2, 1, 70, 1, 2),
    plan(Sofa, "Cottage settee", 2, 1, 90, 2, 1),
    plan(Aquarium, "Little stream tank", 2, 1, 70, 1, 1),
    plan(Clock, "Grandfather clock", 1, 1, 120, 2, 1),
    plan(Piano, "Upright piano", 2, 1, 160, 3, 1),
    plan(Easel, "Landscape easel", 1, 1, 80, 1, 3),
    plan(Basket, "Knitting basket", 1, 1, 12, 1, 1),
    plan(Bear, "Patchwork bear", 1, 1, 18, 1, 1),
];
