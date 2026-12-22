use laravel::db::{Transaction, col};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("users", |table| {
            table.timestamp("demo_expires_at").nullable();
            table.check(
                "users_disposable_demo",
                col("demo_expires_at").is_null() | (col("guest_key").is_not_null() & col("remember_token").is_null()),
            );
        })
        .await?;
    tx.query("CREATE INDEX users_demo_expiry ON users (demo_expires_at) WHERE demo_expires_at IS NOT NULL")
        .statement()
        .await?;
    tx.schema()
        .alter("homesteads", |table| {
            table.boolean("new_home").default(false);
        })
        .await
}
