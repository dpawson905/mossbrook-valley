use laravel::db::{Transaction, col};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("fishing_casts", |table| {
            table.string("shore").length(5).nullable();
            let north = col("shore").eq("north") & col("z").eq(0);
            let west = col("shore").eq("west") & col("x").eq(0) & !col("z").between(16, 17);
            let east = col("shore").eq("east") & col("x").eq(111) & !col("z").between(55, 56);
            table.check(
                "cast_shore",
                col("shore").is_null() | (col("z").lt(95) & (north | west | east)),
            );
        })
        .await
}
