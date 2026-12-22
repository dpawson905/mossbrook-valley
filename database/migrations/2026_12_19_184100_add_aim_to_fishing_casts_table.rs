use laravel::db::{Transaction, col};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("fishing_casts", |table| {
            table.small_integer("aim_x").nullable();
            table.small_integer("aim_z").nullable();
            table.check(
                "fishing_cast_aim_pair",
                (col("aim_x").is_null() & col("aim_z").is_null())
                    | (col("aim_x").is_not_null() & col("aim_z").is_not_null()),
            );
        })
        .await
}
