import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");

const WS_MAGIC_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

const ROUTE_NAMES = [
  "Route_Blocked",
  "Route_On_Device_Only",
  "Route_Hybrid_Prefer_Local",
  "Route_Cloud_Fallback",
];

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function parseSensitivityCode(sensitivity) {
  if (typeof sensitivity === "number" && Number.isFinite(sensitivity)) {
    return Math.trunc(sensitivity);
  }
  const norm = String(sensitivity || "public").trim().toLowerCase();
  if (norm === "sensitive_pii" || norm === "pii" || norm === "2") return 2;
  if (norm === "contextual" || norm === "1") return 1;
  return 0;
}

async function loadWasmCore(wasmPath) {
  const bytes = fs.readFileSync(wasmPath);
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const exports = instance.exports;

  const abiVersion = typeof exports.utl_abi_version === "function" ? exports.utl_abi_version() : 1;

  function decideRouteStateless(sensitivity, chars, identityVerified, offlineMode) {
    const sensCode = parseSensitivityCode(sensitivity);
    const charLen = Math.max(0, Math.trunc(Number(chars) || 0));
    const routeCode = exports.utl_decide_route_stateless(
      sensCode,
      charLen,
      identityVerified ? 1 : 0,
      offlineMode ? 1 : 0
    );
    return {
      routeCode,
      route: ROUTE_NAMES[routeCode] || "Route_Blocked",
      wasmVerified: true,
    };
  }

  function sha256Hex(payload) {
    const inputBytes = Buffer.from(String(payload ?? ""), "utf8");
    const inLen = inputBytes.length;
    const inPtr = inLen > 0 ? exports.utl_alloc(inLen) : 0;
    const outPtr = exports.utl_alloc(64);
    if ((inLen > 0 && !inPtr) || !outPtr) {
      if (inPtr) exports.utl_dealloc(inPtr, inLen);
      if (outPtr) exports.utl_dealloc(outPtr, 64);
      throw new Error("WASM linear memory allocation failed");
    }
    try {
      if (inLen > 0) {
        new Uint8Array(exports.memory.buffer, inPtr, inLen).set(inputBytes);
      }
      const written = exports.utl_sha256_hex(inPtr, inLen, outPtr, 64);
      if (written !== 64) {
        throw new Error(`utl_sha256_hex returned ${written}`);
      }
      return Buffer.from(exports.memory.buffer, outPtr, 64).toString("ascii");
    } finally {
      if (inPtr) exports.utl_dealloc(inPtr, inLen);
      exports.utl_dealloc(outPtr, 64);
    }
  }

  return {
    abiVersion,
    decideRouteStateless,
    sha256Hex,
  };
}

function encodeWsFrame(opcode, payloadBuffer = Buffer.alloc(0)) {
  const payload = Buffer.isBuffer(payloadBuffer) ? payloadBuffer : Buffer.from(payloadBuffer);
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function sendWsJson(socket, obj) {
  if (!socket.writable || socket.destroyed) return;
  socket.write(encodeWsFrame(0x1, Buffer.from(JSON.stringify(obj), "utf8")));
}

function readJsonBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("Request payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function setCorsHeaders(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-UTL-Proof");
}

function sendJson(res, status, data) {
  setCorsHeaders(res);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

export async function createBridgeServer(options = {}) {
  const host = options.host || process.env.BRIDGE_HOST || "127.0.0.1";
  const port = options.port !== undefined ? Number(options.port) : Number(process.env.BRIDGE_PORT || 8787);
  const dataconnectUrl = (
    options.dataconnectUrl ||
    process.env.DATACONNECT_URL ||
    "http://127.0.0.1:9399"
  ).replace(/\/+$/, "");
  const projectId = options.projectId || process.env.FIREBASE_PROJECT_ID || "utl-hybrid-ai-shield-26";
  const location = options.location || process.env.DATACONNECT_LOCATION || "europe-west1";
  const serviceId = options.serviceId || process.env.DATACONNECT_SERVICE || "utl-hybrid-ai-shield-service";
  const connectorId = options.connectorId || process.env.DATACONNECT_CONNECTOR || "utl-shield";

  const webRoot = path.resolve(options.webRoot || path.join(PROJECT_ROOT, "web"));
  const wasmPath = path.resolve(
    options.wasmPath || path.join(webRoot, "wasm", "utl_hybrid_shield_core.wasm")
  );

  let wasmCore = null;
  if (fs.existsSync(wasmPath)) {
    wasmCore = await loadWasmCore(wasmPath);
  }

  async function executeDataConnect(kind, operationName, variables = {}, authHeader = null) {
    const endpoint = `${dataconnectUrl}/v1/projects/${projectId}/locations/${location}/services/${serviceId}/connectors/${connectorId}:${kind}`;
    const headers = { "Content-Type": "application/json" };
    if (authHeader) {
      headers.Authorization = authHeader;
    }
    const dcRes = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({ operationName, variables }),
    });
    const text = await dcRes.text();
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { raw: text };
    }
    return { status: dcRes.status, body: parsed };
  }

  function computeRouteAndHash(body) {
    const sensitivity = body?.sensitivity ?? "public";
    const hasPayload = typeof body?.payload === "string";
    const chars =
      typeof body?.chars === "number" && Number.isFinite(body.chars)
        ? body.chars
        : hasPayload
          ? body.payload.length
          : 0;
    const identityVerified = Boolean(body?.identityVerified);
    const offlineMode = Boolean(body?.offlineMode);

    if (!wasmCore) {
      throw new Error("WASM core is not loaded");
    }
    const decision = wasmCore.decideRouteStateless(sensitivity, chars, identityVerified, offlineMode);
    const sha256 = hasPayload ? wasmCore.sha256Hex(body.payload) : null;
    return { ...decision, sha256 };
  }

  const wsClients = new Set();

  const server = http.createServer(async (req, res) => {
    try {
      if (req.method === "OPTIONS") {
        setCorsHeaders(res);
        res.writeHead(204);
        res.end();
        return;
      }

      const reqUrl = new URL(req.url || "/", `http://${req.headers.host || `${host}:${port}`}`);
      const pathname = decodeURIComponent(reqUrl.pathname);

      if (req.method === "GET" && pathname === "/health") {
        const addr = server.address();
        const activePort = typeof addr === "object" && addr ? addr.port : port;
        sendJson(res, 200, {
          status: "ok",
          service: "utl-hybrid-ai-shield-bridge",
          wasmLoaded: Boolean(wasmCore),
          wasmAbiVersion: wasmCore ? wasmCore.abiVersion : null,
          dataconnectUrl,
          wsUrl: `ws://${host}:${activePort}/ws`,
          platforms: ["pc", "ps5", "xbox", "android", "iphone", "web"],
        });
        return;
      }

      if (req.method === "POST" && pathname === "/api/v1/route") {
        const body = await readJsonBody(req);
        const result = computeRouteAndHash(body);
        sendJson(res, 200, result);
        return;
      }

      if (req.method === "GET" && pathname === "/api/v1/language-packs") {
        const dcRes = await executeDataConnect("executeQuery", "ListPublicLanguagePacks", {});
        if (dcRes.status >= 400) {
          sendJson(res, dcRes.status, dcRes.body);
          return;
        }
        sendJson(res, 200, {
          source: "firebase-sql-connect",
          languagePacks: dcRes.body?.data?.publicLanguagePacks || [],
        });
        return;
      }

      if (req.method === "POST" && (pathname === "/api/v1/dataconnect/query" || pathname === "/api/v1/dataconnect/mutation")) {
        const body = await readJsonBody(req);
        if (!body?.operationName) {
          sendJson(res, 400, { error: "Missing operationName" });
          return;
        }
        const kind = pathname.endsWith("/query") ? "executeQuery" : "executeMutation";
        const dcRes = await executeDataConnect(
          kind,
          String(body.operationName),
          body.variables && typeof body.variables === "object" ? body.variables : {},
          req.headers.authorization || null
        );
        sendJson(res, dcRes.status, dcRes.body);
        return;
      }

      if (req.method === "GET" && pathname === "/api/v1/wasm") {
        if (!fs.existsSync(wasmPath)) {
          sendJson(res, 404, { error: "WASM binary not found" });
          return;
        }
        setCorsHeaders(res);
        res.writeHead(200, {
          "Content-Type": "application/wasm",
          "Cache-Control": "no-cache",
        });
        fs.createReadStream(wasmPath).pipe(res);
        return;
      }

      if (req.method === "GET" || req.method === "HEAD") {
        const relPath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
        const resolved = path.resolve(webRoot, relPath);
        if (resolved !== webRoot && !resolved.startsWith(webRoot + path.sep)) {
          sendJson(res, 403, { error: "Forbidden path" });
          return;
        }
        if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
          const ext = path.extname(resolved).toLowerCase();
          const mime = MIME_TYPES[ext] || "application/octet-stream";
          setCorsHeaders(res);
          res.writeHead(200, { "Content-Type": mime });
          if (req.method === "HEAD") {
            res.end();
            return;
          }
          fs.createReadStream(resolved).pipe(res);
          return;
        }
      }

      sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      sendJson(res, 500, { error: err?.message || "Internal bridge error" });
    }
  });

  server.on("upgrade", (req, socket) => {
    try {
      const reqUrl = new URL(req.url || "/", `http://${req.headers.host || `${host}:${port}`}`);
      if (reqUrl.pathname !== "/ws") {
        socket.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
        socket.destroy();
        return;
      }
      const wsKey = req.headers["sec-websocket-key"];
      if (!wsKey || typeof wsKey !== "string") {
        socket.write("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
        socket.destroy();
        return;
      }
      const accept = crypto
        .createHash("sha1")
        .update(wsKey + WS_MAGIC_GUID)
        .digest("base64");

      socket.write(
        [
          "HTTP/1.1 101 Switching Protocols",
          "Upgrade: websocket",
          "Connection: Upgrade",
          `Sec-WebSocket-Accept: ${accept}`,
          "\r\n",
        ].join("\r\n")
      );

      wsClients.add(socket);
      sendWsJson(socket, {
        type: "welcome",
        service: "utl-hybrid-ai-shield-bridge",
        wasmLoaded: Boolean(wasmCore),
        wasmAbiVersion: wasmCore ? wasmCore.abiVersion : null,
      });

      let rxBuffer = Buffer.alloc(0);
      let fragmentedChunks = [];
      let fragmentedOpcode = null;

      const handleTextMessage = async (text) => {
        let msg;
        try {
          msg = JSON.parse(text);
        } catch {
          sendWsJson(socket, { type: "error", error: "Invalid JSON command" });
          return;
        }
        const id = msg?.id ?? null;
        try {
          if (msg?.type === "ping") {
            sendWsJson(socket, { type: "pong", id, ts: Date.now() });
            return;
          }
          if (msg?.type === "route") {
            const result = computeRouteAndHash(msg);
            sendWsJson(socket, { type: "route_result", id, ...result });
            return;
          }
          if (msg?.type === "language_packs") {
            const dcRes = await executeDataConnect("executeQuery", "ListPublicLanguagePacks", {});
            if (dcRes.status >= 400) {
              sendWsJson(socket, { type: "error", id, status: dcRes.status, error: dcRes.body });
              return;
            }
            sendWsJson(socket, {
              type: "language_packs_result",
              id,
              languagePacks: dcRes.body?.data?.publicLanguagePacks || [],
            });
            return;
          }
          if (msg?.type === "gamepad_event") {
            const eventPayload = {
              type: "gamepad_event",
              platform: msg.platform || "web",
              button: msg.button ?? null,
              direction: msg.direction ?? null,
              ts: Date.now(),
            };
            for (const peer of wsClients) {
              if (peer !== socket) {
                sendWsJson(peer, eventPayload);
              }
            }
            sendWsJson(socket, {
              type: "gamepad_ack",
              id,
              ok: true,
              platform: eventPayload.platform,
              button: eventPayload.button,
              direction: eventPayload.direction,
            });
            return;
          }
          sendWsJson(socket, { type: "error", id, error: `Unknown command type: ${msg?.type}` });
        } catch (err) {
          sendWsJson(socket, { type: "error", id, error: err?.message || "Command failed" });
        }
      };

      socket.on("data", (chunk) => {
        rxBuffer = Buffer.concat([rxBuffer, chunk]);
        while (rxBuffer.length >= 2) {
          const byte1 = rxBuffer[0];
          const byte2 = rxBuffer[1];
          const fin = (byte1 & 0x80) !== 0;
          const opcode = byte1 & 0x0f;
          const masked = (byte2 & 0x80) !== 0;
          let payloadLen = byte2 & 0x7f;
          let offset = 2;

          if (payloadLen === 126) {
            if (rxBuffer.length < 4) break;
            payloadLen = rxBuffer.readUInt16BE(2);
            offset = 4;
          } else if (payloadLen === 127) {
            if (rxBuffer.length < 10) break;
            const bigLen = rxBuffer.readBigUInt64BE(2);
            if (bigLen > BigInt(4 * 1024 * 1024)) {
              socket.destroy();
              return;
            }
            payloadLen = Number(bigLen);
            offset = 10;
          }

          const maskLen = masked ? 4 : 0;
          const totalFrameLen = offset + maskLen + payloadLen;
          if (rxBuffer.length < totalFrameLen) break;

          let payload = rxBuffer.subarray(offset + maskLen, totalFrameLen);
          if (masked) {
            const maskKey = rxBuffer.subarray(offset, offset + 4);
            const unmasked = Buffer.allocUnsafe(payloadLen);
            for (let i = 0; i < payloadLen; i++) {
              unmasked[i] = payload[i] ^ maskKey[i & 3];
            }
            payload = unmasked;
          }
          rxBuffer = rxBuffer.subarray(totalFrameLen);

          if (opcode === 0x8) {
            if (socket.writable && !socket.destroyed) {
              socket.write(encodeWsFrame(0x8, payload.subarray(0, 2)));
              socket.end();
            }
            return;
          }
          if (opcode === 0x9) {
            if (socket.writable && !socket.destroyed) {
              socket.write(encodeWsFrame(0xA, payload));
            }
            continue;
          }
          if (opcode === 0xA) {
            continue;
          }

          if (opcode === 0x1 || opcode === 0x2) {
            fragmentedOpcode = opcode;
            fragmentedChunks = [payload];
          } else if (opcode === 0x0) {
            if (fragmentedOpcode !== null) {
              fragmentedChunks.push(payload);
            }
          }

          if (fin && fragmentedOpcode !== null) {
            const fullPayload = Buffer.concat(fragmentedChunks);
            const completedOpcode = fragmentedOpcode;
            fragmentedOpcode = null;
            fragmentedChunks = [];
            if (completedOpcode === 0x1) {
              void handleTextMessage(fullPayload.toString("utf8"));
            }
          }
        }
      });

      socket.on("close", () => wsClients.delete(socket));
      socket.on("error", () => wsClients.delete(socket));
    } catch {
      socket.destroy();
    }
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.removeListener("error", reject);
      resolve();
    });
  });

  const addr = server.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : port;

  return {
    server,
    host,
    port: actualPort,
    restUrl: `http://${host}:${actualPort}`,
    wsUrl: `ws://${host}:${actualPort}/ws`,
    wasmLoaded: Boolean(wasmCore),
    async close() {
      for (const client of wsClients) {
        try {
          client.destroy();
        } catch {
          // ignore
        }
      }
      wsClients.clear();
      await new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

const isDirectRun =
  Boolean(process.argv[1]) &&
  path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1]);

if (isDirectRun) {
  createBridgeServer()
    .then((inst) => {
      console.log(`[UTL Bridge] Web + REST: ${inst.restUrl}`);
      console.log(`[UTL Bridge] WebSocket:  ${inst.wsUrl}`);
      console.log(`[UTL Bridge] WASM Core:  ${inst.wasmLoaded ? "READY" : "MISSING"}`);
    })
    .catch((err) => {
      console.error("[UTL Bridge] Failed to start:", err);
      process.exit(1);
    });
}
