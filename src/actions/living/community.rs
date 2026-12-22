use std::collections::BTreeSet;

use laravel::db;
use laravel::time::Timestamp;
use serde::Serialize;

use crate::actions::growth::{GrowingTime, STARTER_RADISH};
use crate::actions::plot::{Footprint, Tile};
use crate::actions::snapshot::PublicPlayer;
use crate::models::{Camp, Crop, CropKind, Landing, Layout, Look};

#[derive(db::FromRow)]
struct Household {
    id: u64,
    owner_id: u64,
    opening: Option<Landing>,
    cabin_level: i16,
    cabin_ready_at: Option<Timestamp>,
    name: String,
    coat: String,
    hat: String,
    skin: String,
    look: Option<Look>,
}

#[derive(Serialize)]
pub struct Member {
    #[serde(skip)]
    pub(crate) home_id: u64,
    #[serde(skip)]
    pub(crate) legacy: bool,
    #[serde(skip)]
    starter_radishes: Vec<u64>,
    player: PublicPlayer,
    pub(super) site: Option<Camp>,
    cabin_level: i16,
    building: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    cabin_started_at: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    cabin_ready_at: Option<i64>,
    entrance: Tile,
    pub(crate) yard: Option<Footprint>,
}

impl Member {
    pub(crate) async fn load(root: u64, layout: Layout) -> laravel::Result<Vec<Self>> {
        let rows = db::query!(
            "SELECT h.id, h.owner_id, h.opening, h.cabin_level, h.cabin_ready_at,
                    u.name, u.coat, u.hat, u.skin, u.look
             FROM homesteads h JOIN users u ON h.owner_id=u.id
             WHERE (h.id={root} OR h.root_id={root}) AND h.packed_at IS NULL
             ORDER BY h.root_id NULLS FIRST, h.id"
        )
        .select_as::<Household>()
        .await?;
        laravel::abort_if(rows.first().is_none_or(|row| row.id != root), 404)?;
        let now = laravel::now().timestamp().as_second();
        Ok(rows
            .into_iter()
            .map(|row| {
                let legacy = row.opening.is_none();
                let starter_radishes = row
                    .opening
                    .as_ref()
                    .map(|o| o.starter_radishes().to_vec())
                    .unwrap_or_default();
                let site = row.opening.as_ref().map_or(Some(Camp::Willow), |o| o.site);
                let started_at = row.opening.as_ref().and_then(|o| o.construction_started_at);
                let building = row.cabin_level == 0 && started_at.is_some();
                let (cabin_started_at, cabin_ready_at) = started_at
                    .zip(row.cabin_ready_at.map(|t| t.as_second()))
                    .filter(|&(start, end)| building && site.is_some() && (start..end).contains(&now))
                    .unzip();
                Self {
                    home_id: row.id,
                    legacy,
                    starter_radishes,
                    player: PublicPlayer::new(row.owner_id, row.name, row.coat, row.hat, row.skin, row.look),
                    site,
                    cabin_level: row.cabin_level,
                    building,
                    cabin_started_at,
                    cabin_ready_at,
                    entrance: site.map_or(crate::actions::opening::sites::BEACH, |s| layout.site(s).entrance),
                    yard: site.map(|s| layout.site(s).yard()),
                }
            })
            .collect())
    }

    pub(crate) fn reserve(&self, me: u64, layout: Layout, tiles: &mut BTreeSet<Tile>) {
        let Some(site) = self.site.map(|id| layout.site(id)) else {
            return;
        };
        tiles.extend(site.clearing().tiles());
        tiles.extend(site.approach());
        if self.home_id != me {
            tiles.extend(site.yard().tiles());
            if !matches!(site.id, Camp::Plot(_)) {
                tiles.extend(site.suggested());
            }
            if self.legacy {
                tiles.extend(
                    Footprint {
                        x: 10,
                        z: 5,
                        width: 8,
                        depth: 5,
                    }
                    .tiles(),
                );
            }
        }
    }
}

#[derive(Serialize)]
pub struct Community {
    role: &'static str,
    founder_id: u64,
    members: Vec<Member>,
}

impl Community {
    pub(crate) fn new(members: Vec<Member>, actor: Option<u64>) -> Self {
        let founder_id = members[0].player.id;
        let role = match actor {
            None => "visitor",
            Some(id) if id == founder_id => "founder",
            Some(_) => "resident",
        };
        Self {
            role,
            founder_id,
            members,
        }
    }

    fn member(&self, home_id: u64) -> &Member {
        self.members
            .iter()
            .find(|m| m.home_id == home_id)
            .expect("loaded household")
    }

    pub(crate) fn attribute<T>(&self, home_id: u64, data: T) -> Attributed<T> {
        Attributed {
            owner_id: Some(self.member(home_id).player.id),
            data,
        }
    }

    pub(crate) fn planting<T>(&self, crop: Crop, view: impl FnOnce(Crop) -> T) -> Attributed<TimedCrop<T>> {
        let member = self.member(crop.homestead_id);
        let starter = crop.kind == CropKind::Radish && member.starter_radishes.contains(&crop.id);
        Attributed {
            owner_id: Some(member.player.id),
            data: TimedCrop {
                crop: view(crop),
                starter,
                growth: starter.then_some(&STARTER_RADISH),
            },
        }
    }
}

#[derive(Serialize)]
pub(crate) struct TimedCrop<T> {
    #[serde(flatten)]
    crop: T,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    starter: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    growth: Option<&'static GrowingTime>,
}

#[derive(Serialize)]
pub struct Attributed<T> {
    owner_id: Option<u64>,
    #[serde(flatten)]
    data: T,
}

impl<T> Attributed<T> {
    pub(crate) fn wild(data: T) -> Self {
        Self { owner_id: None, data }
    }
}
