use laravel::prelude::*;
use laravel::validation::{Field, RuleError, ValidationRule, invalid};

use super::{JsonInteger, home};
use crate::actions::{mini_golf, snapshot::Snapshot};
use crate::models::User;

struct ThreeHoles;

impl ValidationRule for ThreeHoles {
    async fn validate(&self, field: &Field<'_>) -> Result<(), RuleError> {
        if field
            .value
            .and_then(|v| v.as_array())
            .is_some_and(|scores| scores.len() == 3)
        {
            Ok(())
        } else {
            Err(field.reject("Send a score for each of the three holes."))
        }
    }
}

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct Round {
    #[validate(required, JsonInteger, min_value(1), max_value(9007199254740991_u64))]
    course_id: u64,
    #[validate(bail, required, ThreeHoles, each(required, JsonInteger, between(1, 99)))]
    strokes: Vec<u8>,
}

pub async fn store(
    Authenticated(player): Authenticated<User>,
    session: Session,
    Valid(input): Valid<Round>,
) -> laravel::Result<Json<Snapshot>> {
    let Ok(strokes) = input.strokes.try_into() else {
        invalid!(strokes => "Send a score for each of the three holes.");
    };
    home::at_home(&player, &session, |home| {
        mini_golf::record(home, input.course_id, strokes)
    })
    .await
}
