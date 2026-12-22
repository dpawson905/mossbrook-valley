use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("placed_objects", |table| {
            table.timestamp("work_started_at").nullable();
            table.timestamp("work_ready_at").nullable();
            table.boolean("work_pending").default(false);
            table.small_integer("lumber_quantity").default(0);
            table.big_integer("lumber_revision").default(0);
        })
        .await?;
    // A barn without a timer predates construction. Finished yards retain their
    // quantity until collection, even if the household is packed.
    tx.query(
        "ALTER TABLE placed_objects ADD CONSTRAINT placed_objects_production CHECK (
            (work_started_at IS NULL AND work_ready_at IS NULL AND NOT work_pending AND lumber_quantity = 0)
            OR (work_started_at IS NOT NULL AND work_ready_at IS NOT NULL AND work_started_at < work_ready_at
                AND ((kind = 'barn' AND lumber_quantity = 0)
                    OR (kind = 'lumber_yard' AND lumber_quantity BETWEEN 1 AND 24)))
        ), ADD CONSTRAINT placed_objects_lumber_revision CHECK (
            lumber_revision >= 0 AND (kind = 'lumber_yard' OR lumber_revision = 0)
        )",
    )
    .statement()
    .await?;
    tx.query("CREATE INDEX placed_objects_due_work ON placed_objects (work_ready_at, homestead_id) WHERE work_pending")
        .statement()
        .await?;

    tx.schema()
        .alter("animals", |table| {
            table.drop_check("animals_production");
        })
        .await?;
    tx.query(
        "ALTER TABLE animals ADD CONSTRAINT animals_production CHECK (
            (kind IN ('chicken', 'goat', 'cow') AND mode IS NULL AND next_drop_at IS NOT NULL)
            OR (kind IN ('cat', 'dog') AND mode IS NOT NULL AND mode IN ('roam', 'follow')
                AND next_drop_at IS NULL AND available = 0)
        )",
    )
    .statement()
    .await?;
    Ok(())
}
