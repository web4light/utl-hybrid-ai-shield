// UTL Hybrid AI Shield - Firebase AI Logic (hybrid, PREFER_ON_DEVICE) + Firebase SQL Connect + WASM router + WebCrypto P-256 + Gamepad/TV UI
// Firebase SDK version: ONE source of truth = the import map in index.html (bare specifiers "firebase/*").
// Firebase web config + App Check site key are read at runtime from ./firebase-config.json (git-ignored;
// copy firebase-config.example.json and fill it in). Nothing secret is hardcoded here.

import { initWasmCore, isWasmReady, wasmDecideRoute, initPjayWasm, isPjayReady, pjayLangs, toPjay, fromPjay } from "./wasm_bridge.js";
import { initGamepadAndTvNavigation } from "./gamepad_tv_nav.js";
import { scanForm, filterAutofill, blockInjection } from "./marcus_sentinel.js";
import { createVault, VAULT_FIELDS, parseExtraction, extractionPrompt, suggestAutofill, sanitizeFields } from "./personal_vault.js";
import { SOURCE, planQuestion, planAnswer, sourceLabel, parseJsonReply, pivotLangIds, pivotAccepted, stripPivotTerminator } from "./veil_policy.js";

const MAX_ON_DEVICE_CHARS = 4000;
const CLOUDFLARE_COORDINATOR_URL = "https://api.web4light.online";

const FIREBASE_CONFIG_URL = "./firebase-config.json";
const REQUIRED_CONFIG_KEYS = ["apiKey", "authDomain", "projectId", "appId"];
// Cloud model used as the fallback of the hybrid mode. Stable since 2026-11-12 and available on the
// Gemini Developer API without the Blaze plan (Firebase AI Logic model docs, checked 2026-11-29).
const CLOUD_MODEL = "gemini-4-hydrogen";

/** Show an error in the UI (role=alert) and in the console. Never pass user text (PII) in `err`. */
function reportError(context, err) {
  const detail = `${err?.name || "Error"}${err?.code ? ` [${err.code}]` : ""}: ${err?.message || String(err)}`;
  console.error(`[UTL] ${context}: ${detail}`);
  const box = document.getElementById("ai-error");
  if (box) {
    box.hidden = false;
    box.textContent = `${context}: ${detail}`;
  }
}

/** Load the Firebase web config from firebase-config.json. Returns { config } or { error }. */
async function loadFirebaseConfig() {
  let raw;
  try {
    const res = await fetch(FIREBASE_CONFIG_URL, { cache: "no-store" });
    if (!res.ok) {
      return { error: `${FIREBASE_CONFIG_URL} not found (HTTP ${res.status}). Copy firebase-config.example.json to web/firebase-config.json and fill in your values.` };
    }
    raw = await res.json();
  } catch (err) {
    return { error: `${FIREBASE_CONFIG_URL} could not be read as JSON (${err?.message || err}).` };
  }
  const missing = REQUIRED_CONFIG_KEYS.filter((k) => typeof raw?.[k] !== "string" || raw[k].trim() === "");
  if (missing.length > 0) {
    return { error: `${FIREBASE_CONFIG_URL} is incomplete (empty: ${missing.join(", ")}). Fill in the values from the Firebase console.` };
  }
  return { config: raw };
}

/** App Check debug mode only on localhost or with ?appcheck_debug=1. */
function isAppCheckDebugAllowed() {
  const host = globalThis.location?.hostname || "";
  const params = new URLSearchParams(globalThis.location?.search || "");
  return host === "localhost" || host === "127.0.0.1" || params.get("appcheck_debug") === "1";
}
let identityVerified = false;
let signingKeyPair = null;
let firebaseAIModel = null; // hybrid model: InferenceMode.PREFER_ON_DEVICE
let firebaseOnDeviceModel = null; // InferenceMode.ONLY_ON_DEVICE: Personal Agent only, throws instead of using the cloud
let firebaseCloudModel = null; // InferenceMode.ONLY_IN_CLOUD, used for the long-text route
let deviceModelInit = null; // promise of initializeDeviceModel(); must start from a user gesture
let fbAuth = null;
let fbDb = null;
let fbUser = null;
let fbDataConnect = null;
let dcOps = null;
let fbPhoneConfirmation = null;
let fbRecaptchaVerifier = null;
let lastSignedEnvelope = null;

function isLocalEnvironment() {
  const host = globalThis.location?.hostname || "";
  const search = globalThis.location?.search || "";
  return (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "" ||
    search.includes("dcEmulator=1")
  );
}

function renderLanguagePackPills(packs) {
  const container = document.getElementById("dc-packs-list");
  if (!container) return;
  container.replaceChildren();

  for (const pack of packs) {
    const pill = document.createElement("span");
    pill.className = pack.supportsOnDevice ? "badge ok" : "badge accent";
    pill.textContent = `${pack.code.toUpperCase()} — ${pack.name} (${pack.modelVersion})`;
    container.appendChild(pill);
  }
}

function updateLanguageSelector(packs) {
  const select = document.getElementById("sel-target-lang");
  if (!select || !Array.isArray(packs) || packs.length === 0) return;

  const previous = select.value;
  select.replaceChildren();

  for (const pack of packs) {
    const opt = document.createElement("option");
    opt.value = pack.code;
    opt.textContent = `Target Form Language: ${pack.name}`;
    select.appendChild(opt);
  }

  if (packs.some((p) => p.code === previous)) {
    select.value = previous;
  }
}

async function computePublicKeySha256() {
  if (signingKeyPair?.publicKey) {
    try {
      const spki = await crypto.subtle.exportKey("spki", signingKeyPair.publicKey);
      const hash = await crypto.subtle.digest("SHA-256", spki);
      return Array.from(new Uint8Array(hash))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    } catch (err) {
      reportError("Public key export failed, using last proof hash", err);
    }
  }
  return lastSignedEnvelope?.cryptoProof?.sha256 || null;
}

function mapPrimaryInferenceRoute(routingAudit, offline, InferenceRoute) {
  const routes = Object.values(routingAudit || {}).map((r) => r?.sparkRoute);
  if (routes.includes("Route_Blocked")) return InferenceRoute.ROUTE_BLOCKED;
  if (offline || routes.includes("Route_On_Device_Only")) return InferenceRoute.ROUTE_ON_DEVICE_ONLY;
  if (routes.includes("Route_Cloud_Fallback")) return InferenceRoute.ROUTE_CLOUD_FALLBACK;
  return InferenceRoute.ROUTE_HYBRID_PREFER_LOCAL;
}

async function loadSqlConnectLanguagePacks() {
  const dcBadge = document.getElementById("dc-status");
  const dcInfo = document.getElementById("dc-sync-info");
  if (!fbDataConnect || !dcOps) {
    if (dcInfo) dcInfo.textContent = "SQL Connect SDK is not initialized yet.";
    return;
  }
  try {
    const res = await dcOps.listPublicLanguagePacks(fbDataConnect);
    const packs = res?.data?.publicLanguagePacks || [];
    renderLanguagePackPills(packs);
    updateLanguageSelector(packs);
    if (dcBadge) {
      dcBadge.textContent = isLocalEnvironment()
        ? `SQL Connect: Emulator (127.0.0.1:9399, ${packs.length} packs)`
        : `SQL Connect: Connected (${packs.length} packs)`;
      dcBadge.className = "badge ok";
    }
    if (dcInfo) {
      dcInfo.textContent = `Loaded ${packs.length} language pack(s) from PostgreSQL via Firebase SQL Connect.`;
    }
  } catch (err) {
    if (dcBadge) {
      dcBadge.textContent = "SQL Connect: Unavailable";
      dcBadge.className = "badge warn";
    }
    if (dcInfo) {
      dcInfo.textContent = `SQL Connect query error: ${err?.message || err}`;
    }
  }
}

async function initFirebaseHybridLogic() {
  const infoEl = document.getElementById("ai-backend-info");
  const authBadge = document.getElementById("fb-auth-status");
  const syncInfo = document.getElementById("fb-sync-info");
  const dcBadge = document.getElementById("dc-status");
  const dcInfo = document.getElementById("dc-sync-info");

  const { config: FIREBASE_CONFIG, error: configError } = await loadFirebaseConfig();
  if (configError) {
    reportError("Firebase is not configured", new Error(configError));
    if (dcBadge) {
      dcBadge.textContent = "SQL Connect: Not configured";
      dcBadge.className = "badge warn";
    }
  }
  if (FIREBASE_CONFIG) {
    try {
      const [
        { initializeApp },
        { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode },
        { initializeAppCheck, ReCaptchaEnterpriseProvider, ReCaptchaV3Provider },
        authMod,
        fsMod,
        dcMod,
        generatedDc,
      ] = await Promise.all([
        import("firebase/app"),
        import("firebase/ai"),
        import("firebase/app-check"),
        import("firebase/auth"),
        import("firebase/firestore"),
        import("firebase/data-connect"),
        import("./dataconnect/esm/index.esm.js"),
      ]);

      // appCheckSiteKey / appCheckProvider are our own keys in firebase-config.json (not part of the Firebase SDK config).
      const { appCheckSiteKey, appCheckProvider, ...sdkConfig } = FIREBASE_CONFIG;
      const app = initializeApp(sdkConfig);
      // App Check must be initialized before any Firebase service is used.
      if (isAppCheckDebugAllowed()) {
        // Prints "AppCheck debug token: ..." to the console; register it in Firebase console > App Check > Manage debug tokens.
        self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
      }
      if (typeof appCheckSiteKey === "string" && appCheckSiteKey.trim() !== "") {
        const Provider = appCheckProvider === "v3" ? ReCaptchaV3Provider : ReCaptchaEnterpriseProvider;
        initializeAppCheck(app, {
          provider: new Provider(appCheckSiteKey.trim()),
          isTokenAutoRefreshEnabled: true,
        });
      } else {
        reportError("App Check is not initialized", new Error('"appCheckSiteKey" is empty in firebase-config.json; Firebase AI Logic requests will be rejected while App Check is enforced.'));
      }
      fbAuth = authMod.getAuth(app);
      fbDb = fsMod.getFirestore(app);
      dcOps = generatedDc;

      fbDataConnect = dcMod.getDataConnect(app, generatedDc.connectorConfig);
      if (isLocalEnvironment()) {
        dcMod.connectDataConnectEmulator(fbDataConnect, "127.0.0.1", 9399);
        if (dcBadge) {
          dcBadge.textContent = "SQL Connect: Emulator (127.0.0.1:9399)";
          dcBadge.className = "badge accent";
        }
      } else if (dcBadge) {
        dcBadge.textContent = "SQL Connect: Cloud";
        dcBadge.className = "badge accent";
      }

      authMod.onAuthStateChanged(fbAuth, (user) => {
        fbUser = user;
        const signOutBtn = document.getElementById("btn-fb-signout");
        if (user) {
          authBadge.textContent = `Signed In: ${user.email || user.phoneNumber || user.uid.slice(0, 8)}`;
          authBadge.className = "badge ok";
          if (signOutBtn) signOutBtn.style.display = "inline-block";
        } else {
          authBadge.textContent = "Signed Out (Guest / Local-Only)";
          authBadge.className = "badge warn";
          if (signOutBtn) signOutBtn.style.display = "none";
        }
      });

      document.getElementById("btn-google-signin")?.addEventListener("click", async () => {
        try {
          const provider = new authMod.GoogleAuthProvider();
          await authMod.signInWithPopup(fbAuth, provider);
          syncInfo.textContent = "Google Sign-In succeeded.";
        } catch (e) {
          syncInfo.textContent = `Google Sign-In error: ${e.message}`;
        }
      });

      document.getElementById("btn-email-signin")?.addEventListener("click", async () => {
        const email = document.getElementById("fb-email")?.value?.trim();
        const pass = document.getElementById("fb-password")?.value || "";
        if (!email || !pass) return (syncInfo.textContent = "Enter email and password.");
        try {
          await authMod.signInWithEmailAndPassword(fbAuth, email, pass);
          syncInfo.textContent = "Email Sign-In succeeded.";
        } catch (e) {
          syncInfo.textContent = `Email Sign-In error: ${e.message}`;
        }
      });

      document.getElementById("btn-email-signup")?.addEventListener("click", async () => {
        const email = document.getElementById("fb-email")?.value?.trim();
        const pass = document.getElementById("fb-password")?.value || "";
        if (!email || pass.length < 6) return (syncInfo.textContent = "Enter email and password (min 6 chars).");
        try {
          await authMod.createUserWithEmailAndPassword(fbAuth, email, pass);
          syncInfo.textContent = "Account created and signed in.";
        } catch (e) {
          syncInfo.textContent = `Sign-Up error: ${e.message}`;
        }
      });

      document.getElementById("btn-phone-send")?.addEventListener("click", async () => {
        const phone = document.getElementById("fb-phone")?.value?.trim();
        if (!phone) return (syncInfo.textContent = "Enter phone number with country code, e.g. +420...");
        try {
          if (!fbRecaptchaVerifier) {
            fbRecaptchaVerifier = new authMod.RecaptchaVerifier(fbAuth, "recaptcha-container", { size: "invisible" });
          }
          fbPhoneConfirmation = await authMod.signInWithPhoneNumber(fbAuth, phone, fbRecaptchaVerifier);
          syncInfo.textContent = "SMS verification code sent.";
        } catch (e) {
          syncInfo.textContent = `Phone SMS error: ${e.message}`;
        }
      });

      document.getElementById("btn-phone-verify")?.addEventListener("click", async () => {
        const code = document.getElementById("fb-sms-code")?.value?.trim();
        if (!fbPhoneConfirmation || !code) return (syncInfo.textContent = "Send SMS first and enter the 6-digit code.");
        try {
          await fbPhoneConfirmation.confirm(code);
          syncInfo.textContent = "Phone verified and signed in.";
        } catch (e) {
          syncInfo.textContent = `Code verify error: ${e.message}`;
        }
      });

      document.getElementById("btn-fb-signout")?.addEventListener("click", async () => {
        await authMod.signOut(fbAuth);
        syncInfo.textContent = "Signed out.";
      });

      document.getElementById("btn-firestore-save")?.addEventListener("click", async () => {
        if (!fbUser) return (syncInfo.textContent = "Sign in first to save to Firestore.");
        if (!lastSignedEnvelope) return (syncInfo.textContent = "Submit and sign the form first.");
        try {
          const docId = `proof_${Date.now()}`;
          await fsMod.setDoc(fsMod.doc(fbDb, "users", fbUser.uid, "form_templates", docId), {
            ...lastSignedEnvelope,
            createdAt: new Date().toISOString(),
          });
          syncInfo.textContent = `Saved to Firestore: users/${fbUser.uid}/form_templates/${docId}`;
        } catch (e) {
          syncInfo.textContent = `Firestore save error: ${e.message}`;
        }
      });

      document.getElementById("btn-firestore-load")?.addEventListener("click", async () => {
        if (!fbUser) return (syncInfo.textContent = "Sign in first to load from Firestore.");
        try {
          const snap = await fsMod.getDocs(fsMod.collection(fbDb, "users", fbUser.uid, "form_templates"));
          const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
          document.getElementById("output-log").textContent = JSON.stringify({ firestoreProofs: items }, null, 2);
          syncInfo.textContent = `Loaded ${items.length} signed proof(s) from Firestore.`;
        } catch (e) {
          syncInfo.textContent = `Firestore load error: ${e.message}`;
        }
      });

      // Firebase SQL Connect controls
      document.getElementById("btn-dc-load-packs")?.addEventListener("click", loadSqlConnectLanguagePacks);

      document.getElementById("btn-dc-sync-profile")?.addEventListener("click", async () => {
        if (!fbUser) {
          if (dcInfo) dcInfo.textContent = "Sign in with Firebase Auth first to sync your SQL profile.";
          return;
        }
        try {
          const publicKeySha256 = await computePublicKeySha256();
          await dcOps.upsertMyProfile(fbDataConnect, {
            email: fbUser.email || null,
            displayName: fbUser.displayName || null,
            publicKeySha256,
          });
          if (dcInfo) {
            dcInfo.textContent = `Synced profile to PostgreSQL (${fbUser.uid}${publicKeySha256 ? ", P-256 hash attached" : ""}).`;
          }
        } catch (e) {
          if (dcInfo) dcInfo.textContent = `SQL profile sync error: ${e.message}`;
        }
      });

      document.getElementById("btn-dc-save-template")?.addEventListener("click", async () => {
        if (!fbUser) {
          if (dcInfo) dcInfo.textContent = "Sign in with Firebase Auth first to save a SQL template.";
          return;
        }
        if (!lastSignedEnvelope?.cryptoProof?.sha256) {
          if (dcInfo) dcInfo.textContent = "Submit and sign the form first before saving to SQL Connect.";
          return;
        }
        try {
          const publicKeySha256 = await computePublicKeySha256();
          await dcOps.upsertMyProfile(fbDataConnect, {
            email: fbUser.email || null,
            displayName: fbUser.displayName || null,
            publicKeySha256,
          });

          const inferenceRoute = mapPrimaryInferenceRoute(
            lastSignedEnvelope.routingAudit,
            lastSignedEnvelope.offline,
            dcOps.InferenceRoute
          );
          const rolePreview = document.getElementById("f-role")?.value?.trim();
          const title = rolePreview
            ? `UTL Shield: ${rolePreview.slice(0, 48)}`
            : `UTL Signed Template (${lastSignedEnvelope.targetLang.toUpperCase()})`;

          const res = await dcOps.createFormTemplate(fbDataConnect, {
            title,
            sourceLanguage: "auto",
            targetLanguage: lastSignedEnvelope.targetLang,
            sha256Digest: lastSignedEnvelope.cryptoProof.sha256,
            inferenceRoute,
            isPiiProtected: true,
          });
          if (dcInfo) {
            dcInfo.textContent = `Saved template to SQL Connect: ${res?.data?.formTemplate_insert?.id || "OK"} (${inferenceRoute}).`;
          }
        } catch (e) {
          if (dcInfo) dcInfo.textContent = `SQL save error: ${e.message}`;
        }
      });

      document.getElementById("btn-dc-load-templates")?.addEventListener("click", async () => {
        if (!fbUser) {
          if (dcInfo) dcInfo.textContent = "Sign in with Firebase Auth first to load your SQL templates.";
          return;
        }
        try {
          const res = await dcOps.listMyFormTemplates(fbDataConnect);
          const items = res?.data?.formTemplates || [];
          document.getElementById("output-log").textContent = JSON.stringify({ sqlConnectTemplates: items }, null, 2);
          if (dcInfo) {
            dcInfo.textContent = `Loaded ${items.length} form template(s) from PostgreSQL.`;
          }
        } catch (e) {
          if (dcInfo) dcInfo.textContent = `SQL load error: ${e.message}`;
        }
      });

      const ai = getAI(app, { backend: new GoogleAIBackend(), useLimitedUseAppCheckTokens: true });
      firebaseAIModel = getGenerativeModel(ai, {
        mode: InferenceMode.PREFER_ON_DEVICE,
        inCloudParams: { model: CLOUD_MODEL },
      });
      firebaseCloudModel = getGenerativeModel(ai, {
        mode: InferenceMode.ONLY_IN_CLOUD,
        inCloudParams: { model: CLOUD_MODEL },
      });
      firebaseOnDeviceModel = getGenerativeModel(ai, { mode: InferenceMode.ONLY_ON_DEVICE });
      document.getElementById("btn-init-device-model")?.addEventListener("click", () => {
        void ensureDeviceModelInitialized();
      });
      infoEl.textContent = `Active backend: Firebase Auth + Firestore + Firebase SQL Connect + Firebase AI Logic hybrid (PREFER_ON_DEVICE: Chrome on-device model if available, otherwise cloud ${CLOUD_MODEL}).`;

      await loadSqlConnectLanguagePacks();
      return;
    } catch (err) {
      reportError("Firebase SDK initialization failed", err);
      infoEl.textContent = "Firebase SDK unavailable. Falling back to the local Chrome Built-in AI / WASM demo layer.";
      if (dcBadge) {
        dcBadge.textContent = "SQL Connect: Offline Fallback";
        dcBadge.className = "badge warn";
      }
    }
  }

  if ("LanguageModel" in globalThis || "Translator" in globalThis) {
    infoEl.textContent = "Local demo mode (Firebase AI Logic is NOT active): Chrome Built-in AI APIs detected, JS/WASM router port, WebCrypto P-256.";
  } else {
    infoEl.textContent = "Local demo mode (Firebase AI Logic is NOT active): no Chrome Built-in AI APIs detected, JS/WASM router port, WebCrypto P-256.";
  }

  try {
    const cfRes = await fetch(`${CLOUDFLARE_COORDINATOR_URL}/health`);
    if (cfRes.ok) {
      const cfJson = await cfRes.json();
      infoEl.textContent += ` [Cloudflare Edge ${cfJson.edgeColo || "OK"}: KV=${cfJson.kvBindings?.translationCache ? "ON" : "OFF"}]`;
    }
  } catch (err) {
    // Offline mode: the app continues without the edge coordinator, but we say so.
    console.warn(`[UTL] Cloudflare edge health check failed: ${err?.message || err}`);
    infoEl.textContent += " [Cloudflare Edge: unreachable]";
  }
}

/**
 * Initialize the Chrome on-device model. The Firebase docs require this to run on/after a user
 * interaction (button click, form submit) and before the first generateContent() call.
 */
function ensureDeviceModelInitialized() {
  if (!firebaseAIModel) return Promise.resolve();
  if (deviceModelInit) return deviceModelInit;
  const status = document.getElementById("device-model-status");
  const fail = (err) => {
    deviceModelInit = null; // allow a retry from the next click
    reportError("On-device model initialization failed (cloud fallback will be used)", err);
    if (status) {
      status.textContent = "On-device model: unavailable (cloud fallback)";
      status.className = "badge danger";
    }
  };
  if (status) {
    status.textContent = "On-device model: preparing...";
    status.className = "badge warn";
  }
  try {
    deviceModelInit = Promise.resolve(
      firebaseAIModel.initializeDeviceModel((progress) => {
        if (status) status.textContent = `On-device model: downloading ${Math.round(progress * 10000) / 100}%`;
      })
    )
      .then(() => {
        if (status) {
          status.textContent = "On-device model: ready (if this browser supports it; see answered-by label)";
          status.className = "badge ok";
        }
      })
      .catch(fail);
  } catch (err) {
    // e.g. the SDK in use has no initializeDeviceModel(); a synchronous throw must not break the form submit.
    fail(err);
    return Promise.resolve();
  }
  return deviceModelInit;
}
/**
 * Routing decision. This is a hand-written JavaScript port of the decision table of the Ada/SPARK module
 * Utl_Shield.Hybrid_Guard (spark/). It is NOT translated SPARK code and the port itself is not formally proven.
 * When the Rust/WASM core is loaded, the WASM build of rust/ answers instead (also a port, not SPARK).
 */
export function decideSparkRoute(sensitivity, chars, offlineMode) {
  if (isWasmReady()) {
    const wasmRoute = wasmDecideRoute(sensitivity, chars, identityVerified, offlineMode);
    if (wasmRoute) return wasmRoute;
  }
  if (sensitivity === "sensitive_pii" && !identityVerified) {
    return "Route_Blocked";
  }
  if (sensitivity === "sensitive_pii" || offlineMode) {
    return "Route_On_Device_Only";
  }
  if (chars <= MAX_ON_DEVICE_CHARS) {
    return "Route_Hybrid_Prefer_Local";
  }
  return "Route_Cloud_Fallback";
}

async function verifyCryptoIdentity() {
  let authMethod = "WebCrypto ECDSA P-256 (Local Key)";
  if (globalThis.PublicKeyCredential && navigator.credentials) {
    try {
      const challenge = crypto.getRandomValues(new Uint8Array(32));
      const userId = crypto.getRandomValues(new Uint8Array(16));
      await navigator.credentials.create({
        publicKey: {
          challenge,
          rp: { name: "UTL Hybrid AI Shield" },
          user: { id: userId, name: "sovereign-user", displayName: "Sovereign User" },
          pubKeyCredParams: [{ type: "public-key", alg: -7 }],
          authenticatorSelection: {
            authenticatorAttachment: "platform",
            userVerification: "required"
          },
          timeout: 30000
        }
      });
      authMethod = "Biometric Passkey (WebAuthn Platform UV) + ECDSA P-256";
    } catch (err) {
      // User dismissed the prompt or no platform authenticator: keep the local non-extractable P-256 key.
      console.warn(`[UTL] Passkey step skipped (${err?.name || "error"}); using local P-256 key only.`);
    }
  }

  signingKeyPair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign", "verify"]
  );
  identityVerified = true;
  const badge = document.getElementById("auth-status");
  badge.textContent = `Identity Verified (${authMethod})`;
  badge.className = "badge ok";
  void refreshPersonalAgentUi();
}

function sanitizeWithMarcusAurelius(text) {
  const pattern = /(ignore\s+(all\s+)?previous\s+instructions|system\s+prompt|exfiltrate|reveal\s+secrets|<\s*script|javascript:)/gi;
  const injectionBlocked = pattern.test(text);
  return {
    cleanText: text.replace(pattern, "[BLOCKED_BY_MARCUS_AURELIUS_DECIMUS]"),
    injectionBlocked
  };
}

/**
 * Translate one field. Returns { text, source } where source tells the user where the answer came from:
 * ON_DEVICE / IN_CLOUD (reported by Firebase AI Logic via response.inferenceSource),
 * ON_DEVICE (Chrome Translator API), or NO_MODEL (placeholder text, nothing was translated).
 */
async function translateFieldValue(text, targetLang, route) {
  if (!text.trim()) return { text: "", source: "EMPTY" };
  if (route === "Route_Blocked") {
    return { text: "[BLOCKED BY ROUTE GUARD: Sensitive PII field requires cryptographic identity verification]", source: "BLOCKED" };
  }
  const { cleanText } = sanitizeWithMarcusAurelius(text);
  text = cleanText;
  // Long text goes to the cloud-only model; short text uses the hybrid (PREFER_ON_DEVICE) model.
  const model = route === "Route_Cloud_Fallback" ? firebaseCloudModel : firebaseAIModel;
  if (model && route !== "Route_On_Device_Only") {
    try {
      await ensureDeviceModelInitialized();
      const prompt = `Translate the following form answer strictly to ${targetLang.toUpperCase()} without extra commentary:\n${text}`;
      const res = await model.generateContent(prompt);
      return { text: res.response.text(), source: res.response.inferenceSource || "UNKNOWN" };
    } catch (err) {
      // Never log the prompt or the user text here (PII); only the error object.
      reportError(`Firebase AI Logic request failed (${route})`, err);
    }
  }
  if ("Translator" in globalThis && targetLang !== "en") {
    try {
      const translatorPromise = (async () => {
        const translator = await globalThis.Translator.create({
          sourceLanguage: "en",
          targetLanguage: targetLang,
        });
        return await translator.translate(text);
      })();
      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(() => reject(new Error("Translator timeout")), 1500)
      );
      return { text: await Promise.race([translatorPromise, timeoutPromise]), source: "ON_DEVICE (Chrome Translator API)" };
    } catch (err) {
      reportError("Chrome Translator API failed", err);
    }
  }
  return { text: `[${targetLang.toUpperCase()}-Translated | ${route}]: ${text}`, source: "NO_MODEL (placeholder, not translated)" };
} async function signPayload(payloadJson) {
  const bytes = new TextEncoder().encode(payloadJson);
  const hashBuf = await crypto.subtle.digest("SHA-256", bytes);
  const sha256 = Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  let signatureHex = "unsigned";
  if (signingKeyPair) {
    const sigBuf = await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      signingKeyPair.privateKey,
      bytes
    );
    signatureHex = Array.from(new Uint8Array(sigBuf))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  return { sha256, signatureHex };
}

document.getElementById("btn-auth").addEventListener("click", verifyCryptoIdentity);

document.getElementById("btn-fill-long").addEventListener("click", () => {
  const base = "UTL Hybrid AI Shield combines on-device Gemini Nano / Apple Foundation Models with cloud Gemini Flash fallback. ";
  document.getElementById("f-essay").value = base.repeat(40);
});

document.getElementById("hybrid-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const offline = document.getElementById("chk-offline").checked;
  const targetLang = document.getElementById("sel-target-lang").value;
  // Submit is a user gesture: the on-device model may be initialized now (Firebase docs requirement).
  void ensureDeviceModelInitialized();
  const fields = ["f-name", "f-role", "f-essay"];

  const translatedFields = {};
  const routingAudit = {};

  for (const id of fields) {
    const el = document.getElementById(id);
    const val = el.value;
    const sens = el.dataset.sensitivity;
    const route = decideSparkRoute(sens, val.length, offline);
    routingAudit[id] = {
      sensitivity: sens,
      chars: val.length,
      sparkRoute: route,
      wasmCoreActive: isWasmReady(),
    };
    document.getElementById(`route-${id}`).textContent = `Route${isWasmReady() ? " (WASM)" : ""}: ${route}`;
    const result = await translateFieldValue(val, targetLang, route);
    translatedFields[id] = result.text;
    routingAudit[id].inferenceSource = result.source;
    document.getElementById(`route-${id}`).textContent += ` | answered by: ${result.source}`;
  }

  const envelope = { targetLang, offline, routingAudit, translatedFields };
  const cryptoProof = await signPayload(JSON.stringify(envelope));

  // Local user vault in the browser (StorageManager estimate + localStorage metadata, capped at 2 GiB)
  let localVaultInfo = { quotaBytes: 2 * 1024 * 1024 * 1024, entriesStored: 0 };
  try {
    const est = await navigator.storage?.estimate?.();
    const existing = JSON.parse(localStorage.getItem("utl_user_2gb_vault") || "[]");
    existing.push({ ts: new Date().toISOString(), sha256: cryptoProof.sha256, fields: Object.keys(translatedFields) });
    localStorage.setItem("utl_user_2gb_vault", JSON.stringify(existing.slice(-200)));
    localVaultInfo = {
      quotaBytes: Math.min(est?.quota || 2 * 1024 * 1024 * 1024, 2 * 1024 * 1024 * 1024),
      entriesStored: existing.length
    };
  } catch (err) {
    console.warn(`[UTL] Local vault not updated: ${err?.name || "error"}`);
  }

  let cloudflareAttestation = { status: "skipped-offline" };
  if (!offline) {
    try {
      const shareMesh = document.getElementById("chk-mesh-share")?.checked;
      if (shareMesh) {
        await fetch(`${CLOUDFLARE_COORDINATOR_URL}/v1/nodes`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-UTL-Proof": cryptoProof.sha256 },
          body: JSON.stringify({
            nodeId: `web-${cryptoProof.sha256.slice(0, 12)}`,
            cpuSharePercent: 3,
            languages: [targetLang, "la"]
          })
        });
      }

      const cfCheck = await fetch(`${CLOUDFLARE_COORDINATOR_URL}/v1/attest`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-UTL-Proof": cryptoProof.sha256,
          "X-UTL-Tier": "hybrid-on-device"
        },
        body: JSON.stringify({ routingAudit })
      });
      if (cfCheck.ok) {
        cloudflareAttestation = await cfCheck.json();
      }
    } catch (err) {
      console.warn(`[UTL] Cloudflare attestation failed: ${err?.message || err}`);
      cloudflareAttestation = { status: "offline-fallback" };
    }
  }

  lastSignedEnvelope = { ...envelope, cryptoProof, cloudflareAttestation };

  document.getElementById("output-log").textContent = JSON.stringify(
    { ...envelope, localVaultInfo, cryptoProof, cloudflareAttestation },
    null,
    2
  );
});

// ---------------------------------------------------------------------------------------------
// Living Veil: translate a foreign-language form into the user's language and the answers back.
// All routing decisions come from decideSparkRoute() (WASM gate when loaded) through veil_policy.js.
// Sensitive PII values are never passed to any model, to the Chrome Translator API or to the network.
// ---------------------------------------------------------------------------------------------
const VEIL_TRANSLATOR_TIMEOUT_MS = 30000;
const VEIL_MODEL_INIT_WAIT_MS = 15000;
const VEIL_MODEL_CALL_TIMEOUT_MS = 45000;
const veilState = { on: false, formLang: null, detectedBy: null, token: 0, questionAudit: {} };
const veilOriginals = { fields: {}, chrome: {} };
const veilTranslators = new Map();
let veilInitSlow = false;
/** Per-run state (one veil enable or one submit): what already failed, so a slow API costs one timeout, not one per field. */
function newVeilRun() {
  return { translatorFailed: new Set(), modelTimedOut: false };
}

/** Is the element rendered so that a user can see it (display, visibility, opacity, size, on-screen position)? */
function isElementVisible(el) {
  if (el.type === "hidden") return false;
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
    const cs = getComputedStyle(n);
    if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) return false;
  }
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const docW = Math.max(document.documentElement.scrollWidth, innerWidth);
  return r.right > 0 && r.left < docW && r.bottom + scrollY > 0;
}

let lastSentinelScan = null;

/** Run Marcus over the sample form (original texts, not the translation) and render the findings. */
function runMarcusSentinel(reason) {
  const form = document.getElementById("veil-form");
  const fields = Array.from(form.querySelectorAll("input, textarea, select")).map((el) => {
    const o = veilOriginals.fields[el.id];
    return {
      id: el.id,
      name: el.getAttribute("name") || "",
      type: el.getAttribute("type") || el.tagName.toLowerCase(),
      autocomplete: el.getAttribute("autocomplete") || "",
      visible: isElementVisible(el),
      label: o?.label || "",
      placeholder: o?.placeholder ?? (el.getAttribute("placeholder") || ""),
      hint: o?.hint || "",
    };
  });
  const texts = Object.entries(veilOriginals.chrome).map(([id, text]) => ({ id, text }));
  const scan = scanForm({ pageUrl: location.href, action: form.getAttribute("action"), fields, texts });
  lastSentinelScan = { ...scan, reason, at: new Date().toISOString() };
  const list = document.getElementById("marcus-findings");
  list.replaceChildren();
  for (const f of scan.findings) {
    const li = document.createElement("li");
    li.style.color = f.severity === "danger" ? "var(--danger)" : "var(--warn)";
    li.textContent = `${f.kind}${f.fieldId ? ` [${f.fieldId}]` : ""}: ${f.detail}`;
    list.appendChild(li);
  }
  const status = document.getElementById("marcus-status");
  status.textContent = scan.findings.length
    ? `${scan.findings.length} finding(s), autofill disabled for ${scan.noAutofill.length} field(s) (${reason})`
    : `No findings (${reason})`;
  status.className = `badge ${scan.findings.some((f) => f.severity === "danger") ? "danger" : scan.findings.length ? "warn" : "ok"}`;
  return lastSentinelScan;
}

function veilFieldElements() {
  return Array.from(document.querySelectorAll("#veil-form .veil-field")).map((box) => {
    const control = box.querySelector("[data-sensitivity]");
    return {
      id: control.id,
      sensitivity: control.dataset.sensitivity,
      control,
      label: box.querySelector("label"),
      hint: box.querySelector(".translated-q"),
      src: box.querySelector(".veil-src"),
    };
  });
}

function captureVeilOriginals() {
  for (const f of veilFieldElements()) {
    veilOriginals.fields[f.id] = {
      label: f.label.textContent,
      hint: f.hint.textContent,
      placeholder: f.control.getAttribute("placeholder") || "",
    };
  }
  for (const el of document.querySelectorAll("#veil-form [data-veil='text']")) {
    veilOriginals.chrome[el.id] = el.textContent;
  }
}

function withTimeout(promise, ms, what) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} timeout`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Create (once) the on-device Translator for a language pair. Call it early inside a user gesture: a language pack download needs one. */
function veilGetTranslator(from, to) {
  const key = `${from}>${to}`;
  if (!veilTranslators.has(key)) {
    veilTranslators.set(
      key,
      globalThis.Translator.create({ sourceLanguage: from, targetLanguage: to }).catch((err) => {
        veilTranslators.delete(key); // allow a retry on the next gesture
        throw err;
      })
    );
  }
  return veilTranslators.get(key);
}

async function veilChromeTranslate(text, from, to, run) {
  const key = `${from}>${to}`;
  // A pair that already failed or timed out in this run is skipped, so one slow download does not cost a timeout per field.
  if (run.translatorFailed.has(key)) throw new Error("Translator unavailable for this language pair (earlier failure in this run)");
  let translator;
  try {
    translator = await withTimeout(veilGetTranslator(from, to), VEIL_TRANSLATOR_TIMEOUT_MS, "Translator");
  } catch (err) {
    run.translatorFailed.add(key);
    throw err;
  }
  return withTimeout(translator.translate(text), VEIL_TRANSLATOR_TIMEOUT_MS, "Translator");
}

/**
 * Translate a flat { key: text } object. `plan` comes from veil_policy (planQuestion / planAnswer):
 * the hybrid Firebase AI Logic model is used only when plan.allowModel, the on-device Chrome Translator API only when
 * plan.allowTranslatorApi. Returns { values, source } with source in SOURCE.* (or "UNKNOWN" if the SDK reports none).
 */
async function veilTranslateGroup(obj, from, to, plan, run) {
  const model = plan.route === "Route_Cloud_Fallback" ? firebaseCloudModel : firebaseAIModel;
  if (plan.allowModel && model && !run.modelTimedOut) {
    try {
      // Bounded waits: a slow on-device model download must not freeze the form. The SDK decides on-device vs cloud itself.
      if (!veilInitSlow) {
        await withTimeout(ensureDeviceModelInitialized(), VEIL_MODEL_INIT_WAIT_MS, "On-device model init").catch(() => {
          // Wait only once per slow init, not once per field.
          veilInitSlow = true;
          void Promise.resolve(deviceModelInit).finally(() => { veilInitSlow = false; });
        });
      }
      const prompt =
        `Translate the string values of this JSON object from ${from.toUpperCase()} to ${to.toUpperCase()}. ` +
        `Keep the keys unchanged. Reply with the JSON object only, without commentary.\n${JSON.stringify(obj)}`;
      const res = await withTimeout(model.generateContent(prompt), VEIL_MODEL_CALL_TIMEOUT_MS, "Firebase AI Logic request");
      const parsed = parseJsonReply(res.response.text());
      if (parsed && Object.keys(obj).every((k) => typeof parsed[k] === "string")) {
        const raw = res.response.inferenceSource;
        return { values: parsed, source: raw ? sourceLabel(raw) : "UNKNOWN" };
      }
      reportError(`Firebase AI Logic reply was not the expected JSON (${plan.route})`, new Error("unparseable reply"));
    } catch (err) {
      // Never log the prompt or any form value here; only the error object.
      if (/timeout/.test(err?.message || "")) run.modelTimedOut = true;
      reportError(`Firebase AI Logic request failed (${plan.route})`, err);
    }
  }
  if (plan.allowTranslatorApi && "Translator" in globalThis) {
    try {
      const values = {};
      for (const [k, v] of Object.entries(obj)) {
        values[k] = v.trim() ? await veilChromeTranslate(v, from, to, run) : v;
      }
      return { values, source: SOURCE.CHROME_TRANSLATOR };
    } catch (err) {
      reportError("Chrome Translator API failed", err);
    }
  }
  return { values: { ...obj }, source: SOURCE.NOT_TRANSLATED };
}

/**
 * Translate ONE form label through the PJAY pivot (source -> toPjay -> fromPjay -> target), deterministic and on-device.
 * Only form labels (public text) go in, never answers or PII values. Returns the label or null when the pivot is
 * unavailable or not complete. Nothing from the lexer (unknown words, partial flag, errors) is logged or shown.
 */
function veilPivotLabel(label, from, to) {
  if (!isPjayReady()) return null;
  const ids = pivotLangIds(pjayLangs(), from, to);
  if (!ids) return null;
  try {
    const a = toPjay(label, ids.fromId);
    const b = fromPjay(a.pjay, ids.toId);
    return pivotAccepted(a, b) ? stripPivotTerminator(b.text) : null;
  } catch {
    return null; // error text is dropped on purpose: it could contain the translated words
  }
}

/** Detect the form language: on-device Chrome LanguageDetector when available, otherwise the declared lang attribute. */
async function veilDetectFormLanguage() {
  const form = document.getElementById("veil-form");
  const declared = (form.getAttribute("lang") || "und").toLowerCase().split("-")[0];
  if ("LanguageDetector" in globalThis) {
    try {
      const sample = Object.values(veilOriginals.fields).map((f) => `${f.label}. ${f.hint}.`).join(" ");
      const detector = await withTimeout(globalThis.LanguageDetector.create(), VEIL_TRANSLATOR_TIMEOUT_MS, "LanguageDetector");
      const results = await detector.detect(sample);
      const top = results?.[0];
      if (top && top.confidence >= 0.6 && /^[a-z]{2,3}/i.test(top.detectedLanguage)) {
        return { lang: top.detectedLanguage.toLowerCase().split("-")[0], by: "CHROME_LANGUAGE_DETECTOR (on-device)" };
      }
    } catch (err) {
      reportError("Chrome LanguageDetector failed (using the declared form language)", err);
    }
  }
  return { lang: declared, by: "DECLARED_LANG_ATTRIBUTE" };
}

function setVeilStatus(text, cls) {
  const badge = document.getElementById("veil-status");
  badge.textContent = text;
  badge.className = `badge ${cls}`;
}

function veilAnswerPolicyText(f, offline) {
  if (f.sensitivity === "sensitive_pii") return `answer: ${SOURCE.NOT_SENT_PII} (stays on this device, not translated)`;
  return `answer: translated back on submit (${offline ? "on-device only" : "on-device preferred, cloud fallback"})`;
}

function renderVeilQuestions(userLang, offline) {
  for (const f of veilFieldElements()) {
    const q = veilState.questionAudit[f.id];
    f.src.textContent = q
      ? `question (${veilState.formLang.toUpperCase()} to ${userLang.toUpperCase()}): label=${q.source.label}, hint=${q.source.hint}, placeholder=${q.source.placeholder} | ${veilAnswerPolicyText(f, offline)}`
      : "";
  }
}

function resetVeilToOriginal() {
  for (const f of veilFieldElements()) {
    const o = veilOriginals.fields[f.id];
    f.label.textContent = o.label;
    f.hint.textContent = o.hint;
    f.control.setAttribute("placeholder", o.placeholder);
    f.src.textContent = "";
  }
  for (const el of document.querySelectorAll("#veil-form [data-veil='text']")) {
    el.textContent = veilOriginals.chrome[el.id];
  }
  document.getElementById("veil-chrome-src").textContent = "";
  document.getElementById("veil-form").setAttribute("lang", veilState.formLang || "de");
}

function disableVeil() {
  veilState.token++;
  veilState.on = false;
  veilState.questionAudit = {};
  resetVeilToOriginal();
  const btn = document.getElementById("btn-veil-toggle");
  btn.setAttribute("aria-pressed", "false");
  btn.textContent = "Enable Living Veil";
  setVeilStatus("Veil: off (original form)", "warn");
  document.getElementById("veil-detect-info").textContent = "";
}

async function enableVeil() {
  const run = newVeilRun();
  // Runs inside the click handler: start the on-device model setup while the user gesture is fresh.
  void ensureDeviceModelInitialized();
  const token = ++veilState.token;
  const offline = document.getElementById("chk-offline").checked;
  const userLang = document.getElementById("sel-veil-lang").value;
  const btn = document.getElementById("btn-veil-toggle");
  btn.setAttribute("aria-pressed", "true");
  btn.textContent = "Disable Living Veil";
  setVeilStatus("Veil: translating questions...", "accent");
  runMarcusSentinel("veil enabled");

  const detected = await veilDetectFormLanguage();
  if (token !== veilState.token) return;
  veilState.formLang = detected.lang;
  veilState.detectedBy = detected.by;
  const info = document.getElementById("veil-detect-info");
  info.textContent = `Form language: ${detected.lang.toUpperCase()} (detected by ${detected.by}). Your language: ${userLang.toUpperCase()}.`;

  if (detected.lang === userLang) {
    veilState.on = true;
    setVeilStatus("Veil: on (form is already in your language, nothing translated)", "ok");
    return;
  }

  // Still inside the click gesture window: start the Translator download/creation now (needs a user gesture).
  if ("Translator" in globalThis) {
    veilGetTranslator(detected.lang, userLang).catch(() => { }); // error text is not shown; the later call reports failures
  }
  const questionAudit = {};
  let failed = 0;
  for (const f of veilFieldElements()) {
    const o = veilOriginals.fields[f.id];
    const chars = (o.label + o.hint + o.placeholder).length;
    const plan = planQuestion(chars, offline, decideSparkRoute);
    // 1) deterministic PJAY pivot for the label, 2) hybrid model / Chrome Translator for what the pivot did not cover.
    // Marcus: instruction-like text in the form is replaced before any translator or model sees it.
    const q = { label: blockInjection(o.label).text, hint: blockInjection(o.hint).text, placeholder: blockInjection(o.placeholder).text };
    const pivoted = plan.allowTranslatorApi ? veilPivotLabel(q.label, detected.lang, userLang) : null;
    const rest = pivoted === null ? { label: q.label, hint: q.hint, placeholder: q.placeholder } : { hint: q.hint, placeholder: q.placeholder };
    const { values, source } = await veilTranslateGroup(rest, detected.lang, userLang, plan, run);
    if (token !== veilState.token) return;
    const labelText = pivoted === null ? values.label : pivoted;
    f.label.textContent = labelText;
    f.hint.textContent = values.hint;
    f.control.setAttribute("placeholder", values.placeholder);
    questionAudit[f.id] = {
      sparkRoute: plan.route,
      source: { label: pivoted === null ? source : SOURCE.PJAY_PIVOT, hint: source, placeholder: source },
    };
    if (pivoted === null && source === SOURCE.NOT_TRANSLATED) failed++;
  }
  const chromeEls = Array.from(document.querySelectorAll("#veil-form [data-veil='text']"));
  const chromeGroup = Object.fromEntries(chromeEls.map((el) => [el.id, blockInjection(veilOriginals.chrome[el.id]).text]));
  const chromePlan = planQuestion(Object.values(chromeGroup).join("").length, offline, decideSparkRoute);
  const chrome = await veilTranslateGroup(chromeGroup, detected.lang, userLang, chromePlan, run);
  if (token !== veilState.token) return;
  for (const el of chromeEls) el.textContent = chrome.values[el.id];
  document.getElementById("veil-chrome-src").textContent = `title, intro, button: ${chrome.source} (route ${chromePlan.route})`;
  questionAudit["_form_texts"] = { sparkRoute: chromePlan.route, source: { text: chrome.source } };

  veilState.questionAudit = questionAudit;
  veilState.on = true;
  document.getElementById("veil-form").setAttribute("lang", userLang);
  renderVeilQuestions(userLang, offline);
  if (failed === Object.keys(questionAudit).length - 1) {
    setVeilStatus("Veil: on, but no translator was available (questions left in the original language)", "danger");
  } else {
    setVeilStatus(`Veil: on (${detected.lang.toUpperCase()} to ${userLang.toUpperCase()})`, failed ? "warn" : "ok");
  }
}

document.getElementById("btn-veil-toggle").addEventListener("click", () => {
  if (veilState.on || document.getElementById("btn-veil-toggle").getAttribute("aria-pressed") === "true") {
    disableVeil();
  } else {
    void enableVeil();
  }
});

document.getElementById("sel-veil-lang").addEventListener("change", () => {
  if (veilState.on) void enableVeil();
});

document.getElementById("veil-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  void ensureDeviceModelInitialized(); // submit is a user gesture
  const run = newVeilRun();
  const offline = document.getElementById("chk-offline").checked;
  const userLang = document.getElementById("sel-veil-lang").value;
  const formLang = veilState.formLang || document.getElementById("veil-form").getAttribute("lang") || "de";
  const translateNeeded = veilState.on && formLang !== userLang;
  const fields = veilFieldElements();
  const piiValues = fields.filter((f) => f.sensitivity === "sensitive_pii").map((f) => f.control.value);

  const translatedFields = {};
  const routingAudit = {};
  for (const f of fields) {
    const value = f.control.value;
    const plan = planAnswer({ sensitivity: f.sensitivity, value, offline, piiValues }, decideSparkRoute);
    const audit = {
      sensitivity: f.sensitivity,
      chars: value.length,
      sparkRoute: plan.route,
      wasmCoreActive: isWasmReady(),
      veilAction: plan.action,
      questionSource: veilState.questionAudit[f.id]?.source || { label: SOURCE.NOT_TRANSLATED, hint: SOURCE.NOT_TRANSLATED, placeholder: SOURCE.NOT_TRANSLATED },
    };
    let out = value;
    let source = plan.source;
    if (plan.action === "withhold") {
      out = "[WITHHELD: sensitive PII requires cryptographic identity verification]";
    } else if (plan.action !== "passthrough") {
      if (!value.trim() || !translateNeeded) {
        source = SOURCE.NOT_TRANSLATED;
      } else {
        const { cleanText } = sanitizeWithMarcusAurelius(value);
        const res = await veilTranslateGroup({ answer: cleanText }, userLang, formLang, plan, run);
        out = res.values.answer;
        source = res.source;
      }
    }
    audit.answerSource = source;
    routingAudit[f.id] = audit;
    translatedFields[f.id] = out;
    const q = veilState.questionAudit[f.id];
    f.src.textContent =
      `${q ? `question: label=${q.source.label}, hint=${q.source.hint} | ` : ""}route${isWasmReady() ? " (WASM)" : ""}: ${plan.route} | answer: ${source}`;
  }

  const questionAudit = veilState.questionAudit;
  const envelope = {
    mode: "living_veil",
    targetLang: formLang,
    userLang,
    veilEnabled: veilState.on,
    formLanguageDetectedBy: veilState.detectedBy || "NOT_DETECTED (veil never enabled)",
    offline,
    routingAudit,
    questionAudit,
    sentinel: (({ findings, noAutofill, requiresExtraConfirm, reason }) => ({ findings, noAutofill, requiresExtraConfirm, reason }))(runMarcusSentinel("submit")),
    translatedFields,
  };
  const cryptoProof = await signPayload(JSON.stringify(envelope));

  // The full output (with the filled-in PII) stays on screen only. The copy that the Firestore / SQL Connect buttons
  // may upload carries no PII values; the proof hash covers the full envelope.
  const piiIds = fields.filter((f) => f.sensitivity === "sensitive_pii").map((f) => f.id);
  const uploadSafeFields = Object.fromEntries(
    Object.entries(translatedFields).map(([id, v]) => [id, piiIds.includes(id) ? "[PII_NOT_STORED]" : v])
  );
  lastSignedEnvelope = { ...envelope, translatedFields: uploadSafeFields, cryptoProof, cloudflareAttestation: { status: "not-called-veil" } };
  document.getElementById("output-log").textContent = JSON.stringify({ ...envelope, cryptoProof }, null, 2);
});

// ---------------------------------------------------------------------------------------------
// Personal Agent: local encrypted vault. Structuring uses ONLY the on-device model (never the cloud).
// ---------------------------------------------------------------------------------------------
function idbStore() {
  const open = () =>
    new Promise((resolve, reject) => {
      const req = indexedDB.open("utl_personal_vault", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("kv");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  const run = async (mode, fn) => {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction("kv", mode);
      const req = fn(t.objectStore("kv"));
      t.oncomplete = () => { db.close(); resolve(req?.result); };
      t.onerror = () => { db.close(); reject(t.error); };
    });
  };
  return {
    get: (k) => run("readonly", (s) => s.get(k)),
    set: (k, v) => run("readwrite", (s) => s.put(v, k)),
    clear: () => run("readwrite", (s) => s.clear()),
  };
}

const personalVault = createVault({
  store: idbStore(),
  subtle: crypto.subtle,
  randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)),
  isVerified: () => identityVerified,
});
let paData = {};
let paSuggestions = [];
let paOnDeviceInit = null;

function paInfo(text) {
  document.getElementById("pa-info").textContent = text;
}
function paInput(key) {
  return document.getElementById(`pa-f-${key}`);
}
function paSetEditing(on) {
  for (const f of VAULT_FIELDS) paInput(f.key).readOnly = !on;
  document.getElementById("btn-pa-save").disabled = !on;
  document.getElementById("btn-pa-cancel").disabled = !on;
  document.getElementById("btn-pa-edit").disabled = on;
}
function buildPersonalAgentFields() {
  const box = document.getElementById("pa-fields");
  for (const f of VAULT_FIELDS) {
    const wrap = document.createElement("div");
    const label = document.createElement("label");
    label.htmlFor = `pa-f-${f.key}`;
    label.textContent = f.label;
    const row = document.createElement("div");
    row.className = "row";
    const input = document.createElement("input");
    input.id = `pa-f-${f.key}`;
    input.type = "password"; // masked until the user reveals it
    input.autocomplete = "off";
    input.readOnly = true;
    input.style.flex = "1";
    const reveal = document.createElement("button");
    reveal.type = "button";
    reveal.className = "secondary";
    reveal.textContent = "Reveal";
    reveal.addEventListener("click", () => {
      const hidden = input.type === "password";
      input.type = hidden ? "text" : "password";
      reveal.textContent = hidden ? "Hide" : "Reveal";
    });
    row.append(input, reveal);
    wrap.append(label, row);
    box.appendChild(wrap);
  }
}

async function refreshPersonalAgentUi() {
  const unlocked = personalVault.isUnlocked();
  const state = document.getElementById("pa-state");
  state.textContent = unlocked ? "Unlocked" : "Locked";
  state.className = `badge ${unlocked ? "ok" : "danger"}`;
  const idBadge = document.getElementById("pa-identity");
  idBadge.textContent = unlocked ? document.getElementById("auth-status").textContent : "Identity not verified";
  idBadge.className = `badge ${unlocked ? "ok" : "warn"}`;
  document.getElementById("pa-body").hidden = !unlocked;
  if (!unlocked) {
    paData = {};
    for (const f of VAULT_FIELDS) paInput(f.key).value = "";
    document.getElementById("pa-suggest").replaceChildren();
    document.getElementById("btn-pa-apply").hidden = true;
    return;
  }
  try {
    paData = await personalVault.read();
  } catch (err) {
    paData = {};
    paInfo(`Vault could not be read (${err?.name || "error"}). You can start a new one with Edit.`);
  }
  for (const f of VAULT_FIELDS) paInput(f.key).value = paData[f.key] || "";
  paSetEditing(false);
}

/** On-device only. initializeDeviceModel() must start from a user gesture, so this is called inside the click handler. */
function paEnsureOnDeviceModel() {
  if (!firebaseOnDeviceModel) return Promise.reject(new Error("Firebase AI Logic is not initialized"));
  if (typeof firebaseOnDeviceModel.initializeDeviceModel !== "function") return Promise.resolve();
  if (!paOnDeviceInit) {
    paOnDeviceInit = Promise.resolve(firebaseOnDeviceModel.initializeDeviceModel()).catch((err) => {
      paOnDeviceInit = null;
      throw err;
    });
  }
  return paOnDeviceInit;
}

document.getElementById("btn-pa-structure").addEventListener("click", async () => {
  const text = document.getElementById("pa-text").value;
  if (!text.trim()) return paInfo("Write a few words about yourself first.");
  if (!personalVault.isUnlocked()) return paInfo("Locked.");
  paInfo("Structuring on-device...");
  try {
    const init = paEnsureOnDeviceModel(); // starts inside the click
    await withTimeout(init, 60000, "On-device model init");
    const res = await withTimeout(firebaseOnDeviceModel.generateContent(extractionPrompt(text)), 60000, "On-device extraction");
    const fields = parseExtraction(res.response.text());
    if (!fields || Object.keys(fields).length === 0) throw new Error("no fields recognised");
    for (const f of VAULT_FIELDS) if (fields[f.key]) paInput(f.key).value = fields[f.key];
    paSetEditing(true);
    paInfo("Review the extracted values (use Reveal), then press Save fields. Nothing was sent anywhere.");
  } catch (err) {
    // Never fall back to the cloud for personal data. The user text is not logged.
    console.warn(`[UTL] On-device structuring unavailable: ${err?.name || "error"}`);
    paSetEditing(true);
    paInfo(`On-device model is not available or gave no usable result (${err?.name || "error"}). Nothing was sent anywhere; fill in the fields by hand and press Save fields.`);
  }
});

document.getElementById("btn-pa-edit").addEventListener("click", () => paSetEditing(true));
document.getElementById("btn-pa-cancel").addEventListener("click", () => { paInfo(""); void refreshPersonalAgentUi(); });
document.getElementById("btn-pa-save").addEventListener("click", async () => {
  try {
    const next = sanitizeFields(Object.fromEntries(VAULT_FIELDS.map((f) => [f.key, paInput(f.key).value])));
    await personalVault.write(next);
    paInfo(`Saved ${Object.keys(next).length} field(s), encrypted on this device.`);
    await refreshPersonalAgentUi();
  } catch (err) {
    paInfo(`Save failed (${err?.name || "error"}).`);
  }
});
document.getElementById("btn-pa-forget").addEventListener("click", async () => {
  if (!personalVault.isUnlocked()) return;
  if (!globalThis.confirm("Delete the whole personal vault (data and key) from this browser?")) return;
  try {
    await personalVault.forgetAll();
    paInfo("Vault deleted.");
    await refreshPersonalAgentUi();
  } catch (err) {
    paInfo(`Forget failed (${err?.name || "error"}).`);
  }
});

document.getElementById("btn-pa-autofill").addEventListener("click", () => {
  const list = document.getElementById("pa-suggest");
  list.replaceChildren();
  const scan = runMarcusSentinel("before autofill");
  const all = personalVault.isUnlocked() ? suggestAutofill(paData).filter((s) => document.getElementById(s.fieldId)) : [];
  paSuggestions = filterAutofill(all, scan);
  for (const s of paSuggestions) {
    const li = document.createElement("li");
    li.textContent = `${document.querySelector(`label[for="${s.fieldId}"]`)?.textContent || s.fieldId}: ${s.value}`;
    list.appendChild(li);
  }
  document.getElementById("btn-pa-apply").hidden = paSuggestions.length === 0;
  const skipped = all.length - paSuggestions.length;
  paInfo(
    (paSuggestions.length ? "Check the proposed values, then press Apply all suggestions." : "Nothing to suggest: the vault has no matching fields.") +
      (skipped ? ` Marcus blocked ${skipped} field(s).` : "") +
      (scan.requiresExtraConfirm ? " Marcus warns about where this form submits; you will be asked to confirm." : "")
  );
});
document.getElementById("btn-pa-apply").addEventListener("click", () => {
  const scan = runMarcusSentinel("before autofill");
  const safe = filterAutofill(paSuggestions, scan);
  if (scan.requiresExtraConfirm) {
    const where = scan.findings.filter((f) => f.kind.endsWith("_action")).map((f) => f.detail).join("; ");
    if (!globalThis.confirm(`Marcus warning: ${where}. Fill your personal data into this form anyway?`)) {
      return paInfo("Autofill cancelled.");
    }
  }
  paSuggestions = safe;
  for (const s of paSuggestions) {
    const el = document.getElementById(s.fieldId);
    el.value = s.value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }
  paInfo(`Filled ${paSuggestions.length} field(s) locally.`);
});

document.getElementById("btn-marcus-scan").addEventListener("click", () => runMarcusSentinel("manual scan"));

buildPersonalAgentFields();
void refreshPersonalAgentUi();

captureVeilOriginals();
async function bootstrap() {
  initGamepadAndTvNavigation();

  const wasmBadge = document.getElementById("wasm-status");
  const wasmResult = await initWasmCore();
  const pjayResult = await initPjayWasm();
  console.info(`[UTL] PJAY pivot: ${pjayResult.ready ? `ready (packs: ${pjayResult.langs.join(", ")})` : "unavailable"}`);
  if (wasmBadge) {
    if (wasmResult.ready) {
      wasmBadge.textContent = `WASM Core: Active (ABI v${wasmResult.abiVersion})`;
      wasmBadge.className = "badge ok";
    } else {
      wasmBadge.textContent = "WASM Core: JS Fallback";
      wasmBadge.className = "badge warn";
    }
  }

  await initFirebaseHybridLogic();
}

void bootstrap();
