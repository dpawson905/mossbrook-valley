use std::collections::BTreeSet;

use data_encoding::BASE32_NOPAD;
use hmac::{Hmac, KeyInit, Mac};
use laravel::testing::{TestResponse, prelude::*};
use serde_json::Value;
use sha1::Sha1;

mod challenge;
mod enrollment;
mod login;
mod recovery;
#[path = "../support/mod.rs"]
mod support;

const SETUP: &str = "/game/security/setup";
const CONFIRM: &str = "/game/security/confirm";
const RECOVERY: &str = "/game/security/recovery";
const DISABLE: &str = "/game/security/disable";
const LOGIN: &str = "/game/login";
const CHALLENGE: &str = "X-Hearthstead-Challenge";
const PLAYER: &str = "x-hearthstead-player";

struct Account {
    initial: TestResponse,
    credentials: Value,
    id: u64,
}

impl Account {
    async fn register(app: &Application) -> Self {
        let credentials = json!({
            "email":format!("{}@example.test", laravel::str::random(14).to_lowercase()),
            "password":format!("J2{}", laravel::str::random(26))
        });
        let mut registration = credentials.clone();
        registration["name"] = json!("Willow");
        let initial = app.post("/game/register").json(registration).await;
        initial.assert_ok().assert_json_path("player.two_factor_enabled", false);
        let id = initial.json()["player"]["id"].as_u64().unwrap();
        Self {
            initial,
            credentials,
            id,
        }
    }

    fn password(&self) -> Value {
        json!({"password":self.credentials["password"]})
    }

    fn with_code(&self, code: &str) -> Value {
        let mut input = self.credentials.clone();
        input["code"] = json!(code);
        input
    }

    fn change(&self, code: &str) -> Value {
        json!({"password":self.credentials["password"],"code":code})
    }

    async fn post(&self, app: &Application, browser: &TestResponse, path: &str, input: Value) -> TestResponse {
        app.post(path)
            .with_cookies_from(browser)
            .header(PLAYER, self.id.to_string())
            .header("sec-fetch-site", "none")
            .header("x-csrf-token", browser.header("x-csrf-token").unwrap())
            .json(input)
            .await
    }

    async fn setup(&self, app: &Application, browser: &TestResponse) -> TestResponse {
        let result = self.post(app, browser, SETUP, self.password()).await;
        result
            .assert_ok()
            .assert_header_contains("cache-control", "no-store")
            .assert_exact_json_structure(json!(["secret", "uri"]));
        result
    }

    async fn enable(&self, app: &Application) -> (String, TestResponse) {
        let setup = self.setup(app, &self.initial).await;
        let secret = setup.json()["secret"].as_str().unwrap().to_owned();
        let result = self.post(app, &setup, CONFIRM, json!({"code":otp(&secret,0)})).await;
        assert_codes(&result);
        (secret, result)
    }
}

fn assert_codes(response: &TestResponse) {
    response
        .assert_ok()
        .assert_header_contains("cache-control", "no-store")
        .assert_exact_json_structure(json!(["recovery_codes"]));
    let body = response.json();
    let codes = body["recovery_codes"].as_array().unwrap();
    assert_eq!(codes.len(), 8);
    let unique: BTreeSet<_> = codes.iter().map(|code| code.as_str().unwrap()).collect();
    assert_eq!(unique.len(), 8);
    for code in unique {
        assert!(code.len() == 19 && code.split('-').all(|group| group.len() == 4));
        assert_eq!(BASE32_NOPAD.decode(code.replace('-', "").as_bytes()).unwrap().len(), 10);
    }
}

fn otp(secret: &str, offset: i64) -> String {
    let step = laravel::now().timestamp().as_second() / 30 + offset;
    let key = BASE32_NOPAD.decode(secret.as_bytes()).unwrap();
    let mut hmac = Hmac::<Sha1>::new_from_slice(&key).unwrap();
    hmac.update(&step.to_be_bytes());
    let bytes = hmac.finalize().into_bytes();
    let start = usize::from(bytes[19] % 16);
    let number = bytes[start..start + 4]
        .iter()
        .fold(0u32, |value, &next| value * 256 + u32::from(next));
    format!("{:06}", (number & 0x7fff_ffff) % 1_000_000)
}

async fn home(app: &Application, browser: &TestResponse) -> TestResponse {
    app.get("/game/home").with_cookies_from(browser).await
}
