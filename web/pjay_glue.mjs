// PJAY pivot glue (utl_pjay.wasm). Copied from loadPjay() of web/shield_gate.mjs in the sibling branch
// utl-hybrid-ai-shield-t3 (same project); the WASM module is built from rust/crates/utl_pjay_wasm and
// rust/crates/pjay (Veni4Vade, Apache-2.0, see NOTICE). Thin glue only: it copies bytes in and out.
// It never reports the text of an error, because that text could hold the words that were translated.

const enc = new TextEncoder();
const dec = new TextDecoder("utf-8", { fatal: true });

/** Error carrying only a code and an HTTP-like status; never any text of the input. */
export class PjayError extends Error {
  constructor(code, status) {
    super(code);
    this.name = "PjayError";
    this.code = code;
    this.status = status;
  }
}

/** @param {BufferSource} wasmBytes contents of utl_pjay.wasm */
export async function loadPjay(wasmBytes) {
  const { instance } = await WebAssembly.instantiate(wasmBytes, {});
  const x = instance.exports;
  const CODES = { "-1": "E_TOO_LONG", "-2": "E_BAD_LANG", "-3": "E_BAD_UTF8", "-4": "E_PJAY", "-5": "E_PJAY", "-6": "E_BAD_INPUT", "-7": "E_TOO_LONG" };
  const US = "\u001f";
  const RS = "\u001e";

  function run(fn, lang, text) {
    const bytes = enc.encode(text);
    if (bytes.length > x.pjay_in_cap()) throw new PjayError("E_TOO_LONG", 413);
    new Uint8Array(x.memory.buffer, x.pjay_in_ptr(), bytes.length).set(bytes);
    const n = fn(lang, bytes.length);
    try {
      if (n < 0) throw new PjayError(CODES[String(n)] || "E_PJAY", n === -1 || n === -7 ? 413 : 422);
      const out = dec.decode(new Uint8Array(x.memory.buffer, x.pjay_out_ptr(), n).slice());
      const [flags, body, unknown, unmapped] = out.split(RS);
      const list = (s) => (s ? s.split(US) : []);
      return { partial: flags.charCodeAt(0) === 1, body, unknown: list(unknown), unmapped: list(unmapped) };
    } finally {
      x.pjay_wipe();
    }
  }

  return {
    langs() {
      const n = x.pjay_langs();
      try {
        const s = dec.decode(new Uint8Array(x.memory.buffer, x.pjay_out_ptr(), n).slice());
        return s ? s.split(US) : [];
      } finally {
        x.pjay_wipe();
      }
    },
    toPjay(text, lang) {
      const r = run(x.pjay_to_pjay, lang, text);
      return { pjay: r.body, partial: r.partial, unknown: r.unknown };
    },
    fromPjay(pjay, lang) {
      const r = run(x.pjay_from_pjay, lang, pjay);
      return { text: r.body, partial: r.partial, unknown: r.unknown, unmapped: r.unmapped };
    },
  };
}
