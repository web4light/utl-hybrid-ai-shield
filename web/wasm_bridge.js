// WebAssembly bridge for the core utl_hybrid_shield_core.wasm (Rust port of the Ada/SPARK routing table)
// and for utl_pjay.wasm (PJAY pivot lexer, Veni4Vade, Apache-2.0, see NOTICE).
import { loadPjay } from "./pjay_glue.mjs";

const ROUTE_NAMES = [
  "Route_Blocked",
  "Route_On_Device_Only",
  "Route_Hybrid_Prefer_Local",
  "Route_Cloud_Fallback",
];

let wasmExports = null;
let wasmAbiVersion = null;

function mapSensitivityToCode(sensitivity) {
  if (typeof sensitivity === "number" && Number.isFinite(sensitivity)) {
    return Math.trunc(sensitivity);
  }
  const norm = String(sensitivity || "public").trim().toLowerCase();
  if (norm === "sensitive_pii" || norm === "pii") return 2;
  if (norm === "contextual") return 1;
  return 0;
}

export function isWasmReady() {
  return Boolean(wasmExports);
}

export function getWasmAbiVersion() {
  return wasmAbiVersion;
}

export async function initWasmCore(wasmUrl = "./wasm/utl_hybrid_shield_core.wasm") {
  if (wasmExports) {
    return { ready: true, abiVersion: wasmAbiVersion };
  }
  try {
    let instance;
    if (typeof WebAssembly.instantiateStreaming === "function") {
      try {
        const res = await WebAssembly.instantiateStreaming(fetch(wasmUrl), {});
        instance = res.instance;
      } catch {
        const buf = await fetch(wasmUrl).then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.arrayBuffer();
        });
        const res = await WebAssembly.instantiate(buf, {});
        instance = res.instance;
      }
    } else {
      const buf = await fetch(wasmUrl).then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.arrayBuffer();
      });
      const res = await WebAssembly.instantiate(buf, {});
      instance = res.instance;
    }

    wasmExports = instance.exports;
    wasmAbiVersion = typeof wasmExports.utl_abi_version === "function"
      ? wasmExports.utl_abi_version()
      : 1;

    return { ready: true, abiVersion: wasmAbiVersion };
  } catch (err) {
    wasmExports = null;
    wasmAbiVersion = null;
    return { ready: false, error: err?.message || "WASM unavailable" };
  }
}

export function wasmDecideRoute(sensitivity, chars, identityVerified, offlineMode) {
  if (!wasmExports || typeof wasmExports.utl_decide_route_stateless !== "function") {
    return null;
  }
  const code = wasmExports.utl_decide_route_stateless(
    mapSensitivityToCode(sensitivity),
    Math.max(0, Math.trunc(Number(chars) || 0)),
    identityVerified ? 1 : 0,
    offlineMode ? 1 : 0
  );
  return ROUTE_NAMES[code] || "Route_Blocked";
}

export function wasmSha256Hex(text) {
  if (
    !wasmExports ||
    typeof wasmExports.utl_alloc !== "function" ||
    typeof wasmExports.utl_dealloc !== "function" ||
    typeof wasmExports.utl_sha256_hex !== "function" ||
    !wasmExports.memory
  ) {
    return null;
  }

  const inputBytes = new TextEncoder().encode(String(text ?? ""));
  const inLen = inputBytes.length;
  const inPtr = inLen > 0 ? wasmExports.utl_alloc(inLen) : 0;
  const outPtr = wasmExports.utl_alloc(64);
  if ((inLen > 0 && !inPtr) || !outPtr) {
    if (inPtr) wasmExports.utl_dealloc(inPtr, inLen);
    if (outPtr) wasmExports.utl_dealloc(outPtr, 64);
    return null;
  }

  try {
    if (inLen > 0) {
      new Uint8Array(wasmExports.memory.buffer, inPtr, inLen).set(inputBytes);
    }
    const written = wasmExports.utl_sha256_hex(inPtr, inLen, outPtr, 64);
    if (written !== 64) return null;
    const outSlice = new Uint8Array(wasmExports.memory.buffer, outPtr, 64);
    return new TextDecoder("ascii").decode(outSlice);
  } finally {
    if (inPtr) wasmExports.utl_dealloc(inPtr, inLen);
    wasmExports.utl_dealloc(outPtr, 64);
  }
}

// ---- PJAY pivot (utl_pjay.wasm): deterministic lexer with a limited vocabulary, runs fully on-device ----
let pjayInstance = null;

export function isPjayReady() {
  return Boolean(pjayInstance);
}

export async function initPjayWasm(wasmUrl = "./wasm/utl_pjay.wasm") {
  if (pjayInstance) return { ready: true, langs: pjayInstance.langs() };
  try {
    const res = await fetch(wasmUrl);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    pjayInstance = await loadPjay(await res.arrayBuffer());
    return { ready: true, langs: pjayInstance.langs() };
  } catch (err) {
    pjayInstance = null;
    return { ready: false, error: err?.code || err?.name || "PJAY WASM unavailable" };
  }
}

/** Language codes of the loaded PJAY packs; the index is the lang id used by toPjay / fromPjay. */
export function pjayLangs() {
  return pjayInstance ? pjayInstance.langs() : [];
}

/** @returns {{pjay:string, partial:boolean, unknown:string[]}} */
export function toPjay(text, langId) {
  if (!pjayInstance) throw new Error("PJAY WASM is not initialized");
  return pjayInstance.toPjay(text, langId);
}

/** @returns {{text:string, partial:boolean, unknown:string[], unmapped:string[]}} */
export function fromPjay(pjayText, langId) {
  if (!pjayInstance) throw new Error("PJAY WASM is not initialized");
  return pjayInstance.fromPjay(pjayText, langId);
}