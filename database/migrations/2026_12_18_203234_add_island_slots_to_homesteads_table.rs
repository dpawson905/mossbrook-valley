use laravel::db::{Transaction, col};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("homesteads", |table| {
            table.small_integer("slot").default(1);
            table.check("homesteads_slot", col("slot").between(1, 3));
            table.unique(["owner_id", "slot"]);
            table.drop_unique(["owner_id"]);
            for rate in ["construction_rate", "crop_rate", "animal_rate"] {
                table.small_integer(rate).default(1);
                table.check(format!("homesteads_{rate}"), col(rate).is_in([1, 4]));
            }
            table.jsonb("opening").nullable();
            table.timestamp("cabin_ready_at").nullable();
            table.drop_check("homesteads_cabin_level");
            table.check(
                "homesteads_cabin_level",
                col("cabin_level").between(1, 3) | (col("cabin_level").eq(0) & col("opening").is_not_null()),
            );
        })
        .await?;
    tx.query("CREATE INDEX homesteads_cabins_due ON homesteads (cabin_ready_at, id) WHERE cabin_level = 0 AND cabin_ready_at IS NOT NULL")
        .statement()
        .await?;
    tx.schema()
        .alter("visit_grants", |table| {
            table.small_integer("visitor_slot").default(1);
            table.check("visit_grants_visitor_slot", col("visitor_slot").between(1, 3));
        })
        .await
}
