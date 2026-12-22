use laravel::Application;
use laravel::foundation::ApplicationBuilder;
use laravel::time::Timestamp;

pub use crate::actions::chat::purge as purge_chat;
pub use crate::actions::starter::legacy_garden;

/// Sunny at midnight UTC, clouds at 00:20, first rain at 00:40.
pub fn sunny_start(app: &Application) {
    app.travel_to("2026-07-01T00:00:00Z".parse::<Timestamp>().unwrap());
}

/// Create a fresh application for tests, reading `.env.testing` or `.env` with the overrides below.
pub fn create() -> Application {
    configure().create()
}

pub fn configure() -> ApplicationBuilder {
    crate::configure()
        .for_testing(env!("CARGO_MANIFEST_DIR"))
        .with_envs([
            ("REVERB_APP_ID", laravel::str::random(16)),
            ("REVERB_APP_KEY", laravel::str::random(24)),
            ("REVERB_APP_SECRET", laravel::str::random(32)),
        ])
        .with_envs([
            ("APP_ENV", "testing"),
            ("APP_DEBUG", "true"),
            ("BCRYPT_ROUNDS", "4"),
            ("BROADCAST_CONNECTION", "discard"),
            ("CACHE_STORE", "memory"),
            ("FEATURE_STORE", "memory"),
            ("INERTIA_SSR", "false"),
            ("MAIL_MAILER", "log"),
            ("HEARTHSTEAD_MAIL", "off"),
            ("HEARTHSTEAD_INVITE_REQUIRED", "false"),
            // The sunny_start fixture is midnight UTC, 10 AM at Rowan's stall.
            ("HEARTHSTEAD_MARKET_TIMEZONE", "Australia/Brisbane"),
            ("RESEND_API_KEY", ""),
            ("RESEND_EMAIL", ""),
            ("RESEND_DOMAIN", ""),
            ("MAIL_FROM_ADDRESS", ""),
            ("MAIL_FROM_NAME", ""),
            ("OTEL_SDK_DISABLED", "true"),
            ("QUEUE_CONNECTION", "sync"),
            ("SEARCH_ENGINE", "database"),
            ("SESSION_DRIVER", "memory"),
            ("SMS_SENDER", "log"),
            ("WORKFLOW_STORE", "memory"),
        ])
        .refresh_database()
}
