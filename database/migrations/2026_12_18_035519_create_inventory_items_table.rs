use laravel::db::{Transaction, col};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("inventory_items", |table| {
            table.id();
            table.foreign_id("homestead_id").constrained().cascade_on_delete();
            table.string("kind").length(40);
            table.integer("quantity");
            table.timestamps();

            table.unique(["homestead_id", "kind"]);
            table.check("inventory_items_quantity", col("quantity").ge(0));
        })
        .await
}
