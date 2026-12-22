use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("placed_objects", |table| {
            table.drop_check("placed_objects_production");
        })
        .await?;
    tx.query(
        "ALTER TABLE placed_objects ADD CONSTRAINT placed_objects_production CHECK (
            (work_started_at IS NULL AND work_ready_at IS NULL AND NOT work_pending AND lumber_quantity = 0)
            OR (work_started_at IS NOT NULL AND work_ready_at IS NOT NULL AND work_started_at < work_ready_at
                AND ((kind IN ('barn', 'coop', 'greenhouse', 'lumber_yard') AND lumber_quantity = 0)
                    OR (kind = 'lumber_yard' AND lumber_quantity BETWEEN 1 AND 24)))
        )",
    )
    .statement()
    .await?;

    // Keep an earlier promise and leave completed cabins' historical dates intact.
    tx.query(
        "WITH pending AS (
            SELECT id, to_timestamp((opening->>'construction_started_at')::bigint
                       + (20 * 3600) / construction_rate) AS deadline
            FROM homesteads
            WHERE cabin_level = 0 AND cabin_ready_at IS NOT NULL
        )
        UPDATE homesteads h SET cabin_ready_at = p.deadline
        FROM pending p WHERE h.id = p.id AND h.cabin_level = 0 AND h.cabin_ready_at > p.deadline",
    )
    .update()
    .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::migrate;
    use crate::actions::goals;
    use crate::models::{Camp, Homestead, Landing, ObjectKind, PlacedObject, User};
    use laravel::db;
    use laravel::model::create;
    use laravel::testing::prelude::*;
    use laravel::time::Dates;

    #[laravel::test(app = crate::testing::create)]
    async fn only_pending_cabins_with_later_deadlines_are_shortened_from_their_original_start(
        app: Application,
    ) -> laravel::Result<()> {
        crate::testing::sunny_start(&app);
        let start = laravel::now().timestamp().minus(9.hours());
        let opening = Landing {
            cinematic_finished_at: Some(start.as_second()),
            salvaged_at: Some(start.as_second()),
            site: Some(Camp::Willow),
            tutorial_complete: true,
            construction_started_at: Some(start.as_second()),
            ..Landing::default()
        };
        let mut saves = vec![];
        for (code, rate, level, before, after) in [
            ("NORMAL", 1, 0, 48, 20),
            ("FAST", 4, 0, 12, 5),
            ("EARLY", 1, 0, 12, 12),
            ("FINISHED", 1, 1, 48, 48),
        ] {
            let owner = User::factory().create().await?;
            let home = create!(Homestead {
                owner_id: owner.id,
                name: "Willow",
                code,
                goals: goals::starter(),
                construction_rate: rate,
                cabin_level: level,
                coins: 127,
                opening: opening.clone(),
                cabin_ready_at: start.plus(before.hours())
            })
            .await?;
            saves.push((home, start.plus(after.hours())));
        }
        let mut projects = vec![];
        for (kind, x, width, depth, lumber_quantity, hours) in [
            (ObjectKind::Barn, 24, 4, 3, 0, 24),
            (ObjectKind::LumberYard, 32, 3, 2, 20, 1),
        ] {
            let work = create!(PlacedObject {
                homestead_id: saves[0].0.id,
                kind,
                x,
                z: 0,
                width,
                depth,
                work_started_at: start,
                work_ready_at: start.plus(hours.hours()),
                work_pending: true,
                lumber_quantity
            })
            .await?;
            projects.push(work);
        }

        db::transaction(async |tx| migrate(tx).await).await?;

        for (original, deadline) in saves {
            let saved = Homestead::find_or_fail(original.id).await?;
            assert_eq!(saved.cabin_ready_at, Some(deadline));
            assert_eq!(saved.opening, original.opening);
            assert_eq!(saved.cabin_level, original.cabin_level);
            assert_eq!(saved.coins, original.coins);
        }
        for original in projects {
            let saved = PlacedObject::find_or_fail(original.id).await?;
            assert_eq!((saved.width, saved.depth), (original.width, original.depth));
            assert_eq!(saved.work_started_at, original.work_started_at);
            assert_eq!(saved.work_ready_at, original.work_ready_at);
            assert_eq!(saved.lumber_quantity, original.lumber_quantity);
            assert!(saved.work_pending);
        }
        Ok(())
    }
}
