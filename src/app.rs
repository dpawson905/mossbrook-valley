use laravel::foundation::ApplicationBuilder;
use laravel::http::middleware::TrimStrings;
use laravel::{Application, inertia, model};

use crate::config::services::Web;
use crate::game_release::GameRelease;
use crate::http::middleware::{HandleInertiaRequests, cache_game_assets, game_error};
use crate::models::User;
use crate::routes;

laravel::db::migrations!(fn migrations = "database/migrations");

pub fn configure() -> ApplicationBuilder {
    Application::configure()
        .with_migrations(migrations())
        .with_schema(laravel::db::schema!("database/schema"))
        .with_auth(|auth, _| {
            auth.session::<model::Users<User>>();
        })
        .with_services(|app| {
            app.instance(GameRelease::load(&app.config().app));
            app.mail().extend(crate::mail::WELCOME, async |_, mailer| {
                crate::mail::WelcomeTransport::new(mailer)
            });
        })
        .with_routing(|routing, _| {
            routing
                .web(routes::web::routes)
                .api(routes::api::routes)
                .channels(routes::channels::routes)
                .health("/up");
        })
        .with_middleware(|middleware, config| {
            if config.section::<Web>().trust_proxy {
                // Only enable behind a private gateway that replaces forwarded headers.
                middleware.trust_proxies(["*"]);
            }
            middleware.replace(TrimStrings::except(["approach"]));
            middleware.append(cache_game_assets);
            middleware.web(|web| {
                web.append(inertia::middleware(HandleInertiaRequests));
            });
        })
        .with_errors(|errors, _| {
            errors.dont_flash(["code", "secret", "recovery_codes", "invitation", "token", "body"]);
            errors.respond(game_error);
        })
}

pub fn create() -> Application {
    configure().create()
}
