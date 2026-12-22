use std::collections::BTreeSet;
use std::fs;

use data_encoding::HEXLOWER;
use laravel::config::app::App;
use serde::Serialize;
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};

#[derive(Serialize)]
pub struct GameRelease {
    pub version: String,
    assets: Vec<String>,
    #[serde(skip)]
    pub immutable: BTreeSet<String>,
}

impl GameRelease {
    pub fn load(app: &App) -> Self {
        // The server and browser bundles are built in separate Docker stages.
        if app.public_path("hot").is_file() {
            return Self::development();
        }
        Self::from_files(
            env!("GAME_SERVER_BUILD"),
            &fs::read(app.public_path("build/manifest.json")).unwrap_or_default(),
            &fs::read(app.public_path("valley-worker.js")).unwrap_or_default(),
            &fs::read(app.public_path("valley.webmanifest")).unwrap_or_default(),
            &fs::read(app.resource_path("views/app.html")).unwrap_or_default(),
        )
    }

    fn development() -> Self {
        Self {
            version: "0".repeat(64),
            assets: Vec::new(),
            immutable: BTreeSet::new(),
        }
    }

    fn from_files(server: &str, manifest: &[u8], worker: &[u8], webmanifest: &[u8], view: &[u8]) -> Self {
        let Ok(entries) = serde_json::from_slice::<Map<String, Value>>(manifest) else {
            return Self::development();
        };
        let mut digest = Sha256::new();
        for part in [server.as_bytes(), manifest, worker, webmanifest, view] {
            digest.update((part.len() as u64).to_le_bytes());
            digest.update(part);
        }
        let mut immutable = BTreeSet::new();
        for entry in entries.values() {
            let css = entry["css"].as_array().into_iter().flatten();
            for path in entry.get("file").into_iter().chain(css).filter_map(Value::as_str) {
                if path.strip_prefix("assets/").is_some_and(safe_filename) {
                    immutable.insert(format!("/build/{path}"));
                }
            }
        }
        // Vite also fingerprints assets like fonts, but only scripts and styles need warming.
        let assets = immutable
            .iter()
            .filter(|url| url.ends_with(".js") || url.ends_with(".css"))
            .cloned()
            .collect();
        Self {
            version: HEXLOWER.encode(&digest.finalize()),
            assets,
            immutable,
        }
    }
}

fn safe_filename(name: &str) -> bool {
    !name.is_empty()
        && !name.starts_with('.')
        && !name.contains("..")
        && name
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'-' | b'_'))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_local_bundle_files_are_listed_once_in_order() {
        let manifest = br#"{
            "main":{"file":"assets/z-0123_abC.js","css":["assets/a.min.css","assets/z.css",null]},
            "other":{"file":"assets/a.min.css","css":["assets/z.css","assets/nested/file.js"]},
            "font":{"file":"assets/font.woff2","assets":["assets/unlisted.js"]},
            "invalid":{"file":3,"css":"assets/invalid.css"},
            "unsafe":{"file":"//other.test/x.js","css":[
                "https://other.test/x.js","/assets/x.js","../x.js","assets/../x.js",
                "assets/%2e%2e%2fx.js","assets/..\\x.js","assets/.private.js","assets/x.js?as=.js",
                "assets/x.js#frag.css","assets/x\n.js","assets//x.js","assets/x.js.map"
            ]}
        }"#;
        let release = GameRelease::from_files("server", manifest, b"", b"", b"");
        assert!(release.immutable.contains("/build/assets/font.woff2"));
        assert_eq!(
            release.assets,
            [
                "/build/assets/a.min.css",
                "/build/assets/z-0123_abC.js",
                "/build/assets/z.css"
            ]
        );
    }

    #[test]
    fn the_release_is_stable_and_tracks_each_deployed_input() {
        let version = |server, manifest: &[u8], worker: &[u8], webmanifest: &[u8], view: &[u8]| {
            GameRelease::from_files(server, manifest, worker, webmanifest, view).version
        };
        let original = version("backend", b"{}", b"worker", b"app", b"view");
        assert_eq!(original, version("backend", b"{}", b"worker", b"app", b"view"));
        assert_ne!(original, version("changed", b"{}", b"worker", b"app", b"view"));
        assert_ne!(
            original,
            version(
                "backend",
                br#"{"entry":{"file":"assets/new.js"}}"#,
                b"worker",
                b"app",
                b"view"
            )
        );
        assert_ne!(original, version("backend", b"{}", b"changed", b"app", b"view"));
        assert_ne!(original, version("backend", b"{}", b"worker", b"changed", b"view"));
        assert_ne!(original, version("backend", b"{}", b"worker", b"app", b"changed"));
    }

    #[test]
    fn a_missing_or_invalid_manifest_has_a_fixed_empty_release() {
        let app = App {
            base_path: "missing-game-root".into(),
            ..App::default()
        };
        let missing = GameRelease::load(&app);
        let broken = GameRelease::from_files("server", b"{", b"worker", b"app", b"view");
        assert_eq!(missing.version, "0".repeat(64));
        assert_eq!(broken.version, missing.version);
        assert!(missing.assets.is_empty() && broken.assets.is_empty());
    }
}
