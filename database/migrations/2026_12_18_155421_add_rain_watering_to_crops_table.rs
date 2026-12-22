use laravel::db::{self, Transaction, col};

use crate::actions::clock::Clock;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("crops", |table| {
            table.timestamp("rain_due_at").nullable();
            table.boolean("rain_watered").default(false);
            table.check(
                "crops_pending_rain",
                col("rain_due_at").is_null() | col("watered").eq(false),
            );
            table.check(
                "crops_rain_watered",
                col("rain_watered").eq(false) | col("watered").eq(true),
            );
        })
        .await?;

    schedule_existing(tx).await?;
    tx.query("CREATE INDEX crops_due_rain ON crops (rain_due_at, homestead_id) WHERE rain_due_at IS NOT NULL")
        .statement()
        .await?;
    Ok(())
}

async fn schedule_existing(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    let rain = Clock::read().first_rain();
    db::query!(
        tx,
        "UPDATE crops SET rain_due_at = {rain} WHERE NOT watered AND NOT ripe AND ready_at > {rain}"
    )
    .update()
    .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::Crop;
    use laravel::model::update;
    use laravel::testing::prelude::*;
    use laravel::time::Timestamp;

    #[laravel::test(app = crate::testing::create)]
    async fn rollout_skips_past_rain_and_crops_that_ripen_before_the_next_shower(
        app: Application,
    ) -> laravel::Result<()> {
        crate::testing::sunny_start(&app);
        let start = Clock::read().now.as_second();
        let owner = crate::models::User::factory().create().await?;
        app.post("/game/session")
            .acting_as(&owner)
            .json(json!({}))
            .await
            .assert_ok();
        update!(Crop::query().filter(Crop::rain_due_at.is_not_null()) { rain_due_at: None::<Timestamp> }).await?;

        // The 00:40 shower was before rollout. The next one starts at 03:20.
        app.travel(2.hours());
        db::transaction(async |tx| schedule_existing(tx).await).await?;
        let flower = |z| Crop::query().filter(Crop::x.eq(16) & Crop::z.eq(z)).first_or_fail();
        let early = flower(5).await?;
        let late = flower(6).await?;
        assert_eq!(early.ready_at.as_second(), start + 3 * 3600);
        assert!(early.rain_due_at.is_none());
        assert!(!late.watered);
        assert_eq!(late.rain_due_at.unwrap().as_second(), start + 200 * 60);

        app.travel(2.hours());
        app.job(crate::jobs::AdvanceHomesteads).await.assert_succeeded();
        let early = flower(5).await?;
        let late = flower(6).await?;
        assert!(early.ripe && !early.watered);
        assert!(late.ripe && late.rain_watered);
        assert_eq!(late.ready_at.as_second(), start + 200 * 60);
        Ok(())
    }
}
