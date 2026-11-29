//! Safe part of the PJAY ABI: error codes, validation and the output format.
//! Error texts of `pjay` are never returned or logged; only the codes below leave this module.
use pjay::translate::{FromError, Lang, TranslateError, from_pjay, languages, to_pjay};

pub const MAX_IN: usize = 16_384;
pub const OUT_CAP: usize = 65_536;
pub const E_TOO_LONG: i32 = -1;
pub const E_BAD_LANG: i32 = -2;
pub const E_BAD_UTF8: i32 = -3;
pub const E_TRANSLATE: i32 = -4;
pub const E_FROM: i32 = -5;
pub const E_CONTROL_CHAR: i32 = -6;
pub const E_OUT_OVERFLOW: i32 = -7;

const RS: u8 = 0x1E;
const US: u8 = 0x1F;

/// Language codes in ABI order separated by `0x1F`.
pub fn langs() -> Vec<u8> {
    let codes: Vec<&str> = languages().iter().map(|(c, _)| *c).collect();
    codes.join("\u{1f}").into_bytes()
}

fn lang_at(index: u32) -> Result<Lang, i32> {
    // The ABI index is 0-based; `Lang::from_code` is 1-based.
    Lang::from_code(index.checked_add(1).ok_or(E_BAD_LANG)?).ok_or(E_BAD_LANG)
}

fn checked_input(input: &[u8]) -> Result<&str, i32> {
    if input.len() > MAX_IN {
        return Err(E_TOO_LONG);
    }
    let s = core::str::from_utf8(input).map_err(|_| E_BAD_UTF8)?;
    if s.bytes().any(|b| b == RS || b == US) {
        return Err(E_CONTROL_CHAR);
    }
    Ok(s)
}

fn join(items: &[String]) -> Vec<u8> {
    items.join("\u{1f}").into_bytes()
}

/// `[flags][0x1E][body][0x1E][unknown][0x1E][unmapped]`; flags bit0 = partial.
fn encode(partial: bool, body: &str, unknown: &[String], unmapped: &[String]) -> Result<Vec<u8>, i32> {
    let mut out = vec![u8::from(partial), RS];
    out.extend_from_slice(body.as_bytes());
    out.push(RS);
    out.extend(join(unknown));
    out.push(RS);
    out.extend(join(unmapped));
    if out.len() > OUT_CAP { Err(E_OUT_OVERFLOW) } else { Ok(out) }
}

pub fn run_to_pjay(lang: u32, input: &[u8]) -> Result<Vec<u8>, i32> {
    let text = checked_input(input)?;
    let l = lang_at(lang)?;
    match to_pjay(text, l) {
        Ok(r) => encode(r.partial, &r.pjay, &r.unknown, &[]),
        Err(TranslateError::TooLarge) => Err(E_TOO_LONG),
        Err(TranslateError::BadInput) => Err(E_TRANSLATE),
    }
}

pub fn run_from_pjay(lang: u32, input: &[u8]) -> Result<Vec<u8>, i32> {
    let text = checked_input(input)?;
    let l = lang_at(lang)?;
    match from_pjay(text, l) {
        Ok(r) => encode(r.partial, &r.text, &r.unknown, &r.unmapped),
        Err(FromError::TooLarge) => Err(E_TOO_LONG),
        Err(FromError::Pjay { .. }) => Err(E_FROM),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parts(out: &[u8]) -> Vec<&[u8]> {
        out.split(|b| *b == RS).collect()
    }

    #[test]
    fn langs_lists_cs_and_en() {
        let l = String::from_utf8(langs()).unwrap();
        assert_eq!(l, "cs\u{1f}en");
    }

    #[test]
    fn token_round_trip_exposes_unknown() {
        let out = run_to_pjay(1, b"PHABCDEFGH").unwrap();
        let p = parts(&out);
        assert_eq!(p.get(2).copied(), Some(&b"PHABCDEFGH"[..]));
        assert_eq!(p.first().copied(), Some(&[1u8][..]), "a literal sets partial");
        let body = p.get(1).copied().unwrap_or_default();
        let back = run_from_pjay(1, body).unwrap();
        // from_pjay closes the sentence with a period; the token itself is unchanged.
        assert_eq!(parts(&back).get(1).copied(), Some(&b"PHABCDEFGH."[..]));
    }

    #[test]
    fn error_codes() {
        assert_eq!(run_to_pjay(0, &vec![b'a'; MAX_IN + 1]), Err(E_TOO_LONG));
        assert_eq!(run_to_pjay(9, b"x"), Err(E_BAD_LANG));
        assert_eq!(run_to_pjay(0, &[0xff, 0xfe]), Err(E_BAD_UTF8));
        assert_eq!(run_to_pjay(0, b"a\x1eb"), Err(E_CONTROL_CHAR));
        assert_eq!(run_to_pjay(0, b"a\x1fb"), Err(E_CONTROL_CHAR));
        assert_eq!(run_from_pjay(1, b"foo ."), Err(E_FROM));
        assert_eq!(run_to_pjay(1, "x".repeat(4001).as_bytes()), Err(E_TOO_LONG));
    }

    #[test]
    fn output_overflow_is_reported() {
        assert_eq!(encode(false, &"a".repeat(OUT_CAP), &[], &[]), Err(E_OUT_OVERFLOW));
    }
}
