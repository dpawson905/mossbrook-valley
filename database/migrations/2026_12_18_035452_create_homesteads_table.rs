use laravel::db::{Transaction, col};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("homesteads", |table| {
            table.id();
            table
                .foreign_id("owner_id")
                .unique()
                .references("users")
                .cascade_on_delete();
            table.string("code").length(12).unique();
            table.string("name").length(40);
            table.small_integer("width").default(24);
            table.small_integer("depth").default(24);
            table.string("privacy").length(16).default("private");
            table.integer("coins").default(350);
            table.jsonb("goals");
            table.timestamps();

            table.check("homesteads_size", col("width").eq(24) & col("depth").eq(24));
            table.check("homesteads_privacy", col("privacy").is_in(["private", "public"]));
            table.check("homesteads_coins", col("coins").ge(0));
        })
        .await
}
