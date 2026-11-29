// Run: node --test web/personal_vault.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { createVault, VaultLockedError, sanitizeFields, parseExtraction, suggestAutofill, formatBirthDate, maskValue, VAULT_FIELDS } from "./personal_vault.js";

function memoryStore() {
  const m = new Map();
  return { m, get: async (k) => m.get(k), set: async (k, v) => void m.set(k, v), clear: async () => m.clear() };
}
const randomBytes = (n) => webcrypto.getRandomValues(new Uint8Array(n));
function make(verified = { v: false }) {
  const store = memoryStore();
  return { store, verified, vault: createVault({ store, subtle: webcrypto.subtle, randomBytes, isVerified: () => verified.v }) };
}

test("locked vault neither reads nor writes nor forgets", async () => {
  const { vault } = make();
  await assert.rejects(vault.read(), VaultLockedError);
  await assert.rejects(vault.write({ given_name: "X" }), VaultLockedError);
  await assert.rejects(vault.forgetAll(), VaultLockedError);
  assert.equal(vault.isUnlocked(), false);
});

test("unlocked round trip; stored blob is ciphertext and the key is non-extractable", async () => {
  const { vault, store, verified } = make();
  verified.v = true;
  await vault.write({ given_name: "Erika", family_name: "Mustermann", birth_date: "1990-02-01", bogus: "x" });
  assert.deepEqual(await vault.read(), { given_name: "Erika", family_name: "Mustermann", birth_date: "1990-02-01" });
  const blob = store.m.get("vault_blob");
  assert.ok(!Buffer.from(blob.ct).toString("latin1").includes("Mustermann"));
  const key = store.m.get("aes_key");
  assert.equal(key.extractable, false);
  await assert.rejects(webcrypto.subtle.exportKey("raw", key));
  verified.v = false;
  await assert.rejects(vault.read(), VaultLockedError);
});

test("forgetAll removes data and key", async () => {
  const { vault, store, verified } = make({ v: true });
  await vault.write({ email: "a@example.invalid" });
  await vault.forgetAll();
  assert.equal(store.m.size, 0);
  assert.deepEqual(await vault.read(), {});
});

test("extraction parsing keeps only known string keys", () => {
  assert.deepEqual(parseExtraction('```json\n{"given_name":"Jakub","birth_date":"1990-02-01","age":33,"phone":null,"notes":5}\n```'), { given_name: "Jakub", birth_date: "1990-02-01", notes: "5" });
  assert.equal(parseExtraction("no json"), null);
  assert.equal(parseExtraction("[1]"), null);
  assert.deepEqual(sanitizeFields({ email: "  " }), {});
  assert.equal(VAULT_FIELDS.length, 10);
});

test("autofill suggestions map vault fields to form fields without applying anything", () => {
  const s = suggestAutofill({ given_name: "Erika", family_name: "Mustermann", birth_date: "1990-02-01", email: "e@example.invalid" });
  const byId = Object.fromEntries(s.map((x) => [x.fieldId, x.value]));
  assert.equal(byId["v-name"], "Erika Mustermann");
  assert.equal(byId["v-dob"], "01.02.1990");
  assert.equal(byId["v-email"], "e@example.invalid");
  assert.equal(byId["v-iban"], undefined);
  assert.equal(formatBirthDate("not a date"), "not a date");
  assert.equal(maskValue("abcdef"), "\u2022\u2022\u2022\u2022\u2022\u2022");
});
