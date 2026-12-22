pub mod animals;
pub mod building;
pub mod catalog;
pub mod chat;
pub mod clock;
pub mod crafting;
pub mod donations;
pub mod favors;
pub mod fishing;
pub mod garden;
pub mod glen;
pub mod goals;
pub mod growth;
pub mod helper;
pub mod interior;
pub mod inventory;
pub mod invitations;
pub mod islands;
pub mod live;
pub mod living;
pub mod merchant;
pub mod mini_golf;
pub mod opening;
pub mod plot;
pub mod production;
pub mod security;
pub mod snapshot;
pub mod starter;
pub mod treasure;
pub mod undo;
pub mod visits;
pub mod workshop;

use laravel::prelude::*;

use crate::models::{Homestead, HomesteadPolicy, User};

// Call inside the transaction, before reading the plot or any inventory stacks.
pub async fn lock_home(player: &User) -> laravel::Result<Homestead> {
    Ok(lock_and_advance(player).await?.0)
}

async fn lock_and_advance(player: &User) -> laravel::Result<(Homestead, clock::Clock)> {
    let root_id = living::selected_root(player).await?;
    let mut root = living::lock_root(root_id).await?;
    let (residents, time) = advance_island(&mut root, player).await?;
    let slot = islands::current_slot(player);
    let home = if slot <= 3 {
        root
    } else {
        let mut resident = residents
            .into_iter()
            .find(|h| h.owner_id == player.id && h.slot == slot)
            .ok_or_else(islands::changed)?;
        resident.on_island(&root);
        resident
    };
    player.ensure_active()?;
    player.authorize(HomesteadPolicy::update, &home).await?;
    Ok((home, time))
}

// The founder row serializes every outdoor mutation. Lock households only after it,
// including when catch-up is triggered by a visitor rather than a resident.
async fn advance_island(root: &mut Homestead, viewer: &User) -> laravel::Result<(Vec<Homestead>, clock::Clock)> {
    let mut residents = Homestead::query()
        .filter(Homestead::root_id.eq(root.id) & Homestead::packed_at.is_null())
        .order_by(Homestead::id)
        .lock_for_update()
        .get()
        .await?;
    let time = clock::Clock::read();
    let mut ids = Vec::with_capacity(1 + residents.len());
    let mut collect = false;
    for home in std::iter::once(&mut *root).chain(&mut residents) {
        ids.push(home.id);
        collect |= home.kit_collect;
        home.restore_starter_soil().await?;
        goals::include_new_goals(home).await?;
        opening::complete_cabin(home, time.now).await?;
    }
    let kit_watered = clock::advance(&ids, time.now).await?;
    let collected = collect && helper::collect(&ids, time.now).await?;
    if (kit_watered || collected)
        && let Some(home) = std::iter::once(root)
            .chain(&mut residents)
            .find(|h| h.owner_id == viewer.id && h.kit_hired_at.is_some())
    {
        home.refresh().await?;
    }
    Ok((residents, time))
}
