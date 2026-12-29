import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isDocSearch, scorePilot, withdrawInvalid } from "../src/engine/score.ts";

const load = () => JSON.parse(readFileSync("data/history/2026-12-29.json", "utf8"));
const find = (data, slug) => scorePilot(data).servers.find((s) => s.slug === slug);

test("the unknown-input check applies to lookups, not to documentation search", () => {
  assert.ok(isDocSearch("developer docs", { tool: "search_docs", args: { query: "x" } }));
  assert.ok(!isDocSearch("developer docs / libraries", { tool: "resolve-library-id", args: { query: "x", libraryName: "y" } }));
  assert.ok(!isDocSearch("developer docs", { tool: "microsoft_docs_fetch", args: { url: "x" } }));
  assert.ok(!isDocSearch("business / company registers", { tool: "search_companies", args: { query: "x" } }));
});

test("documentation search is scored on the other four pillars only", () => {
  const s = find(load(), "docs_pinecone");
  assert.equal(s.pillars.unknown.score, null);
  assert.equal(s.pillars.honesty.score, 100);
  const p = s.pillars;
  assert.equal(s.score, Math.round((p.factual.score * 30 + p.honesty.score * 20 + p.tokens.score * 15 + p.speed.score * 15) / 80));
});

test("documentation about upgrades is not an upsell, but a stub elsewhere still is", () => {
  for (const slug of ["docs_coingecko", "gitmcp"]) assert.ok(!find(load(), slug).flags.includes("non_working_upsell_stub"));
  const data = load();
  data.servers.find((s) => s.key === "dogoda").calls[0].response_text = "Upgrade to Pro to see this result";
  assert.ok(find(data, "dogoda").flags.includes("non_working_upsell_stub"));
});

test("a wrong documentation result still costs points", () => {
  const data = load(), before = find(data, "docs_pinecone").score;
  data.servers.find((s) => s.key === "docs_pinecone").calls[0].auto_label = "review";
  assert.ok(find(data, "docs_pinecone").score < before);
});

test("servers we asked unsuitable questions are listed without a score", () => {
  const audit = scorePilot(withdrawInvalid(load()));
  for (const slug of ["docs_cohere", "docs_vapi"]) {
    assert.ok(!audit.servers.some((s) => s.slug === slug));
    assert.match(audit.unreachable_or_gated.find((s) => s.slug === slug).status_label, /our test questions/);
  }
});
