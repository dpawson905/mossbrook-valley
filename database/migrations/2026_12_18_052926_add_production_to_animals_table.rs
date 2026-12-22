use laravel::db::{Transaction, col};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("animals", |table| {
            table.integer("available").default(0);
            table.timestamp("next_drop_at").use_current();
            table.timestamp("petted_at").nullable();
            table.index(["next_drop_at", "homestead_id"]);
            table.check("animals_nonnegative_produce", col("available").ge(0));
        })
        .await?;
    tx.query("UPDATE animals SET available = 1, next_drop_at = created_at + INTERVAL '86400 seconds'")
        .statement()
        .await?;
    Ok(())
}
