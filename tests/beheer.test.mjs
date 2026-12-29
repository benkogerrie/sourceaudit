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

test("a user question is shown with its right answer", () => {
  const q = [{ input: "17 U.S.C. 107", question: "May I quote <b>?", answer: "Fair use", made_up: false, accepted: true, reason: "r", official: null, source: null }];
  assert.match(render(settings, index, board, q, new Date("2026-12-30")), /May I quote &#60;b&#62;\?<\/b> <small>Goede antwoord: 17 U\.S\.C\. 107, Fair use\./);
});

test("servers are compared on their best way, and an unreadable one gets no score", () => {
  const way = (bovenaan, status = "getest") => ({ status, note: "Kon niet lezen", summary: { bovenaan, lager: 20 - bovenaan, gemist: 0 } });
  const result = (name, vraag, woorden) => ({ name, tested_at: run.started_at, ways: { vraag, woorden } });
  const page = render(settings, { ...index, runs: [{ ...run, review: { by: "Claude", removed: 3 }, results: [
    result("Kapot", way(19, "onleesbaar"), way(19, "onleesbaar")), result("Woorden", way(0), way(15)), result("Sterk", way(18), way(2))] }] }, board, []);
  assert.match(page, /90%[^]*Sterk[^]*75%[^]*Woorden[^]*0 van 20 bovenaan[^]*15 van 20 bovenaan[^]*Geen uitslag[^]*Kapot[^]*telt niet mee in de ranglijst/);
  assert(!page.includes("19 van 20"));
});

test("the reviewer's exam is shown", () => {
  const exam = { model: "gemini", taken_at: run.started_at, passed: false, found: 4, errors: 8, wrongly_rejected: 2, good: 22, attempt: 2 };
  assert.match(render(settings, { ...index, exam }, board, []), /Gezakt<\/b>[^]*4 van 8/);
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
    assert(["live", "bezig", "wacht", "klaar"].includes(i.state) && i.title && i.who && i.next);
    assert(!i.link || i.link.startsWith("https://"));
  }
});
