import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const baseUrl = (process.env.DATACONNECT_URL || "http://127.0.0.1:9399").replace(/\/+$/, "");
const projectId = process.env.FIREBASE_PROJECT_ID || "utl-hybrid-ai-shield-26";
const location = process.env.DATACONNECT_LOCATION || "europe-west1";
const serviceId = process.env.DATACONNECT_SERVICE || "utl-hybrid-ai-shield-service";
const connectorId = process.env.DATACONNECT_CONNECTOR || "utl-shield";

const serviceBase = `${baseUrl}/v1/projects/${projectId}/locations/${location}/services/${serviceId}`;

async function postJson(url, body) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`Invalid JSON from ${url} (${res.status}): ${text}`);
  }
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${url}: ${text}`);
  }
  if (Array.isArray(json.errors) && json.errors.length > 0) {
    throw new Error(`GraphQL errors from ${url}: ${JSON.stringify(json.errors)}`);
  }
  return json;
}

const CANONICAL_PACKS = [
  {
    code: "cs",
    name: "Čeština (On-Device A19 Pro / Gemini Nano)",
    modelVersion: "utl-spark-v4.2",
    supportsOnDevice: true,
  },
  {
    code: "en",
    name: "English (On-Device A19 Pro / Gemini Nano)",
    modelVersion: "utl-spark-v4.2",
    supportsOnDevice: true,
  },
  {
    code: "de",
    name: "Deutsch (Hybrid Prefer Local)",
    modelVersion: "utl-spark-v4.2",
    supportsOnDevice: true,
  },
  {
    code: "la",
    name: "Lingua Latina (Semantic Pivot Bridge)",
    modelVersion: "utl-spark-v4.2",
    supportsOnDevice: true,
  },
  {
    code: "es",
    name: "Español (Hybrid Prefer Local)",
    modelVersion: "utl-spark-v4.2",
    supportsOnDevice: true,
  },
];

async function main() {
  const seedPath = path.join(rootDir, "dataconnect", "seed_data.gql");
  const seedGql = fs.readFileSync(seedPath, "utf8");

  const existingRes = await postJson(`${serviceBase}:executeGraphqlRead`, {
    query: "query { publicLanguagePacks { code name } }",
  });
  const existing = existingRes?.data?.publicLanguagePacks || [];
  const existingCodes = new Set(existing.map((p) => p.code));

  if (existing.length === 0) {
    await postJson(`${serviceBase}:executeGraphql`, {
      query: seedGql,
      operationName: "SeedUtlShieldData",
    });
    console.log("[Seed] Inserted initial language packs from dataconnect/seed_data.gql.");
  } else {
    const missing = CANONICAL_PACKS.filter((p) => !existingCodes.has(p.code));
    if (missing.length > 0) {
      const literalItems = missing
        .map(
          (p) =>
            `{ code: ${JSON.stringify(p.code)}, name: ${JSON.stringify(p.name)}, modelVersion: ${JSON.stringify(p.modelVersion)}, supportsOnDevice: ${Boolean(p.supportsOnDevice)} }`
        )
        .join(",\n      ");
      const partialMutation = `mutation SeedMissingUtlShieldData @transaction {\n  publicLanguagePack_insertMany(data: [\n      ${literalItems}\n  ])\n}`;
      await postJson(`${serviceBase}:executeGraphql`, {
        query: partialMutation,
        operationName: "SeedMissingUtlShieldData",
      });
      console.log(`[Seed] Inserted ${missing.length} missing language pack(s): ${missing.map((m) => m.code).join(", ")}.`);
    } else {
      console.log("[Seed] All 5 language packs already present; skipping insert.");
    }
  }

  const finalRes = await postJson(`${serviceBase}/connectors/${connectorId}:executeQuery`, {
    operationName: "ListPublicLanguagePacks",
  });
  const packs = finalRes?.data?.publicLanguagePacks || [];
  console.log(JSON.stringify(finalRes, null, 2));
  if (packs.length < 5) {
    throw new Error(`Expected 5 seeded publicLanguagePacks, got ${packs.length}`);
  }
}

main().catch((err) => {
  console.error("[Seed Error]", err);
  process.exit(1);
});
