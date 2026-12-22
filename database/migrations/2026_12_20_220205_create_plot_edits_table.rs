use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("plot_edits", |table| {
            table.id();
            table.foreign_id("homestead_id").constrained().cascade_on_delete();
            table.jsonb("change");
            table.timestamp("expires_at");
            table.timestamps();
            table.index(["homestead_id", "id"]);
        })
        .await
}
