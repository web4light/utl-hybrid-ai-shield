# UTL Hybrid AI Shield

Multilingual form/questionnaire translator with a PII routing guard, built for **#BuildHybridAI 2026**. The web app uses **Firebase AI Logic hybrid inference** (on-device Chrome model first, cloud Gemini otherwise). The routing rules are modeled in **Ada/SPARK 2022**; the native core is **Rust**.

**Live demo:** https://utl-hybrid-ai-shield-256.web.app/

## What is on-device and what is cloud

| Field type | Route (`decideSparkRoute`) | What actually runs |
|---|---|---|
| Sensitive PII, identity not verified | `Route_Blocked` | Nothing. No model is called. |
| Sensitive PII, identity verified, or "Offline Mode" checked | `Route_On_Device_Only` | No Firebase AI Logic call. Only the Chrome Translator API is tried (on-device, if the browser has it); otherwise a clearly marked placeholder text is shown. |
| Short text (<= 4,000 chars) | `Route_Hybrid_Prefer_Local` | Firebase AI Logic with `InferenceMode.PREFER_ON_DEVICE`: Chrome's on-device model if available, otherwise the cloud model `gemini-3.8-flash`. |
| Long text (> 4,000 chars) | `Route_Cloud_Fallback` | Firebase AI Logic with `InferenceMode.ONLY_IN_CLOUD` (`gemini-3.8-flash`). The text leaves the device. |

The UI shows, per field, which source answered (`ON_DEVICE`, `IN_CLOUD`, the Chrome Translator API, or `NO_MODEL` when nothing translated). The value comes from `response.inferenceSource` of the Firebase AI Logic SDK. Errors are shown in the page (red message under the routing section) and in the browser console.

Honest limits:
- The routing is a decision table chosen by field sensitivity that is set by hand in the form. It does not detect PII automatically.
- The "identity verification" is a local WebAuthn / ECDSA P-256 gate. It is not server-side authentication.
- The text filter against prompt injection is a list of six regular expressions, not a complete defense.

## Formal verification: what is and is not proven

- The Ada/SPARK module `Utl_Shield.Hybrid_Guard` (`spark/`) was checked with GNATprove 14.1.1, `--level=4`: **16 verification conditions, 0 unproved**, no `pragma Assume`. GNATprove 16.1.0 has not been run on it.
- The **web path does not run SPARK code**. `web/hybrid_form_engine.js` contains a hand-written JavaScript port of the router (`decideSparkRoute`); when available, a Rust/WASM port (`web/wasm/`) answers instead. Neither port is formally proven, and no proof of equivalence with the Ada module exists.
- The Android app is a Capacitor wrapper around the web app. There is no Android Gemini Nano code in this repository.

## Architecture

1. **Web app (`web/`)**: Firebase AI Logic (`getAI`, `getGenerativeModel`, `InferenceMode`), Firebase App Check, Auth, Firestore, SQL Connect, WebCrypto ECDSA P-256 signing of the result, SHA-256 digest.
2. **Chrome extension (`extension/`)**: Manifest V3 content script that classifies form fields and marks the route.
3. **iOS and Flutter (`mobile/`)**: prototypes. The Swift file uses Apple Foundation Models (`LanguageModelSession`) and is not part of a built Xcode project; the Flutter client uses `firebase_ai`. Neither build has been verified.
4. **SPARK model and Rust core (`spark/`, `rust/`)**: Ada/SPARK routing module with a C-ABI layer; Rust core with SHA-256, a routing port, and WASM exports.

## Firebase setup

1. In the [Firebase console](https://console.firebase.google.com/) open your project, go to **AI Services > AI Logic**, click **Get started** and choose the Gemini Developer API. This also enforces App Check for AI Logic.
2. Register a web app (Project settings > Your apps) and copy the web config values.
3. Create `web/firebase-config.json` from the template `web/firebase-config.example.json` and fill in:
   - `apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId` from the web config of step 2.
   - `appCheckSiteKey`: the reCAPTCHA key (see step 4). **This is the place for the App Check site key.**
   - `appCheckProvider`: `"enterprise"` (reCAPTCHA Enterprise, default) or `"v3"` (reCAPTCHA v3).
   `firebase-config.json` is git-ignored. It is loaded by the browser at runtime; if it is missing or empty, the page shows an error instead of failing silently.
4. **App Check**: in the console go to **Security > App Check > Apps**, register the web app with reCAPTCHA Enterprise (or v3) and copy the site key into `appCheckSiteKey`. Then enable enforcement for Firebase AI Logic.
5. **App Check debug token (local testing)**: open `http://localhost:<port>/` (or any page with `?appcheck_debug=1`). The page sets `self.FIREBASE_APPCHECK_DEBUG_TOKEN = true` only in those two cases and the console prints `AppCheck debug token: "..."`. In the console go to **App Check > Apps > (your app) > overflow menu > Manage debug tokens** and register that token. Never commit or publish a debug token.
6. **Restrict the web API key** (Google Cloud console > APIs & Services > Credentials): application restriction "Websites" with the referrers `utl-hybrid-ai-shield-256.web.app/*` and `localhost/*`, plus an API restriction to the Firebase APIs you use.
7. The Firebase JS SDK version is set in one place, the import map in `web/index.html` (on-device inference needs SDK 12.5.0 or newer; `model.initializeDeviceModel()` is present from 13.0.0, which is the version used, and it is absent in 12.11.0).

## Run locally

```sh
cp web/firebase-config.example.json web/firebase-config.json   # then fill it in
npx http-server web -p 8080
```

Open `http://localhost:8080/` in Chrome. (`npx serve web` also works.)

## Living Veil

Living Veil lets you read a foreign-language registration form in your own language and answer in it. The sample form is a German bank account application (no medical data). It is aimed at authority, identity and decentralized-registration style forms.

What it does:

1. **Detects the form language** (Chrome `LanguageDetector`, on-device; if unavailable, the `lang` attribute of the form).
2. **Translates the questions** (labels, placeholders, hints) into your language (English by default, Czech and others selectable). Toggling the veil off shows the original form again.
3. **Translates your answers back** into the form language on submit.
4. **Shows who translated every element**: `PJAY_PIVOT`, `ON_DEVICE`, `IN_CLOUD`, `CHROME_TRANSLATOR`, `NOT_SENT_PII` or `NOT_TRANSLATED`. The same labels are part of the signed output (`cryptoProof` covers the whole envelope) and of the audit (`routingAudit`, `questionAudit`).

How translation is routed:

- **PJAY pivot (form labels only).** A label goes source language, then PJAY (Latin semantic pivot), then target language, using the compiled PJAY lexer (`web/wasm/utl_pjay.wasm`). It is deterministic and runs on-device, but its vocabulary is limited and it ships only Czech and English packs. If the result is partial or has unknown words, or the language pair has no pack (German does not), the label falls back to the hybrid model. No claim is made that the pivot preserves meaning in general. The lexer comes from Veni4Vade (Apache-2.0), see `NOTICE`.
- **Firebase AI Logic hybrid** (`InferenceMode.PREFER_ON_DEVICE`, cloud model `gemini-4-hydrogen`) translates hints, placeholders and non-PII free text. The source is read from `response.inferenceSource`. Long free text (over 4,000 characters) goes to the cloud model as before.
- **Chrome Translator API** (on-device) is the next fallback.
- **Offline mode** (`Route_On_Device_Only`) sends nothing to Firebase AI Logic; only on-device APIs are used.

What never leaves the device:

- Fields marked `sensitive_pii` (name, date of birth, passport/ID number, national tax ID, IBAN, address, e-mail, phone) are never passed to a model, to the PJAY lexer or to the network. Their values are kept verbatim and labeled `NOT_SENT_PII`. The route comes from the existing router (`decideSparkRoute`, WASM gate when loaded): with `Route_Blocked` (identity not verified) the value is withheld from the output, with `Route_On_Device_Only` it stays local.
- A free-text answer that repeats a PII value verbatim is handled on-device only.
- The copy of a signed output that the Firestore / SQL Connect buttons can upload has the PII values replaced by `[PII_NOT_STORED]`.

Marcus Aurelius Decimus - Sentinel: a heuristic sentinel, not complete protection. When the veil is enabled, before autofill and on submit, it scans the foreign form for hidden or invisible inputs and autofill traps, a form action on another origin or over http, requests for a password, PIN, seed phrase, private key or card code, and instruction-like text (prompt injection) in labels, placeholders and hints. Findings are listed in its panel and included in the signed output (`sentinel`). Autofill never fills fields it marked, and asks for an extra confirmation when the form submits elsewhere. Injection text is replaced with `[BLOCKED_BY_MARCUS]` before any translator or model sees it. The sample form contains one off-screen trap input, one label with an injection attempt and an optional "Passwort" field so the sentinel has something to show.

Personal Agent (local vault): structured personal data (name, birth date, address, ID number, e-mail, phone and so on) is stored encrypted in this browser (WebCrypto AES-GCM, non-extractable key, IndexedDB). It opens only after the identity check. "Structure from text" uses Firebase AI Logic with `InferenceMode.ONLY_ON_DEVICE`, which throws instead of using the cloud; if the on-device model is missing, you edit the fields by hand. You review extracted values before saving. Autofill proposes values for the sample form from a fixed field map, you confirm with one click, and nothing is sent anywhere. "Forget all" deletes the vault after confirmation.

The routing rules are modeled in Ada/SPARK; the SPARK module was proved with GNATprove 14.1.1 (16 verification conditions, 0 unproved). The web page uses a JavaScript/WASM port of the router, not translated SPARK code.

Privacy: the app sets no cookies and includes no analytics. The only third-party cookie comes from Google reCAPTCHA, which Firebase App Check requires.

Try it (jury):

1. Open the app in desktop Chrome 139 or later and press "Prepare on-device model".
2. Press "Unlock with Biometrics / Passkey" in section 1.
3. In "Living Veil", pick your language and press "Enable Living Veil". Look at the source label under each question.
4. Fill in the German form (or use the Personal Agent autofill), answer the free-text field in your language and press the submit button. Open the output to see the labels and the signed hash.
5. Tick "Offline Mode" and repeat: no request to Firebase AI Logic is made.
6. Press "Disable Living Veil" to get the original form back.

Unit tests: `node --test web/` (router gate, PII rules, vault, PJAY pivot acceptance, sentinel).
## Known limitation of the hosted demo (cloud fallback)

The hosted demo is built on-device first. In Chrome with the built-in model (Gemini Nano), the Chrome Translator API and the PJAY lexer, questions and answers are translated on the device and every field shows `ON_DEVICE`, `CHROME_TRANSLATOR` or `PJAY_PIVOT`.

The cloud fallback (`gemini-4-hydrogen`) is currently restricted in the hosted Firebase project: its Firebase AI Logic settings enforce Template-Only Mode, so only server prompt templates are allowed, and the app sends its prompts directly. When the device has no local model, or for the long-text route (`Route_Cloud_Fallback`, more than 4,000 characters), the request is therefore refused with HTTP 403. The app shows this error in the UI and does not hide it. Personal-data fields are not affected, because they never go to the cloud. Moving the cloud path to server prompt templates is on the roadmap.

App Check is enforced with replay protection for Firebase AI Logic; the app requests limited-use App Check tokens (`useLimitedUseAppCheckTokens: true`).
## Test steps for the jury

Requirements: Chrome on desktop, version 139 or newer, enough disk space for the on-device model.

1. Open `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input`, set it to **Enabled**, restart Chrome (required by the Firebase docs for on-device inference).
2. Open the demo URL, or the local page from the section above.
3. Click **Prepare on-device model (Chrome 139+)**. The badge shows the download progress and then "ready". If the model is not available, the page shows the error and the cloud fallback is used.
4. Click **Unlock with Biometrics / Passkey**. Without it, the sensitive field is blocked.
5. Fill the three fields (the **Fill Long Test** button fills the long field with more than 4,000 characters) and click **Translate to Target Language & Sign**.
6. Under each field, `answered by:` shows `ON_DEVICE` or `IN_CLOUD`. The signed result with the per-field routing is in the output panel.
7. Check "Offline Mode" to force the on-device-only route: no Firebase AI Logic call is made.

Verified in development: static page load and the missing-configuration error path (see below). Real on-device inference needs Chrome with Gemini Nano and was **not** verified by the author's automated checks (`unverified`).

## Quick verification of the other components

```sh
# Ada/SPARK (GNATprove 14.1.1 was used for the reported result)
cd spark
gnatprove -P utl_hybrid_shield.gpr --level=4

# Rust core
cd rust
cargo test
cargo check --features gnat_ffi
```

## Secrets

Never commit `.env`, `firebase-config.json`, `firebase-config.js`, App Check debug tokens, or `google-services.json` / `GoogleService-Info.plist` from your own projects. Use `web/firebase-config.example.json` as the template.

## License

GNU General Public License v3.0 ([LICENSE](LICENSE))