pub mod terrain;

use std::borrow::Cow;
use std::collections::BTreeSet;

use super::living::Member;

use laravel::prelude::*;
use laravel::validation::invalid;
use serde::Serialize;

use super::catalog::blueprint;
use crate::models::{Animal, Crop, Homestead, ObjectKind, PlacedObject};

#[derive(Clone, Copy, Eq, Ord, PartialEq, PartialOrd, Serialize)]
pub struct Tile {
    pub x: i16,
    pub z: i16,
}

#[derive(Clone, Copy, Serialize)]
pub struct Footprint {
    pub x: i16,
    pub z: i16,
    pub width: i16,
    pub depth: i16,
}

impl Footprint {
    pub fn single(tile: Tile) -> Self {
        Self {
            x: tile.x,
            z: tile.z,
            width: 1,
            depth: 1,
        }
    }

    pub(super) fn tiles(self) -> impl Iterator<Item = Tile> {
        (self.x..self.x + self.width).flat_map(move |x| (self.z..self.z + self.depth).map(move |z| Tile { x, z }))
    }

    pub(super) fn contains(self, tile: Tile) -> bool {
        (self.x..self.x + self.width).contains(&tile.x) && (self.z..self.z + self.depth).contains(&tile.z)
    }

    pub(super) fn check_bounds(self, home: &Homestead) -> laravel::Result<()> {
        if self.x < 0
            || self.z < 0
            || self.width < 1
            || self.depth < 1
            || self.width > home.width - self.x
            || self.depth > home.depth - self.z
        {
            invalid!(position => "The whole structure needs to fit inside your homestead.");
        }
        Ok(())
    }
}

impl PlacedObject {
    pub(super) fn footprint(&self) -> Footprint {
        Footprint {
            x: self.x,
            z: self.z,
            width: self.width,
            depth: self.depth,
        }
    }

    fn covers(&self, tile: Tile) -> bool {
        self.footprint().contains(tile)
    }

    pub(super) fn wild(&self) -> bool {
        use ObjectKind::*;
        self.build_cost.is_none()
            && matches!(
                self.kind,
                Weed | Shrub | Stone | FallenTimber | Fir | Broadleaf | BerryBush
            )
    }

    pub fn protected_reason(&self, crops: &[Crop]) -> Option<&'static str> {
        use ObjectKind::*;
        if self.under_construction() {
            return Some("Wait for construction to finish before moving or removing this building.");
        }
        if self.has_lumber_order() {
            return Some("Collect the lumber before moving or removing this yard.");
        }
        if let Some(crop) = crops.iter().find(|crop| self.covers(Tile { x: crop.x, z: crop.z })) {
            if self.kind == AppleTree {
                return Some("Transplant the apple tree to move it and keep its fruit growing.");
            }
            if crop.kind.plant().regrowth.is_some() {
                return Some("Transplant this crop or lift the plant between harvests to free the plot.");
            }
            return Some("Harvest the crop before moving or removing its bed.");
        }
        if self.build_cost.is_none() && matches!(self.kind, Path | Coop | Campfire) {
            return Some("Keep the original path, coop and campfire in place.");
        }
        if self.kind != BerryBush && self.gather_yield().is_some() {
            return Some("Gather wild plants and materials to clear them.");
        }
        if self.kind != Soil && blueprint(self.kind).is_none() {
            return Some("This part of your homestead cannot be moved or removed.");
        }
        None
    }
}

pub struct Plot {
    home_id: u64,
    pub(super) terrain: &'static terrain::Terrain,
    reserved: Cow<'static, BTreeSet<Tile>>,
    pub(super) members: Vec<Member>,
    pub objects: Vec<PlacedObject>,
    pub crops: Vec<Crop>,
    pub animals: Vec<Animal>,
    pub(super) packed_animals: Vec<Animal>,
}

impl Plot {
    pub async fn shared(home: &Homestead) -> laravel::Result<Self> {
        let members = Member::load(home.island_id(), home.layout).await?;
        let ids: Vec<_> = members.iter().map(|m| m.home_id).collect();
        let terrain = home.layout.terrain(!members[0].legacy);
        let mut reserved = Cow::Borrowed(&terrain.reserved);
        if members.len() > 1 || home.root_id.is_some() || home.layout == crate::models::Layout::Valley {
            for member in &members {
                member.reserve(home.id, home.layout, reserved.to_mut());
            }
        }
        Self::read(home.id, &ids, members, terrain, reserved).await
    }

    // Historical migration tests read a single household by id.
    #[cfg(test)]
    pub async fn load(home_id: u64) -> laravel::Result<Self> {
        let home = Homestead::find_or_fail(home_id).await?;
        Self::personal(&home).await
    }

    // A packed household's stored coordinates are not part of the shared plot.
    pub(super) async fn personal(home: &Homestead) -> laravel::Result<Self> {
        let home_id = home.id;
        let terrain = home.terrain();
        Self::read(
            home_id,
            &[home_id],
            Vec::new(),
            terrain,
            Cow::Borrowed(&terrain.reserved),
        )
        .await
    }

    async fn read(
        home_id: u64,
        ids: &[u64],
        members: Vec<Member>,
        terrain: &'static terrain::Terrain,
        reserved: Cow<'static, BTreeSet<Tile>>,
    ) -> laravel::Result<Self> {
        let objects = PlacedObject::query()
            .filter(PlacedObject::homestead_id.is_in(ids) & PlacedObject::packed.eq(false))
            .order_by(PlacedObject::id)
            .get()
            .await?;
        let crops = Crop::query()
            .filter(Crop::homestead_id.is_in(ids) & Crop::packed_with.is_null())
            .order_by(Crop::id)
            .get()
            .await?;
        let (animals, packed_animals) = Animal::query()
            .filter(Animal::homestead_id.is_in(ids) & (Animal::packed.eq(false) | Animal::homestead_id.eq(home_id)))
            .order_by(Animal::id)
            .get()
            .await?
            .into_iter()
            .partition(|animal| !animal.packed);
        Ok(Self {
            home_id,
            terrain,
            reserved,
            members,
            objects,
            crops,
            animals,
            packed_animals,
        })
    }

    // Preview a move without touching either saved object or the other households’ land.
    pub(super) fn lift_camp(&mut self) -> laravel::Result<(PlacedObject, PlacedObject)> {
        let mut lift = |kind| -> laravel::Result<PlacedObject> {
            let index = self
                .objects
                .iter()
                .position(|o| o.homestead_id == self.home_id && o.kind == kind)
                .or_abort(409)?;
            Ok(self.objects.swap_remove(index))
        };
        let tent = lift(ObjectKind::Tent)?;
        let chest = lift(ObjectKind::Chest)?;
        self.members.retain(|m| m.home_id != self.home_id);
        self.reserved = Cow::Borrowed(&self.terrain.reserved);
        for member in &self.members {
            member.reserve(self.home_id, self.terrain.layout, self.reserved.to_mut());
        }
        Ok((tent, chest))
    }

    pub(super) fn reserve(&mut self, tiles: impl IntoIterator<Item = Tile>) {
        self.reserved.to_mut().extend(tiles);
    }

    pub(super) fn reservations(&self) -> &BTreeSet<Tile> {
        &self.reserved
    }

    pub fn object_at(&self, tile: Tile) -> Option<&PlacedObject> {
        self.objects.iter().find(|object| object.covers(tile))
    }

    pub fn crop_at(&self, tile: Tile) -> Option<&Crop> {
        self.crops.iter().find(|crop| (crop.x, crop.z) == (tile.x, tile.z))
    }

    fn occupied_tiles(&self) -> impl Iterator<Item = Tile> {
        self.objects
            .iter()
            .flat_map(|object| object.footprint().tiles())
            .chain(self.crops.iter().map(|crop| Tile { x: crop.x, z: crop.z }))
            .chain(self.animals.iter().map(|animal| Tile {
                x: animal.x,
                z: animal.z,
            }))
    }

    // Foreign pieces still block placement, but cannot be lifted.
    pub fn lift(&mut self, id: u64) -> laravel::Result<PlacedObject> {
        let index = self
            .objects
            .iter()
            .position(|object| object.id == id && object.homestead_id == self.home_id)
            .or_abort(404)?;
        let object = self.objects.swap_remove(index);
        if let Some(reason) = object.protected_reason(&self.crops) {
            invalid!(id => reason);
        }
        Ok(object)
    }

    pub fn check_placement(&self, home: &Homestead, area: &Footprint) -> laravel::Result<()> {
        area.check_bounds(home)?;
        for tile in area.tiles() {
            if let Some(reason) = self.blocked(tile) {
                invalid!(position => reason);
            }
        }
        Ok(())
    }

    pub(super) fn opening_near(&self, home: &Homestead, target: Tile) -> Option<Tile> {
        self.space_near(home, target, 1, 1)
    }

    pub(super) fn space_near(&self, home: &Homestead, target: Tile, width: i16, depth: i16) -> Option<Tile> {
        // Expand in walking distance, keeping the original x-then-z tie break.
        for distance in 0..home.width + home.depth {
            for x in (target.x - distance).max(0)..=(target.x + distance).min(home.width - 1) {
                let dz = distance - (x - target.x).abs();
                for z in [target.z - dz, target.z + dz] {
                    let tile = Tile { x, z };
                    if (0..=home.depth - depth).contains(&z)
                        && x + width <= home.width
                        && (Footprint { x, z, width, depth })
                            .tiles()
                            .all(|t| self.blocked(t).is_none())
                    {
                        return Some(tile);
                    }
                }
            }
        }
        None
    }

    pub(super) fn reserved_reason(&self, tile: Tile) -> Option<&'static str> {
        self.reserved
            .contains(&tile)
            .then_some("Leave water, walking routes, ledges and your neighbors' yards clear.")
    }

    pub(super) fn blocked(&self, tile: Tile) -> Option<&'static str> {
        self.reserved_reason(tile).or_else(|| self.occupied(tile))
    }

    pub(super) fn occupied(&self, tile: Tile) -> Option<&'static str> {
        if self.crop_at(tile).is_some() {
            return Some("A crop is growing here. Choose a clear spot.");
        }
        if self.object_at(tile).is_some() {
            return Some("This would overlap another object.");
        }
        if self
            .animals
            .iter()
            .any(|animal| (animal.x, animal.z) == (tile.x, tile.z))
        {
            return Some("An animal is standing here. Choose a clear spot.");
        }
        None
    }
}
