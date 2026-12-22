mod bootstrap;
mod inspire;
#[cfg(debug_assertions)]
mod local;

use crate::actions::chat;
use crate::jobs::AdvanceHomesteads;
use crate::models::User;
use laravel::schedule::{self, Schedule};

#[schedule::tasks]
fn schedule(schedule: &mut Schedule) {
    schedule.call(User::prune_expired_demos).hourly();
    schedule.call(chat::purge).every_minute();
    schedule
        .job(AdvanceHomesteads)
        .on_connection("database")
        .on_queue("homesteads")
        .every_minute();
}
