use laravel::db::{Transaction, col};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("fishing_records", |table| {
            table.id();
            table.foreign_id("homestead_id").constrained().cascade_on_delete();
            table.string("species").length(24);
            table.integer("caught");
            table.small_integer("best_cm");
            table.small_integer("last_cm");
            table.big_integer("last_cast_id");
            table.timestamp("caught_at");
            table.timestamps();
            table.unique(["homestead_id", "species"]);
            table.check("record_count", col("caught").gt(0));
            table.check(
                "record_length",
                col("last_cm").gt(0) & col("best_cm").ge(col("last_cm")),
            );
        })
        .await
}
