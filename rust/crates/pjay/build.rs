//! Discovers the language packs in `data/lang/<code>.tsv` and embeds them.
//! Adding a language means adding one file; no code changes.
use std::error::Error;
use std::fs;
use std::path::PathBuf;

fn main() -> Result<(), Box<dyn Error>> {
    let dir = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR")?).join("data").join("lang");
    println!("cargo:rerun-if-changed={}", dir.display());
    let mut packs: Vec<(String, PathBuf)> = Vec::new();
    for e in fs::read_dir(&dir)? {
        let p = e?.path();
        println!("cargo:rerun-if-changed={}", p.display());
        let (Some(stem), Some(ext)) = (p.file_stem().and_then(|s| s.to_str()), p.extension().and_then(|s| s.to_str())) else {
            continue;
        };
        if ext != "tsv" {
            continue;
        }
        let ok = (2..=8).contains(&stem.len()) && stem.bytes().all(|b| b.is_ascii_lowercase() || b == b'-');
        if !ok {
            return Err(format!("language pack name must be a lower-case code: {stem}").into());
        }
        packs.push((stem.to_string(), p));
    }
    packs.sort();
    let mut out = String::from("/// Embedded language packs: (code, file text), sorted by code.\npub static PACK_FILES: &[(&str, &str)] = &[\n");
    for (code, path) in &packs {
        out.push_str(&format!("    ({code:?}, include_str!({:?})),\n", path.display().to_string()));
    }
    out.push_str("];\n");
    fs::write(PathBuf::from(std::env::var("OUT_DIR")?).join("packs.rs"), out)?;
    Ok(())
}
