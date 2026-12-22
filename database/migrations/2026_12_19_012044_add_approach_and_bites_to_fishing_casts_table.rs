use laravel::db::{Transaction, col};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("fishing_casts", |table| {
            table.string("approach").length(7).default("quiet");
            table.check("cast_approach", col("approach").is_in(["quiet", "shadow", "spooked"]));
            // Every outstanding line already promised a catch.
            table.boolean("bites").default(true);
        })
        .await
}
