use laravel::validation::invalid;
use serde::Serialize;

use super::sites::Site;
use crate::actions::plot::{
    Plot, Tile,
    terrain::{DEPTH, WIDTH},
};
use crate::models::{Camp, Homestead, Layout, ObjectKind};

const SEPARATION: i16 = 16;
pub(in crate::actions) const HOUSEHOLDS: usize = 6;

/// Runs of valid foundation origins. The same test runs again under the island lock on confirmation.
#[derive(Serialize)]
pub struct Survey {
    separation: i16,
    homes: Vec<Tile>,
    rows: Vec<[i16; 3]>,
}

struct Ground {
    previous: Option<Tile>,
    homes: Vec<Tile>,
    occupied: Vec<bool>,
    private: Vec<bool>,
}

fn index(t: Tile) -> usize {
    (t.z * WIDTH + t.x) as usize
}

impl Ground {
    fn read(plot: &Plot, moving: Option<&Homestead>) -> Self {
        let owner = moving.map(|h| h.id);
        let mut private = vec![false; (WIDTH * DEPTH) as usize];
        let mut occupied = private.clone();
        let homes = plot
            .members
            .iter()
            .filter_map(|m| m.yard)
            .map(|yard| Tile {
                x: yard.x + 2,
                z: yard.z + 2,
            })
            .collect();
        let banks = plot
            .terrain
            .creek_tiles()
            .flat_map(|Tile { x, z }| [(1, 0), (-1, 0), (0, 1), (0, -1)].map(|(dx, dz)| Tile { x: x + dx, z: z + dz }));
        // The curved river can cut through the outer corners of a dry tile.
        for t in plot.reservations().iter().copied().chain(banks) {
            if (0..WIDTH).contains(&t.x) && (0..DEPTH).contains(&t.z) {
                occupied[index(t)] = true;
            }
        }
        for obj in &plot.objects {
            let wild = obj.wild();
            let can_move =
                wild && matches!(
                    obj.kind,
                    ObjectKind::Weed | ObjectKind::Shrub | ObjectKind::FallenTimber
                ) && obj.created_at == obj.updated_at
                    && obj.rotation == 0;
            for tile in obj.footprint().tiles() {
                if !can_move {
                    occupied[index(tile)] = true;
                }
                if !wild && Some(obj.homestead_id) != owner {
                    private[index(tile)] = true;
                }
            }
        }
        for (tile, household) in plot
            .crops
            .iter()
            .map(|c| (Tile { x: c.x, z: c.z }, c.homestead_id))
            .chain(plot.animals.iter().map(|a| (Tile { x: a.x, z: a.z }, a.homestead_id)))
        {
            occupied[index(tile)] = true;
            private[index(tile)] |= Some(household) != owner;
        }
        Self {
            previous: moving.and_then(Homestead::camp).map(|s| s.origin),
            homes,
            occupied,
            private,
        }
    }

    fn refusal(&self, site: &Site) -> Option<&'static str> {
        let Tile { x, z } = site.origin;
        if self.previous == Some(site.origin) {
            return Some("Your tent is already here.");
        }
        let yard = site.yard();
        if yard.x < 0 || yard.z < 0 || yard.x + yard.width > WIDTH || yard.z + yard.depth > DEPTH {
            return Some("Leave room for your yard inside the island boundary.");
        }
        if self
            .homes
            .iter()
            .any(|t| (x - t.x).pow(2) + (z - t.z).pow(2) < SEPARATION.pow(2))
        {
            return Some("Keep at least 16 tiles between homes.");
        }
        // The old named clearings include a couple of approach tiles shared with landmarks.
        if matches!(site.id, Camp::Plot(_))
            && site
                .clearing()
                .tiles()
                .chain(site.approach())
                .any(|t| self.occupied[index(t)])
        {
            return Some("Find level ground with a clear entrance, away from water, trees, rocks and walking routes.");
        }
        yard.tiles()
            .any(|t| self.private[index(t)])
            .then_some("Leave space for existing buildings, animals and gardens.")
    }
}

impl Plot {
    pub(in crate::actions) fn camp_survey(&self) -> Option<Survey> {
        self.available_sites(None)
    }

    pub(super) fn available_sites(&self, moving: Option<&Homestead>) -> Option<Survey> {
        if self.terrain.layout != Layout::Valley {
            return None;
        }
        let ground = Ground::read(self, moving);
        let mut rows = Vec::new();
        if self.members.len() < HOUSEHOLDS {
            for z in 2..=DEPTH - 7 {
                let mut first = None;
                for x in 2..=WIDTH - 7 {
                    let site = Layout::Valley.site(Camp::Plot((x as u8, z as u8)));
                    if ground.refusal(&site).is_none() {
                        first.get_or_insert(x);
                    } else if let Some(left) = first.take() {
                        rows.push([z, left, x - 1]);
                    }
                }
            }
        }
        Some(Survey {
            separation: SEPARATION,
            homes: ground.homes,
            rows,
        })
    }

    pub(in crate::actions) fn check_camp(&self, site: &Site) -> laravel::Result<()> {
        self.check_site(site, None)
    }

    pub(super) fn check_site(&self, site: &Site, moving: Option<&Homestead>) -> laravel::Result<()> {
        if self.terrain.layout != Layout::Valley {
            invalid!(site => "Pick an open clearing on this older island.");
        }
        if let Some(reason) = Ground::read(self, moving).refusal(site) {
            invalid!(site => reason);
        }
        Ok(())
    }
}

impl Survey {
    pub(in crate::actions) fn has_space(&self) -> bool {
        !self.rows.is_empty()
    }
}
