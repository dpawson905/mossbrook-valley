pub mod animals;
pub mod cabin_upgrades;
pub mod chat;
pub mod claims;
pub mod donations;
pub mod favors;
pub mod fishing;
pub mod furniture;
pub mod garden;
pub mod glen;
pub mod helper;
pub mod home;
pub mod interior;
pub mod invitations;
pub mod islands;
pub mod logins;
pub mod lumber;
pub mod mini_golf;
pub mod opening;
pub mod placements;
pub mod play;
pub mod profiles;
pub mod registrations;
pub mod residents;
pub mod security;
pub mod sessions;
pub mod sharing;
pub mod signals;
pub mod storage;
pub mod trade;
pub mod treasure;
pub mod visits;
pub mod welcome;
pub mod workshop;

use laravel::validation::{Field, RuleError, ValidationRule};

use crate::actions::plot::terrain::{MAX_X, MAX_Z};

enum FarmAxis {
    X,
    Z,
}

impl ValidationRule for FarmAxis {
    async fn validate(&self, field: &Field<'_>) -> Result<(), RuleError> {
        let limit = match self {
            Self::X => MAX_X,
            Self::Z => MAX_Z,
        };
        if field
            .value
            .and_then(|v| v.as_number())
            .and_then(|n| n.as_f64())
            .is_some_and(|n| (0.0..=f64::from(limit)).contains(&n))
        {
            Ok(())
        } else {
            Err(field.reject(format!("Send :attribute as a number between 0 and {limit}.")))
        }
    }
}

struct Confirm(&'static str);
impl ValidationRule for Confirm {
    async fn validate(&self, field: &Field<'_>) -> Result<(), RuleError> {
        if field.value.and_then(|v| v.as_bool()) == Some(true) {
            Ok(())
        } else {
            Err(field.reject(self.0))
        }
    }
}

struct JsonInteger;

impl ValidationRule for JsonInteger {
    async fn validate(&self, field: &Field<'_>) -> Result<(), RuleError> {
        match field.value.and_then(|value| value.as_number()).and_then(|n| n.as_i64()) {
            Some(_) => Ok(()),
            None => Err(field.reject("Send :attribute as a whole number.")),
        }
    }
}

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct ById {
    #[validate(required, min_value(1), max_value(9007199254740991_u64))]
    id: u64,
}

#[laravel::input]
#[validate(authenticated)]
#[serde(deny_unknown_fields)]
pub struct Coordinates {
    #[validate(required, FarmAxis::X)]
    x: i16,
    #[validate(required, FarmAxis::Z)]
    z: i16,
}

impl Coordinates {
    fn tile(self) -> crate::actions::plot::Tile {
        crate::actions::plot::Tile { x: self.x, z: self.z }
    }
}
