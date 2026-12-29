import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render, onRequestGet } from "../functions/beheer.ts";

const read = (p) => JSON.parse(readFileSync(p, "utf8"));
const settings = read("control/agent.json"), board = read("control/board.json");
const run = { server: "groundrules", started_at: "2026-12-30T10:00:00+00:00", status: "klaar", note: null, facts: 30, made_up: 4, rejected: 1, usd: 0.02, file: "x.json" };
const index = { cost_per_day: {}, cost_per_server: { "2026-12": { groundrules: 1.25 }, "2026-11": { groundrules: 4 } }, runs: [run] };

test("panel shows this month's costs and escapes proposed text", () => {
  const q = [{ input: "<script>alert(1)</script>", answer: "x", made_up: false, accepted: false, reason: "r", official: null, source: "javascript:alert(1)" }];
  const page = render(settings, index, board, q, new Date("2026-12-30"));
  assert.match(page, /\$1,25/);
  assert.match(page, /width:25%/);
  assert(!page.includes("<script>alert") && !page.includes("javascript:alert"));
});

test("missing data is reported, never shown as zero cost", async () => {
  assert.match(render(settings, null, board, null), /Onbekend/);
  const real = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("offline"); };
  try {
    const r = await onRequestGet();
    assert.equal(r.status, 200);
    assert.match(await r.text(), /konden nu niet worden geladen/);
  } finally { globalThis.fetch = real; }
});

test("board entries are complete", () => {
  for (const i of board.items) {
    assert(["live", "bezig", "wacht"].includes(i.state) && i.title && i.who && i.next);
    assert(!i.link || i.link.startsWith("https://"));
  }
});
