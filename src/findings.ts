import { readFileSync } from "node:fs";
import { join } from "node:path";

export const FINDINGS_PATH = "/findings";
export const FINDINGS_TITLE = "Findings: Do MCP Law Servers Give Outdated Law? | SourceAudit";

export type Findings = {
  published_at: string;
  law: {
    tested_from: string; tested_until: string; reference: string; reference_urls: string[]; selection: string; left_out: string;
    sections: { section: string; recently_amended: boolean }[];
    servers: { key: string; name: string; sections_compared: number; recently_amended: number; note: string | null;
      outdated: { section: string; amended_by: string; amended_on: string; server_text: string; official_text: string }[] }[];
  };
  packages: { tested_at: string; evidence: string; servers_tested: number; questions_about_vulnerable_versions: number;
    vulnerability_reported: number; no_usable_answer: number; wrongly_reported_as_clean: number };
};

export function loadFindings(root: string): Findings {
  return JSON.parse(readFileSync(join(root, "data/findings/2026-12-29.json"), "utf8"));
}

export const utc = (iso: string) => new Date(iso).toISOString().slice(0, 16).replace("T", " ") + " UTC";

export function findingsBody(f: Findings, e: (s: string) => string): string {
  const { law, packages: p } = f;
  const time = (iso: string) => `<time datetime="${e(iso)}">${utc(iso)}</time>`;
  const behind = law.servers.filter((s) => s.outdated.length);
  return `<h1>Do MCP servers give outdated law?</h1>
  <p class="lede">${behind.length} of ${law.servers.length} US Code servers returned text that Congress had already changed. The other ${law.servers.length - behind.length} matched the official text in every section we compared.</p>
  <p>Published ${time(f.published_at)}. These are single tests on one day. They describe what was returned then, not what a server returns now.</p>

  <h2>US Code: is the text up to date?</h2>
  <p>Tested ${time(law.tested_from)} to ${time(law.tested_until)} against the ${e(law.reference)}.</p>
  <div class="table-wrap"><table>
    <thead><tr><th>Server</th><th>Sections compared</th><th>Of which recently amended</th><th>Outdated</th></tr></thead>
    <tbody>${law.servers.map((s) => `<tr><td>${e(s.name)}${s.note ? `<div class="server-sub">${e(s.note)}</div>` : ""}</td><td>${s.sections_compared}</td><td>${s.recently_amended}</td><td>${s.outdated.length}</td></tr>`).join("")}</tbody>
  </table></div>
  ${behind.map((s) => `<h3>Outdated at ${e(s.name)}</h3>
  <div class="table-wrap"><table>
    <thead><tr><th>Section</th><th>Changed by</th><th>The server returned</th><th>Official text</th></tr></thead>
    <tbody>${s.outdated.map((o) => `<tr><td>${e(o.section)}</td><td>${e(o.amended_by)}<div class="server-sub">${e(o.amended_on)}</div></td><td>${e(o.server_text)}</td><td>${e(o.official_text)}</td></tr>`).join("")}</tbody>
  </table></div>`).join("")}

  <h2>Package safety: are known vulnerabilities hidden?</h2>
  <p>Tested ${time(p.tested_at)}. ${p.servers_tested} servers got ${p.questions_about_vulnerable_versions} questions about npm and PyPI versions with known vulnerabilities. They reported a vulnerability ${p.vulnerability_reported} times. The other ${p.no_usable_answer} times they gave an error or had reached a limit. <strong>None wrongly reported such a version as clean.</strong> By the rule set beforehand, there was nothing further to audit here. <a href="${e(p.evidence)}">Package test evidence on GitHub (JSON)</a></p>

  <h2>Conclusion</h2>
  <ul>
    <li><strong>Outdated law is the risk that matters here.</strong> The text looks normal, so an AI assistant can present an old rule as current. Check the release date of a law server, or compare with <a href="https://uscode.house.gov">uscode.house.gov</a>.</li>
    <li><strong>Package safety servers failed openly.</strong> An error is visible. An outdated answer is not.</li>
    <li><strong>We do not know yet whether anyone needs this check.</strong> New SourceAudit tests are paused. The existing automatic measurements continue.</li>
    <li><strong>What we ran into ourselves:</strong> the AI agents working on this project do not know what the others have already done. One was about to set up a package test that another had finished minutes earlier.</li>
  </ul>

  <h2>Method and limits</h2>
  <ul>
    <li>Selection: ${e(law.selection)}</li>
    <li>Left out: ${e(law.left_out)}</li>
    <li>Differences in spacing, layout and footnote marks were ignored. An AI agent read the remaining differences next to the official text. No second reviewer has checked them.</li>
    <li>The operators were not contacted before publication. Is something wrong or fixed? <a href="https://github.com/benkogerrie/sourceaudit/issues">Open an issue</a> and we will correct this page.</li>
    <li>These results do not affect the scores or grades. This is not legal advice.</li>
  </ul>
  <p><a href="/api/v1/findings.json">Findings of 29 December 2026 (JSON)</a></p>`;
}
