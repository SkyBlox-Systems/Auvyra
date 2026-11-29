// A stand-in for Auvyra's support inbox (auvyra.org/api/support), for the station's Get help page.
// It takes one tester, and keeps the last report it was sent so a test can see exactly what arrived.
import { createHash } from "node:crypto";
import { createServer } from "node:http";

const PORT = 4040;
const TESTER = { email: "owner@example.com", code: "TEST-2345" };
let last = null;
// A release, as auvyra.org/api/updates offers it.
const RELEASE = { version: "9.9.9", tag: "v9.9.9", publishedAt: "2026-11-07T10:00:00Z", notes: "Fixes the schedule." };
const ZIP = Buffer.from("PK a stand-in for the release zip");
const SHA = createHash("sha256").update(ZIP).digest("hex");
// The newest commit on main, for stations that follow every change.
const COMMIT = "c0ffee" + "1".repeat(34);
// The report's conversation, as auvyra.org holds it in Chatwoot, and the key the station is given for it.
const CONVERSATION_KEY = "k".repeat(43);
let conversation = [];
let state = "open";
const message = (from, text) => ({ id: conversation.length + 1, from, name: from === "team" ? "Richard" : "You", text, at: new Date(Date.UTC(2026, 10, 30, 10, conversation.length)).toISOString() });
const readBody = async (request) => {
  let raw = "";
  for await (const chunk of request) raw += chunk;
  return JSON.parse(raw || "null");
};

createServer(async (request, response) => {
  const send = (status, body) => {
    response.writeHead(status, { "Content-Type": "application/json" });
    response.end(JSON.stringify(body));
  };
  if (request.method === "GET" && request.url === "/last") return send(200, last);
  if (request.method === "GET" && request.url === "/api/updates") return send(200, { channel: "releases", ...RELEASE, sha256: SHA });
  if (request.method === "GET" && request.url === "/api/updates?channel=main") {
    return send(200, { channel: "main", version: "", commit: COMMIT, tag: COMMIT.slice(0, 7), publishedAt: "2026-11-07T18:00:00Z", notes: "Fix the schedule", sha256: SHA });
  }
  if (request.method === "POST" && request.url === "/api/updates/download") {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const { tester, version, commit } = JSON.parse(raw);
    // As auvyra.org does before launch: no tester details, no update.
    if (!tester) return send(403, { error: "not-a-tester", message: "Enter your testing email and invite code below first. Updates are for testers until Auvyra is released." });
    if (tester?.email !== TESTER.email || tester?.code !== TESTER.code) return send(403, { error: "not-a-tester", message: "That email and invite code don't match a tester." });
    if (commit ? commit !== COMMIT : version !== RELEASE.version) return send(404, { error: "not-found", message: "Not the current release." });
    response.writeHead(200, { "Content-Type": "application/zip", "X-Auvyra-Sha256": SHA });
    return response.end(ZIP);
  }
  if (request.method === "DELETE" && request.url === "/last") {
    last = null;
    conversation = [];
    state = "open";
    return send(200, {});
  }
  // A test plays the Auvyra team marking it resolved in Chatwoot.
  if (request.method === "POST" && request.url === "/__team-resolve") {
    state = "resolved";
    return send(200, {});
  }
  // A test plays the Auvyra team answering in Chatwoot.
  if (request.method === "POST" && request.url === "/__team-reply") {
    conversation.push(message("team", (await readBody(request)).text));
    return send(200, {});
  }
  if (request.method === "POST" && request.url === "/api/support/conversation") {
    const { reference, key, text } = await readBody(request);
    if (reference !== "SUP-TEST-2345" || key !== CONVERSATION_KEY) return send(403, { error: "wrong-key", message: "That isn't this report's key." });
    if (text) {
      conversation.push(message("you", text));
      // As Chatwoot does: the customer writing reopens it.
      state = "open";
    }
    return send(200, { state, messages: conversation });
  }
  if (request.method !== "POST" || request.url !== "/api/support") return send(404, { error: "not-found" });
  let raw = "";
  for await (const chunk of request) raw += chunk;
  const body = JSON.parse(raw);
  if (body?.tester?.email !== TESTER.email || body?.tester?.code !== TESTER.code) {
    return send(403, { error: "not-a-tester", message: "That email and invite code don't match a private tester." });
  }
  last = { body, userAgent: request.headers["user-agent"] ?? "" };
  conversation = [message("you", body.message)];
  send(201, { reference: "SUP-TEST-2345", conversation: CONVERSATION_KEY });
}).listen(PORT, "127.0.0.1", () => console.log(`mock support on ${PORT}`));
