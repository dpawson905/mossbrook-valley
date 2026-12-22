use laravel::queue::{Queueable, job};

use crate::actions::{
    clock::{self, Clock},
    merchant,
};

#[derive(Queueable)]
pub struct AdvanceHomesteads;

#[job(tries = 3, backoff = 15.seconds())]
impl AdvanceHomesteads {
    pub async fn handle(self) -> laravel::Result<()> {
        let time = Clock::read();
        merchant::current(&time).await?;
        clock::advance_due(time.now).await
    }
}
