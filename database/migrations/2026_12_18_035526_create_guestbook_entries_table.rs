use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("guestbook_entries", |table| {
            table.id();
            table.foreign_id("homestead_id").constrained().cascade_on_delete();
            table.foreign_id("author_id").references("users").cascade_on_delete();
            table.string("message").length(280);
            table.timestamps();

            table.index(["homestead_id", "id"]);
            table.index("author_id");
        })
        .await
}
