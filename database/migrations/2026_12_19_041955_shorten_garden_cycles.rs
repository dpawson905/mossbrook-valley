use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    let now = laravel::now().timestamp();
    // Freeze the rollout calendar here. Packed crops follow the same household clock.
    db::query!(
        tx,
        "WITH cycles AS (
            SELECT c.id, COALESCE(c.regrowth_at, c.planted_at) AS started, h.crop_rate,
                   CASE WHEN c.regrowth_at IS NULL THEN p.first_hours ELSE p.repeat_hours END AS hours,
                   c.watered, c.visitor_boosted
            FROM crops c JOIN homesteads h ON h.id = c.homestead_id
            JOIN (VALUES
                ('radish',12,NULL), ('basil',18,NULL), ('lettuce',24,NULL), ('lavender',24,NULL),
                ('spinach',48,NULL), ('turnip',48,NULL), ('potato',72,NULL), ('carrot',72,NULL),
                ('sunflower',72,NULL), ('strawberry',96,48), ('tomato',96,48), ('pepper',120,48),
                ('pumpkin',120,48), ('blueberry',168,72), ('apple',240,72)
            ) AS p(kind, first_hours, repeat_hours) ON p.kind = c.kind
            WHERE NOT c.ripe AND c.ready_at > {now}
        ), deadlines AS (
            SELECT id, started + INTERVAL '1 second' * (
                (hours * 3600 - LEAST(hours, 72) * (watered::int * 600 + visitor_boosted::int * 300))
                / crop_rate
            ) AS deadline
            FROM cycles WHERE hours IS NOT NULL
        )
        UPDATE crops c SET ready_at = d.deadline,
            water_due_at = CASE WHEN c.water_due_at < d.deadline THEN c.water_due_at END,
            rain_due_at = CASE WHEN c.rain_due_at < d.deadline THEN c.rain_due_at END
        FROM deadlines d WHERE c.id = d.id AND c.ready_at > d.deadline"
    )
    .update()
    .await?;

    // Moving a bush can change updated_at. Its old 21-day deadline records the true start.
    db::query!(
        tx,
        "UPDATE placed_objects o
         SET berries_ready_at = o.berries_ready_at - INTERVAL '1 hour' * ((21 * 24 - 72) / h.crop_rate)
         FROM homesteads h WHERE o.homestead_id = h.id AND o.kind = 'berry_bush' AND o.berries_ready_at > {now}"
    )
    .update()
    .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::actions::goals;
    use crate::models::{Camp, Crop, CropKind::*, Homestead, Landing, ObjectKind, PlacedObject, User};
    use laravel::model::create;
    use laravel::testing::prelude::*;
    use laravel::time::Dates;

    #[laravel::test(app = crate::testing::create)]
    async fn rollout_caps_in_progress_deadlines_and_preserves_prior_harvests(app: Application) -> laravel::Result<()> {
        crate::testing::sunny_start(&app);
        let now = laravel::now().timestamp();
        let start = now.minus(8.hours());
        let mut crops = vec![];
        let mut bushes = vec![];
        for rate in [1_i16, 4] {
            let owner = User::factory().create().await?;
            let home = create!(Homestead {
                owner_id: owner.id,
                name: "Meadow",
                code: format!("GARDEN{rate}"),
                crop_rate: rate,
                goals: goals::starter()
            })
            .await?;
            let rate = i64::from(rate);
            for (x, kind, watered, visitor_boosted, old_hours, new_hours) in [
                (1, Turnip, false, false, 1080, 48),
                (2, Carrot, true, false, 1536, 60),
                (3, Strawberry, false, true, 1491, 90),
                (4, Pumpkin, true, true, 1815, 102),
                (5, Sunflower, true, false, 1632, 60),
                (6, Lavender, true, true, 1650, 18),
                (7, Apple, true, true, 3960, 222),
                // An earlier promise, a ripe crop, and an overdue crop awaiting catch-up.
                (8, Apple, false, false, 40, 40),
                (9, Carrot, true, false, 7, 7),
                (10, Turnip, false, false, 8, 8),
            ] {
                let old = create!(Crop {
                    homestead_id: home.id,
                    kind,
                    x,
                    z: 1,
                    planted_at: start,
                    ready_at: start.plus((old_hours * 3600_i64 / rate).seconds()),
                    watered,
                    visitor_boosted,
                    ripe: x == 9,
                })
                .await?;
                crops.push((old, start.plus((new_hours * 3600_i64 / rate).seconds())));
            }
            for (x, elapsed) in [(1, 5), (2, 73)] {
                let picked = now.minus(elapsed.hours());
                let bush = create!(PlacedObject {
                    homestead_id: home.id,
                    kind: ObjectKind::BerryBush,
                    x,
                    z: 2,
                    berries_ready_at: picked.plus((21 * 24 / rate).hours()),
                })
                .await?;
                bushes.push((bush.id, picked.plus((72 / rate).hours())));
            }
            let resident = User::factory().create().await?;
            let packed = create!(Homestead {
                owner_id: resident.id,
                name: "Meadow",
                code: format!("PACKED{rate}"),
                goals: goals::starter(),
                crop_rate: home.crop_rate,
                root_id: home.id,
                slot: 4,
                packed_at: now,
                opening: (Landing {
                    site: Some(Camp::Pond),
                    ..Landing::default()
                }),
            })
            .await?;
            let tree = create!(PlacedObject {
                homestead_id: packed.id,
                kind: ObjectKind::AppleTree,
                x: 0,
                z: 0,
                packed: true
            })
            .await?;
            let fruit = create!(Crop {
                homestead_id: packed.id,
                kind: Apple,
                x: 0,
                z: 0,
                packed_with: tree.id,
                planted_at: start.minus(250.days()),
                regrowth_at: start,
                ready_at: start.plus((42 * 24 / rate).hours()),
                watered: true,
                rain_watered: true,
                visitor_boosted: true
            })
            .await?;
            crops.push((fruit, start.plus((54 * 3600 / rate).seconds())));
        }

        db::transaction(async |tx| migrate(tx).await).await?;
        for (before, deadline) in crops {
            let after = Crop::find_or_fail(before.id).await?;
            assert_eq!(after.ready_at, deadline);
            assert!(after.ready_at <= before.ready_at);
            assert_eq!(after.planted_at, before.planted_at);
            assert_eq!(after.regrowth_at, before.regrowth_at);
            assert_eq!(after.packed_with, before.packed_with);
            assert_eq!(after.ripe, before.ripe);
            assert_eq!(after.watered, before.watered);
            assert_eq!(after.rain_watered, before.rain_watered);
            assert_eq!(after.visitor_boosted, before.visitor_boosted);
        }
        for &(id, deadline) in &bushes {
            assert_eq!(PlacedObject::find_or_fail(id).await?.berries_ready_at, Some(deadline));
        }
        app.job(crate::jobs::AdvanceHomesteads).await.assert_succeeded();
        for (id, deadline) in bushes {
            assert_eq!(
                PlacedObject::find_or_fail(id).await?.berries_ready_at,
                (deadline > now).then_some(deadline)
            );
        }
        Ok(())
    }
}
