//! PJAY generator: canonical text. Mirrors `spark/pjay_generator.ads`.
//!
//! Canonical form: every token separated by exactly one space, no trailing space.
//! Markers keep their spelling, literals keep their quotes and escapes.
use crate::lexer::{LexResult, lex, token_text};
use crate::parser::{ParseResult, Tree, parse};

pub const MAX_OUTPUT: usize = 16_384;

/// Canonical text of a parsed input. `None` only when it would exceed `MAX_OUTPUT` bytes.
pub fn generate(s: &str, l: &LexResult, _t: &Tree) -> Option<String> {
    let mut out = String::new();
    for (i, tok) in l.tokens.iter().enumerate() {
        if i > 0 {
            out.push(' ');
        }
        out.push_str(token_text(s, tok));
    }
    if out.len() > MAX_OUTPUT { None } else { Some(out) }
}

/// Why `canonicalize` failed.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PjayError {
    /// Lexer or parser error. `pos` is a token index (parser) or a byte position (lexer).
    Parse { result: ParseResult, pos: usize },
    /// The input or the canonical text exceeds the size limit.
    TooLarge,
}

/// Lex, parse and generate. Used by the translator and by the messenger check.
pub fn canonicalize(s: &str) -> Result<String, PjayError> {
    if s.len() > crate::MAX_INPUT {
        return Err(PjayError::TooLarge);
    }
    let l = lex(s);
    let (tree, result, pos) = parse(&l);
    if result != ParseResult::Ok {
        let pos = if result == ParseResult::ErrLexer { l.pos } else { pos };
        return Err(PjayError::Parse { result, pos });
    }
    generate(s, &l, &tree).ok_or(PjayError::TooLarge)
}