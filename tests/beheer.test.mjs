import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, onRequestGet } from "../functions/beheer.ts";

const read = (p) => JSON.parse(readFileSync(p, "utf8"));
const settings = read("control/agent.json"), board = read("control/board.json");
const run = { server: "groundrules", started_at: "2026-12-30T10:00:00+00:00", status: "klaar", note: null, facts: 30, made_up: 4, rejected: 1, usd: 0.02, file: "x.json" };
const index = { cost_per_day: {}, cost_per_server: { "2026-12": { groundrules: 1.25 }, "2026-11": { groundrules: 4 } }, runs: [run] };

const login = { team: "test", audience: "panel" };
const b64 = (v) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");
const rsa = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) };
const pair = await crypto.subtle.generateKey(rsa, true, ["sign", "verify"]);
const jwk = { ...await crypto.subtle.exportKey("jwk", pair.publicKey), kid: "k1" };
const later = Date.now() / 1000 + 600;
async function pass(claims = {}, head = {}) {
  const text = b64({ alg: "RS256", kid: "k1", ...head }) + "." + b64({ iss: "https://test.cloudflareaccess.com", aud: ["panel"], exp: later, ...claims });
  return text + "." + Buffer.from(await crypto.subtle.sign(rsa, pair.privateKey, new TextEncoder().encode(text))).toString("base64url");
}
const visit = (token) => ({ request: new Request("https://sourceaudit.org/beheer", { headers: token ? { "Cf-Access-Jwt-Assertion": token } : {} }) });
async function online(run, others = () => { throw new Error("offline"); }) {
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => url === "https://test.cloudflareaccess.com/cdn-cgi/access/certs" ? Response.json({ keys: [jwk] }) : others(url);
  try { await run(); } finally { globalThis.fetch = real; }
}

test("panel opens only with a valid Cloudflare pass", () => online(async () => {
  const good = await pass(), [h, , sig] = good.split(".");
  const forged = `${h}.${b64({ iss: "https://test.cloudflareaccess.com", aud: ["panel"], exp: later + 1 })}.${sig}`;
  const bad = [null, "", "a.b.c", good + ".x", forged, await pass({ exp: 1 }), await pass({ exp: undefined }), await pass({ aud: ["other"] }),
    await pass({ iss: "https://evil.cloudflareaccess.com" }), await pass({}, { alg: "none" }), await pass({}, { kid: "k2" })];
  for (const token of bad) assert.equal((await onRequestGet(visit(token), login)).status, 403, String(token));
  assert.equal((await onRequestGet(visit(good), login)).status, 200);
  assert.equal((await onRequestGet(visit(good), { team: "", audience: "" })).status, 503);
}));

test("panel shows this month's costs and escapes proposed text", () => {
  const q = [{ input: "<script>alert(1)</script>", answer: "x", made_up: false, accepted: false, reason: "r", official: null, source: "javascript:alert(1)" }];
  const page = render(settings, index, board, q, new Date("2026-12-30"));
  assert.match(page, /\$1,25/);
  assert.match(page, /width:25%/);
  assert(!page.includes("<script>alert") && !page.includes("javascript:alert"));
});

test("missing data is reported, never shown as zero cost", async () => {
  assert.match(render(settings, null, board, null), /Onbekend/);
  await online(async () => {
    const r = await onRequestGet(visit(await pass()), login);
    assert.equal(r.status, 200);
    assert.match(await r.text(), /konden nu niet worden geladen/);
  });
});

test("board entries are complete", () => {
  for (const i of board.items) {
    assert(["live", "bezig", "wacht"].includes(i.state) && i.title && i.who && i.next);
    assert(!i.link || i.link.startsWith("https://"));
  }
});
