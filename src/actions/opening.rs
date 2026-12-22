pub mod sites;
pub mod survey;

use laravel::db;
use laravel::model::{create, update};
use laravel::prelude::Session;
use laravel::time::{Dates, Timestamp, ToSpan};
use laravel::validation::invalid;
use serde::Serialize;

use super::catalog::{CABIN_SIZE, cost};
use super::plot::{Footprint, Plot, Tile, terrain::HOME};
use super::{clock::Clock, growth::STARTER_RADISH, inventory, live, lock_home, snapshot::Snapshot};
use crate::models::{Camp, Cost, Homestead, Landing, Layout, ObjectKind, PlacedObject, StarterSoil, User, VisitGrant};
use sites::{BEACH, BEACH_CHEST, SALVAGE, Site, WRECK};

const CABIN: Cost = cost(30, 12, 0, 60);
const KIT: &[&str] = &["axe", "knife", "line", "cord", "sail", "chest"];
const FERRY_KIT: &[&str] = &["axe", "knife", "line", "cord", "canvas", "chest"];
pub(super) const SEEDS: [(&str, i32); 7] = [
    ("radish_seed", 4),
    ("carrot_seed", 6),
    ("turnip_seed", 4),
    ("strawberry_seed", 2),
    ("pumpkin_seed", 2),
    ("sunflower_seed", 2),
    ("lavender_seed", 2),
];

#[derive(Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Phase {
    Legacy,
    Cinematic,
    Salvage,
    Camp,
    Workbench,
    Free,
    Building,
    Settled,
}

#[derive(Serialize)]
pub struct Opening {
    phase: Phase,
    #[serde(flatten)]
    landing: Landing,
    #[serde(skip_serializing_if = "Option::is_none")]
    starter_radish_seconds: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    starter_radishes_remaining: Option<usize>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    harvest_rewards: bool,
    construction_ready_at: Option<i64>,
    kit: &'static [&'static str],
    sites: Vec<Site>,
    #[serde(skip_serializing_if = "Option::is_none")]
    survey: Option<survey::Survey>,
    #[serde(skip_serializing_if = "Option::is_none")]
    wreck: Option<Footprint>,
    #[serde(skip_serializing_if = "Option::is_none")]
    salvage: Option<Tile>,
    cabin_cost: Cost,
    construction_seconds: i64,
}

impl Opening {
    pub(super) fn garden(&self) -> Option<Tile> {
        self.sites
            .iter()
            .find(|s| Some(s.id) == self.landing.site)
            .map(|site| site.garden)
    }
}

impl Landing {
    pub(super) fn equipped(now: Timestamp, layout: Layout) -> Self {
        Self {
            cinematic_finished_at: Some(now.as_second()),
            salvaged_at: Some(now.as_second()),
            starter_soil: (layout == Layout::Valley).then_some(StarterSoil::Granted(Vec::new())),
            ..Self::default()
        }
    }
}

impl Layout {
    pub(super) fn landing(self) -> Landing {
        match self {
            Self::Classic => Landing::default(),
            Self::Valley => Landing::equipped(Clock::read().now, self),
        }
    }
}

impl Homestead {
    pub fn phase(&self) -> Phase {
        match &self.opening {
            None => Phase::Legacy,
            Some(state) if state.cinematic_finished_at.is_none() => Phase::Cinematic,
            Some(state) if state.salvaged_at.is_none() => Phase::Salvage,
            Some(state) if state.site.is_none() => Phase::Camp,
            Some(state) if !state.tutorial_complete => Phase::Workbench,
            Some(_) if self.cabin_level > 0 => Phase::Settled,
            Some(_) if self.cabin_ready_at.is_some() => Phase::Building,
            Some(_) => Phase::Free,
        }
    }

    pub(super) fn harvest_rewards(&self) -> bool {
        matches!(
            self.opening.as_ref().and_then(|o| o.starter_soil.as_ref()),
            Some(StarterSoil::Granted(_))
        )
    }

    pub(super) fn opening_view(&self, plot: &Plot) -> Option<Opening> {
        let mut landing = self.opening.clone()?;
        landing.starter_soil = None;
        let remaining = self.starter_radishes_remaining();
        Some(Opening {
            phase: self.phase(),
            starter_radish_seconds: (remaining > 0).then_some(STARTER_RADISH.duration_seconds),
            starter_radishes_remaining: (self.layout == Layout::Valley).then_some(remaining),
            harvest_rewards: self.harvest_rewards(),
            construction_ready_at: self.cabin_ready_at.map(|end| end.as_second()),
            kit: match self.layout {
                Layout::Valley => FERRY_KIT,
                Layout::Classic if landing.salvaged_at.is_some() => KIT,
                Layout::Classic => &[],
            },
            landing,
            survey: if self.phase() == Phase::Camp {
                plot.camp_survey()
            } else {
                None
            },
            sites: if let Some(site) = self.camp().filter(|s| matches!(s.id, Camp::Plot(_))) {
                vec![site.suggestions(self, plot)]
            } else {
                self.layout
                    .sites()
                    .iter()
                    .map(|site| {
                        if self.layout == Layout::Valley || self.root_id.is_some() || plot.members.len() > 1 {
                            site.with_wood(plot)
                        } else {
                            *site
                        }
                    })
                    .collect()
            },
            wreck: (self.layout == Layout::Classic).then_some(WRECK),
            salvage: (self.layout == Layout::Classic).then_some(SALVAGE),
            cabin_cost: CABIN,
            construction_seconds: self.build_seconds(),
        })
    }

    fn build_seconds(&self) -> i64 {
        // An existing build keeps its original schedule, even after a balance change.
        if let (Some(start), Some(end)) = (
            self.opening
                .as_ref()
                .and_then(|opening| opening.construction_started_at),
            self.cabin_ready_at,
        ) {
            return end.as_second() - start;
        }
        self.construction_seconds(CABIN_SIZE)
    }

    pub(super) fn camp(&self) -> Option<Site> {
        self.opening.as_ref()?.site.map(|id| self.layout.site(id))
    }

    pub(super) fn spawn(&self) -> Tile {
        if self.opening.is_none() {
            HOME
        } else {
            self.camp().as_ref().map_or(BEACH, Site::spawn)
        }
    }

    pub fn salvaged(&self) -> bool {
        self.opening.as_ref().is_none_or(|state| state.salvaged_at.is_some())
    }

    pub fn building_unlocked(&self) -> bool {
        self.opening.as_ref().is_none_or(|state| state.tutorial_complete)
    }

    pub fn require_kit(&self) -> laravel::Result<()> {
        if !self.salvaged() {
            invalid!(opening => "Search the wreck on the south beach for your tools first.");
        }
        Ok(())
    }

    pub fn require_bench(&self) -> laravel::Result<()> {
        self.require_kit()?;
        if !self.building_unlocked() {
            if self.camp().is_none() {
                invalid!(opening => "Choose a campsite and pitch your tent first.");
            }
            invalid!(opening => "Gather 12 wood and build your first workbench.");
        }
        Ok(())
    }

    pub fn require_cabin(&self) -> laravel::Result<()> {
        if self.cabin_level == 0 {
            invalid!(opening => "Finish building your cabin first.");
        }
        Ok(())
    }
}

pub enum Step {
    Finish,
    Salvage,
    Pitch(Camp),
    Move { from: Camp, site: Camp },
    Build,
}

pub async fn scout(player: &User, session: &Session) -> laravel::Result<survey::Survey> {
    db::transaction(async |_| {
        let home = lock_home(player).await?;
        if VisitGrant::current(player, session).await?.is_some() {
            laravel::abort!(403, "Return to your island first.");
        }
        if !matches!(home.phase(), Phase::Workbench | Phase::Free) || home.layout != Layout::Valley {
            invalid!(site => "You can move a tent until cabin construction begins.");
        }
        let mut plot = Plot::shared(&home).await?;
        plot.lift_camp()?;
        let Some(survey) = plot.available_sites(Some(&home)) else {
            invalid!(site => "This island uses fixed clearings.");
        };
        Ok(survey)
    })
    .await
}

pub async fn progress(player: User, session: &Session, step: Step) -> laravel::Result<Snapshot> {
    let message = db::transaction(async |_| {
        let mut home = lock_home(&player).await?;
        if VisitGrant::current(&player, session).await?.is_some() {
            laravel::abort!(403, "Return to your island first.");
        }
        let phase = home.phase();
        let Some(mut opening) = home.opening.clone() else {
            invalid!(opening => "This homestead is already established.");
        };
        let now = Clock::read().now;
        let mut cabin_ready_at = home.cabin_ready_at;
        let message = match (phase, step) {
            (Phase::Cinematic, Step::Finish) => {
                opening.cinematic_finished_at = Some(now.as_second());
                "Search the wreck for anything you can use."
            }
            (Phase::Salvage, Step::Salvage) => {
                inventory::credit_many(&home, SEEDS).await?;
                place_fixed(home.id, ObjectKind::Chest, BEACH_CHEST).await?;
                opening.salvaged_at = Some(now.as_second());
                "You found tools, fishing line, cord, a sail, seeds and a chest. Choose a place to camp."
            }
            (Phase::Camp, Step::Pitch(id)) => {
                pitch(&home, &home.layout.site(id)).await?;
                opening.character_pending = false;
                opening.site = Some(id);
                "Tent pitched. Your chest is by the entrance. Gather 12 wood for a workbench."
            }
            (Phase::Workbench | Phase::Free, Step::Move { from, site }) => {
                if opening.site != Some(from) || home.layout != Layout::Valley || !matches!(site, Camp::Plot(_)) {
                    invalid!(site => "Check your current tent and choose another spot on the map.");
                }
                move_camp(&home, &home.layout.site(site)).await?;
                opening.site = Some(site);
                "Your tent and chest have moved. Everything else is where you left it."
            }
            (Phase::Free, Step::Build) => {
                inventory::spend(&mut home, CABIN).await?;
                opening.construction_started_at = Some(now.as_second());
                cabin_ready_at = Some(now.plus(home.build_seconds().seconds()));
                "Your cabin is underway. You can keep using your tent and chest."
            }
            _ => invalid!(opening => "That step isn't available. Check your current island progress."),
        };
        update!(home {
            opening,
            cabin_ready_at
        })
        .await?;
        if phase != Phase::Cinematic {
            live::owner_changed(&player, home.room).await?;
        }
        Ok(message)
    })
    .await?;
    let mut snapshot = Snapshot::load(player).await?;
    snapshot.message = Some(message.to_owned());
    Ok(snapshot)
}

async fn move_camp(home: &Homestead, site: &Site) -> laravel::Result<()> {
    let mut plot = Plot::shared(home).await?;
    let (tent, chest) = plot.lift_camp()?;
    plot.check_site(site, Some(home))?;
    // Keep shifted brush off the two origins until the saved pieces have moved.
    plot.reserve([Tile { x: tent.x, z: tent.z }, Tile { x: chest.x, z: chest.z }]);
    plot.clear_foundation(home, site).await?;
    let mut pieces = [(tent, site.origin), (chest, site.chest)];
    if (site.origin.x, site.origin.z) == (pieces[1].0.x, pieces[1].0.z) {
        pieces.swap(0, 1);
    }
    for (mut object, tile) in pieces {
        update!(object { x: tile.x, z: tile.z }).await?;
    }
    Ok(())
}

async fn pitch(home: &Homestead, site: &Site) -> laravel::Result<()> {
    let mut plot = Plot::shared(home).await?;
    if matches!(site.id, Camp::Plot(_)) {
        plot.check_camp(site)?;
        plot.clear_foundation(home, site).await?;
    } else if site.clearing().tiles().any(|tile| plot.occupied(tile).is_some()) {
        invalid!(site => "There isn't room to pitch a tent here.");
    }
    let mut chest = PlacedObject::query()
        .filter(PlacedObject::homestead_id.eq(home.id) & PlacedObject::kind.eq(ObjectKind::Chest))
        .first_or_fail()
        .await?;
    update!(chest {
        x: site.chest.x,
        z: site.chest.z
    })
    .await?;
    place_tent(home.id, site).await
}

pub(super) async fn place_tent(homestead_id: u64, site: &Site) -> laravel::Result<()> {
    create!(PlacedObject {
        homestead_id,
        kind: ObjectKind::Tent,
        x: site.origin.x,
        z: site.origin.z,
        width: CABIN_SIZE.0,
        depth: CABIN_SIZE.1
    })
    .await?;
    Ok(())
}

pub(super) async fn place_fixed(homestead_id: u64, kind: ObjectKind, tile: Tile) -> laravel::Result<()> {
    create!(PlacedObject {
        homestead_id,
        kind,
        x: tile.x,
        z: tile.z
    })
    .await?;
    Ok(())
}

// A construction deadline stays in the save as history. Only a level-zero cabin can complete.
pub(super) async fn complete_cabin(home: &mut Homestead, now: Timestamp) -> laravel::Result<()> {
    if home.cabin_level != 0 || home.cabin_ready_at.is_none_or(|end| end > now) {
        return Ok(());
    }
    let Some(site) = home.camp() else {
        laravel::abort!(500);
    };
    let tent = PlacedObject::query()
        .filter(PlacedObject::homestead_id.eq(home.id) & PlacedObject::kind.eq(ObjectKind::Tent))
        .filter(PlacedObject::x.eq(site.origin.x) & PlacedObject::z.eq(site.origin.z));
    let replaced = update!(tent {
        kind: ObjectKind::Cabin
    })
    .await?;
    laravel::abort_if(replaced != 1, 500)?;
    place_fixed(home.id, ObjectKind::Mailbox, site.mailbox).await?;
    update!(home { cabin_level: 1 }).await?;
    if home.packed_at.is_none() {
        live::construction_changed(home).await?;
    }
    Ok(())
}
