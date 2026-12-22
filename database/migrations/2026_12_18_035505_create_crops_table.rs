use laravel::db::{Transaction, col};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("crops", |table| {
            table.id();
            table.foreign_id("homestead_id").constrained().cascade_on_delete();
            table.string("kind").length(40);
            table.small_integer("x");
            table.small_integer("z");
            table.timestamp("planted_at");
            table.timestamp("ready_at");
            table.boolean("watered").default(false);
            table.timestamps();

            table.unique(["homestead_id", "x", "z"]);
            table.check("crops_bounds", col("x").between(0, 23) & col("z").between(0, 23));
            table.check("crops_growth", col("ready_at").gt(col("planted_at")));
        })
        .await
}
