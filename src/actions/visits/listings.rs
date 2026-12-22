use laravel::db;
use laravel::str::Uuid;
use laravel::time::Timestamp;
use serde::Serialize;

use crate::actions::{clock::Clock, snapshot::PublicPlayer};
use crate::models::{Look, User};

const PAGE_SIZE: i64 = 12;

#[derive(Serialize)]
pub struct Directory {
    page: u32,
    has_more: bool,
    farms: Vec<Postcard>,
}

#[derive(Serialize)]
struct Postcard {
    room: Uuid,
    name: String,
    owner: PublicPlayer,
    cabin_level: i16,
    season: &'static str,
    animals: u64,
    crops: u64,
    trees: u64,
}

#[derive(db::FromRow)]
struct CardRow {
    room: Uuid,
    name: String,
    owner_id: u64,
    display_name: String,
    coat: String,
    hat: String,
    skin: String,
    look: Option<Look>,
    cabin_level: i16,
    animals: u64,
    crops: u64,
    trees: u64,
}

impl Directory {
    pub async fn load(player: &User, page: u32) -> laravel::Result<Self> {
        let me = player.id;
        let offset = (i64::from(page) - 1) * PAGE_SIZE;
        let limit = PAGE_SIZE + 1;
        let rows = db::query!(
            "SELECT h.room, h.name, h.owner_id, h.cabin_level, u.name AS display_name, u.coat, u.hat, u.skin, u.look,
                    (SELECT count(*) FROM animals a JOIN homesteads m ON m.id=a.homestead_id
                     WHERE (m.id=h.id OR m.root_id=h.id) AND m.packed_at IS NULL AND NOT a.packed) AS animals,
                    garden.crops, garden.trees
             FROM homesteads h JOIN users u ON u.id = h.owner_id
             CROSS JOIN LATERAL (
                SELECT count(*) FILTER (WHERE c.kind <> 'apple') AS crops,
                       count(*) FILTER (WHERE c.kind = 'apple') AS trees
                FROM crops c JOIN homesteads m ON m.id=c.homestead_id
                WHERE (m.id=h.id OR m.root_id=h.id) AND m.packed_at IS NULL AND c.packed_with IS NULL
             ) garden
             WHERE h.root_id IS NULL AND h.privacy = 'public' AND h.owner_id <> {me} AND u.demo_expires_at IS NULL
              AND NOT EXISTS (SELECT 1 FROM homesteads m WHERE m.root_id=h.id AND m.owner_id={me} AND m.packed_at IS NULL)
             ORDER BY h.id LIMIT {limit} OFFSET {offset}"
        )
        .select_as::<CardRow>()
        .await?;
        let season = Clock::read().season();
        Ok(Self {
            page,
            has_more: rows.len() > PAGE_SIZE as usize,
            farms: rows
                .into_iter()
                .take(PAGE_SIZE as usize)
                .map(|row| Postcard {
                    room: row.room,
                    name: row.name,
                    cabin_level: row.cabin_level,
                    season,
                    owner: PublicPlayer::new(row.owner_id, row.display_name, row.coat, row.hat, row.skin, row.look),
                    animals: row.animals,
                    crops: row.crops,
                    trees: row.trees,
                })
                .collect(),
        })
    }
}

#[derive(Serialize)]
pub struct Guestbook {
    page: u32,
    has_more: bool,
    entries: Vec<Note>,
}

#[derive(Serialize)]
struct Note {
    id: u64,
    author: PublicPlayer,
    message: String,
    created_at: i64,
}

#[derive(db::FromRow)]
struct NoteRow {
    id: u64,
    author_id: u64,
    name: String,
    coat: String,
    hat: String,
    skin: String,
    look: Option<Look>,
    message: String,
    created_at: Timestamp,
}

impl Guestbook {
    pub async fn load(owner: &User, page: u32) -> laravel::Result<Self> {
        let me = owner.id;
        let slot = crate::actions::islands::current_slot(owner);
        laravel::abort_if(slot > 3, 403)?;
        let offset = (i64::from(page) - 1) * PAGE_SIZE;
        let limit = PAGE_SIZE + 1;
        let rows = db::query!(
            "SELECT n.id, n.author_id, n.message, n.created_at, u.name, u.coat, u.hat, u.skin, u.look
             FROM guestbook_entries n JOIN homesteads h ON h.id = n.homestead_id
             JOIN users u ON u.id = n.author_id
             WHERE h.owner_id = {me} AND h.slot = {slot}
             ORDER BY n.id DESC LIMIT {limit} OFFSET {offset}"
        )
        .select_as::<NoteRow>()
        .await?;
        Ok(Self {
            page,
            has_more: rows.len() > PAGE_SIZE as usize,
            entries: rows
                .into_iter()
                .take(PAGE_SIZE as usize)
                .map(|row| Note {
                    id: row.id,
                    author: PublicPlayer::new(row.author_id, row.name, row.coat, row.hat, row.skin, row.look),
                    message: row.message,
                    created_at: row.created_at.as_second(),
                })
                .collect(),
        })
    }
}
