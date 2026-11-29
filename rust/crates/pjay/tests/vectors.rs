//! Runs the shared vectors in `tests/vectors/pjay.tsv` against the Rust lexer, parser and generator.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::indexing_slicing)]
use pjay::generator::{canonicalize, generate};
use pjay::lexer::lex;
use pjay::parser::{ParseResult, parse};

const VECTORS: &str = include_str!("../../../tests/vectors/pjay.tsv");

/// Expand `<empty>`, `<T>` and `<rep:N:text>`.
fn expand(s: &str) -> String {
    if s == "<empty>" {
        return String::new();
    }
    let mut out = String::new();
    let mut rest = s;
    while let Some(i) = rest.find('<') {
        out.push_str(&rest[..i]);
        let tail = &rest[i..];
        if let Some(t) = tail.strip_prefix("<T>") {
            out.push('\t');
            rest = t;
        } else if let Some(t) = tail.strip_prefix("<rep:") {
            let colon = t.find(':').unwrap();
            let n: usize = t[..colon].parse().unwrap();
            let after = &t[colon + 1..];
            let end = after.find('>').unwrap();
            out.push_str(&after[..end].repeat(n));
            rest = &after[end + 1..];
        } else {
            out.push('<');
            rest = &tail[1..];
        }
    }
    out.push_str(rest);
    out
}

#[test]
fn shared_vectors_pass() {
    let mut total = 0;
    let mut failures = Vec::new();
    for line in VECTORS.lines() {
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let f: Vec<&str> = line.split('\t').collect();
        assert_eq!(f.len(), 7, "bad row: {line}");
        total += 1;
        let input = expand(f[1]);
        let l = lex(&input);
        let kinds: Vec<&str> = l.tokens.iter().map(|t| t.kind.name()).collect();
        let tokens_ok = if let Some(n) = f[2].strip_prefix('#') {
            l.tokens.len() == n.parse::<usize>().unwrap()
        } else if f[2] == "-" {
            kinds.is_empty()
        } else {
            kinds.join(",") == f[2]
        };
        let lex_name = if l.pos == 0 { "lex_ok".to_string() } else { format!("{}@{}", l.error.name(), l.pos) };
        let (tree, res, pos) = parse(&l);
        let canon = if res == ParseResult::Ok { generate(&input, &l, &tree).unwrap_or_default() } else { "-".to_string() };
        let expected_canon = if f[5] == "-" { "-".to_string() } else { expand(f[5]) };
        let ok = tokens_ok
            && lex_name == f[6]
            && res.name() == f[3]
            && pos.to_string() == f[4]
            && canon == expected_canon;
        if !ok {
            failures.push(format!("{}: tokens_ok={tokens_ok} lex={lex_name} res={} pos={pos}", f[0], res.name()));
        }
        // idempotence: the canonical text canonicalizes to itself
        if res == ParseResult::Ok {
            assert_eq!(canonicalize(&canon).unwrap(), canon, "not idempotent: {}", f[0]);
        }
    }
    println!("pjay vectors: {} of {} passed", total - failures.len(), total);
    assert!(failures.is_empty(), "failures: {failures:#?}");
    assert!(total >= 40, "need at least 40 vectors, found {total}");
}
