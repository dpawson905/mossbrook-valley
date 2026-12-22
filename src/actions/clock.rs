use crate::models::Homestead;
use laravel::db;
use laravel::str::Uuid;
use laravel::time::Timestamp;

const SLOT_SECONDS: i64 = 20 * 60;
const BLOCK_SLOTS: i64 = 12;

pub struct Clock {
    pub now: Timestamp,
    // Float timing and shared swimmer availability must use the same subsecond instant.
    pub(super) precise: Timestamp,
    pub month: i8,
    day: i8,
}

impl Clock {
    pub fn read() -> Self {
        let time = laravel::now();
        Self {
            now: Timestamp::from_second(time.timestamp().as_second()).expect("valid server timestamp"),
            precise: time.timestamp(),
            month: time.month(),
            day: time.day(),
        }
    }

    pub fn weather(&self) -> (&'static str, i64) {
        let slot = self.now.as_second().div_euclid(SLOT_SECONDS);
        (self.weather_at(slot), (slot + 1) * SLOT_SECONDS)
    }

    pub fn first_rain(&self) -> Timestamp {
        let start = self.now.as_second().div_euclid(SLOT_SECONDS);
        // This window includes a complete 12-slot block. Each has two showers,
        // even across a season change because snow only replaces clouds.
        let slot = (start..start + 2 * BLOCK_SLOTS)
            .find(|&slot| self.weather_at(slot) == "rain")
            .expect("every forecast block includes rain");
        Timestamp::from_second(slot * SLOT_SECONDS)
            .expect("valid forecast time")
            .max(self.now)
    }

    fn weather_at(&self, slot: i64) -> &'static str {
        // Rotate a balanced four-hour forecast. The extra shifts every 5 and 47
        // blocks keep the six blocks in a day from lining up again tomorrow.
        let block = slot.div_euclid(BLOCK_SLOTS);
        let shift = 2 * block + block.div_euclid(5) + block.div_euclid(47);
        match (slot + shift).rem_euclid(BLOCK_SLOTS) {
            6 if self.season() == "winter" => "snow",
            1 | 3 | 6 | 9 => "cloudy",
            2 | 10 => "rain",
            _ => "sunny",
        }
    }

    pub fn season(&self) -> &'static str {
        match self.month {
            3..=5 => "spring",
            6..=8 => "summer",
            9..=11 => "autumn",
            _ => "winter",
        }
    }

    pub fn festival(&self) -> Option<&'static str> {
        matches!((self.month, self.day), (12, 20..) | (1, ..=3)).then_some("lantern")
    }
}

#[derive(db::FromRow)]
struct Change {
    room: Option<Uuid>,
    water_due: bool,
}

// Both paths hold the home locks. Return whether Kit's totals need refreshing.
pub(super) async fn advance(ids: &[u64], now: Timestamp) -> laravel::Result<bool> {
    // If a shower or Kit came first, replay it before declaring a crop ripe.
    let changes = db::query!(
        "WITH ripened AS (
            UPDATE crops SET ripe = true, water_due_at = NULL, rain_due_at = NULL, updated_at = {now}
            WHERE NOT ripe AND ready_at <= {now} AND homestead_id IN ({...ids})
              AND ready_at = LEAST(ready_at, water_due_at, rain_due_at)
            RETURNING homestead_id, packed_with IS NULL AS visible
         ), berries AS (
            UPDATE placed_objects SET berries_ready_at = NULL, updated_at = {now}
            WHERE berries_ready_at <= {now} AND homestead_id IN ({...ids})
            RETURNING homestead_id, NOT packed AS visible
         ), finished AS (
            UPDATE placed_objects SET work_pending = false, updated_at = {now}
            WHERE work_pending AND work_ready_at <= {now} AND homestead_id IN ({...ids})
            RETURNING homestead_id, (lumber_quantity = 0 AND NOT packed) AS visible
         ), watering AS (
            SELECT homestead_id, packed_with IS NULL AS visible FROM crops
            WHERE NOT ripe AND homestead_id IN ({...ids})
              AND (water_due_at <= {now} OR rain_due_at <= {now})
         ), affected AS (
            SELECT homestead_id, bool_or(visible) AS visible
            FROM (SELECT * FROM ripened UNION ALL SELECT * FROM berries
                  UNION ALL SELECT * FROM finished UNION ALL SELECT * FROM watering) changed
            GROUP BY homestead_id
         )
         SELECT CASE WHEN a.visible AND h.packed_at IS NULL AND (r.privacy <> 'private' OR EXISTS (
                    SELECT 1 FROM homesteads n WHERE n.root_id=r.id AND n.packed_at IS NULL
                )) THEN r.room END AS room,
                h.id IN (SELECT homestead_id FROM watering) AS water_due
         FROM affected a JOIN homesteads h ON h.id=a.homestead_id
         JOIN homesteads r ON r.id=COALESCE(h.root_id,h.id)"
    )
    .select_as::<Change>()
    .await?;
    let kit_watered = changes.iter().any(|change| change.water_due) && super::growth::water_due(ids, now).await?;
    for room in changes
        .into_iter()
        .filter_map(|change| change.room)
        .collect::<std::collections::BTreeSet<_>>()
    {
        super::live::changed(room).await?;
    }

    // Count crossed deadlines, advancing from the old deadline to retain the partial day.
    db::query!(
        "UPDATE animals AS a
         SET available = a.available + due.drops,
             next_drop_at = a.next_drop_at + due.drops * (due.period * INTERVAL '1 second'),
             updated_at = {now}
         FROM (
             SELECT a.id, 86400 / h.animal_rate AS period,
                    1 + floor(extract(epoch FROM ({now}::timestamptz - a.next_drop_at)) / (86400 / h.animal_rate))::integer AS drops
             FROM animals a JOIN homesteads h ON h.id = a.homestead_id
             WHERE a.next_drop_at <= {now} AND a.kind IN ('chicken', 'goat', 'cow') AND a.homestead_id IN ({...ids})
         ) AS due
         WHERE a.id = due.id"
    )
    .update()
    .await?;
    Ok(kit_watered)
}

pub async fn advance_due(now: Timestamp) -> laravel::Result<()> {
    loop {
        let count = db::transaction(async |_| {
            let ids = db::query!(
                "WITH due AS MATERIALIZED (
                 SELECT h.id, COALESCE(h.root_id,h.id) AS island FROM homesteads h JOIN users u ON u.id = h.owner_id
                 WHERE (u.demo_expires_at IS NULL OR u.demo_expires_at > {now}) AND h.id IN (
                    SELECT homestead_id FROM crops WHERE NOT ripe AND ready_at <= {now}
                    UNION SELECT homestead_id FROM crops WHERE NOT ripe AND water_due_at <= {now}
                    UNION SELECT homestead_id FROM crops WHERE NOT ripe AND rain_due_at <= {now}
                    UNION SELECT homestead_id FROM placed_objects WHERE berries_ready_at <= {now}
                    UNION SELECT homestead_id FROM placed_objects WHERE work_pending AND work_ready_at <= {now}
                    UNION SELECT homestead_id FROM animals WHERE next_drop_at <= {now}
                    UNION SELECT id FROM homesteads WHERE cabin_level = 0 AND cabin_ready_at <= {now}
                 )
                ), locked AS MATERIALIZED (
                  SELECT r.id FROM homesteads r WHERE r.id IN (SELECT island FROM due)
                  ORDER BY r.id LIMIT 128 FOR UPDATE OF r SKIP LOCKED
                )
                SELECT h.id FROM homesteads h JOIN due d ON h.id=d.id
                WHERE d.island IN (SELECT id FROM locked) ORDER BY h.id LIMIT 128 FOR UPDATE OF h"
            )
            .select_as::<u64>()
            .await?;
            if !ids.is_empty() {
                for mut home in Homestead::query()
                    .filter(Homestead::id.is_in(&ids))
                    .filter(
                        (Homestead::cabin_level.eq(0) & Homestead::cabin_ready_at.le(now))
                            | db::raw!(
                                "(layout = 'valley' AND opening IS NOT NULL AND opening->'starter_soil' IS NULL
                            AND goals @> jsonb_build_array(jsonb_build_object('key', 'harvest', 'progress', 0)))"
                            ),
                    )
                    .get()
                    .await?
                {
                    home.restore_starter_soil().await?;
                    super::opening::complete_cabin(&mut home, now).await?;
                }
                advance(&ids, now).await?;
                super::helper::collect(&ids, now).await?;
            }
            Ok(ids.len())
        })
        .await?;
        if count < 128 {
            return Ok(());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use laravel::testing::prelude::*;
    use std::collections::BTreeSet;

    #[laravel::test(app = crate::testing::create)]
    fn every_day_has_balanced_weather_without_extended_storms(app: Application) {
        app.travel_to("2027-01-01T00:00:00Z".parse::<Timestamp>().unwrap());
        let mut wet_streak = 0;
        let mut pending_rain = None;
        for _ in 0..365 {
            let winter = matches!(laravel::now().month(), 12 | 1 | 2);
            let (mut sun, mut clouds, mut rain, mut snow) = (0, 0, 0, 0);
            for _ in 0..72 {
                let time = Clock::read();
                let (weather, next) = time.weather();
                assert_eq!(next, time.now.as_second() + 1200);
                let rain_at = time.first_rain();
                if let Some(expected) = pending_rain {
                    assert_eq!(rain_at, expected, "Forecast moved at {}", time.now);
                }
                assert_eq!(rain_at == time.now, weather == "rain");
                pending_rain = (rain_at > time.now).then_some(rain_at);
                match weather {
                    "sunny" => sun += 1,
                    "cloudy" => clouds += 1,
                    "rain" => rain += 1,
                    "snow" if winter => snow += 1,
                    _ => panic!("Unexpected {weather} at {}", time.now),
                }
                wet_streak = if matches!(weather, "rain" | "snow") {
                    wet_streak + 1
                } else {
                    0
                };
                assert!(wet_streak <= 2, "Long storm at {}", time.now);
                app.travel(20.minutes());
            }
            assert_eq!(
                (sun, clouds, rain, snow),
                if winter { (36, 18, 12, 6) } else { (36, 24, 12, 0) }
            );
        }
    }

    #[laravel::test(app = crate::testing::create)]
    fn lanterns_hang_from_the_solstice_into_the_new_year(app: Application) {
        for (time, festival) in [
            ("2026-12-19T23:59:59Z", None),
            ("2026-12-20T00:00:00Z", Some("lantern")),
            ("2026-12-31T23:59:59Z", Some("lantern")),
            ("2027-01-03T23:59:59Z", Some("lantern")),
            ("2027-01-04T00:00:00Z", None),
            ("2027-07-01T00:00:00Z", None),
        ] {
            app.travel_to(time.parse::<Timestamp>().unwrap());
            assert_eq!(Clock::read().festival(), festival, "{time}");
        }
    }

    #[laravel::test(app = crate::testing::create)]
    fn returning_at_the_same_time_sees_variety_without_a_short_repeat(app: Application) {
        for hour in ["00:15", "07:45", "12:30", "19:15", "23:55"] {
            let start = format!("2027-07-01T{hour}:00Z").parse::<Timestamp>().unwrap();
            app.travel_to(start);
            let mut visits = Vec::new();
            for _ in 0..28 {
                visits.push(Clock::read().weather().0);
                app.travel(1.day());
            }
            assert_eq!(
                visits.iter().copied().collect::<BTreeSet<_>>(),
                BTreeSet::from(["sunny", "cloudy", "rain"])
            );
            for cycle in 1..=14 {
                assert_ne!(
                    visits[..28 - cycle],
                    visits[cycle..],
                    "Repeats every {cycle} days at {hour}"
                );
            }
            app.travel_to(start);
            assert_eq!(Clock::read().weather().0, visits[0]);
        }
    }
}
