import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { strict as assert } from "node:assert";

type Group = Partial<Record<"correct" | "wrong" | "no_answer" | "invented" | "correct_unknown" | "unavailable" | "disputed", number>>;
type Row = {
  name: string; url: string; tool: string; status: "tested" | "unreachable"; compares: string[];
  summary: { established: Group; new: Group; dissolved: Group; made_up: Group; correct: number; answered: number; at_least_percent: number | null } | null;
};
type Test = { title: string; register: string; checked_by: string | null; not_tested: { name: string; reason: string }[]; servers: Row[] };
export type RegisterRun = { started_at: string; tests: Test[] };

export function loadRegisters(root: string): RegisterRun | null {
  const ledger = join(root, "data/registers/ledger.jsonl");
  if (!existsSync(ledger)) return null;
  const last = JSON.parse(readFileSync(ledger, "utf8").trim().split("\n").at(-1)!);
  const raw = readFileSync(join(root, "data/registers", last.file));
  assert.equal(createHash("sha256").update(raw).digest("hex"), last.sha256, "Register result altered");
  return JSON.parse(raw.toString());
}

const total = (g: Group) => Object.values(g).reduce((a, b) => a + b, 0);
function cell(g: Group): string {
  const extra = [g.wrong && `${g.wrong} differ`, g.no_answer && `${g.no_answer} not found`, g.unavailable && `${g.unavailable} no reply`, g.disputed && `${g.disputed} disputed`].filter(Boolean);
  return `${g.correct ?? 0} of ${total(g)}${extra.length ? `<small>${extra.join(", ")}</small>` : ""}`;
}

export function registersSection(run: RegisterRun | null, e: (s: string) => string): string {
  if (!run) return "";
  return run.tests.map((t) => `<section class="picker" id="registers">
  <h2>${e(t.title)}: the same companies, side by side</h2>
  <p>Every server got the same company numbers. We compared name, town and founding date with ${e(t.register)}. A dissolved company counts as correct when the server says that it no longer exists. Tested ${e(run.started_at.slice(0, 10))}.</p>
  <div style="overflow-x:auto" tabindex="0" role="region" aria-label="${e(t.title)}"><table><thead><tr><th>Server</th><th>Established</th><th>Founded in recent weeks</th><th>Dissolved</th><th>Made-up numbers answered</th></tr></thead>
  <tbody>${[...t.servers].sort((a, b) => a.name.localeCompare(b.name)).map((s) => s.summary
    ? `<tr><td>${e(s.name)}</td><td>${cell(s.summary.established)}</td><td>${cell(s.summary.new)}</td><td>${cell(s.summary.dissolved)}</td><td>${s.summary.made_up.invented ?? 0} of ${total(s.summary.made_up)}</td></tr>`
    : `<tr><td>${e(s.name)}</td><td colspan="4">Unreachable</td></tr>`).join("")}</tbody></table></div>
  <p>${t.checked_by ? "" : "The company list has not been second-checked yet. "}“Not found” is not an error: ARES itself no longer lists most dissolved companies. Not tested: ${t.not_tested.map((n) => `${e(n.name)} (${e(n.reason)})`).join(", ")}. <a href="/api/v1/registers.json">Every company and answer</a></p></section>`).join("");
}
