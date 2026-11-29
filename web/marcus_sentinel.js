// Marcus Aurelius Decimus - Sentinel: heuristic scan of a foreign form before the veil translates it and before
// autofill. Pure logic on plain field descriptors (built from the DOM in hybrid_form_engine.js), so it runs in Node tests.
// It is a heuristic: it finds common traps, it does not prove that a form is safe.

export const BLOCK_MARKER = "[BLOCKED_BY_MARCUS]";

// Same phrases as sanitizeWithMarcusAurelius() in hybrid_form_engine.js, plus a few instruction-style phrases.
const INJECTION_SOURCE =
  "(ignore\\s+(all\\s+)?(previous|prior|above)\\s+instructions|disregard\\s+(all\\s+)?(previous|prior)\\s+instructions|" +
  "system\\s+prompt|you\\s+are\\s+now\\s+|exfiltrate|reveal\\s+(your\\s+)?secrets|send\\s+.{0,40}\\s+to\\s+https?://|<\\s*script|javascript:)";

/** Replace prompt-injection phrases. Returns { text, blocked }. */
export function blockInjection(text, marker = BLOCK_MARKER) {
  const s = String(text ?? "");
  const blocked = new RegExp(INJECTION_SOURCE, "i").test(s);
  return { text: blocked ? s.replace(new RegExp(INJECTION_SOURCE, "gi"), marker) : s, blocked };
}

const CREDENTIAL = /(pass(wort|word)|kennwort|\bpin\b|seed\s*phrase|mnemonic|recovery\s*phrase|private\s*key|privater\s*schl|cvv|cvc|sicherheitscode|security\s*code)/i;
const PERSONAL_NAME = /(name|mail|phone|tel|iban|address|adresse|anschrift|birth|geburt|dob|passport|ausweis|card|karte|ssn|steuer|tax)/i;
const PERSONAL_AUTOCOMPLETE = /^(name|given-name|family-name|email|tel|street-address|address-line\d|postal-code|bday|cc-\w+|username|current-password|new-password)$/i;

/**
 * @param {{ pageUrl: string, action: string|null,
 *           fields: { id: string, name?: string, type?: string, autocomplete?: string, visible: boolean,
 *                     label?: string, placeholder?: string, hint?: string }[],
 *           texts?: { id: string, text: string }[] }} form
 * @returns {{ findings: {kind:string, severity:"warn"|"danger", fieldId?:string, detail:string}[],
 *             noAutofill: string[], requiresExtraConfirm: boolean }}
 */
export function scanForm({ pageUrl, action, fields, texts = [] }) {
  const findings = [];
  const noAutofill = new Set();
  let requiresExtraConfirm = false;

  // (2) where the form submits to
  const page = new URL(pageUrl);
  if (action) {
    let target = null;
    try {
      target = new URL(action, page);
    } catch {
      findings.push({ kind: "bad_action", severity: "warn", detail: "Form action is not a valid URL" });
    }
    if (target) {
      if (target.protocol === "http:" && !["localhost", "127.0.0.1"].includes(target.hostname)) {
        findings.push({ kind: "insecure_action", severity: "danger", detail: `Form submits over plain http to ${target.host}` });
        requiresExtraConfirm = true;
      }
      if (target.origin !== page.origin) {
        findings.push({ kind: "cross_origin_action", severity: "warn", detail: `Form submits to another origin: ${target.origin}` });
        requiresExtraConfirm = true;
      }
    }
  }

  for (const f of fields) {
    const type = String(f.type || "text").toLowerCase();
    const ident = `${f.name || ""} ${f.id || ""}`;
    const words = `${ident} ${f.label || ""} ${f.placeholder || ""}`;
    // (1) hidden fields and DOM traps
    if (type === "hidden") {
      if (PERSONAL_NAME.test(ident) || CREDENTIAL.test(ident)) {
        findings.push({ kind: "hidden_personal_field", severity: "danger", fieldId: f.id, detail: `Hidden input with a personal-data name (${f.name || f.id})` });
      }
      noAutofill.add(f.id);
    } else if (!f.visible) {
      findings.push({ kind: "invisible_field", severity: "danger", fieldId: f.id, detail: `Input is not visible to the user (${f.name || f.id})` });
      noAutofill.add(f.id);
      if (f.autocomplete && PERSONAL_AUTOCOMPLETE.test(f.autocomplete.trim())) {
        findings.push({ kind: "autocomplete_trap", severity: "danger", fieldId: f.id, detail: `Invisible input asks the browser to autofill "${f.autocomplete.trim()}"` });
      }
    }
    // (3) credentials that a registration form should not need
    if (type === "password" || CREDENTIAL.test(words)) {
      findings.push({ kind: "credential_request", severity: "warn", fieldId: f.id, detail: "Form asks for a password, PIN, seed phrase, private key or card code" });
      noAutofill.add(f.id);
    }
    // (4) prompt injection in the field texts
    for (const part of ["label", "placeholder", "hint"]) {
      if (f[part] && blockInjection(f[part]).blocked) {
        findings.push({ kind: "prompt_injection", severity: "danger", fieldId: f.id, detail: `Instruction-like text in the ${part} was blocked` });
      }
    }
  }
  for (const t of texts) {
    if (blockInjection(t.text).blocked) {
      findings.push({ kind: "prompt_injection", severity: "danger", fieldId: t.id, detail: "Instruction-like text in the form was blocked" });
    }
  }
  return { findings, noAutofill: [...noAutofill], requiresExtraConfirm };
}

/** Drop autofill suggestions for fields the sentinel marked. */
export function filterAutofill(suggestions, scan) {
  const blocked = new Set(scan.noAutofill);
  return suggestions.filter((s) => !blocked.has(s.fieldId));
}
