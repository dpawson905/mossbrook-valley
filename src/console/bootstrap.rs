use laravel::console::{Console, command};
use laravel::prelude::*;
use url::Url;

use crate::actions::invitations::{Bootstrap, bootstrap};
use crate::http::handlers::welcome;

/// Issue the first Mossbrook Valley operator link or appoint an existing registered player.
#[command("valley:bootstrap")]
async fn operator(#[arg(long)] user: Option<u64>, console: &mut Console) -> laravel::Result<u8> {
    let mut url = Url::parse(&route!(welcome::show)?)?;
    if !matches!(url.scheme(), "http" | "https") || !url.username().is_empty() || url.password().is_some() {
        console.error("Configure a valid application URL first.");
        return Ok(1);
    }
    match bootstrap(user).await? {
        Bootstrap::Link(link) => {
            url.set_fragment(Some(&format!("register={}", link.token)));
            console.line(url.as_str());
        }
        Bootstrap::Assigned => console.line("Mossbrook Valley operator assigned."),
        Bootstrap::AlreadyAssigned => {
            console.error("Mossbrook Valley already has an operator.");
            return Ok(1);
        }
        Bootstrap::NotRegistered => {
            console.error("Choose the numeric ID of a registered player with an island.");
            return Ok(1);
        }
    }
    Ok(0)
}
