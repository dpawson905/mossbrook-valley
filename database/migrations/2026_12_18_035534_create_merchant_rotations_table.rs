use laravel::db::{Transaction, col};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("merchant_rotations", |table| {
            table.id();
            table.timestamp("starts_at").unique();
            table.timestamp("ends_at");
            table.jsonb("offers");
            table.timestamps();

            table.check("merchant_rotations_period", col("ends_at").gt(col("starts_at")));
        })
        .await
}
