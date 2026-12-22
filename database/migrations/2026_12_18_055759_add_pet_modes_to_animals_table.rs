use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("animals", |table| {
            table.string("mode").length(8).nullable();
            table.timestamp("next_drop_at").nullable().change();
        })
        .await?;
    tx.query(
        "ALTER TABLE animals ADD CONSTRAINT animals_production CHECK (
            (kind IN ('chicken', 'goat') AND mode IS NULL AND next_drop_at IS NOT NULL)
            OR (kind IN ('cat', 'dog') AND mode IS NOT NULL AND mode IN ('roam', 'follow')
                AND next_drop_at IS NULL AND available = 0)
        )",
    )
    .statement()
    .await?;
    tx.query(
        "CREATE UNIQUE INDEX animals_one_pet_per_kind ON animals (homestead_id, kind) WHERE kind IN ('cat', 'dog')",
    )
    .statement()
    .await?;
    Ok(())
}
