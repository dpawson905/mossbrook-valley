use laravel::db::{Transaction, col};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("animals", |table| {
            table.id();
            table.foreign_id("homestead_id").constrained().cascade_on_delete();
            table.string("kind").length(40);
            table.string("name").length(32);
            table.string("color").length(20);
            table.small_integer("x");
            table.small_integer("z");
            table.timestamps();

            table.index(["homestead_id", "x", "z"]);
            table.check("animals_bounds", col("x").between(0, 23) & col("z").between(0, 23));
        })
        .await
}
