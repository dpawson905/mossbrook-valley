use laravel::db::{self, Transaction, col};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("inventory_items", |table| {
            table.big_integer("chest_quantity").default(0);
            table.check("inventory_items_chest_quantity", col("chest_quantity").ge(0));
        })
        .await?;
    tx.schema()
        .alter("homesteads", |table| {
            table.jsonb("gear").default(db::raw!("'[]'::jsonb"));
        })
        .await
}
