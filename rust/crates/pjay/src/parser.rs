//! PJAY parser. Mirrors `spark/pjay_parser.ads`.
//!
//! Grammar: `text = sentence+`, `sentence = item+ terminator`,
//! `item = Lemma | Literal | Number | Comma | Marker | NON Lemma`.
//! `Latratus!` is a marker that also ends its sentence, so `ego Latratus!` is one sentence.
use crate::lexer::{LexError, LexResult, TokenKind};

pub const MAX_SENTENCES: usize = 64;
pub const MAX_SENTENCE_TOKENS: usize = 64;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mood {
    Statement,
    Question,
    Exclamation,
}

/// Token indices are 1-based and inclusive.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Sentence {
    pub first_token: usize,
    pub last_token: usize,
    pub mood: Mood,
}

#[derive(Clone, Debug, Default)]
pub struct Tree {
    pub sentences: Vec<Sentence>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ParseResult {
    Ok,
    ErrEmpty,
    ErrNoTerminator,
    ErrNonWithoutLemma,
    ErrSentenceTooLong,
    ErrTooManySentences,
    ErrLexer,
}

impl ParseResult {
    pub fn name(self) -> &'static str {
        match self {
            ParseResult::Ok => "ok",
            ParseResult::ErrEmpty => "err_empty",
            ParseResult::ErrNoTerminator => "err_no_terminator",
            ParseResult::ErrNonWithoutLemma => "err_non_without_lemma",
            ParseResult::ErrSentenceTooLong => "err_sentence_too_long",
            ParseResult::ErrTooManySentences => "err_too_many_sentences",
            ParseResult::ErrLexer => "err_lexer",
        }
    }
}

/// Parse a lexer result. Returns the tree (empty unless `Ok`), the result and the token index of the
/// first error (0 for `Ok`, `ErrEmpty` of an empty text and `ErrLexer`).
pub fn parse(l: &LexResult) -> (Tree, ParseResult, usize) {
    let mut tree = Tree::default();
    if l.error != LexError::Ok {
        return (tree, ParseResult::ErrLexer, 0);
    }
    let n = l.tokens.len();
    if n == 0 {
        return (tree, ParseResult::ErrEmpty, 0);
    }
    let kind_at = |k: usize| l.tokens.get(k - 1).map(|t| t.kind);
    let mut k = 1usize;
    while k <= n {
        if tree.sentences.len() >= MAX_SENTENCES {
            return (Tree::default(), ParseResult::ErrTooManySentences, k);
        }
        let start = k;
        loop {
            let Some(kind) = kind_at(k) else {
                return (Tree::default(), ParseResult::ErrNoTerminator, n);
            };
            if k - start + 1 > MAX_SENTENCE_TOKENS {
                return (Tree::default(), ParseResult::ErrSentenceTooLong, k);
            }
            match kind {
                TokenKind::Period | TokenKind::Question | TokenKind::Bang => {
                    if k == start {
                        return (Tree::default(), ParseResult::ErrEmpty, k);
                    }
                    let mood = match kind {
                        TokenKind::Question => Mood::Question,
                        TokenKind::Bang => Mood::Exclamation,
                        _ => Mood::Statement,
                    };
                    tree.sentences.push(Sentence { first_token: start, last_token: k, mood });
                    k += 1;
                    break;
                }
                TokenKind::Latratus => {
                    tree.sentences.push(Sentence { first_token: start, last_token: k, mood: Mood::Exclamation });
                    k += 1;
                    break;
                }
                TokenKind::Non => {
                    if kind_at(k + 1) != Some(TokenKind::Lemma) {
                        return (Tree::default(), ParseResult::ErrNonWithoutLemma, k);
                    }
                    k += 1;
                    if k - start + 1 > MAX_SENTENCE_TOKENS {
                        return (Tree::default(), ParseResult::ErrSentenceTooLong, k);
                    }
                    k += 1;
                }
                _ => k += 1,
            }
        }
    }
    (tree, ParseResult::Ok, 0)
}
