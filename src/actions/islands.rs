use laravel::db;
use laravel::http::HeaderMap;
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::validation::invalid;
use serde::{Deserialize, Serialize};

use super::{
    chat,
    clock::Clock,
    goals, living, opening,
    snapshot::{PublicPlayer, Snapshot},
    starter,
};
use crate::models::{Homestead, Layout, PlaySession, User, UserPolicy, VisitGrant};

const LAST_OWNED: &str = "last_owned_island";
const SELECTED: &str = "selected_island";

#[derive(Serialize, Deserialize)]
struct Selection {
    owner: u64,
    slot: i16,
    counts: Counts,
}

pub fn session_slot(player: &User, session: &Session) -> i16 {
    session
        .get::<(u64, i16)>(SELECTED)
        .filter(|(owner, _)| *owner == player.id)
        .map_or(1, |(_, slot)| slot)
}

fn selected(player: &User) -> Option<Selection> {
    laravel::context::get_hidden::<Selection>(SELECTED).filter(|s| s.owner == player.id)
}

pub fn current_slot(player: &User) -> i16 {
    selected(player).map_or(1, |s| s.slot)
}

#[derive(Clone, Copy, Serialize, Deserialize)]
pub(super) struct Counts {
    pub island_count: u64,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub shared_count: Option<u64>,
}

#[derive(db::FromRow)]
struct Key {
    code: Option<String>,
    owned: u64,
    shared: u64,
    slots: u64,
}

impl Key {
    async fn load(owner: u64, slot: i16) -> laravel::Result<Self> {
        db::query!(
            "SELECT max(code) FILTER (WHERE slot={slot} AND packed_at IS NULL) AS code,
                count(*) FILTER (WHERE root_id IS NULL) AS owned,
                count(*) FILTER (WHERE root_id IS NOT NULL AND packed_at IS NULL) AS shared,
                count(*) AS slots
             FROM homesteads WHERE owner_id={owner}"
        )
        .select_one_as::<Self>()
        .await?
        .or_abort(500)
    }

    fn counts(&self) -> Counts {
        Counts {
            island_count: self.owned,
            shared_count: (self.shared > 0).then_some(self.shared),
        }
    }
}

pub(super) async fn counts(player: &User) -> laravel::Result<Counts> {
    if let Some(selection) = selected(player) {
        return Ok(selection.counts);
    }
    Ok(Key::load(player.id, 1).await?.counts())
}

pub fn reset(session: &Session) {
    session.forget(SELECTED);
    session.forget(LAST_OWNED);
}

pub fn remember(session: &Session, owner: u64, slot: i16) {
    if slot <= 3 {
        session.put(LAST_OWNED, (owner, slot));
    } else if let Some((id, previous)) = session.get::<(u64, i16)>(SELECTED)
        && id == owner
        && previous <= 3
    {
        session.put(LAST_OWNED, (owner, previous));
    }
    session.put(SELECTED, (owner, slot));
}

pub(super) fn last_owned(session: &Session, owner: u64) -> i16 {
    session
        .get::<(u64, i16)>(LAST_OWNED)
        .filter(|(id, slot)| *id == owner && (1..=3).contains(slot))
        .map_or(1, |(_, slot)| slot)
}

pub(super) fn changed() -> laravel::Error {
    laravel::abort_with(409, "Your island changed in another tab. Reopen the selected island.")
        .with_header("x-hearthstead-session", "changed")
}

// Pin one validated owner/slot pair for the whole request, including its response snapshot.
pub async fn bind(player: &User, session: &Session, headers: &HeaderMap, required: bool) -> laravel::Result<()> {
    let mut slot = session_slot(player, session);
    let mut codes = headers.get_all("x-hearthstead-island").iter();
    let code = codes.next();
    let owner = player.id;
    let key = Key::load(owner, slot).await?;
    if slot > 3 && key.code.is_none() {
        if required || code.is_some() {
            return Err(changed());
        }
        slot = last_owned(session, owner);
        remember(session, owner, slot);
    }
    let matches = match code {
        Some(header) => {
            codes.next().is_none()
                && key
                    .code
                    .as_ref()
                    .is_some_and(|selected| selected.as_bytes() == header.as_bytes())
        }
        // A stale tab can still show a packed camp after another tab resyncs to the only owned save.
        None => !required || key.slots <= 1,
    };
    if !matches {
        return Err(changed());
    }
    laravel::context::add_hidden(
        SELECTED,
        Selection {
            owner,
            slot,
            counts: key.counts(),
        },
    );
    Ok(())
}

#[derive(Serialize)]
pub struct Islands {
    islands: Vec<Summary>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    shared: Vec<Shared>,
}

#[derive(Serialize)]
struct Summary {
    slot: i16,
    code: String,
    name: String,
    selected: bool,
    phase: opening::Phase,
    construction_rate: i16,
    crop_rate: i16,
    animal_rate: i16,
    coins: i32,
    level: usize,
    cabin_level: i16,
}

#[derive(Serialize)]
struct Shared {
    #[serde(flatten)]
    summary: Summary,
    founder: PublicPlayer,
    site: crate::models::Camp,
}

impl Summary {
    fn new(home: Homestead, slot: i16) -> Self {
        Self {
            slot: home.slot,
            selected: home.slot == slot,
            phase: home.phase(),
            level: home.progression().level,
            construction_rate: home.construction_rate,
            crop_rate: home.crop_rate,
            animal_rate: home.animal_rate,
            coins: home.coins,
            cabin_level: home.cabin_level,
            code: home.code,
            name: home.name,
        }
    }
}

pub async fn list(player: &User) -> laravel::Result<Islands> {
    player.authorize(UserPolicy::manage_islands, ()).await?;
    let slot = current_slot(player);
    db::transaction(async |_| {
        let owner = player.id;
        let root_ids =
            db::query!("SELECT COALESCE(root_id,id) FROM homesteads WHERE owner_id={owner} AND packed_at IS NULL")
                .select_as::<u64>()
                .await?;
        if root_ids.is_empty() {
            return Ok(Islands {
                islands: vec![],
                shared: vec![],
            });
        }
        let roots = living::lock_roots(&root_ids).await?;
        let hosts = User::query()
            .filter(User::id.is_in(roots.iter().map(|h| h.owner_id).collect::<Vec<_>>()))
            .get()
            .await?;
        let homes = Homestead::query()
            .filter(Homestead::owner_id.eq(player.id) & Homestead::packed_at.is_null())
            .filter(Homestead::root_id.is_in(&root_ids) | Homestead::id.is_in(&root_ids))
            .order_by(Homestead::slot)
            .lock_for_update()
            .get()
            .await?;
        let now = Clock::read().now;
        let mut islands = Vec::new();
        let mut shared = Vec::new();
        for mut home in homes {
            opening::complete_cabin(&mut home, now).await?;
            if let Some(id) = home.root_id {
                let root = roots.iter().find(|root| root.id == id).or_abort(409)?;
                let founder = hosts.iter().find(|host| host.id == root.owner_id).or_abort(409)?;
                home.name.clone_from(&root.name);
                shared.push(Shared {
                    founder: founder.into(),
                    site: home.camp().or_abort(500)?.id,
                    summary: Summary::new(home, slot),
                });
            } else {
                islands.push(Summary::new(home, slot));
            }
        }
        Ok(Islands { islands, shared })
    })
    .await
}

pub struct NewIsland {
    pub layout: Layout,
    pub character_pending: bool,
    pub name: String,
    pub construction_rate: i16,
    pub crop_rate: i16,
    pub animal_rate: i16,
}

impl NewIsland {
    pub async fn create(self, owner: &User, slot: i16) -> laravel::Result<()> {
        let mut opening = self.layout.landing();
        opening.character_pending = self.character_pending;
        let home = create!(Homestead {
            owner_id: owner.id,
            slot,
            name: self.name,
            code: laravel::str::random(12).to_ascii_uppercase(),
            construction_rate: self.construction_rate,
            crop_rate: self.crop_rate,
            animal_rate: self.animal_rate,
            layout: self.layout,
            opening,
            cabin_level: 0,
            coins: 0,
            goals: goals::starter(),
            ..
        })
        .await?;
        starter::island(&home).await
    }
}

pub async fn choose(player: User, session: &Session, slot: i16, new: Option<NewIsland>) -> laravel::Result<Snapshot> {
    player.authorize(UserPolicy::manage_islands, ()).await?;
    let account = db::transaction(async |_| {
        if !player.waiting_for_island {
            let source = living::selected_root(&player).await?;
            living::lock_root(source).await?;
            laravel::abort_if(living::selected_root(&player).await? != source, 403)?;
        }
        // Serialize slot allocation even when the requested row doesn't exist yet.
        let mut account = User::query()
            .filter(User::id.eq(player.id))
            .lock_for_update()
            .first_or_fail()
            .await?;
        laravel::abort_if(account.password != player.password, 401)?;
        if account.waiting_for_island != player.waiting_for_island {
            return Err(changed());
        }
        if VisitGrant::current(&player, session).await?.is_some() {
            laravel::abort!(403, "Leave your visit before changing islands.");
        }
        let exists = Homestead::query()
            .filter(Homestead::owner_id.eq(player.id) & Homestead::slot.eq(slot) & Homestead::packed_at.is_null())
            .exists()
            .await?;
        match new {
            Some(_) if exists || (slot == 1 && !account.waiting_for_island) => {
                invalid!(slot => "That save slot already holds an island.")
            }
            Some(_) if account.waiting_for_island && slot != 1 => {
                invalid!(slot => "Start your first island in slot 1.")
            }
            Some(new) if account.waiting_for_island && new.layout != Layout::Valley => {
                invalid!(layout => "Choose Valley for your first island.")
            }
            Some(new) => {
                new.create(&account, slot).await?;
                if account.waiting_for_island {
                    update!(account {
                        waiting_for_island: false
                    })
                    .await?;
                }
            }
            None if !exists && slot > 3 => invalid!(slot => "Choose an active resident island."),
            None if !exists => laravel::abort!(404, "That island isn't in your saves."),
            None => {}
        }
        Ok(account)
    })
    .await?;
    activate(account, session, slot).await
}

pub(super) async fn activate(player: User, session: &Session, slot: i16) -> laravel::Result<Snapshot> {
    let owner = player.id;
    let previous = session_slot(&player, session);
    let counts = Key::load(owner, slot).await?.counts();
    laravel::context::add_hidden(SELECTED, Selection { owner, slot, counts });
    let snapshot = Snapshot::load(player).await?;
    if previous != slot {
        chat::leave(owner).await?;
        update!(PlaySession::query().filter(PlaySession::user_id.eq(owner)) { active_slot: Some(slot) }).await?;
    }
    remember(session, owner, slot);
    Ok(snapshot)
}
