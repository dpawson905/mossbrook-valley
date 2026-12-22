use laravel::db::Json;
use laravel::prelude::Enum;
use laravel::validation::{Field, RuleError, ValidationRule};
use serde::{Deserialize, Serialize};

#[laravel::input]
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Json)]
#[serde(deny_unknown_fields)]
pub struct Look {
    #[validate(required)]
    face: Face,
    #[validate(required)]
    hair: Hair,
    #[validate(required)]
    tone: Tone,
    #[validate(required)]
    outfit: Outfit,
    #[validate(required)]
    glasses: Glasses,
    #[validate(required, Boolean)]
    beard: bool,
}

struct Boolean;

impl ValidationRule for Boolean {
    async fn validate(&self, field: &Field<'_>) -> Result<(), RuleError> {
        if field.value.is_some_and(|value| value.is_bool()) {
            Ok(())
        } else {
            Err(field.reject("Choose true or false for :attribute."))
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
enum Face {
    Sunny,
    Bright,
    Calm,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
enum Hair {
    Crop,
    Bob,
    Tail,
    Twins,
    Long,
    Cap,
    Waves,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
enum Tone {
    Black,
    Umber,
    Auburn,
    Honey,
    Silver,
    Coral,
    Teal,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
enum Outfit {
    Trail,
    Dungarees,
    Sailor,
    Skater,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
enum Glasses {
    None,
    Round,
    Square,
}
