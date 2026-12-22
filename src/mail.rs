use laravel::config::mail::Resend;
use laravel::http::client::Client;
use laravel::mail::{self, Email, Mailable, MailerDefinition, Message, SentMessage, Transport};
use serde_json::json;

use crate::models::{Layout, User};

pub(crate) const WELCOME: &str = "welcome";

pub enum Welcome {
    Manager,
    Island(Layout),
    Claimed,
}

impl Mailable for Welcome {
    fn build(&self) -> laravel::Result<Message> {
        let greeting = "Welcome to Mossbrook Valley!";
        let hint = match self {
            Self::Manager => {
                "Your account is ready. Open the world manager to name your first island, choose its pace and create your character. The ferry will leave you on the beach with a camping kit and seeds. Pick a spot for your tent whenever you like."
            }
            Self::Island(Layout::Valley) => {
                "You'll find your chest on the beach and seeds in your bag. Take a walk, cast a line or pitch your tent wherever you feel at home. A fallen log gives you the 12 wood for a workbench."
            }
            Self::Island(Layout::Classic) => {
                "Search the wreck on the south beach for tools and carrot seeds. Choose a campsite you like and gather 12 wood for your workbench. When you're ready, plant a garden or bring a catch to Rowan by Market Bridge."
            }
            Self::Claimed => {
                "Your homestead is right where you left it. You can come back to the same garden by signing in with your email."
            }
        };
        let closing = "Take your time. The crops will wait for you, and the shore is lovely for a stroll.";
        Ok(Message::new()
            .subject("Welcome to Mossbrook Valley")
            .text(format!("{greeting}\n\n{hint}\n\n{closing}"))
            .html(format!("<p>{greeting}</p><p>{hint}</p><p>{closing}</p>")))
    }
}

pub(crate) async fn queue_welcome(player: &User, welcome: Welcome) {
    let Some(email) = player.email.as_deref() else { return };
    if !laravel::config().mail.mailers.contains_key(WELCOME) {
        return;
    }
    if mail::mailer(WELCOME)
        .to(email)
        .queue(welcome)
        .on_connection("database")
        .on_queue("default")
        .await
        .is_err()
    {
        tracing::warn!("Could not queue the welcome email.");
    }
}

pub(crate) struct WelcomeTransport {
    settings: Resend,
    client: Client,
}

impl WelcomeTransport {
    pub(crate) fn new(mailer: MailerDefinition) -> laravel::Result<Self> {
        Ok(Self {
            settings: mailer.settings::<Resend>()?.clone(),
            client: Client::for_provider(),
        })
    }
}

impl Transport for WelcomeTransport {
    async fn send(&self, email: &Email) -> laravel::Result<SentMessage> {
        // Provider errors can echo addresses. Never pass the body to logs or failed_jobs.
        let failed = || laravel::abort_with(503, "Welcome email delivery failed.");
        if self.settings.key.is_empty() {
            return Err(failed());
        }
        let response = self
            .client
            .post(format!("{}/emails", self.settings.endpoint))
            .token(&self.settings.key)
            .header("Idempotency-Key", email.id())
            .timeout(self.settings.timeout)
            .json(json!({
                "from": email.from().to_string(),
                "to": email.to().iter().map(ToString::to_string).collect::<Vec<_>>(),
                "subject": email.subject(),
                "html": email.html(),
                "text": email.text(),
            }))
            .send()
            .await
            .map_err(|_| failed())?;
        if !response.successful() {
            return Err(failed());
        }
        Ok(SentMessage::default())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use laravel::http::{Method, client};
    use laravel::testing::prelude::*;

    #[laravel::test(app = crate::testing::create)]
    async fn delivery_reuses_the_message_id_and_never_returns_provider_details(
        _app: Application,
    ) -> laravel::Result<()> {
        let http = client::fake().with(
            "*",
            client::sequence()
                .push(
                    client::response()
                        .status(429)
                        .json(json!({"message":"sensitive provider detail"})),
                )
                .push(client::failed_connection())
                .push(json!({"id":"accepted"})),
        );
        let delivery = WelcomeTransport {
            settings: Resend::new("mock-only").endpoint("http://127.0.0.1:1"),
            client: Client::for_provider(),
        };
        let email = mail::render(
            Welcome::Island(Layout::Classic)
                .build()?
                .from("hello@example.test")
                .to("gardener@example.test"),
        )?;
        for _ in 0..2 {
            let failure = delivery.send(&email).await.unwrap_err();
            assert_eq!(failure.to_string(), "Welcome email delivery failed.");
        }
        delivery.send(&email).await?;
        assert!((1..=256).contains(&email.id().len()));
        http.assert_sent_count(3);
        http.assert_not_sent(|request| {
            let body = request.data();
            request.method() != Method::POST
                || request.url() != "http://127.0.0.1:1/emails"
                || !request.has_header("authorization", "Bearer mock-only")
                || !request.has_header("idempotency-key", email.id())
                || body["from"] != "hello@example.test"
                || body["to"] != json!(["gardener@example.test"])
                || body["subject"] != email.subject()
                || body["text"] != json!(email.text())
                || body["html"] != json!(email.html())
        });
        Ok(())
    }
}
