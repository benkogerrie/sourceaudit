import test from "node:test";
import assert from "node:assert/strict";
import { isoWeekId, weeklyFindings, weeklyReports } from "../src/weekly.ts";
import { loadHistory } from "../src/history.ts";
import { serverCard, serverJson, aiCatalog, packageVersion, MCP_SERVER_NAME } from "../src/discovery.ts";

test("ISO weeks for stored snapshot dates", () => {
  assert.deepEqual(isoWeekId("2026-12-27"), {
    year: 2026,
    week: 52,
    id: "2026-w52",
    label: "2026-W52",
    path: "/reports/2026-w52",
  });
  assert.deepEqual(isoWeekId("2026-12-28"), {
    year: 2026,
    week: 53,
    id: "2026-w53",
    label: "2026-W53",
    path: "/reports/2026-w53",
  });
});

test("weekly reports use the latest snapshot of each ISO week", () => {
  const { snapshots } = loadHistory(process.cwd());
  const reports = weeklyReports(snapshots);
  assert.ok(reports.length >= 1);
  const ids = reports.map((r) => r.id);
  assert.deepEqual(ids, [...new Set(ids)]);
  for (const report of reports) {
    assert.ok(report.findings.length >= 3 && report.findings.length <= 6);
    assert.ok(report.cite.includes(report.label));
    assert.ok(report.cite.includes("https://sourceaudit.org" + report.path));
    assert.equal(report.summary.tested, report.summary.live + report.summary.failed_or_gated);
    const coverage = report.findings.find((f) => f.id === "coverage");
    assert.ok(coverage.body.includes(`${report.summary.tested} public MCP endpoints`));
    assert.ok(coverage.body.includes(`${report.summary.live} of ${report.summary.tested}`));
  }
});

test("findings quote exact silent-failure counts from the snapshot", () => {
  const { snapshots } = loadHistory(process.cwd());
  const latest = snapshots.at(-1);
  const findings = weeklyFindings(latest.audit, snapshots.length > 1 ? snapshots.at(-2).audit : null);
  const silent = latest.audit.servers.filter((s) => s.flags.includes("silent_false_negative"));
  const row = findings.find((f) => f.id === "silent-failures");
  assert.ok(row.body.startsWith(`${silent.length} of ${latest.audit.servers.length} live servers`));
  assert.deepEqual(row.slugs, silent.map((s) => s.slug).sort());
});

test("registry server.json and server-card stay within schema limits", () => {
  const version = packageVersion(process.cwd());
  const json = serverJson(version);
  const card = serverCard(version);
  const catalog = aiCatalog();
  assert.equal(MCP_SERVER_NAME, "org.sourceaudit/sourceaudit");
  assert.equal(json.name, MCP_SERVER_NAME);
  assert.equal(json.version, version);
  assert.ok(json.description.length <= 100);
  assert.equal(json.remotes[0].type, "streamable-http");
  assert.equal(card.remotes[0].url, json.remotes[0].url);
  assert.equal(catalog.specVersion, "1.0");
  assert.equal(catalog.entries[0].type, "application/mcp-server-card+json");
});

test("only a week followed by a later measured week is final", () => {
  const { snapshots } = loadHistory(process.cwd());
  const audit = snapshots[0].audit;
  const at = (date) => ({ date, dataset: `data/history/${date}.json`, audit });
  const one = weeklyReports([at("2026-12-28"), at("2026-12-29")]);
  assert.equal(one.length, 1);
  assert.equal(one[0].final, false);
  assert.ok(one[0].cite.includes("provisional"));
  const two = weeklyReports([at("2026-12-28"), at("2027-01-03"), at("2027-01-04")]);
  assert.deepEqual(two.map((r) => [r.snapshotDate, r.final]), [["2027-01-03", true], ["2027-01-04", false]]);
  assert.ok(!two[0].cite.includes("provisional"));
});

test("a score change names both dates and the days between them", () => {
  const { snapshots } = loadHistory(process.cwd());
  const audit = snapshots[0].audit;
  const at = (date) => ({ date, dataset: `data/history/${date}.json`, audit });
  const report = weeklyReports([at("2026-12-27"), at("2026-12-29")])[1];
  const row = report.findings.find((f) => f.id === "score-change");
  assert.ok(row.body.startsWith("Between 27 December 2026 and 29 December 2026 (2 days)"), row.body);
});
