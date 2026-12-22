use laravel::db::{Transaction, col};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("homesteads", |table| {
            table.drop_check("homesteads_privacy");
            table.check(
                "homesteads_privacy",
                col("privacy").is_in(["private", "code", "public"]),
            );
            table.small_integer("cabin_level").default(1);
            table.check("homesteads_cabin_level", col("cabin_level").between(1, 3));
        })
        .await?;

    tx.schema()
        .alter("placed_objects", |table| {
            table.jsonb("build_cost").nullable();
        })
        .await
}
