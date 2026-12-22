use laravel::db::{Transaction, col};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("placed_objects", |table| {
            table.id();
            table.foreign_id("homestead_id").constrained().cascade_on_delete();
            table.string("kind").length(40);
            table.small_integer("x");
            table.small_integer("z");
            table.small_integer("width").default(1);
            table.small_integer("depth").default(1);
            table.small_integer("rotation").default(0);
            table.timestamps();

            table.unique(["homestead_id", "x", "z"]);
            table.check("placed_objects_rotation", col("rotation").between(0, 3));
            table.check(
                "placed_objects_footprint",
                col("x").ge(0)
                    & col("z").ge(0)
                    & col("width").gt(0)
                    & col("depth").gt(0)
                    & (col("x") + col("width")).le(24)
                    & (col("z") + col("depth")).le(24),
            );
        })
        .await
}
