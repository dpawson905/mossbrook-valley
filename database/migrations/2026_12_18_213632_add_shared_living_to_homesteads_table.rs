use laravel::db::{self, Transaction, col};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("homesteads", |table| {
            table.foreign_id("root_id").nullable().references("homesteads");
            table.timestamp("packed_at").nullable();
            table.drop_check("homesteads_slot");
            table.check(
                "homesteads_slot",
                (col("root_id").is_null() & col("packed_at").is_null() & col("slot").between(1, 3))
                    | (col("root_id").is_not_null() & col("root_id").ne(col("id")) & col("slot").gt(3)),
            );
            table.unique(["owner_id", "root_id"]);
            table.index(["root_id", "packed_at"]);
            table.jsonb("bin").default(db::raw!("'{{}}'::jsonb"));
            table.big_integer("bin_revision").default(0);
        })
        .await?;
    // A campsite can have only one active household. Old furnished homes
    // occupy Willow Bend, and unpitched opening saves do not claim a site.
    tx.query(
        "ALTER TABLE homesteads ADD CONSTRAINT homesteads_resident_site CHECK
        (root_id IS NULL OR COALESCE(opening->>'site','') IN ('willow','grove','heights','pond','summit','cove'))",
    )
    .statement()
    .await?;
    tx.query(
        "CREATE UNIQUE INDEX homesteads_active_site ON homesteads
        (COALESCE(root_id,id), (CASE WHEN opening IS NULL THEN 'willow' ELSE opening->>'site' END))
        WHERE packed_at IS NULL",
    )
    .statement()
    .await?;
    tx.schema()
        .alter("visit_grants", |table| {
            table.drop_check("visit_grants_visitor_slot");
            table.check("visit_grants_visitor_slot", col("visitor_slot").gt(0));
        })
        .await?;
    tx.schema()
        .create("resident_invitations", |table| {
            table.id();
            table.foreign_id("homestead_id").constrained().cascade_on_delete();
            table.binary("token_hash").unique();
            table.foreign_id("used_by").nullable().references("users");
            table.timestamp("expires_at");
            table.timestamp("used_at").nullable();
            table.timestamp("revoked_at").nullable();
            table.timestamps();
            table.index(["homestead_id", "id"]);
            table.check(
                "resident_invitations_redemption",
                (col("used_by").is_null() & col("used_at").is_null())
                    | (col("used_by").is_not_null() & col("used_at").is_not_null() & col("revoked_at").is_null()),
            );
        })
        .await?;

    // During a move, stored pieces may share their former coordinates. A planting
    // stays attached to its particular support even across several moves.
    tx.schema()
        .alter("placed_objects", |table| {
            table.boolean("packed").default(false);
            table.drop_unique(["homestead_id", "x", "z"]);
        })
        .await?;
    tx.schema()
        .alter("crops", |table| {
            table.foreign_id("packed_with").nullable().references("placed_objects");
            table.unique(["packed_with"]);
            table.drop_unique(["homestead_id", "x", "z"]);
        })
        .await?;
    tx.schema()
        .alter("animals", |table| {
            table.boolean("packed").default(false);
        })
        .await?;
    tx.query("CREATE UNIQUE INDEX placed_objects_active_origin ON placed_objects (homestead_id,x,z) WHERE NOT packed")
        .statement()
        .await?;
    tx.query("CREATE UNIQUE INDEX crops_active_origin ON crops (homestead_id,x,z) WHERE packed_with IS NULL")
        .statement()
        .await?;
    Ok(())
}
