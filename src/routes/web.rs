use crate::http::handlers::animals;
use crate::http::handlers::fishing;
use laravel::auth::Authenticate;
use laravel::http::middleware::Throttle;
use laravel::prelude::*;

use crate::http::handlers::garden::{
    beds, brush, gathering, harvests, lanterns, planting, soil, transplants, watering,
};
use crate::http::handlers::trade::{crafts, purchases, sales};
use crate::http::handlers::{
    cabin_upgrades, chat, claims, donations, favors, furniture, glen, helper, home, interior, invitations, islands,
    logins, lumber, mini_golf, opening, placements, play, profiles, registrations, residents, security, sessions,
    sharing, signals, storage, treasure, visits, welcome, workshop,
};
use crate::http::middleware::{
    HandleInertiaRequests, allow_registration, ensure_game_player, game_json, require_social,
};

pub fn routes(route: &mut Router) {
    route.get("/", welcome::show);

    route
        .prefix("/game")
        .without_middleware::<HandleInertiaRequests>()
        .middleware(game_json)
        .group(|route| {
            route.get("/session", sessions::show);
            route.post("/session", sessions::store);
            route
                .post("/register", registrations::store)
                .middleware((allow_registration, Throttle::per_minute(6).bucket("register")));
            route.post("/login", logins::store);

            route.middleware((Authenticate, ensure_game_player)).group(|route| {
                route.get("/home", home::show);
                route.post("/play", play::store);
                route.post("/play/pulse", play::pulse::store);
                route.get("/islands", islands::index);
                route.post("/islands", islands::store);
                route.post("/islands/select", islands::selection::store);
                route.post("/opening/finish", opening::cinematic::store);
                route.post("/opening/salvage", opening::salvage::store);
                route.post("/opening/tent", opening::tent::store);
                route.post("/opening/tent/preview", opening::relocation::create);
                route.post("/opening/tent/move", opening::relocation::store);
                route.post("/cabin/build", opening::construction::store);
                route
                    .post("/claim", claims::store)
                    .middleware(Throttle::per_minute(6).bucket("claim"));
                route
                    .get("/invitations", invitations::index)
                    .middleware(Throttle::per_minute(60).bucket("invitation-list"));
                route
                    .post("/invitations", invitations::store)
                    .middleware(Throttle::per_minute(6).bucket("invitation-create"));
                route
                    .post("/invitations/revoke", invitations::revocations::store)
                    .middleware(Throttle::per_minute(12).bucket("invitation-revoke"));
                route.post("/profile", profiles::update);
                route
                    .prefix("/security")
                    .middleware(Throttle::per_minute(8).bucket("security"))
                    .group(|route| {
                        route.post("/setup", security::store);
                        route.post("/confirm", security::confirmations::store);
                        route.post("/disable", security::destroy);
                        route.post("/recovery", security::recovery::store);
                    });
                route.middleware(require_social).group(|route| {
                    route.prefix("/chat").group(|route| {
                        route
                            .post("/sync", chat::store)
                            .middleware(Throttle::per_minute(120).bucket("chat-sync"));
                        route
                            .post("/messages", chat::messages::store)
                            .middleware(Throttle::per_minute(40).bucket("chat-messages"));
                        route
                            .post("/friends", chat::friends::store)
                            .middleware(Throttle::per_minute(12).bucket("chat-requests"));
                        route
                            .post("/friends/accept", chat::friends::update)
                            .middleware(Throttle::per_minute(30).bucket("chat-accept"));
                        route
                            .post("/friends/remove", chat::friends::destroy)
                            .middleware(Throttle::per_minute(30).bucket("chat-unfriend"));
                        route
                            .post("/groups", chat::groups::store)
                            .middleware(Throttle::per_minute(10).bucket("chat-groups"));
                        route
                            .post("/groups/add", chat::groups::update)
                            .middleware(Throttle::per_minute(30).bucket("chat-add"));
                        route
                            .post("/groups/remove", chat::groups::destroy)
                            .middleware(Throttle::per_minute(30).bucket("chat-remove"));
                    });
                    route.prefix("/residents").group(|route| {
                        route.get("/invitations", residents::invitations::index);
                        route
                            .post("/invitations", residents::invitations::store)
                            .middleware(Throttle::per_minute(12).bucket("resident-invites"));
                        route
                            .post("/invitations/revoke", residents::revocations::store)
                            .middleware(Throttle::per_minute(20).bucket("resident-revoke"));
                        route
                            .post("/preview", residents::previews::store)
                            .middleware(Throttle::per_minute(24).bucket("resident-preview"));
                        route
                            .post("/join", residents::store)
                            .middleware(Throttle::per_minute(12).bucket("resident-join"));
                        route
                            .post("/pack", residents::departures::store)
                            .middleware(Throttle::per_minute(12).bucket("resident-pack"));
                        route.post("/restore", residents::restorations::store);
                        route
                            .post("/water", residents::watering::store)
                            .middleware(Throttle::per_minute(60).bucket("help"));
                        route
                            .post("/pet", residents::pets::store)
                            .middleware(Throttle::per_minute(30).bucket("pet"));
                    });
                    route
                        .post("/donations", donations::store)
                        .middleware(Throttle::per_minute(60).bucket("donations"));
                    route
                        .post("/privacy", sharing::update)
                        .middleware(Throttle::per_minute(12).bucket("sharing"));
                    route
                        .post("/invite/rotate", sharing::store)
                        .middleware(Throttle::per_minute(6).bucket("rotate"));
                    route
                        .get("/directory", visits::index)
                        .middleware(Throttle::per_minute(60).bucket("directory"));
                    route.get("/guestbook", visits::guestbook::index);
                    route
                        .post("/visit", visits::store)
                        .middleware(Throttle::per_minute(12).bucket("join"));
                    route
                        .post("/visit/refresh", visits::show)
                        .middleware(Throttle::per_second(5).bucket("refresh"));
                    route.post("/visit/leave", visits::destroy);
                    route
                        .post("/visit/water", visits::watering::store)
                        .middleware(Throttle::per_minute(60).bucket("help"));
                    route
                        .post("/visit/pet", visits::pets::store)
                        .middleware(Throttle::per_minute(30).bucket("pet"));
                    route
                        .post("/visit/note", visits::guestbook::store)
                        .middleware(Throttle::per_minute(4).bucket("note"));
                    route
                        .post("/pose", signals::update)
                        .middleware(Throttle::per_second(8).bucket("pose"));
                    route
                        .post("/emote", signals::store)
                        .middleware(Throttle::per_minute(20).bucket("emote"));
                });
                route.post("/place", placements::store);
                route.post("/relocate", placements::update);
                route.post("/remove", placements::destroy);
                route.post("/undo", placements::edits::destroy);
                route.post("/furniture/make", furniture::store);
                route.post("/furniture/place", furniture::placements::store);
                route.post("/furniture/pack", furniture::packing::store);
                route.post("/cabin/upgrade", cabin_upgrades::store);
                route.post("/interior/place", interior::store);
                route.post("/interior/move", interior::update);
                route.post("/interior/store", interior::destroy);
                route.post("/merchant/buy", purchases::store);
                route.post("/merchant/sell", sales::store);
                route.post("/merchant/box", sales::after_hours::store);
                route.post("/craft", crafts::store);
                route.post("/storage", storage::store);
                route.post("/workshop", workshop::store);
                route.post("/lumber", lumber::store);
                route.post("/lumber/collect", lumber::collections::store);
                route.post("/tools/use", workshop::tools::store);
                route.post("/gather", gathering::store);
                route.post("/brush", brush::store);
                route.post("/till", soil::store);
                route.post("/beds", beds::store);
                route.post("/plant", planting::store);
                route.post("/lift-plant", planting::destroy);
                route.post("/transplant", transplants::store);
                route.post("/water", watering::store);
                route.post("/harvest", harvests::store);
                route.post("/lantern/light", lanterns::store);
                route.post("/animals/adopt", animals::store);
                route.post("/animals/name", animals::update);
                route.post("/animals/mode", animals::modes::update);
                route.post("/animals/pet", animals::pets::store);
                route.post("/animals/collect", animals::collections::store);
                route.post("/animals/eggs", animals::eggs::store);
                route.post("/animals/sale", animals::sales::store);
                route.post("/helper/hire", helper::store);
                route.post("/helper/settings", helper::update);
                route.post("/neighbors/meet", favors::introductions::store);
                route.post("/mini-golf", mini_golf::store);
                route.post("/favors/fulfill", favors::store);
                route.post("/favors/skip", favors::destroy);
                route.post("/glen/find", glen::store);
                route.post("/glen/solve", glen::stones::store);
                route
                    .post("/treasure", treasure::store)
                    .middleware(Throttle::per_minute(30).bucket("treasure"));
                route.post("/fishing/cast", fishing::store);
                route.post("/fishing/reel", fishing::catches::store);
                route.post("/fishing/cancel", fishing::destroy);
                route.post("/logout", sessions::destroy);
            });

            route.fallback(async || laravel::abort(404));
        });

    route.fallback(async || laravel::abort(404));
}
