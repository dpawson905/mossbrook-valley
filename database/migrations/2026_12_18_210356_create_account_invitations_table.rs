use laravel::db::{Transaction, col};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("users", |table| {
            table.jsonb("look").nullable();
            table.boolean("can_invite").default(false);
            table.check(
                "users_operator_registered",
                col("can_invite").eq(false) | (col("guest_key").is_null() & col("demo_expires_at").is_null()),
            );
        })
        .await?;
    tx.query("CREATE UNIQUE INDEX users_one_operator ON users (can_invite) WHERE can_invite")
        .statement()
        .await?;

    tx.schema()
        .create("account_invitations", |table| {
            table.id();
            table.binary("token_hash").unique();
            // Only local bootstrap invitations have no issuing player.
            table.foreign_id("issuer_id").nullable().references("users");
            table.foreign_id("used_by").nullable().references("users");
            table.timestamp("expires_at");
            table.timestamp("used_at").nullable();
            table.timestamp("revoked_at").nullable();
            table.timestamps();
            table.index(["issuer_id", "id"]);
            table.check(
                "account_invitations_redemption",
                (col("used_by").is_null() & col("used_at").is_null())
                    | (col("used_by").is_not_null() & col("used_at").is_not_null() & col("revoked_at").is_null()),
            );
        })
        .await?;
    tx.query(
        "CREATE UNIQUE INDEX account_invitations_one_bootstrap ON account_invitations ((true))
         WHERE issuer_id IS NULL AND used_at IS NULL AND revoked_at IS NULL",
    )
    .statement()
    .await?;
    Ok(())
}
