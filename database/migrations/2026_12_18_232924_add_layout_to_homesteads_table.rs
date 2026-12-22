use laravel::db::{Transaction, col};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("homesteads", |table| {
            table.string("layout").default("classic");
            table.check("homesteads_layout", col("layout").is_in(["classic", "valley"]));
            table.unique(["id", "layout"]);
            table.drop_foreign(["root_id"]);
            table
                .foreign(["root_id", "layout"])
                .references("homesteads", ["id", "layout"]);
        })
        .await?;

    // The two river mouths move with the island. Tie the dry-edge check to
    // that save, including when a line stays out while its household is packed.
    tx.schema()
        .alter("fishing_casts", |table| {
            table.string("layout").default("classic");
            table.drop_foreign(["homestead_id"]);
            table
                .foreign(["homestead_id", "layout"])
                .references("homesteads", ["id", "layout"])
                .cascade_on_delete();
            table.drop_check("cast_shore");
            let north = col("shore").eq("north") & col("z").eq(0);
            let west = col("shore").eq("west")
                & col("x").eq(0)
                & ((col("layout").eq("classic") & !col("z").between(16, 17))
                    | (col("layout").eq("valley") & !col("z").between(35, 36)));
            let east = col("shore").eq("east")
                & col("x").eq(111)
                & ((col("layout").eq("classic") & !col("z").between(55, 56))
                    | (col("layout").eq("valley") & !col("z").between(50, 51)));
            table.check(
                "cast_shore",
                col("shore").is_null() | (col("z").lt(95) & (north | west | east)),
            );
        })
        .await
}
