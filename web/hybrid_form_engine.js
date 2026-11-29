// UTL Hybrid AI Shield - Firebase AI Logic (hybrid, PREFER_ON_DEVICE) + Firebase SQL Connect + WASM router + WebCrypto P-256 + Gamepad/TV UI
// Firebase SDK version: ONE source of truth = the import map in index.html (bare specifiers "firebase/*").
// Firebase web config + App Check site key are read at runtime from ./firebase-config.json (git-ignored;
// copy firebase-config.example.json and fill it in). Nothing secret is hardcoded here.

import { initWasmCore, isWasmReady, wasmDecideRoute } from "./wasm_bridge.js";
import { initGamepadAndTvNavigation } from "./gamepad_tv_nav.js";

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

      const ai = getAI(app, { backend: new GoogleAIBackend() });
      firebaseAIModel = getGenerativeModel(ai, {
        mode: InferenceMode.PREFER_ON_DEVICE,
        inCloudParams: { model: CLOUD_MODEL },
      });
      firebaseCloudModel = getGenerativeModel(ai, {
        mode: InferenceMode.ONLY_IN_CLOUD,
        inCloudParams: { model: CLOUD_MODEL },
      });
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

async function bootstrap() {
  initGamepadAndTvNavigation();

  const wasmBadge = document.getElementById("wasm-status");
  const wasmResult = await initWasmCore();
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
