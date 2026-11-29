// Run: node --test web/veil_policy.test.mjs
// Checks which Living Veil fields may leave the device, using the real WASM router (utl_hybrid_shield_core.wasm).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { initWasmCore, isWasmReady, wasmDecideRoute } from "./wasm_bridge.js";
import { loadPjay } from "./pjay_glue.mjs";
import { pivotLangIds, pivotAccepted, stripPivotTerminator, planAnswer, planQuestion, containsPiiValue, parseJsonReply, sourceLabel, SOURCE, VEIL_PII_FIELD_IDS } from "./veil_policy.js";

const here = dirname(fileURLToPath(import.meta.url));
const wasmBytes = readFileSync(join(here, "wasm", "utl_hybrid_shield_core.wasm"));
globalThis.fetch = async () => new Response(wasmBytes, { headers: { "Content-Type": "application/wasm" } });

const wasm = await initWasmCore("file://wasm");
const routerFor = (identityVerified) => (sensitivity, chars, offline) => wasmDecideRoute(sensitivity, chars, identityVerified, offline);

test("WASM router is loaded", () => {
  assert.equal(isWasmReady(), true, wasm.error);
});

test("every sensitive PII field never reaches a model, in every router state", () => {
  for (const identity of [false, true]) {
    for (const offline of [false, true]) {
      for (const chars of [0, 12, 4000, 4001, 9000]) {
        const plan = planAnswer({ sensitivity: "sensitive_pii", value: "x".repeat(chars), offline }, routerFor(identity));
        assert.equal(plan.allowModel, false, `model allowed for PII (identity=${identity}, offline=${offline}, chars=${chars})`);
        assert.equal(plan.allowTranslatorApi, false);
        assert.equal(plan.source, SOURCE.NOT_SENT_PII);
        assert.ok(["withhold", "passthrough"].includes(plan.action));
      }
    }
  }
});

test("Route_Blocked withholds the value, Route_On_Device_Only keeps it local", () => {
  const blocked = planAnswer({ sensitivity: "sensitive_pii", value: "Erika Mustermann", offline: false }, routerFor(false));
  assert.equal(blocked.route, "Route_Blocked");
  assert.equal(blocked.action, "withhold");
  const local = planAnswer({ sensitivity: "sensitive_pii", value: "Erika Mustermann", offline: false }, routerFor(true));
  assert.equal(local.route, "Route_On_Device_Only");
  assert.equal(local.action, "passthrough");
});

test("contextual answer: hybrid model only on Hybrid / Cloud routes, never when offline", () => {
  const online = planAnswer({ sensitivity: "contextual", value: "Ich brauche ein Konto", offline: false }, routerFor(true));
  assert.equal(online.route, "Route_Hybrid_Prefer_Local");
  assert.equal(online.allowModel, true);
  const long = planAnswer({ sensitivity: "contextual", value: "a".repeat(4001), offline: false }, routerFor(true));
  assert.equal(long.route, "Route_Cloud_Fallback");
  assert.equal(long.allowModel, true);
  const offline = planAnswer({ sensitivity: "contextual", value: "Ich brauche ein Konto", offline: true }, routerFor(true));
  assert.equal(offline.route, "Route_On_Device_Only");
  assert.equal(offline.allowModel, false);
  assert.equal(offline.action, "device_only");
});

test("free text that repeats a PII value stays on the device", () => {
  const pii = ["Erika Mustermann", "DE89 3704 0044 0532 0130 00"];
  const plan = planAnswer({ sensitivity: "contextual", value: "Konto fuer erika  mustermann bitte", offline: false, piiValues: pii }, routerFor(true));
  assert.equal(plan.allowModel, false);
  assert.equal(plan.action, "device_only");
  assert.equal(containsPiiValue("nothing here", pii), false);
  assert.equal(containsPiiValue("ab", ["ab"]), false, "values shorter than 3 chars are ignored");
});

test("questions are public: model allowed online, not offline", () => {
  assert.equal(planQuestion(120, false, routerFor(false)).allowModel, true);
  const off = planQuestion(120, true, routerFor(false));
  assert.equal(off.route, "Route_On_Device_Only");
  assert.equal(off.allowModel, false);
  assert.equal(off.allowTranslatorApi, true);
});

test("index.html marks exactly the declared PII fields as sensitive_pii", () => {
  const html = readFileSync(join(here, "index.html"), "utf8");
  const form = html.slice(html.indexOf('id="veil-form"'), html.indexOf("</form>", html.indexOf('id="veil-form"')));
  const found = [...form.matchAll(/<(?:input|textarea)\s+id="(v-[a-z]+)"[^>]*?data-sensitivity="([a-z_]+)"/g)].map((m) => [m[1], m[2]]);
  const pii = found.filter(([, s]) => s === "sensitive_pii").map(([id]) => id).sort();
  assert.deepEqual(pii, [...VEIL_PII_FIELD_IDS].sort());
  assert.deepEqual(found.filter(([, s]) => s !== "sensitive_pii").map(([id]) => id), ["v-notes", "v-purpose"]);
});

test("reply parsing and source labels", () => {
  assert.deepEqual(parseJsonReply('```json\n{"a":"b"}\n```'), { a: "b" });
  assert.equal(parseJsonReply("not json"), null);
  assert.equal(parseJsonReply('{"a":1}'), null);
  assert.equal(sourceLabel("ON_DEVICE"), SOURCE.ON_DEVICE);
  assert.equal(sourceLabel("IN_CLOUD"), SOURCE.IN_CLOUD);
  assert.equal(sourceLabel("ON_DEVICE (Chrome Translator API)"), SOURCE.ON_DEVICE);
});

test("PJAY pivot: accepted only when complete; German has no pack (fallback to the hybrid model)", async () => {
  const pjay = await loadPjay(readFileSync(join(here, "wasm", "utl_pjay.wasm")));
  const langs = pjay.langs();
  assert.deepEqual(langs, ["cs", "en"]);
  assert.equal(pivotLangIds(langs, "de", "en"), null, "no German pack: the pivot must not be used");
  assert.equal(pivotLangIds(langs, "en", "en"), null);
  const ids = pivotLangIds(langs, "cs", "en");
  const full = [pjay.toPjay("jméno", ids.fromId)];
  full.push(pjay.fromPjay(full[0].pjay, ids.toId));
  assert.equal(pivotAccepted(...full), true);
  assert.equal(stripPivotTerminator(full[1].text), "Name");
  const e = pivotLangIds(langs, "en", "cs");
  const partial = [pjay.toPjay("passport number", e.fromId)];
  partial.push(pjay.fromPjay(partial[0].pjay, e.toId));
  assert.equal(partial[0].partial, true);
  assert.equal(pivotAccepted(...partial), false, "partial results fall back to the hybrid model");
});