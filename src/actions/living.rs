mod community;
pub mod invitations;
mod moving;
pub use moving::{Preview, join, preview};
pub mod packing;

pub(super) use community::{Attributed, Community, Member, TimedCrop};

use laravel::db;
use laravel::prelude::Session;

use super::islands;
use crate::models::{Homestead, User, VisitGrant};

async fn at_home(player: &User, session: &Session) -> laravel::Result<()> {
    laravel::abort_if(!player.is_registered(), 403)?;
    if VisitGrant::current(player, session).await?.is_some() {
        laravel::abort!(403, "Leave your visit before changing households.");
    }
    Ok(())
}

impl Homestead {
    // Copy only shared display and routing fields onto the request's private model.
    pub(super) fn on_island(&mut self, root: &Self) {
        self.room = root.room;
        self.layout = root.layout;
        self.name.clone_from(&root.name);
        self.privacy.clone_from(&root.privacy);
        self.bin.clone_from(&root.bin);
        self.bin_revision = root.bin_revision;
        self.cleared_brush.clone_from(&root.cleared_brush);
        self.fish_returns.clone_from(&root.fish_returns);
    }
}

pub(super) async fn selected_root(player: &User) -> laravel::Result<u64> {
    let owner = player.id;
    let slot = islands::current_slot(player);
    db::query!(
        "SELECT COALESCE(root_id, id) FROM homesteads WHERE owner_id = {owner} AND slot = {slot} AND packed_at IS NULL"
    )
    .select_one_as::<u64>()
    .await?
    .ok_or_else(|| {
        if slot > 3 {
            islands::changed()
        } else {
            laravel::abort_with(404, "Start your homestead first.")
        }
    })
}

pub(super) async fn lock_root(id: u64) -> laravel::Result<Homestead> {
    Homestead::query()
        .filter(Homestead::id.eq(id) & Homestead::root_id.is_null())
        .lock_for_update()
        .first_or_fail()
        .await
}

pub(super) async fn lock_roots(ids: &[u64]) -> laravel::Result<Vec<Homestead>> {
    Homestead::query()
        .filter(Homestead::id.is_in(ids) & Homestead::root_id.is_null())
        .order_by(Homestead::id)
        .lock_for_update()
        .get()
        .await
}
