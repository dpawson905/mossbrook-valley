use laravel::db::{Transaction, col};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("two_factors", |table| {
            table.id();
            table.foreign_id("user_id").constrained().cascade_on_delete();
            table.unique("user_id");
            table.text("pending").nullable();
            table.text("active").nullable();
            table.check(
                "two_factors_one_state",
                (col("pending").is_null() & col("active").is_not_null())
                    | (col("pending").is_not_null() & col("active").is_null()),
            );
            table.timestamps();
        })
        .await
}
