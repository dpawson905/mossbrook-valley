use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("visit_grants", |table| {
            table.id();
            table.binary("session_hash").unique();
            table.foreign_id("visitor_id").references("users").cascade_on_delete();
            table
                .foreign_uuid("room")
                .references("homesteads")
                .column("room")
                .cascade_on_delete();
            table.index("room");
            table.index("visitor_id");
            table.timestamps();
        })
        .await
}
