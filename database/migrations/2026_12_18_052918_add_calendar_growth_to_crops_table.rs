use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("crops", |table| {
            table.boolean("ripe").default(false);
            table.boolean("visitor_boosted").default(false);
            table.timestamp("regrowth_at").nullable();
            table.index(["ripe", "ready_at", "homestead_id"]);
        })
        .await?;

    // Preserve old crop deadlines. Previously decorative orchard trees start with fruit.
    tx.query(
        "INSERT INTO crops (homestead_id, kind, x, z, planted_at, ready_at, created_at, updated_at)
         SELECT homestead_id, 'apple', x, z, created_at - INTERVAL '240 days', created_at, created_at, updated_at
         FROM placed_objects WHERE kind = 'apple_tree'
         ON CONFLICT (homestead_id, x, z) DO NOTHING",
    )
    .statement()
    .await?;
    Ok(())
}
