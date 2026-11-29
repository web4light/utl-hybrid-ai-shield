//! PJAY: controlled Latin pivot language for translation.
//!
//! Part C of Veni4Vade. The lexer, parser and generator mirror the SPARK packages
//! in `spark/pjay_*.ads`; both read the shared vectors in `tests/vectors/pjay.tsv`.
//! The translator (`translate`) is driven by language packs (data files) and rules, not a model.
// Modified for utl-hybrid-ai-shield: removed the fingerspell and subs_time modules (not needed here).
#![cfg_attr(test, allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing))]

pub mod generator;
pub mod lexer;
pub mod lexicon_gen;
pub mod outcome;
pub mod packs;
pub mod parser;
pub mod translate;

/// Largest PJAY text accepted by the lexer, in bytes.
pub const MAX_INPUT: usize = 16_384;
