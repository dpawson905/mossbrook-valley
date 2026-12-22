use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("homesteads", |table| {
            table.jsonb("treasure").default(db::raw!("'{{}}'::jsonb"));
        })
        .await
}
