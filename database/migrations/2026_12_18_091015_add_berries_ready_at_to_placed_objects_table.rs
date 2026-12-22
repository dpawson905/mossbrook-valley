use laravel::db::{Transaction, col};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("placed_objects", |table| {
            table.timestamp("berries_ready_at").nullable();
            table.check(
                "placed_objects_berry_bush",
                col("berries_ready_at").is_null() | col("kind").eq("berry_bush"),
            );
        })
        .await?;
    tx.query(
        "CREATE INDEX placed_objects_due_berries ON placed_objects (berries_ready_at, homestead_id)
         WHERE berries_ready_at IS NOT NULL",
    )
    .statement()
    .await?;
    Ok(())
}
