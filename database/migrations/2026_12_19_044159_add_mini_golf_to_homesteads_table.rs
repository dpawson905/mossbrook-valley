use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("homesteads", |table| {
            table.jsonb("mini_golf").default(db::raw!("'{{}}'::jsonb"));
        })
        .await?;
    tx.query(
        "ALTER TABLE placed_objects DROP CONSTRAINT placed_objects_production,
         ADD CONSTRAINT placed_objects_production CHECK (
            (work_started_at IS NULL AND work_ready_at IS NULL AND NOT work_pending AND lumber_quantity = 0)
            OR (work_started_at IS NOT NULL AND work_ready_at IS NOT NULL AND work_started_at < work_ready_at
                AND ((kind IN ('barn', 'coop', 'greenhouse', 'lumber_yard', 'mini_golf') AND lumber_quantity = 0)
                    OR (kind = 'lumber_yard' AND lumber_quantity BETWEEN 1 AND 24)))
        )",
    )
    .statement()
    .await?;
    Ok(())
}
