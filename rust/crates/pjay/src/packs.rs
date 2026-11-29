//! Language packs: one data file per natural language in `data/lang/<code>.tsv`.
//!
//! `build.rs` discovers the files and embeds them; this module parses them once.
//! Adding a language means adding one file. No code change is needed.
//! A pack with an error is not loaded; `pack_errors` lists the reason (tests require none).
use crate::lexicon_gen::ENTRIES;
use std::collections::HashSet;
use std::sync::OnceLock;

include!(concat!(env!("OUT_DIR"), "/packs.rs"));

/// One natural language. Words refer to concepts by index into `ENTRIES`.
#[derive(Debug, Default)]
pub struct Pack {
    pub code: String,
    pub name: String,
    /// (concept index, forms); the first form is the output form.
    pub words: Vec<(usize, Vec<String>)>,
    /// (native phrase, concept index), matched longest first.
    pub phrases: Vec<(String, usize)>,
    pub stop: Vec<String>,
    pub neg: Vec<String>,
    pub neg_prefix: String,
    pub neg_suffix: String,
    pub contractions: Vec<(String, String)>,
    pub suffixes: Vec<String>,
    pub retry: Vec<String>,
    pub dedouble: bool,
    pub sic: Vec<String>,
    pub latratus: String,
    pub out_case: Vec<(String, String)>,
    pub neg_verb: String,
    pub neg_other: String,
}

impl Pack {
    pub fn has(list: &[String], w: &str) -> bool {
        list.iter().any(|x| x == w)
    }
}

fn list(s: &str) -> Vec<String> {
    s.split('|').filter(|x| !x.is_empty()).map(str::to_string).collect()
}

fn concept(id: &str) -> Option<usize> {
    ENTRIES.iter().position(|e| e.id == id)
}

/// Parse one pack file. `file_code` is the file name without `.tsv`.
pub fn parse_pack(file_code: &str, text: &str) -> Result<Pack, String> {
    let mut p = Pack::default();
    let mut seen: HashSet<String> = HashSet::new();
    for (n, line) in text.lines().enumerate() {
        let line = line.trim_end_matches('\r');
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let f: Vec<&str> = line.split('\t').collect();
        let col = |i: usize| f.get(i).copied().unwrap_or("");
        let row = n + 1;
        match col(0) {
            "lang" => {
                p.code = col(1).to_string();
                p.name = col(2).to_string();
            }
            "word" => {
                let idx = concept(col(1)).ok_or(format!("line {row}: unknown concept {}", col(1)))?;
                let forms = list(col(2));
                for x in &forms {
                    if !seen.insert(x.clone()) {
                        return Err(format!("line {row}: duplicate form {x}"));
                    }
                }
                if !forms.is_empty() {
                    p.words.push((idx, forms));
                }
            }
            "phrase" => {
                let idx = concept(col(2)).ok_or(format!("line {row}: unknown concept {}", col(2)))?;
                p.phrases.push((col(1).to_string(), idx));
            }
            "stop" => p.stop = list(col(1)),
            "neg" => p.neg = list(col(1)),
            "negprefix" => p.neg_prefix = col(1).to_string(),
            "negsuffix" => p.neg_suffix = col(1).to_string(),
            "contraction" => p.contractions.push((col(1).to_string(), col(2).to_string())),
            "suffix" => p.suffixes = list(col(1)),
            "retry" => p.retry = list(col(1)),
            "dedouble" => p.dedouble = col(1) == "yes",
            "marker" => match col(1) {
                "SIC" => p.sic = list(col(2)),
                "Latratus" => p.latratus = col(2).to_string(),
                other => return Err(format!("line {row}: bad marker {other}")),
            },
            "outcase" => p.out_case.push((col(1).to_string(), col(2).to_string())),
            "negverb" => p.neg_verb = col(1).to_string(),
            "negother" => p.neg_other = col(1).to_string(),
            other => return Err(format!("line {row}: unknown row kind {other}")),
        }
    }
    if p.code != file_code {
        return Err(format!("code {} does not match the file name {file_code}", p.code));
    }
    if p.words.is_empty() || p.sic.is_empty() || p.latratus.is_empty() || !p.neg_verb.contains("{w}") || !p.neg_other.contains("{w}") {
        return Err("missing words, marker, negverb or negother rows".to_string());
    }
    Ok(p)
}

struct Loaded {
    packs: Vec<Pack>,
    errors: Vec<String>,
}

fn loaded() -> &'static Loaded {
    static L: OnceLock<Loaded> = OnceLock::new();
    L.get_or_init(|| {
        let mut packs = Vec::new();
        let mut errors = Vec::new();
        for (code, text) in PACK_FILES {
            match parse_pack(code, text) {
                Ok(p) => packs.push(p),
                Err(e) => errors.push(format!("{code}: {e}")),
            }
        }
        Loaded { packs, errors }
    })
}

/// Loaded packs, sorted by code.
pub fn packs() -> &'static [Pack] {
    &loaded().packs
}

/// Packs that failed to load, with the reason.
pub fn pack_errors() -> &'static [String] {
    &loaded().errors
}
