use std::str::FromStr;

use laravel::config::Section;
use laravel::time::tz::{TimeZone, TimeZoneDatabase};

#[derive(Debug, Clone, Section)]
pub struct Sentry {
    #[env("SENTRY_DSN")]
    pub dsn: Option<String>,
}

#[derive(Clone, Section)]
pub struct Registration {
    #[env("HEARTHSTEAD_INVITE_REQUIRED", default = true)]
    pub invite_required: bool,
}

#[derive(Clone, Section)]
pub struct Market {
    #[env("HEARTHSTEAD_MARKET_TIMEZONE", default = "America/New_York".parse().expect("bundled time zone"))]
    pub time_zone: IanaZone,
}

#[derive(Clone)]
pub struct IanaZone {
    pub name: String,
    pub zone: TimeZone,
}

impl FromStr for IanaZone {
    type Err = &'static str;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        let invalid = "expected an IANA time zone such as America/New_York";
        let zone = TimeZoneDatabase::bundled().get(value).map_err(|_| invalid)?;
        let name = zone.iana_name().ok_or(invalid)?.to_owned();
        Ok(Self { name, zone })
    }
}

#[derive(Clone, Section)]
pub struct Web {
    #[env("HEARTHSTEAD_TRUST_PROXY", default = false)]
    pub trust_proxy: bool,

    #[env("REVERB_APP_KEY")]
    pub reverb_key: Option<String>,
}

#[test]
fn market_defaults_to_new_york_and_rejects_unknown_time_zones() {
    use laravel::config::Env;

    assert_eq!(Market::default().time_zone.name, "America/New_York");
    for invalid in ["Etc/Unknown", "Not/A_Time_Zone"] {
        let env = Env::from_iter([("HEARTHSTEAD_MARKET_TIMEZONE", invalid)]);
        Market::from_env(&env);
        assert!(env.validate().is_err());
    }
}
