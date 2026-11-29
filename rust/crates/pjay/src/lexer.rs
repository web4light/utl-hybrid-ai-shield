//! PJAY lexer. Mirrors `spark/pjay_lexer.ads`.
//!
//! Tokens are separated by spaces. Punctuation (`.` `?` `!` `,`) is its own token with or
//! without surrounding spaces. A word is a maximal run of ASCII letters and must be a lexicon
//! lemma or a marker (`SIC`, `NON`, `Veni`, `Vidi`, `Vici`, `Vade`, `Latratus!`).
//! Positions are 1-based byte offsets.
use crate::MAX_INPUT;
use crate::lexicon_gen::ENTRIES;

pub const MAX_TOKENS: usize = 4_096;
pub const MAX_WORD: usize = 24;
pub const MAX_LITERAL: usize = 64;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TokenKind {
    Lemma,
    Sic,
    Non,
    Latratus,
    Veni,
    Vidi,
    Vici,
    Vade,
    Literal,
    Number,
    Period,
    Question,
    Bang,
    Comma,
}

impl TokenKind {
    /// Name used in the shared vector file.
    pub fn name(self) -> &'static str {
        match self {
            TokenKind::Lemma => "lemma",
            TokenKind::Sic => "sic",
            TokenKind::Non => "non",
            TokenKind::Latratus => "latratus",
            TokenKind::Veni => "veni",
            TokenKind::Vidi => "vidi",
            TokenKind::Vici => "vici",
            TokenKind::Vade => "vade",
            TokenKind::Literal => "literal",
            TokenKind::Number => "number",
            TokenKind::Period => "period",
            TokenKind::Question => "question",
            TokenKind::Bang => "bang",
            TokenKind::Comma => "comma",
        }
    }
    /// True for the kinds that end a sentence.
    pub fn is_terminator(self) -> bool {
        matches!(self, TokenKind::Period | TokenKind::Question | TokenKind::Bang | TokenKind::Latratus)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Token {
    pub kind: TokenKind,
    /// 1-based byte index of the first byte (a literal includes its quotes).
    pub first: usize,
    pub len: usize,
    /// 1-based lexicon index for `Lemma`, otherwise 0.
    pub lemma: usize,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LexError {
    Ok,
    BadByte,
    BadEscape,
    LiteralTooLong,
    TooManyTokens,
    UnknownWord,
}

impl LexError {
    pub fn name(self) -> &'static str {
        match self {
            LexError::Ok => "lex_ok",
            LexError::BadByte => "lex_bad_byte",
            LexError::BadEscape => "lex_bad_escape",
            LexError::LiteralTooLong => "lex_literal_too_long",
            LexError::TooManyTokens => "lex_too_many_tokens",
            LexError::UnknownWord => "lex_unknown_word",
        }
    }
}

#[derive(Clone, Debug)]
pub struct LexResult {
    /// Tokens produced before an error (all of them when `error` is `Ok`).
    pub tokens: Vec<Token>,
    pub error: LexError,
    /// 0 when `error` is `Ok`, else the 1-based position of the first bad byte, the first byte of the
    /// unknown word, the opening quote of a too long literal, or the first byte of the token that did not fit.
    pub pos: usize,
}

/// 1-based lexicon index of the lemma equal to `word`, or 0.
pub fn lookup(word: &[u8]) -> usize {
    ENTRIES.iter().position(|e| e.la.as_bytes() == word).map_or(0, |i| i + 1)
}

fn at(b: &[u8], i: usize) -> u8 {
    b.get(i).copied().unwrap_or(0)
}

fn is_hex(c: u8) -> bool {
    c.is_ascii_digit() || (b'A'..=b'F').contains(&c)
}

fn is_printable(c: u8) -> bool {
    (b' '..=b'~').contains(&c)
}

/// Length of a valid escape starting at the backslash at index `i`, or 0.
/// `\uXXXX` (not a surrogate) and `\UXXXXXX` (value up to 10FFFF, not a surrogate), upper-case hex.
fn escape_len(b: &[u8], i: usize) -> usize {
    match at(b, i + 1) {
        b'u' => {
            let d: Vec<u8> = (2..6).map(|k| at(b, i + k)).collect();
            let all_hex = d.iter().all(|&c| is_hex(c));
            let surrogate = at(&d, 0) == b'D' && (b'8'..=b'F').contains(&at(&d, 1));
            if all_hex && !surrogate { 6 } else { 0 }
        }
        b'U' => {
            let d: Vec<u8> = (2..8).map(|k| at(b, i + k)).collect();
            let all_hex = d.iter().all(|&c| is_hex(c));
            let in_range = (at(&d, 0) == b'0') || (at(&d, 0) == b'1' && at(&d, 1) == b'0');
            let surrogate = at(&d, 0) == b'0' && at(&d, 1) == b'0' && at(&d, 2) == b'D' && (b'8'..=b'F').contains(&at(&d, 3));
            if all_hex && in_range && !surrogate { 8 } else { 0 }
        }
        _ => 0,
    }
}

fn finish(tokens: Vec<Token>, error: LexError, pos: usize) -> LexResult {
    LexResult { tokens, error, pos }
}

/// Tokenize PJAY text. Callers must keep the input within `MAX_INPUT` bytes; a longer input
/// is reported as `BadByte` at position `MAX_INPUT + 1`.
pub fn lex(s: &str) -> LexResult {
    let b = s.as_bytes();
    let n = b.len();
    let mut tokens: Vec<Token> = Vec::new();
    if n > MAX_INPUT {
        return finish(tokens, LexError::BadByte, MAX_INPUT + 1);
    }
    let mut i = 0usize;
    while i < n {
        let c = at(b, i);
        if c == b' ' {
            i += 1;
            continue;
        }
        if !is_printable(c) {
            return finish(tokens, LexError::BadByte, i + 1);
        }
        if tokens.len() >= MAX_TOKENS {
            return finish(tokens, LexError::TooManyTokens, i + 1);
        }
        let start = i;
        let tok = if c == b'"' {
            let mut j = i + 1;
            let mut body = 0usize;
            loop {
                if j >= n {
                    return finish(tokens, LexError::BadByte, start + 1);
                }
                let d = at(b, j);
                if d == b'"' {
                    break;
                }
                if !is_printable(d) {
                    return finish(tokens, LexError::BadByte, j + 1);
                }
                if d == b'\\' {
                    let e = escape_len(b, j);
                    if e == 0 {
                        return finish(tokens, LexError::BadEscape, j + 1);
                    }
                    j += e;
                    body += e;
                } else {
                    j += 1;
                    body += 1;
                }
                if body > MAX_LITERAL {
                    return finish(tokens, LexError::LiteralTooLong, start + 1);
                }
            }
            i = j + 1;
            Token { kind: TokenKind::Literal, first: start + 1, len: i - start, lemma: 0 }
        } else if c.is_ascii_alphabetic() {
            let mut j = i;
            while at(b, j).is_ascii_alphabetic() && j < n {
                j += 1;
            }
            let word = b.get(i..j).unwrap_or(&[]);
            let wl = word.len();
            if wl > MAX_WORD {
                return finish(tokens, LexError::UnknownWord, start + 1);
            }
            i = j;
            match word {
                b"SIC" => Token { kind: TokenKind::Sic, first: start + 1, len: wl, lemma: 0 },
                b"NON" => Token { kind: TokenKind::Non, first: start + 1, len: wl, lemma: 0 },
                b"Veni" => Token { kind: TokenKind::Veni, first: start + 1, len: wl, lemma: 0 },
                b"Vidi" => Token { kind: TokenKind::Vidi, first: start + 1, len: wl, lemma: 0 },
                b"Vici" => Token { kind: TokenKind::Vici, first: start + 1, len: wl, lemma: 0 },
                b"Vade" => Token { kind: TokenKind::Vade, first: start + 1, len: wl, lemma: 0 },
                b"Latratus" if at(b, j) == b'!' => {
                    i = j + 1;
                    Token { kind: TokenKind::Latratus, first: start + 1, len: wl + 1, lemma: 0 }
                }
                _ => {
                    let id = lookup(word);
                    if id == 0 {
                        return finish(tokens, LexError::UnknownWord, start + 1);
                    }
                    Token { kind: TokenKind::Lemma, first: start + 1, len: wl, lemma: id }
                }
            }
        } else if c.is_ascii_digit() {
            let mut j = i;
            while at(b, j).is_ascii_digit() && j < n {
                j += 1;
            }
            i = j;
            Token { kind: TokenKind::Number, first: start + 1, len: j - start, lemma: 0 }
        } else {
            let kind = match c {
                b'.' => TokenKind::Period,
                b'?' => TokenKind::Question,
                b'!' => TokenKind::Bang,
                b',' => TokenKind::Comma,
                _ => return finish(tokens, LexError::BadByte, i + 1),
            };
            i += 1;
            Token { kind, first: start + 1, len: 1, lemma: 0 }
        };
        tokens.push(tok);
    }
    finish(tokens, LexError::Ok, 0)
}

/// Text of a token.
pub fn token_text<'a>(s: &'a str, t: &Token) -> &'a str {
    s.get(t.first - 1..t.first - 1 + t.len).unwrap_or("")
}
