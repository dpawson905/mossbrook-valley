use crate::mail::WELCOME;
use laravel::config::mail::{Mail, MailerConfig, Resend};
use laravel::config::{self, Env};
use laravel::mail::Address;

#[config::section]
fn mail(env: &Env) -> Mail {
    let mut mail = Mail::from_env(env);
    let value = |key| env.get::<String>(key).filter(|value| !value.trim().is_empty());
    let sender = value("RESEND_EMAIL").or_else(|| value("MAIL_FROM_ADDRESS"));
    let environment = value("APP_ENV").unwrap_or_default();
    if env.get::<bool>("HEARTHSTEAD_MAIL") == Some(false) || environment == "qa" {
        return mail;
    }
    if let (Some(key), Some(sender)) = (value("RESEND_API_KEY"), sender) {
        mail.from = Address::new(sender.trim());
        if let Some(name) = value("MAIL_FROM_NAME") {
            let name = name.trim();
            // Existing installations may still use the original game name as the sender.
            mail.from = mail.from.with_name(if name.eq_ignore_ascii_case("Hearthstead") {
                "Mossbrook Valley"
            } else {
                name
            });
        }
        // Even an accidentally unfaked test delivery must fail before opening a connection.
        let key = if environment == "testing" { "" } else { key.trim() };
        mail.add_mailer(WELCOME, MailerConfig::custom(WELCOME).settings(Resend::new(key)));
    }
    mail
}
