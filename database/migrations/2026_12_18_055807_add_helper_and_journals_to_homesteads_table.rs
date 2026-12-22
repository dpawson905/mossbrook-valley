use laravel::db::{self, Transaction, col};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("homesteads", |table| {
            table.timestamp("kit_hired_at").nullable();
            table.boolean("kit_collect").default(false);
            table.boolean("kit_water").default(false);
            table.big_integer("kit_eggs").default(0);
            table.big_integer("kit_milk").default(0);
            table.big_integer("kit_watered").default(0);
            table.jsonb("favors").default(db::raw!("'[]'::jsonb"));
            table.jsonb("glen").default(db::raw!("'{{}}'::jsonb"));
            table.check(
                "homesteads_helper_hired",
                col("kit_hired_at").is_not_null() | (col("kit_collect").eq(false) & col("kit_water").eq(false)),
            );
        })
        .await?;
    tx.schema()
        .alter("crops", |table| {
            table.timestamp("water_due_at").nullable();
            table.check(
                "crops_pending_water",
                col("water_due_at").is_null() | col("watered").eq(false),
            );
        })
        .await?;
    tx.query("CREATE INDEX crops_due_watering ON crops (water_due_at, homestead_id) WHERE water_due_at IS NOT NULL")
        .statement()
        .await?;
    Ok(())
}
