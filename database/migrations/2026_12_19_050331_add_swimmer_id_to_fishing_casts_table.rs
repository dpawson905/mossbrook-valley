use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("homesteads", |table| {
            table.jsonb("fish_returns").default(db::raw!("'{{}}'::jsonb"));
        })
        .await?;
    tx.schema()
        .alter("fishing_casts", |table| {
            table.integer("swimmer_id").nullable();
        })
        .await?;
    // NULL preserves existing lines. Only an explicit empty cast has no fish.
    tx.query(
        "ALTER TABLE fishing_casts
         ALTER COLUMN species DROP NOT NULL,
         ALTER COLUMN length_cm DROP NOT NULL,
         ADD CONSTRAINT fishing_cast_target CHECK (
            (swimmer_id IS NOT DISTINCT FROM 0 AND NOT bites AND species IS NULL AND length_cm IS NULL)
            OR ((swimmer_id IS NULL OR swimmer_id > 0) AND species IS NOT NULL AND length_cm IS NOT NULL)
         )",
    )
    .statement()
    .await?;
    Ok(())
}
