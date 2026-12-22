use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("homesteads", |table| {
            table.jsonb("unlocks").default(db::raw!("'[]'::jsonb"));
        })
        .await?;
    tx.schema()
        .alter("placed_objects", |table| {
            table.boolean("lit").default(false);
        })
        .await
}
