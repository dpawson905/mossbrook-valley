use laravel::db::{Transaction, col};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("users", |table| {
            table.string("email").nullable().change();
            table.string("password").nullable().change();
            table.uuid("guest_key").nullable().unique();
            table.string("coat").length(7).default("#447A68");
            table.string("hat").length(7).default("#D9A449");
            table.string("skin").length(7).default("#D89B72");

            let guest = col("guest_key").is_not_null()
                & col("email").is_null()
                & col("email_verified_at").is_null()
                & col("password").is_null();
            let claimed = col("guest_key").is_null() & col("email").is_not_null() & col("password").is_not_null();
            table.check("users_identity", guest | claimed);
        })
        .await
}
