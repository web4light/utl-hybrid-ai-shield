// Living Veil policy: decides which form fields may leave the device and how each element is labeled.
// Pure logic (no DOM, no network, no model calls) so it can be unit tested in Node.
// The route itself always comes from the existing router (decideSparkRoute / WASM gate), injected as `decideRoute`.

/** Labels shown next to every translated element. */
export const SOURCE = Object.freeze({
  ON_DEVICE: "ON_DEVICE",
  IN_CLOUD: "IN_CLOUD",
  CHROME_TRANSLATOR: "CHROME_TRANSLATOR",
  NOT_SENT_PII: "NOT_SENT_PII",
  PJAY_PIVOT: "PJAY_PIVOT",
  NOT_TRANSLATED: "NOT_TRANSLATED",
});

/**
 * PJAY pivot (deterministic lexer, limited vocabulary). It is used for form LABELS only, never for answers.
 * `langs` is the list of pack codes from the lexer (index = lang id). Returns { fromId, toId } or null.
 */
export function pivotLangIds(langs, from, to) {
  const fromId = langs.indexOf(from);
  const toId = langs.indexOf(to);
  return fromId < 0 || toId < 0 || from === to ? null : { fromId, toId };
}

/** The generator ends every sentence with a terminator; a label has none. */
export function stripPivotTerminator(text) {
  return String(text ?? "").trim().replace(/\s*[.!?]$/, "");
}

/** A pivot result is accepted only when nothing was partial or unknown or unmapped on both legs. */
export function pivotAccepted(toResult, fromResult) {
  return Boolean(
    toResult && fromResult &&
    !toResult.partial && toResult.unknown.length === 0 &&
    !fromResult.partial && fromResult.unknown.length === 0 && fromResult.unmapped.length === 0 &&
    typeof fromResult.text === "string" && fromResult.text.trim() !== ""
  );
}

export const SENSITIVE = "sensitive_pii";

/** Field ids of the sample foreign-language form that carry sensitive PII (kept in sync with index.html by a test). */
export const VEIL_PII_FIELD_IDS = Object.freeze([
  "v-name",
  "v-dob",
  "v-passport",
  "v-taxid",
  "v-iban",
  "v-address",
  "v-email",
  "v-phone",
  "v-password",
]);

const MIN_PII_MATCH_CHARS = 3;

function norm(s) {
  return String(s ?? "").toLowerCase().replace(/\s+/g, " ").trim();
}

/** True when `text` contains the verbatim value of any PII field (case/space-insensitive). */
export function containsPiiValue(text, piiValues) {
  const hay = norm(text);
  return piiValues.some((v) => {
    const n = norm(v);
    return n.length >= MIN_PII_MATCH_CHARS && hay.includes(n);
  });
}

/**
 * Plan for translating a form QUESTION (label, placeholder, hint). Questions are not PII.
 * A model may be used only when the router says Route_Hybrid_Prefer_Local or Route_Cloud_Fallback.
 */
export function planQuestion(chars, offline, decideRoute) {
  const route = decideRoute("public", chars, offline);
  return { route, allowModel: route === "Route_Hybrid_Prefer_Local" || route === "Route_Cloud_Fallback", allowTranslatorApi: route !== "Route_Blocked" };
}

/**
 * Plan for translating a user ANSWER back into the form language.
 * action:
 *   "withhold"    - Route_Blocked: nothing leaves, nothing is shown (placeholder in output)
 *   "passthrough" - sensitive PII: value is kept verbatim and is NOT sent to any model or service
 *   "device_only" - non-PII value that contains a PII value, or router says Route_On_Device_Only: only the on-device Chrome Translator API
 *   "translate"   - Route_Hybrid_Prefer_Local / Route_Cloud_Fallback: hybrid model may be used
 * allowModel is true ONLY for "translate"; allowTranslatorApi (on-device) is true for "device_only" and "translate".
 */
export function planAnswer({ sensitivity, value, offline, piiValues = [] }, decideRoute) {
  const chars = String(value ?? "").length;
  const route = decideRoute(sensitivity, chars, offline);
  if (route === "Route_Blocked") {
    return { route, action: "withhold", allowModel: false, allowTranslatorApi: false, source: SOURCE.NOT_SENT_PII };
  }
  if (sensitivity === SENSITIVE) {
    return { route, action: "passthrough", allowModel: false, allowTranslatorApi: false, source: SOURCE.NOT_SENT_PII };
  }
  if (route === "Route_On_Device_Only" || containsPiiValue(value, piiValues)) {
    return { route, action: "device_only", allowModel: false, allowTranslatorApi: true, source: null };
  }
  return { route, action: "translate", allowModel: true, allowTranslatorApi: true, source: null };
}

/** Map the SDK's response.inferenceSource and our own tags to the user-facing labels. */
export function sourceLabel(raw) {
  const s = String(raw || "").toUpperCase();
  if (s.startsWith("ON_DEVICE")) return SOURCE.ON_DEVICE;
  if (s.startsWith("IN_CLOUD")) return SOURCE.IN_CLOUD;
  if (s.startsWith("CHROME_TRANSLATOR")) return SOURCE.CHROME_TRANSLATOR;
  if (s === SOURCE.NOT_SENT_PII) return SOURCE.NOT_SENT_PII;
  return SOURCE.NOT_TRANSLATED;
}

/** Extract a JSON object from a model reply (tolerates ```json fences). Returns null when it is not a flat string object. */
export function parseJsonReply(text) {
  const t = String(text ?? "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    const obj = JSON.parse(t);
    if (obj && typeof obj === "object" && !Array.isArray(obj) && Object.values(obj).every((v) => typeof v === "string")) {
      return obj;
    }
  } catch {
    // not JSON
  }
  return null;
}
