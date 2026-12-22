use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    // Leave the unique active-household index in place and continue to accept named saves.
    tx.query(
        "ALTER TABLE homesteads DROP CONSTRAINT homesteads_resident_site,
         ADD CONSTRAINT homesteads_resident_site CHECK (
           root_id IS NULL OR COALESCE(opening->>'site','') IN ('willow','grove','heights','pond','summit','cove')
           OR (layout = 'valley' AND COALESCE(opening->>'site','') ~ '^plot-([2-9]|[1-9][0-9]|10[0-4])-([2-9]|[1-8][0-9])$')
         )",
    )
    .statement()
    .await?;
    Ok(())
}
