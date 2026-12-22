use laravel::model::update;
use laravel::validation::invalid;

use crate::models::{Homestead, ObjectKind, PlacedObject};

pub async fn record(mut home: Homestead, course_id: u64, strokes: [u8; 3]) -> laravel::Result<String> {
    let island = home.island_id();
    let households = Homestead::query()
        .filter(Homestead::id.eq(island) | Homestead::root_id.eq(island))
        .filter(Homestead::packed_at.is_null())
        .select_column(Homestead::id);
    let course = PlacedObject::query()
        .filter(PlacedObject::id.eq(course_id) & PlacedObject::kind.eq(ObjectKind::MiniGolf))
        .filter(PlacedObject::homestead_id.is_in(households) & PlacedObject::packed.eq(false))
        .first_or_fail()
        .await?;
    if course.under_construction() {
        invalid!(course_id => "Wait for the mini golf course to finish construction first.");
    }

    let mut mini_golf = home.mini_golf;
    let Some(rounds) = mini_golf.rounds.checked_add(1) else {
        invalid!(strokes => "The scorecard is full.");
    };
    mini_golf.rounds = rounds;
    let score = total(strokes);
    let improved = mini_golf.best.is_none_or(|best| score < total(best));
    if improved {
        mini_golf.best = Some(strokes);
    }
    update!(home { mini_golf }).await?;
    Ok(if improved {
        format!("New personal best of {score} strokes!")
    } else {
        format!("Round saved with {score} strokes.")
    })
}

fn total(strokes: [u8; 3]) -> u16 {
    strokes.into_iter().map(u16::from).sum()
}
