use laravel::db;
use laravel::prelude::*;
use laravel::validation::invalid;

use super::{Chat, live};

impl Chat {
    pub(super) async fn offer_here(&self, other: u64) -> laravel::Result<()> {
        let Self { room, online_since, .. } = *self;
        db::query!(
            "SELECT id FROM chat_presences WHERE user_id={other} AND room={room}
             AND seen_at>{online_since} FOR KEY SHARE"
        )
        .select_one_as::<u64>()
        .await?
        .or_abort(403)?;
        self.offer(other).await
    }

    pub(super) async fn offer_code(&self, code: String) -> laravel::Result<()> {
        let Some(other) = db::query!("SELECT user_id FROM friend_codes WHERE code={code}")
            .select_one_as::<u64>()
            .await?
        else {
            invalid!(code => "Check the friend code and try again.");
        };
        self.offer(other).await
    }

    async fn offer(&self, other: u64) -> laravel::Result<()> {
        let me = self.me;
        laravel::abort_if(other == me, 403)?;
        let request = db::query!(
            "INSERT INTO friendships (requester_id,recipient_id) VALUES ({me},{other}) ON CONFLICT DO NOTHING"
        )
        .insert()
        .await?;
        if request.rows_affected() == 0 {
            laravel::abort!(409, "You are already friends or have a pending request.");
        }
        live::chat_changed(vec![other]).await
    }

    pub(super) async fn accept(&self, other: u64) -> laravel::Result<()> {
        let me = self.me;
        let changed = db::query!(
            "UPDATE friendships SET accepted=true WHERE requester_id={other} AND recipient_id={me} AND NOT accepted"
        )
        .update()
        .await?;
        laravel::abort_if(changed == 0, 403)?;
        live::chat_changed(vec![other]).await
    }

    pub(super) async fn remove_friend(&self, other: u64) -> laravel::Result<()> {
        let me = self.me;
        let accepted = db::query!(
            "DELETE FROM friendships WHERE (requester_id={me} AND recipient_id={other})
             OR (requester_id={other} AND recipient_id={me}) RETURNING accepted"
        )
        .delete_returning_as::<bool>()
        .await?
        .or_abort(403)?;
        if accepted {
            db::query!(
                "DELETE FROM chat_messages WHERE (sender_id={me} AND player_id={other})
                 OR (sender_id={other} AND player_id={me})"
            )
            .delete()
            .await?;
        }
        live::chat_changed(vec![other]).await
    }

    pub(super) async fn create_group(&self, name: String, mut ids: Vec<u64>) -> laravel::Result<()> {
        self.check_members(&ids).await?;
        let me = self.me;
        let group = db::query!("INSERT INTO chat_groups (owner_id,name) VALUES ({me},{name}) RETURNING id")
            .insert_returning_as::<u64>()
            .await?
            .or_abort(500)?;
        ids.push(me);
        db::query!("INSERT INTO chat_members (group_id,user_id) SELECT {group},id FROM users WHERE id IN ({...ids})")
            .insert()
            .await?;
        self.notify_group(group).await
    }

    pub(super) async fn add_member(&self, group: u64, other: u64) -> laravel::Result<()> {
        laravel::abort_if(self.lock_group(group).await? != self.me, 403)?;
        self.check_members(&[other]).await?;
        let inserted = db::query!(
            "INSERT INTO chat_members (group_id,user_id) SELECT {group},{other}
             WHERE (SELECT count(*) FROM chat_members WHERE group_id={group}) < 16 ON CONFLICT DO NOTHING"
        )
        .insert()
        .await?;
        if inserted.rows_affected() == 0 {
            invalid!(player_id => "Choose a new member for a group with fewer than 16 players.");
        }
        self.notify_group(group).await
    }

    async fn check_members(&self, ids: &[u64]) -> laravel::Result<()> {
        let Self {
            me, room, online_since, ..
        } = *self;
        let eligible = db::query!(
            "SELECT count(*) FROM users u WHERE u.id IN ({...ids}) AND u.id<>{me} AND (
                EXISTS (SELECT 1 FROM chat_presences WHERE user_id=u.id AND room={room}
                        AND seen_at>{online_since} FOR KEY SHARE)
                OR EXISTS (SELECT 1 FROM friendships WHERE accepted AND
                    ((requester_id={me} AND recipient_id=u.id) OR (recipient_id={me} AND requester_id=u.id))
                    FOR SHARE))"
        )
        .select_one_as::<u64>()
        .await?;
        laravel::abort_if(eligible != Some(ids.len() as u64), 403)?;
        Ok(())
    }

    pub(super) async fn remove_member(&self, group: u64, other: u64) -> laravel::Result<()> {
        let owner = self.lock_group(group).await?;
        laravel::abort_if(self.me != owner && self.me != other, 403)?;
        self.notify_group(group).await?;
        if other == owner {
            db::query!("DELETE FROM chat_groups WHERE id={group}").delete().await?;
        } else {
            let removed = db::query!("DELETE FROM chat_members WHERE group_id={group} AND user_id={other}")
                .delete()
                .await?;
            laravel::abort_if(removed == 0, 403)?;
        }
        Ok(())
    }

    // Lock the group before sending or changing its membership, including the size check.
    pub(super) async fn lock_group(&self, group: u64) -> laravel::Result<u64> {
        let me = self.me;
        db::query!(
            "SELECT g.owner_id FROM chat_groups g JOIN chat_members m ON m.group_id=g.id
             WHERE g.id={group} AND m.user_id={me} FOR UPDATE OF g FOR KEY SHARE OF m"
        )
        .select_one_as::<u64>()
        .await?
        .or_abort(403)
    }

    pub(super) async fn notify_group(&self, group: u64) -> laravel::Result<()> {
        let Self { me, online_since, .. } = *self;
        let players = db::query!(
            "SELECT m.user_id FROM chat_members m JOIN chat_presences p ON p.user_id=m.user_id
             WHERE m.group_id={group} AND m.user_id<>{me} AND p.seen_at>{online_since}"
        )
        .select_as::<u64>()
        .await?;
        live::chat_changed(players).await
    }
}
