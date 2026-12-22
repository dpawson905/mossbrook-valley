use std::collections::BTreeMap;

use data_encoding::BASE32_NOPAD;
use laravel::db;
use laravel::time::{Dates, ToSpan};
use serde::Serialize;

use super::{Chat, MESSAGE_MINUTES};

#[derive(Serialize)]
pub struct ChatState {
    code: String,
    here: Vec<Person>,
    friends: Vec<Person>,
    incoming: Vec<Person>,
    outgoing: Vec<Person>,
    groups: Vec<Group>,
    messages: Vec<Message>,
}

#[derive(Clone, Serialize)]
struct Person {
    id: u64,
    display_name: String,
    online: bool,
}

#[derive(Serialize)]
struct Group {
    id: u64,
    name: String,
    owner_id: u64,
    members: Vec<Person>,
}

#[derive(Serialize, db::FromRow)]
struct Message {
    id: u64,
    kind: String,
    sender_id: u64,
    display_name: String,
    player_id: Option<u64>,
    group_id: Option<u64>,
    body: String,
    at_ms: i64,
}

impl Chat {
    pub(super) async fn state(&self) -> laravel::Result<ChatState> {
        #[derive(db::FromRow)]
        struct Contact {
            id: u64,
            display_name: String,
            here: bool,
            online: bool,
            accepted: Option<bool>,
            requester_id: Option<u64>,
        }

        let Self {
            me, room, online_since, ..
        } = *self;
        let mut state = ChatState {
            code: self.code().await?,
            here: vec![],
            friends: vec![],
            incoming: vec![],
            outgoing: vec![],
            groups: self.groups().await?,
            messages: self.messages().await?,
        };
        let contacts = db::query!(
            "WITH contacts AS (
               SELECT CASE WHEN requester_id={me} THEN recipient_id ELSE requester_id END AS user_id,
                      requester_id,accepted FROM friendships WHERE requester_id={me} OR recipient_id={me}
             ), visible AS (
               SELECT user_id FROM contacts
               UNION SELECT user_id FROM chat_presences WHERE room={room} AND seen_at>{online_since}
             )
             SELECT u.id,u.name AS display_name,COALESCE(p.room={room},false) AS here,
                    p.id IS NOT NULL AS online,f.accepted,f.requester_id
             FROM visible v JOIN users u ON u.id=v.user_id
             LEFT JOIN contacts f ON f.user_id=v.user_id
             LEFT JOIN chat_presences p ON p.user_id=v.user_id AND p.seen_at>{online_since}
             WHERE u.id<>{me} ORDER BY u.id"
        )
        .select_as::<Contact>()
        .await?;
        for contact in contacts {
            let mut person = Person {
                id: contact.id,
                display_name: contact.display_name,
                online: contact.online,
            };
            if contact.here {
                state.here.push(person.clone());
            }
            match contact.accepted {
                Some(true) => state.friends.push(person),
                Some(false) => {
                    person.online &= contact.here
                        || state
                            .groups
                            .iter()
                            .any(|group| group.members.iter().any(|member| member.id == person.id));
                    if contact.requester_id == Some(me) {
                        state.outgoing.push(person);
                    } else {
                        state.incoming.push(person);
                    }
                }
                None => {}
            }
        }
        Ok(state)
    }

    async fn code(&self) -> laravel::Result<String> {
        let me = self.me;
        if let Some(code) = db::query!("SELECT code FROM friend_codes WHERE user_id={me}")
            .select_one_as::<String>()
            .await?
        {
            return Ok(code);
        }
        let code = BASE32_NOPAD.encode(&rand::random::<[u8; 10]>());
        db::query!("INSERT INTO friend_codes (user_id,code) VALUES ({me},{code})")
            .insert()
            .await?;
        Ok(code)
    }

    async fn groups(&self) -> laravel::Result<Vec<Group>> {
        #[derive(db::FromRow)]
        struct Member {
            id: u64,
            name: String,
            owner_id: u64,
            user_id: u64,
            display_name: String,
            online: bool,
        }

        let Self { me, online_since, .. } = *self;
        let rows = db::query!(
            "SELECT g.id,g.name,g.owner_id,m.user_id,u.name AS display_name,p.id IS NOT NULL AS online
             FROM chat_members mine JOIN chat_groups g ON g.id=mine.group_id
             JOIN chat_members m ON m.group_id=g.id JOIN users u ON u.id=m.user_id
             LEFT JOIN chat_presences p ON p.user_id=m.user_id AND p.seen_at>{online_since}
             WHERE mine.user_id={me} ORDER BY g.id,(m.user_id=g.owner_id) DESC,m.user_id"
        )
        .select_as::<Member>()
        .await?;
        let mut groups = BTreeMap::new();
        for row in rows {
            let group = groups.entry(row.id).or_insert_with(|| Group {
                id: row.id,
                name: row.name,
                owner_id: row.owner_id,
                members: vec![],
            });
            group.members.push(Person {
                id: row.user_id,
                display_name: row.display_name,
                online: row.online,
            });
        }
        Ok(groups.into_values().collect())
    }

    async fn messages(&self) -> laravel::Result<Vec<Message>> {
        let Self {
            me,
            revision,
            presence,
            room,
            online_since,
            ..
        } = *self;
        let cutoff = self.now.minus(MESSAGE_MINUTES.minutes());
        let mut messages = db::query!(
            "SELECT m.id,CASE WHEN m.group_id IS NOT NULL THEN 'group'
                              WHEN m.player_id IS NOT NULL THEN 'individual' ELSE 'island' END AS kind,
                    m.sender_id,u.name AS display_name,other.id AS player_id,m.group_id,m.body,
                    floor(extract(epoch FROM m.created_at)*1000)::bigint AS at_ms
             FROM chat_deliveries d JOIN chat_messages m ON m.id=d.message_id JOIN users u ON u.id=m.sender_id
             CROSS JOIN LATERAL (SELECT CASE WHEN m.player_id={me} THEN m.sender_id ELSE m.player_id END AS id) other
             WHERE d.user_id={me} AND d.play_revision={revision} AND m.created_at>{cutoff}
               AND (d.presence_id IS NULL OR d.presence_id={presence})
               AND (other.id IS NULL OR CASE WHEN d.presence_id IS NULL THEN
                      EXISTS (SELECT 1 FROM friendships WHERE accepted AND
                        ((requester_id={me} AND recipient_id=other.id) OR (requester_id=other.id AND recipient_id={me})))
                    ELSE
                      EXISTS (SELECT 1 FROM chat_deliveries peer JOIN chat_presences p ON p.id=peer.presence_id
                        WHERE peer.message_id=m.id AND peer.user_id=other.id AND p.room={room} AND p.seen_at>{online_since})
                    END)
             ORDER BY m.id DESC LIMIT 100"
        )
        .select_as::<Message>()
        .await?;
        messages.reverse();
        Ok(messages)
    }
}
