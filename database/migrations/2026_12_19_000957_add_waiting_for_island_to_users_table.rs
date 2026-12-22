use laravel::db::{Transaction, col};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("users", |table| {
            table.boolean("waiting_for_island").default(false);
            table.check(
                "users_waiting_for_island",
                col("waiting_for_island").eq(false) | (col("guest_key").is_null() & col("demo_expires_at").is_null()),
            );
        })
        .await
}
