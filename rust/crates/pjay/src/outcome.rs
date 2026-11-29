//! Classification of a translation result (design D-9). Mirrors `Outcome_Kind` in
//! spark/outcome_kind.ads and `classify` in web/js/core.js; the shared vectors are
//! tests/vectors/outcome.tsv.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Sic,
    Translated,
    Partial,
    NonTranslationOff,
    NonNoTargetWord,
}

/// `same`: source and target language are equal. `table`: word-table translation is enabled.
/// `unmapped`: Latin lemmas that the target pack cannot express. `unknown`: any word left unchanged
/// (either direction) or a partial flag from the target side.
pub fn classify(same: bool, table: bool, has_unmapped: bool, has_unknown: bool, from_partial: bool) -> Kind {
    if same {
        Kind::Sic
    } else if !table {
        Kind::NonTranslationOff
    } else if has_unmapped {
        Kind::NonNoTargetWord
    } else if has_unknown || from_partial {
        Kind::Partial
    } else {
        Kind::Translated
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const VECTORS: &str = include_str!("../../../tests/vectors/outcome.tsv");

    #[test]
    fn shared_vectors() {
        let mut n = 0;
        for line in VECTORS.lines().filter(|l| !l.starts_with('#') && !l.trim().is_empty()) {
            let f: Vec<&str> = line.split('\t').collect();
            let k = classify(f[0] == f[1], f[2] == "table", f[6] != "-", f[3] != "-" || f[4] != "-", f[5] == "1");
            let name = match k {
                Kind::Sic => "SIC",
                Kind::Translated => "TRANSLATED",
                Kind::Partial => "PARTIAL",
                Kind::NonTranslationOff => "NON:translation_off",
                Kind::NonNoTargetWord => "NON:no_target_word",
            };
            assert_eq!(name, f[7], "{line}");
            n += 1;
        }
        assert!(n >= 10);
    }
}
