use data_encoding::BASE32_NOPAD;
use hmac::{Hmac, KeyInit, Mac};
use laravel::validation::invalid;
use sha1::Sha1;
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;

use crate::models::two_factor::Authenticator;

const INVALID: &str = "Enter a fresh six-digit authenticator code or an unused recovery code.";

pub(super) enum Proof {
    Totp,
    Recovery,
}

impl Authenticator {
    pub(super) fn verify(&mut self, code: &str) -> laravel::Result<Proof> {
        if code.len() == 6 {
            let Some(step) = matching_step(&self.key, code).filter(|&step| step > self.last_step) else {
                invalid!(code => INVALID);
            };
            self.last_step = step;
            return Ok(Proof::Totp);
        }

        let Some(hash) = recovery_hash(code) else {
            invalid!(code => INVALID);
        };
        let before = self.recovery_hashes.len();
        self.recovery_hashes.retain(|saved| !bool::from(saved.ct_eq(&hash)));
        if self.recovery_hashes.len() == before {
            invalid!(code => INVALID);
        }
        Ok(Proof::Recovery)
    }

    pub(super) fn replace_recovery_codes(&mut self) -> Vec<String> {
        self.recovery_hashes.clear();
        let mut codes = Vec::with_capacity(8);
        while codes.len() < 8 {
            let code = BASE32_NOPAD.encode(&rand::random::<[u8; 10]>());
            let hash = Sha256::digest(code.as_bytes()).into();
            if !self.recovery_hashes.contains(&hash) {
                self.recovery_hashes.push(hash);
                codes.push(format!(
                    "{}-{}-{}-{}",
                    &code[..4],
                    &code[4..8],
                    &code[8..12],
                    &code[12..]
                ));
            }
        }
        codes
    }
}

fn recovery_hash(code: &str) -> Option<[u8; 32]> {
    let plain = match code.len() {
        16 => code.to_ascii_uppercase(),
        19 if code.split('-').all(|part| part.len() == 4) => code.replace('-', "").to_ascii_uppercase(),
        _ => return None,
    };
    BASE32_NOPAD.decode(plain.as_bytes()).ok()?;
    Some(Sha256::digest(plain.as_bytes()).into())
}

pub(super) fn matching_step(key: &[u8; 20], code: &str) -> Option<u64> {
    if code.len() != 6 || !code.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    let guess = code.parse::<u32>().ok()?;
    let now = laravel::now().timestamp().as_second().max(0) as u64 / 30;
    let mut matched = None;
    for step in now.saturating_sub(1)..=now + 1 {
        if bool::from(hotp(key, step).ct_eq(&guess)) {
            matched = Some(step);
        }
    }
    matched
}

fn hotp(key: &[u8; 20], step: u64) -> u32 {
    let mut mac = Hmac::<Sha1>::new_from_slice(key).expect("HMAC accepts 20-byte keys");
    mac.update(&step.to_be_bytes());
    let digest = mac.finalize().into_bytes();
    // RFC 4226 dynamic truncation, with the counter supplied by RFC 6238.
    let offset = usize::from(digest[19] & 0x0f);
    let bytes = digest[offset..].first_chunk::<4>().expect("offset is at most 15");
    (u32::from_be_bytes(*bytes) & 0x7fff_ffff) % 1_000_000
}

#[cfg(test)]
#[laravel::test(app = crate::testing::create)]
fn six_digit_sha1_matches_rfc_6238_including_leading_zeroes(app: laravel::Application) {
    let key = b"12345678901234567890";
    for (seconds, code) in [
        (59, "287082"),
        (1_111_111_109, "081804"),
        (1_111_111_111, "050471"),
        (1_234_567_890, "005924"),
        (2_000_000_000, "279037"),
    ] {
        app.travel_to(laravel::time::Timestamp::from_second(seconds).unwrap());
        assert_eq!(matching_step(key, code), Some(seconds as u64 / 30));
    }
    // The last RFC vector is beyond the framework clock's 2554 limit.
    assert_eq!(hotp(key, 20_000_000_000 / 30), 353130);
}
