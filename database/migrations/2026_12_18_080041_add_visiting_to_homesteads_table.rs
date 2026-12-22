use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("homesteads", |table| {
            // The room is safe to publish. An invitation must never double as a channel name.
            table.uuid("room").unique().default(db::raw!("gen_random_uuid()"));
            table
                .uuid("invite_code")
                .unique()
                .default(db::raw!("gen_random_uuid()"));
            table.index(["privacy", "id"]);
        })
        .await
}
