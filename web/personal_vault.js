// Personal Agent vault: typed personal context, encrypted locally with WebCrypto AES-GCM (non-extractable key).
// Pure logic with injected storage so it can be unit tested in Node. The browser adapter (IndexedDB) lives in
// hybrid_form_engine.js. Nothing in this file touches the network.

export const VAULT_FIELDS = Object.freeze([
  { key: "given_name", label: "Given name" },
  { key: "family_name", label: "Family name" },
  { key: "birth_date", label: "Birth date (YYYY-MM-DD)" },
  { key: "nationality", label: "Nationality" },
  { key: "address", label: "Address" },
  { key: "id_document_number", label: "ID document number" },
  { key: "email", label: "E-mail" },
  { key: "phone", label: "Phone" },
  { key: "occupation", label: "Occupation" },
  { key: "notes", label: "Free notes" },
]);

const KEYS = new Set(VAULT_FIELDS.map((f) => f.key));
const MAX_VALUE_CHARS = 1000;
const KEY_SLOT = "aes_key";
const DATA_SLOT = "vault_blob";

export class VaultLockedError extends Error {
  constructor() {
    super("Vault is locked: identity is not verified");
    this.name = "VaultLockedError";
  }
}

/** Keep only known keys with non-empty string values; numbers are converted, null/objects are dropped. */
export function sanitizeFields(obj) {
  const out = {};
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return out;
  for (const [k, v] of Object.entries(obj)) {
    if (!KEYS.has(k)) continue;
    const s = typeof v === "number" ? String(v) : v;
    if (typeof s !== "string") continue;
    const t = s.trim().slice(0, MAX_VALUE_CHARS);
    if (t) out[k] = t;
  }
  return out;
}

/** Parse a model reply that should be a JSON object (tolerates ```json fences). Returns sanitized fields or null. */
export function parseExtraction(text) {
  const t = String(text ?? "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    const obj = JSON.parse(t);
    return obj && typeof obj === "object" && !Array.isArray(obj) ? sanitizeFields(obj) : null;
  } catch {
    return null;
  }
}

export function extractionPrompt(userText) {
  const keys = VAULT_FIELDS.map((f) => f.key).join(", ");
  return (
    `Extract personal data from the text below into one JSON object. Allowed keys: ${keys}. ` +
    `Use birth_date as YYYY-MM-DD. Leave out keys that the text does not state; do not guess. ` +
    `Reply with the JSON object only.\nText:\n${userText}`
  );
}

/** Which vault keys fill which field of the sample foreign form (fixed map; the PJAY lexer is not used for this). */
export const FORM_TO_VAULT = Object.freeze({
  "v-name": ["given_name", "family_name"],
  "v-dob": ["birth_date"],
  "v-passport": ["id_document_number"],
  "v-address": ["address"],
  "v-email": ["email"],
  "v-phone": ["phone"],
});

/** ISO date to the German form format; anything else is returned unchanged. */
export function formatBirthDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : value;
}

/** Proposed values for the form fields. Returns [{ fieldId, value, from }]. Nothing is applied here. */
export function suggestAutofill(data) {
  const out = [];
  for (const [fieldId, keys] of Object.entries(FORM_TO_VAULT)) {
    const parts = keys.map((k) => data[k]).filter(Boolean);
    if (parts.length === 0) continue;
    const value = fieldId === "v-dob" ? formatBirthDate(parts[0]) : parts.join(" ");
    out.push({ fieldId, value, from: keys.filter((k) => data[k]) });
  }
  return out;
}

export function maskValue(value) {
  return "\u2022".repeat(Math.min(String(value ?? "").length, 12) || 0);
}

/**
 * @param {{ store: {get(k):Promise<any>, set(k,v):Promise<void>, clear():Promise<void>}, subtle: SubtleCrypto,
 *           randomBytes: (n:number)=>Uint8Array, isVerified: ()=>boolean }} deps
 */
export function createVault({ store, subtle, randomBytes, isVerified }) {
  const guard = () => {
    if (!isVerified()) throw new VaultLockedError();
  };

  async function getKey() {
    let key = await store.get(KEY_SLOT);
    if (!key) {
      key = await subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
      await store.set(KEY_SLOT, key);
    }
    return key;
  }

  return {
    isUnlocked: () => Boolean(isVerified()),
    async read() {
      guard();
      const blob = await store.get(DATA_SLOT);
      if (!blob) return {};
      const plain = await subtle.decrypt({ name: "AES-GCM", iv: blob.iv }, await getKey(), blob.ct);
      return sanitizeFields(JSON.parse(new TextDecoder().decode(plain)));
    },
    async write(fields) {
      guard();
      const clean = sanitizeFields(fields);
      const iv = randomBytes(12);
      const ct = await subtle.encrypt({ name: "AES-GCM", iv }, await getKey(), new TextEncoder().encode(JSON.stringify(clean)));
      await store.set(DATA_SLOT, { iv, ct });
      return clean;
    },
    /** Deletes data and key. The caller must have asked the user to confirm. */
    async forgetAll() {
      guard();
      await store.clear();
    },
  };
}
