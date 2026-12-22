use laravel::db::{Transaction, col};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("play_sessions", |table| {
            table.small_integer("active_slot").nullable();
        })
        .await?;
    tx.schema()
        .create("friend_codes", |table| {
            table.foreign_id("user_id").constrained().cascade_on_delete();
            table.primary("user_id");
            table.string("code").unique();
        })
        .await?;
    tx.schema()
        .create("friendships", |table| {
            table.id();
            table.foreign_id("requester_id").references("users").cascade_on_delete();
            table.foreign_id("recipient_id").references("users").cascade_on_delete();
            table.boolean("accepted").default(false);
            table.check("different_friends", col("requester_id").ne(col("recipient_id")));
            table.index("requester_id");
            table.index("recipient_id");
        })
        .await?;
    tx.query(
        "CREATE UNIQUE INDEX friendships_pair ON friendships
         (LEAST(requester_id,recipient_id), GREATEST(requester_id,recipient_id))",
    )
    .statement()
    .await?;
    tx.schema()
        .create("chat_groups", |table| {
            table.id();
            table.foreign_id("owner_id").references("users").cascade_on_delete();
            table.string("name");
        })
        .await?;
    tx.schema()
        .create("chat_members", |table| {
            table.id();
            table
                .foreign_id("group_id")
                .references("chat_groups")
                .cascade_on_delete();
            table.foreign_id("user_id").constrained().cascade_on_delete();
            table.unique(["group_id", "user_id"]);
            table.index("user_id");
        })
        .await?;
    tx.schema()
        .create("chat_presences", |table| {
            table.id();
            table.foreign_id("play_session_id").constrained().cascade_on_delete();
            table.unique("play_session_id");
            table.uuid("play_revision");
            table.foreign_id("user_id").constrained().cascade_on_delete();
            table.unique("user_id");
            table.small_integer("slot");
            table.uuid("room");
            table.timestamp("seen_at");
            table.index(["room", "seen_at"]);
            table.index("seen_at");
        })
        .await?;
    tx.schema()
        .create("chat_messages", |table| {
            table.id();
            table.foreign_id("sender_id").references("users").cascade_on_delete();
            table
                .foreign_id("player_id")
                .nullable()
                .references("users")
                .cascade_on_delete();
            table
                .foreign_id("group_id")
                .nullable()
                .references("chat_groups")
                .cascade_on_delete();
            table.check(
                "one_chat_audience",
                col("player_id").is_null() | col("group_id").is_null(),
            );
            table.text("body");
            table.timestamp("created_at");
            table.index("created_at");
            table.index("group_id");
        })
        .await?;
    // A play revision lasts for one controlling screen. Local deliveries also
    // expire with the stay, and group deliveries with the membership.
    tx.schema()
        .create("chat_deliveries", |table| {
            table
                .foreign_id("message_id")
                .references("chat_messages")
                .cascade_on_delete();
            table.foreign_id("user_id").constrained().cascade_on_delete();
            table.uuid("play_revision");
            table
                .foreign_id("presence_id")
                .nullable()
                .references("chat_presences")
                .cascade_on_delete();
            table
                .foreign_id("member_id")
                .nullable()
                .references("chat_members")
                .cascade_on_delete();
            table.primary(["user_id", "message_id"]);
            table.index("presence_id");
            table.index("message_id");
            table.index("member_id");
        })
        .await
}
