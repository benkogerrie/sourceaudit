import { readFileSync } from "node:fs";
import { join } from "node:path";
import { strict as assert } from "node:assert";

type Observation = {
  ms: number;
  status: "pass" | "miss" | "unavailable";
  evidence?: string[];
  sha256?: string;
  error?: string;
};
type Channel = {
  archive?: boolean;
  name: string;
  operator: string;
  url: string;
  urls?: string[];
  results: Observation[];
  passed: number;
  complete: boolean;
};
type Comparison = {
  task: string;
  started_at: string;
  method: "fields" | "page_top5";
  cases: { query: string; reference: string; target: string | string[] }[];
  sources: Channel[];
};

// Merge aliases conservatively. An operator is not necessarily an independent upstream.
const aliases: Record<string, string> = {
  "mcp.deepwiki.com": "deepwiki",
  "huggingface.co": "huggingface",
  "mcp.context7.com": "context7",
  "knowledge-mcp.global.api.aws": "aws",
  "docs.mcp.cloudflare.com": "cloudflare",
  cfdocs: "cloudflare",
  "mcp.docs.astro.build": "astro",
  "learn.microsoft.com": "mslearn",
};
function https(url: string) {
  assert.equal(new URL(url).protocol, "https:");
}
export function comparison(root: string, task: string) {
  const row: Comparison = JSON.parse(
    readFileSync(join(root, "data/comparisons", task + ".json"), "utf8"),
  );
  assert.equal(row.task, task);
  assert(Number.isFinite(Date.parse(row.started_at)));
  assert(["fields", "page_top5"].includes(row.method));
  assert.equal(row.cases.length, 2);
  assert.equal(new Set(row.cases.map((c) => c.query)).size, 2);
  for (const c of row.cases) {
    https(c.reference);
    assert(c.query && c.target);
  }
  assert(row.sources.length >= 3);
  assert.equal(
    new Set(row.sources.map((s) => s.name)).size,
    row.sources.length,
  );
  const services = new Set<string>();
  const matched = new Set<string>();
  for (const s of row.sources) {
    https(s.url);
    if (s.urls) {
      assert.equal(s.urls.length, 2);
      s.urls.forEach(https);
    }
    assert(s.operator && s.name);
    s.operator = aliases[s.operator] ?? s.operator;
    assert.equal(s.results.length, row.cases.length);
    s.results.forEach((r, i) => {
      assert(Number.isInteger(r.ms) && r.ms >= 0);
      if (r.status === "unavailable") {
        assert(r.error);
        return;
      }
      assert(
        Array.isArray(r.evidence) && /^[a-f0-9]{64}$/.test(r.sha256 ?? ""),
      );
      const target = row.cases[i].target;
      const ok = Array.isArray(target)
        ? target.length > 0 && target.every((v) => r.evidence!.includes(v))
        : r.evidence.slice(0, 5).includes(target);
      assert.equal(r.status, ok ? "pass" : "miss");
    });
    assert.equal(s.passed, s.results.filter((r) => r.status === "pass").length);
    assert.equal(
      s.complete,
      s.results.every((r) => r.status !== "unavailable"),
    );
    if (s.complete && !s.archive && s.operator !== "specialist") {
      services.add(s.operator);
      if (s.passed===row.cases.length) matched.add(s.operator);
    }
  }
  return {
    ...row,
    completed_operators: services.size,
    matched_operators: matched.size,
    coverage: services.size >= 3 ? "three_or_more" : "limited",
    caveat:
      "Two shared checks. Channels can share publishers or underlying data. Field or URL matches do not establish correctness or a winner. See /methodology#paired.",
  };
}
export type Paired = ReturnType<typeof comparison>;
