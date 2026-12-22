use laravel::db::{Transaction, col};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("fishing_casts", |table| {
            table.id();
            table
                .foreign_id("homestead_id")
                .unique()
                .references("homesteads")
                .cascade_on_delete();
            table.uuid("line_id").unique();
            table.small_integer("x");
            table.small_integer("z");
            table.timestamp("cast_at");
            table.timestamp("bite_at");
            table.string("species").length(24);
            table.small_integer("length_cm");
            table.timestamps();
            table.check("cast_bounds", col("x").between(0, 23) & col("z").between(0, 23));
            table.check("cast_time", col("bite_at").gt(col("cast_at")));
            table.check("cast_length", col("length_cm").gt(0));
        })
        .await
}
