import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { strict as assert } from "node:assert";

type Summary = {
  correct: number; wrong: number; no_answer: number; invented: number; correct_unknown: number;
  no_reference: number; unavailable: number; answered: number; at_least_percent: number | null;
};
export type DepthServer = {
  server: string; name: string; url: string; scope: string; reference: string; same_maintainer: boolean;
  proposed_by: string; checked_by: string | null; status: "tested" | "unreachable"; summary: Summary | null;
  items: { id: string; outcome: string }[];
};
export type DepthRun = { started_at: string; finished_at: string; servers: DepthServer[]; runs: number };

// Read the newest ledger entry and refuse results that no longer match their fingerprint.
export function loadDepth(root: string): DepthRun | null {
  const ledger = join(root, "data/depth/ledger.jsonl");
  if (!existsSync(ledger)) return null;
  const rows = readFileSync(ledger, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const last = rows.at(-1);
  const raw = readFileSync(join(root, "data/depth", last.file));
  assert.equal(createHash("sha256").update(raw).digest("hex"), last.sha256, "Depth result altered");
  return { ...JSON.parse(raw.toString()), runs: rows.length };
}

export function depthSection(run: DepthRun | null, e: (s: string) => string): string {
  if (!run) return "";
  const rows = [...run.servers].sort((a, b) => a.name.localeCompare(b.name));
  return `<section class="picker" id="depth">
  <h2>Depth tests: at least 30 facts per server</h2>
  <p>The daily benchmark asks two facts. Here each server gets many more, plus made-up inputs that have no answer. “At least” is a cautious estimate for this scope: the lower end of the 95% interval. Tested ${e(run.started_at.slice(0, 10))}.</p>
  <div style="overflow-x:auto" tabindex="0" role="region" aria-label="Depth results"><table><thead><tr><th>Server / scope</th><th>Correct when it answered</th><th>At least</th><th>No answer</th><th>Made-up inputs answered</th></tr></thead>
  <tbody>${rows.map((s) => {
    const x = s.summary;
    const label = `<td>${e(s.name)}<small>${e(s.scope)}${s.same_maintainer ? " · Same maintainer as SourceAudit" : ""}${s.checked_by ? "" : " · Questions not yet second-checked"}</small></td>`;
    return x ? `<tr>${label}<td>${x.correct} of ${x.answered}</td><td>${x.at_least_percent === null ? "–" : x.at_least_percent + "%"}</td><td>${x.no_answer}</td><td>${x.invented} of ${x.invented + x.correct_unknown}</td></tr>`
      : `<tr>${label}<td colspan="4">Unreachable</td></tr>`;
  }).join("")}</tbody></table></div>
  <p>Scopes differ, so this is not a ranking. <a href="/methodology#depth">How depth tests work</a> · <a href="/api/v1/depth.json">Every question and answer</a></p></section>`;
}
