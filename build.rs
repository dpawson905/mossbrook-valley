use std::fs;
use std::io;
use std::path::{Path, PathBuf};

fn main() -> io::Result<()> {
    let mut files = Vec::new();
    for input in [
        "Cargo.toml",
        "Cargo.lock",
        "build.rs",
        "src",
        "database/migrations",
        "database/schema",
        "database/seeders",
    ] {
        println!("cargo::rerun-if-changed={input}");
        collect(Path::new(input), &mut files)?;
    }
    files.sort_unstable();
    let mut hash = 0xcbf29ce484222325_u64;
    for path in files {
        let name = path.to_string_lossy().replace('\\', "/");
        for part in [name.as_bytes(), &fs::read(path)?] {
            // Length-prefixed FNV-1a keeps file boundaries unambiguous.
            for byte in (part.len() as u64).to_le_bytes().iter().chain(part) {
                hash = (hash ^ u64::from(*byte)).wrapping_mul(0x100000001b3);
            }
        }
    }
    println!("cargo::rustc-env=GAME_SERVER_BUILD={hash:016x}");
    Ok(())
}

fn collect(path: &Path, files: &mut Vec<PathBuf>) -> io::Result<()> {
    let kind = path.symlink_metadata()?.file_type();
    if kind.is_file() {
        files.push(path.to_owned());
    } else if kind.is_dir() {
        for entry in fs::read_dir(path)? {
            collect(&entry?.path(), files)?;
        }
    }
    Ok(())
}
