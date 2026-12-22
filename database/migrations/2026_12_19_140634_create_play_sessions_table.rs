use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("play_sessions", |table| {
            table.id();
            table.foreign_id("user_id").constrained().cascade_on_delete();
            table.unique("user_id");
            table.binary("session_hash");
            table.uuid("screen").nullable();
            table.uuid("revision");
            table.jsonb("position").nullable();
            table.timestamps();
        })
        .await
}
