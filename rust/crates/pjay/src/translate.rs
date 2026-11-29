//! Translation between a natural language and PJAY, driven by language packs.
//!
//! PJAY Latin is the only pivot. For every language L there are exactly two directions,
//! `to_pjay` (L -> PJAY) and `from_pjay` (PJAY -> L). Two natural languages are never translated
//! directly: a message travels as PJAY and each reader knows only their own language and Latin.
//!
//! A language is a data pack (`data/lang/<code>.tsv`, discovered by `build.rs`, parsed by
//! `packs`). Adding a language means adding one file; no code change.
//! Quality is bounded by the lexicon and the rules. Words that a pack does not know travel as
//! quoted literals and set `partial`; nothing is guessed or invented.
//! The result passes the PJAY generator, so it is always canonical.
use crate::generator::{PjayError, canonicalize};
use crate::lexer::{TokenKind, lex, token_text};
use crate::lexicon_gen::ENTRIES;
use crate::packs::{Pack, packs};
use crate::parser::ParseResult;
use std::collections::HashMap;
use std::sync::OnceLock;

/// Longest native text, in Unicode scalar values.
pub const MAX_NATIVE_CHARS: usize = 4_000;
/// Longest PJAY text produced, in bytes.
pub const MAX_PJAY_BYTES: usize = 16_384;
const MAX_LITERAL_BYTES: usize = 64;
/// A sentence is closed before it reaches the parser limit of 64 tokens (terminator included).
const SOFT_SENTENCE_TOKENS: usize = 60;

/// A discovered language pack (index into `PACKS`, packs are sorted by code).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Lang(usize);

impl Lang {
    /// ABI code: 1-based position in the sorted pack list (1 = cs, 2 = en with the shipped packs).
    pub fn from_code(code: u32) -> Option<Lang> {
        let i = usize::try_from(code).ok()?.checked_sub(1)?;
        (i < packs().len()).then_some(Lang(i))
    }
    /// Language by its code, for example `cs`.
    pub fn parse(s: &str) -> Option<Lang> {
        packs().iter().position(|p| p.code == s).map(Lang)
    }
    pub fn pack(self) -> &'static Pack {
        // Lang values are only built from valid indices of the loaded packs.
        static EMPTY: std::sync::OnceLock<Pack> = std::sync::OnceLock::new();
        packs().get(self.0).unwrap_or_else(|| EMPTY.get_or_init(Pack::default))
    }
    pub fn code(self) -> &'static str {
        &self.pack().code
    }
}

/// The languages the build knows, in ABI order: (code, name).
pub fn languages() -> Vec<(&'static str, &'static str)> {
    packs().iter().map(|p| (p.code.as_str(), p.name.as_str())).collect()
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ToPjay {
    pub pjay: String,
    pub partial: bool,
    /// Native words that were carried as literals.
    pub unknown: Vec<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TranslateError {
    /// Input over the character limit or result over a size limit.
    TooLarge,
    /// No translatable content.
    BadInput,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FromPjay {
    pub text: String,
    /// True when literals (unknown words) were carried through unchanged or a concept has no word
    /// in this language (the Latin lemma is shown instead).
    pub partial: bool,
    /// Literals (words unknown to the sender's pack) that passed through unchanged.
    pub unknown: Vec<String>,
    /// Latin lemmas shown because the target pack has no word for the concept. Such a word is
    /// neither the input word nor a target word, so callers that need exact output must refuse it.
    pub unmapped: Vec<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FromError {
    /// The PJAY text is invalid; `pos` is a byte position (lexer) or token index (parser).
    Pjay { pos: usize },
    TooLarge,
}

/// Lower-case a word and remove the diacritics of the Latin script languages we ship.
pub fn fold(s: &str) -> String {
    s.chars()
        .flat_map(char::to_lowercase)
        .map(|c| match c {
            'á' | 'à' | 'â' | 'ä' => 'a',
            'č' | 'ç' => 'c',
            'ď' => 'd',
            'é' | 'ě' | 'è' | 'ê' | 'ë' => 'e',
            'í' | 'î' | 'ï' => 'i',
            'ň' | 'ñ' => 'n',
            'ó' | 'ô' | 'ö' => 'o',
            'ř' => 'r',
            'š' => 's',
            'ť' => 't',
            'ú' | 'ů' | 'ü' | 'û' => 'u',
            'ý' | 'ÿ' => 'y',
            'ž' => 'z',
            other => other,
        })
        .collect()
}

struct Index {
    exact: HashMap<String, usize>,
    folded: HashMap<String, usize>,
    /// (words folded, concept index), longest first.
    phrases: Vec<(Vec<String>, usize)>,
}

fn build(pack: &'static Pack) -> Index {
    let mut exact = HashMap::new();
    let mut folded = HashMap::new();
    for (idx, forms) in &pack.words {
        for f in forms {
            exact.entry(f.clone()).or_insert(*idx);
            folded.entry(fold(f)).or_insert(*idx);
        }
    }
    let mut phrases: Vec<(Vec<String>, usize)> =
        pack.phrases.iter().map(|(text, idx)| (text.split(' ').map(fold).collect(), *idx)).collect();
    phrases.sort_by_key(|(w, _)| std::cmp::Reverse(w.len()));
    Index { exact, folded, phrases }
}

fn index(lang: Lang) -> &'static Index {
    static INDEXES: OnceLock<Vec<Index>> = OnceLock::new();
    static EMPTY: OnceLock<Index> = OnceLock::new();
    let all = INDEXES.get_or_init(|| packs().iter().map(build).collect());
    all.get(lang.0).unwrap_or_else(|| EMPTY.get_or_init(|| Index { exact: HashMap::new(), folded: HashMap::new(), phrases: Vec::new() }))
}

fn lookup_form(ix: &Index, lower: &str) -> Option<usize> {
    ix.exact.get(lower).or_else(|| ix.folded.get(&fold(lower))).copied()
}

fn drop_last_chars(s: &str, n: usize) -> Option<&str> {
    let count = s.chars().count();
    if count <= n {
        return None;
    }
    let end = s.char_indices().nth(count - n).map(|(i, _)| i)?;
    s.get(..end)
}

/// Dictionary lookup with the suffix stripping list of the pack.
fn resolve(ix: &Index, pack: &Pack, lower: &str) -> Option<usize> {
    if let Some(i) = lookup_form(ix, lower) {
        return Some(i);
    }
    for suf in &pack.suffixes {
        let Some(stem) = lower.strip_suffix(suf) else { continue };
        if stem.chars().count() < 2 {
            continue;
        }
        if let Some(i) = lookup_form(ix, stem) {
            return Some(i);
        }
        for add in &pack.retry {
            if let Some(i) = lookup_form(ix, &format!("{stem}{add}")) {
                return Some(i);
            }
        }
        if pack.dedouble {
            let mut cs = stem.chars().rev();
            if let (Some(a), Some(b)) = (cs.next(), cs.next()) {
                if a == b {
                    if let Some(i) = drop_last_chars(stem, 1).and_then(|s| lookup_form(ix, s)) {
                        return Some(i);
                    }
                }
            }
        }
    }
    None
}

#[derive(Clone, Debug)]
enum NTok {
    Word(String),
    Number(String),
    Punct(char),
}

fn tokenize(text: &str) -> Vec<NTok> {
    let chars: Vec<char> = text.chars().collect();
    let mut out = Vec::new();
    let mut i = 0;
    while let Some(&c) = chars.get(i) {
        if c.is_alphabetic() {
            let mut w = String::new();
            let mut j = i;
            while let Some(&d) = chars.get(j) {
                let inner_apos =
                    (d == '\'' || d == '\u{2019}') && j > i && chars.get(j + 1).is_some_and(|n| n.is_alphabetic());
                if d.is_alphabetic() || inner_apos {
                    w.push(if d == '\u{2019}' { '\'' } else { d });
                    j += 1;
                } else {
                    break;
                }
            }
            out.push(NTok::Word(w));
            i = j;
        } else if c.is_ascii_digit() {
            let mut w = String::new();
            let mut j = i;
            while let Some(&d) = chars.get(j) {
                if d.is_ascii_digit() {
                    w.push(d);
                    j += 1;
                } else {
                    break;
                }
            }
            out.push(NTok::Number(w));
            i = j;
        } else {
            match c {
                '.' | '?' | '!' | ',' => out.push(NTok::Punct(c)),
                ';' | ':' => out.push(NTok::Punct(',')),
                '\u{2026}' => out.push(NTok::Punct('.')),
                _ => {}
            }
            i += 1;
        }
    }
    out
}

/// Escape a native word for a PJAY literal, cut at a scalar boundary so the result fits 64 bytes.
fn escape_literal(word: &str) -> String {
    let mut out = String::new();
    for c in word.chars() {
        let piece = match c {
            '"' | '\\' => continue,
            c if (' '..='~').contains(&c) => c.to_string(),
            c if (c as u32) <= 0xFFFF => format!("\\u{:04X}", c as u32),
            c => format!("\\U{:06X}", c as u32),
        };
        if out.len() + piece.len() > MAX_LITERAL_BYTES {
            break;
        }
        out.push_str(&piece);
    }
    out
}

struct Builder {
    toks: Vec<String>,
    items_in_sentence: usize,
    tokens_in_sentence: usize,
}

impl Builder {
    fn push(&mut self, t: &str, item: bool) {
        self.toks.push(t.to_string());
        self.tokens_in_sentence += 1;
        if item {
            self.items_in_sentence += 1;
        }
    }
    fn terminate(&mut self, t: &str) {
        if self.items_in_sentence == 0 {
            return;
        }
        self.toks.push(t.to_string());
        self.items_in_sentence = 0;
        self.tokens_in_sentence = 0;
    }
}

fn la_of(idx: usize) -> &'static str {
    ENTRIES.get(idx).map_or("", |e| e.la)
}

/// L -> PJAY. `lang` is the language of `text`.
pub fn to_pjay(text: &str, lang: Lang) -> Result<ToPjay, TranslateError> {
    if text.chars().count() > MAX_NATIVE_CHARS {
        return Err(TranslateError::TooLarge);
    }
    let pack = lang.pack();
    let ix = index(lang);
    let toks = tokenize(text);
    let lowers: Vec<Option<String>> =
        toks.iter().map(|t| if let NTok::Word(w) = t { Some(w.to_lowercase()) } else { None }).collect();
    let folds: Vec<Option<String>> = lowers.iter().map(|l| l.as_ref().map(|s| fold(s))).collect();
    let mut b = Builder { toks: Vec::new(), items_in_sentence: 0, tokens_in_sentence: 0 };
    let mut unknown: Vec<String> = Vec::new();
    let mut partial = false;
    let mut neg = false;
    let mut p = 0usize;
    let minime = "minime";
    while let Some(tok) = toks.get(p) {
        if b.tokens_in_sentence >= SOFT_SENTENCE_TOKENS && !neg {
            b.terminate(".");
        }
        match tok {
            NTok::Punct(c) => {
                if neg {
                    b.push(minime, true);
                    neg = false;
                }
                match c {
                    ',' => {
                        if b.items_in_sentence > 0 {
                            b.push(",", false);
                        }
                    }
                    other => b.terminate(&other.to_string()),
                }
                p += 1;
            }
            NTok::Number(n) => {
                if neg {
                    b.push(minime, true);
                    neg = false;
                }
                b.push(n, true);
                p += 1;
            }
            NTok::Word(orig) => {
                // phrases, longest first
                let mut matched = false;
                for (words, idx) in &ix.phrases {
                    let hit = !words.is_empty()
                        && words.iter().enumerate().all(|(k, w)| folds.get(p + k).and_then(|f| f.as_ref()) == Some(w));
                    if hit {
                        if neg {
                            b.push("NON", false);
                            neg = false;
                        }
                        b.push(la_of(*idx), true);
                        p += words.len();
                        matched = true;
                        break;
                    }
                }
                if matched {
                    continue;
                }
                let lower = lowers.get(p).and_then(|l| l.clone()).unwrap_or_default();
                p += 1;
                // negative contraction (English "don't"): negation, then the stem
                let (stem, contraction_neg) = match (!pack.neg_suffix.is_empty()).then(|| lower.strip_suffix(pack.neg_suffix.as_str())).flatten() {
                    Some(s) if !s.is_empty() => {
                        let base = pack.contractions.iter().find(|(st, _)| st == s).map_or(s, |(_, b)| b.as_str());
                        (base.to_string(), true)
                    }
                    _ => (lower.clone(), false),
                };
                if contraction_neg {
                    neg = true;
                }
                if !contraction_neg && Pack::has(&pack.neg, &stem) {
                    neg = true;
                    continue;
                }
                if Pack::has(&pack.stop, &stem) {
                    continue;
                }
                if let Some(m) = marker_for(pack, &stem) {
                    if neg {
                        b.push(minime, true);
                        neg = false;
                    }
                    b.push(m, true);
                    continue;
                }
                if let Some(i) = resolve(ix, pack, &stem) {
                    if neg {
                        b.push("NON", false);
                        neg = false;
                    }
                    b.push(la_of(i), true);
                    continue;
                }
                // negative prefix (Czech "neprijdu"): NON + lemma
                if !neg && !pack.neg_prefix.is_empty() {
                    let f = fold(&stem);
                    if let Some(rest) = f.strip_prefix(fold(&pack.neg_prefix).as_str()) {
                        if rest.chars().count() >= 3 {
                            if let Some(i) = resolve(ix, pack, rest) {
                                b.push("NON", false);
                                b.push(la_of(i), true);
                                continue;
                            }
                        }
                    }
                }
                // unknown word: keep it as a quoted literal, never invent a translation
                if neg {
                    b.push(minime, true);
                    neg = false;
                }
                let lit = escape_literal(orig);
                if lit.is_empty() {
                    continue;
                }
                partial = true;
                unknown.push(orig.clone());
                b.push(&format!("\"{lit}\""), true);
            }
        }
    }
    if neg {
        b.push(minime, true);
    }
    if b.items_in_sentence > 0 {
        b.terminate(".");
    }
    if b.toks.is_empty() {
        return Err(TranslateError::BadInput);
    }
    let raw = b.toks.join(" ");
    match canonicalize(&raw) {
        Ok(pjay) => Ok(ToPjay { pjay, partial, unknown }),
        Err(PjayError::TooLarge) => Err(TranslateError::TooLarge),
        Err(PjayError::Parse { result: ParseResult::ErrTooManySentences | ParseResult::ErrSentenceTooLong, .. }) => {
            Err(TranslateError::TooLarge)
        }
        Err(_) => Err(TranslateError::BadInput),
    }
}

/// Fixed native words that map to markers.
fn marker_for(pack: &Pack, lower: &str) -> Option<&'static str> {
    if Pack::has(&pack.sic, lower) {
        return Some("SIC");
    }
    match lower {
        "veni" => Some("Veni"),
        "vidi" => Some("Vidi"),
        "vici" => Some("Vici"),
        "vade" => Some("Vade"),
        _ => None,
    }
}

fn decode_literal(body: &str) -> String {
    let chars: Vec<char> = body.chars().collect();
    let mut out = String::new();
    let mut i = 0;
    while let Some(&c) = chars.get(i) {
        if c == '\\' {
            let (digits, skip) = match chars.get(i + 1) {
                Some('u') => (4, 2),
                Some('U') => (6, 2),
                _ => (0, 1),
            };
            if digits > 0 {
                let hex: String = chars.iter().skip(i + skip).take(digits).collect();
                if let Some(ch) = u32::from_str_radix(&hex, 16).ok().and_then(char::from_u32) {
                    out.push(ch);
                }
                i += skip + digits;
                continue;
            }
        }
        out.push(c);
        i += 1;
    }
    out
}

fn upper_first(s: &str) -> String {
    let mut cs = s.chars();
    match cs.next() {
        Some(f) => f.to_uppercase().collect::<String>() + cs.as_str(),
        None => String::new(),
    }
}

/// First output form of a concept in a pack.
fn output_form(pack: &Pack, idx: usize) -> Option<&str> {
    pack.words.iter().find(|(i, _)| *i == idx).and_then(|(_, f)| f.first()).map(String::as_str)
}

/// PJAY -> L. The PJAY text must pass the lexer and the parser.
pub fn from_pjay(pjay: &str, lang: Lang) -> Result<FromPjay, FromError> {
    let pack = lang.pack();
    let canon = canonicalize(pjay).map_err(|e| match e {
        PjayError::TooLarge => FromError::TooLarge,
        PjayError::Parse { pos, .. } => FromError::Pjay { pos },
    })?;
    let l = lex(&canon);
    let mut out = String::new();
    let mut sentence_start = true;
    let mut partial = false;
    let mut unknown: Vec<String> = Vec::new();
    let mut unmapped: Vec<String> = Vec::new();
    let mut neg = false;
    for t in &l.tokens {
        let text = token_text(&canon, t);
        let word: String = match t.kind {
            TokenKind::Lemma => {
                let idx = t.lemma - 1;
                let Some(e) = ENTRIES.get(idx) else { return Err(FromError::Pjay { pos: t.first }) };
                let base = match output_form(pack, idx) {
                    Some(f) => pack.out_case.iter().find(|(from, _)| from == f).map_or(f, |(_, to)| to.as_str()),
                    None => {
                        partial = true;
                        unmapped.push(e.la.to_string());
                        e.la
                    }
                };
                if neg {
                    neg = false;
                    let tpl = if e.class == "verb" { &pack.neg_verb } else { &pack.neg_other };
                    tpl.replace("{w}", base)
                } else {
                    base.to_string()
                }
            }
            TokenKind::Sic => pack.sic.first().map_or("SIC", String::as_str).to_string(),
            TokenKind::Non => {
                neg = true;
                continue;
            }
            TokenKind::Latratus => pack.latratus.clone(),
            TokenKind::Veni | TokenKind::Vidi | TokenKind::Vici | TokenKind::Vade | TokenKind::Number => text.to_string(),
            TokenKind::Literal => {
                partial = true;
                let w = decode_literal(text.trim_matches('"'));
                unknown.push(w.clone());
                w
            }
            TokenKind::Comma | TokenKind::Period | TokenKind::Question | TokenKind::Bang => {
                out.push_str(text);
                if t.kind != TokenKind::Comma {
                    sentence_start = true;
                }
                continue;
            }
        };
        if !out.is_empty() {
            out.push(' ');
        }
        if sentence_start {
            out.push_str(&upper_first(&word));
            sentence_start = false;
        } else {
            out.push_str(&word);
        }
        if t.kind == TokenKind::Latratus {
            out.push('!');
            sentence_start = true;
        }
    }
    Ok(FromPjay { text: out, partial, unknown, unmapped })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lang(c: &str) -> Lang {
        Lang::parse(c).unwrap()
    }
    fn en(s: &str) -> ToPjay {
        to_pjay(s, lang("en")).unwrap()
    }
    fn cs(s: &str) -> ToPjay {
        to_pjay(s, lang("cs")).unwrap()
    }

    #[test]
    fn packs_are_discovered_and_sorted() {
        let l = languages();
        assert_eq!(l.iter().map(|x| x.0).collect::<Vec<_>>(), vec!["cs", "en"]);
        assert_eq!(Lang::from_code(1).unwrap().code(), "cs");
        assert_eq!(Lang::from_code(2).unwrap().code(), "en");
        assert!(Lang::from_code(0).is_none());
        assert!(Lang::from_code(3).is_none());
        assert!(Lang::parse("xx").is_none());
    }

    #[test]
    fn english_sentence_round_trip() {
        let r = en("Hello friend. Today I do not come.");
        assert_eq!(r.pjay, "salve amicus . hodie ego NON venire .");
        assert!(!r.partial);
        let back = from_pjay(&r.pjay, lang("en")).unwrap();
        assert_eq!(back.text, "Hello friend. Today I do not come.");
        assert!(!back.partial);
    }

    #[test]
    fn czech_to_pjay_to_english() {
        let r = cs("Ahoj p\u{159}\u{ed}teli, dnes nep\u{159}ijdu.");
        assert_eq!(r.pjay, "salve amicus , hodie NON venire .");
        assert!(!r.partial);
        assert_eq!(from_pjay(&r.pjay, lang("en")).unwrap().text, "Hello friend, today do not come.");
    }

    #[test]
    fn english_to_pjay_to_czech() {
        let r = en("Hello friend, today I do not come.");
        assert_eq!(r.pjay, "salve amicus , hodie ego NON venire .");
        let back = from_pjay(&r.pjay, lang("cs")).unwrap();
        assert_eq!(back.text, "Ahoj p\u{159}\u{ed}tel, dnes j\u{e1} nep\u{159}ij\u{ed}t.");
        assert!(!back.partial);
    }

    #[test]
    fn contraction_and_phrase() {
        assert_eq!(en("Good morning! I don't know.").pjay, "salve ! ego NON scire .");
        assert_eq!(en("Thank you").pjay, "gratia .");
        assert_eq!(cs("D\u{ed}ky moc").pjay, "gratia .");
    }

    #[test]
    fn yes_no_and_questions() {
        assert_eq!(en("Yes").pjay, "SIC .");
        assert_eq!(cs("Ano").pjay, "SIC .");
        assert_eq!(en("No.").pjay, "minime .");
        assert_eq!(en("Where is my friend?").pjay, "ubi esse meus amicus ?");
    }

    #[test]
    fn unknown_words_are_literals_and_partial() {
        let r = en("I see Prague.");
        assert_eq!(r.pjay, "ego videre \"Prague\" .");
        assert!(r.partial);
        assert_eq!(r.unknown, vec!["Prague".to_string()]);
        let back = from_pjay(&r.pjay, lang("en")).unwrap();
        assert_eq!(back.text, "I see Prague.");
        assert!(back.partial);
    }

    #[test]
    fn diacritic_literal_round_trip() {
        let r = cs("Vid\u{ed}m P\u{159}\u{ed}bram.");
        assert_eq!(r.pjay, "videre \"P\\u0159\\u00EDbram\" .");
        assert!(r.partial);
        assert_eq!(from_pjay(&r.pjay, lang("cs")).unwrap().text, "Vid\u{11b}t P\u{159}\u{ed}bram.");
    }

    #[test]
    fn negation_before_unknown_word_keeps_the_meaning() {
        let r = en("not Zork");
        assert_eq!(r.pjay, "minime \"Zork\" .");
        assert!(r.partial);
    }

    #[test]
    fn astral_literal_uses_six_digit_escape() {
        assert!(en("see \u{1D49C}x").pjay.contains("\\U01D49C"));
    }

    #[test]
    fn long_literal_is_cut_to_64_bytes() {
        let r = en(&"\u{159}".repeat(30));
        let lit = r.pjay.split('"').nth(1).unwrap();
        assert!(lit.len() <= 64, "literal is {} bytes", lit.len());
        assert!(r.partial);
    }

    #[test]
    fn limits() {
        let ok = "hello ".repeat(666) + "hell";
        assert_eq!(ok.chars().count(), 4000);
        assert!(to_pjay(&ok, lang("en")).is_ok());
        assert_eq!(to_pjay(&"a".repeat(4001), lang("en")), Err(TranslateError::TooLarge));
        assert_eq!(to_pjay("   ", lang("en")), Err(TranslateError::BadInput));
        let r = to_pjay(&"friend ".repeat(300), lang("en")).unwrap();
        assert!(r.pjay.len() <= MAX_PJAY_BYTES);
        assert!(canonicalize(&r.pjay).is_ok());
        assert_eq!(to_pjay(&"friend. ".repeat(65), lang("en")), Err(TranslateError::TooLarge));
        assert!(to_pjay(&"friend. ".repeat(64), lang("en")).is_ok());
    }

    #[test]
    fn from_pjay_rejects_bad_text_and_limits() {
        assert_eq!(from_pjay("foo bar .", lang("en")), Err(FromError::Pjay { pos: 1 }));
        assert_eq!(from_pjay("amicus", lang("en")), Err(FromError::Pjay { pos: 1 }));
        assert_eq!(from_pjay(&"amicus ".repeat(2400), lang("en")), Err(FromError::TooLarge));
        assert_eq!(from_pjay("ego Latratus!", lang("en")).unwrap().text, "I Alert!");
        assert_eq!(from_pjay("ego Latratus!", lang("cs")).unwrap().text, "J\u{e1} Pozor!");
    }

    #[test]
    fn every_concept_goes_through_the_pivot_in_both_directions() {
        // Same concepts: cs -> PJAY -> en and en -> PJAY -> cs. No direct cs <-> en path exists.
        let (c, e) = (lang("cs"), lang("en"));
        let mut checked = 0;
        for (idx, entry) in ENTRIES.iter().enumerate() {
            if entry.la == "minime" {
                continue;
            }
            let (Some(cf), Some(ef)) = (output_form(c.pack(), idx), output_form(e.pack(), idx)) else { continue };
            let want = format!("{} .", entry.la);
            assert_eq!(to_pjay(cf, c).unwrap().pjay, want, "cs form {cf}");
            assert_eq!(to_pjay(ef, e).unwrap().pjay, want, "en form {ef}");
            let to_en = from_pjay(&want, e).unwrap();
            let to_cs = from_pjay(&want, c).unwrap();
            assert_eq!(to_en.text, format!("{}.", upper_first(ef)), "pjay -> en for {}", entry.la);
            assert_eq!(to_cs.text, format!("{}.", upper_first(cf)), "pjay -> cs for {}", entry.la);
            assert!(!to_en.partial && !to_cs.partial);
            checked += 1;
        }
        assert!(checked >= 200, "only {checked} shared concepts");
    }

    #[test]
    fn phrase_targets_exist() {
        assert!(crate::packs::pack_errors().is_empty(), "{:?}", crate::packs::pack_errors());
        for p in packs() {
            for (_, idx) in &p.phrases {
                assert!(ENTRIES.get(*idx).is_some());
            }
        }
    }

    #[test]
    fn from_pjay_reports_unknown_literals_and_no_unmapped() {
        let r = en("I see Prague.");
        let back = from_pjay(&r.pjay, lang("en")).unwrap();
        assert_eq!(back.unknown, vec!["Prague".to_string()]);
        assert!(back.unmapped.is_empty());
        let plain = from_pjay("salve amicus .", lang("cs")).unwrap();
        assert!(plain.unknown.is_empty() && plain.unmapped.is_empty() && !plain.partial);
    }

    #[test]
    fn every_concept_has_an_output_form_in_every_pack() {
        // The shipped packs cover the whole lexicon, so `unmapped` stays empty today.
        // The classification of a non-empty `unmapped` is tested in tests/web/subs-check.mjs
        // against tests/vectors/outcome.tsv with a stub engine.
        for (code, _) in languages() {
            let l = lang(code);
            for e in ENTRIES.iter() {
                if let Ok(r) = from_pjay(&format!("{} .", e.la), l) {
                    assert!(r.unmapped.is_empty(), "{code} {}", e.la);
                }
            }
        }
    }

    #[test]
    fn word_table_translation_may_change_word_count() {
        // Documented limit: the table output can drop, merge or add words.
        let r = cs("nep\u{159}ijdu");
        let back = from_pjay(&r.pjay, lang("en")).unwrap();
        assert_eq!(back.text, "Do not come.");
    }}
