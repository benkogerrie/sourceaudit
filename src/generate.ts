import {comparison} from "./comparisons";
import { loadDepth } from "./depth";
import { loadFindings } from "./findings";
import { applyGrades } from "./grade";
import { loadRegisters } from "./registers";
import { loadInventory } from "./inventory";
import {reports} from "./ratings";
import {buildLaw} from "./law-build"
import { loadOfficial } from "./official-catalog";
import { catalog } from "./catalog";
import { loadHistory, trend } from "./history";
import { mkdirSync, rmSync, writeFileSync, cpSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gatedBadgeSvg, gradeBadgeSvg } from "./engine/badge";
import { faviconIco, ogPng } from "./engine/image";
import {
  render404,
  renderAbout,
  renderFindings,
  renderIndex,
  renderLlmsFullTxt,
  renderLlmsTxt,
  renderMethodology,
  renderReport,
  renderReports,
  renderServerPage,
  renderServers,
  renderTaskPage,
  renderTasks,
} from "./engine/html";
import { compactServer, followupsFor } from "./engine/score";
import { hashRedirects, homeJsonLd, sitemapXml } from "./engine/seo";
import { aiCatalog, packageVersion, pretty, serverCard, serverJson } from "./discovery";
import { taskSlug } from "./routes";
import { atomFeed, reportLastmod, weeklyReports } from "./weekly";
import { SCORING_VERSION, type PilotData, type ScoredServer } from "./engine/types";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dataPath = join(root, "data", "pilot-2026-12-27.json");

function write(path: string, contents: string | Buffer) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, contents);
}

function serverReceipt(s: ScoredServer, data: PilotData, dataset: string) {
  return {
    slug: s.slug,
    name: s.name,
    url: s.url,
    category: s.category,
    status: s.status,
    grade: s.grade,
    grade_note: s.grade_note,
    score: s.score,
    trend: s.trend,
    pillars: s.pillars,
    flags: s.flags,
    protocol: s.protocol,
    server_info: s.server_info,
    tool_count: s.tool_count,
    tool_names: s.tool_names,
    schema_chars: s.schema_chars,
    schema_tokens_est: s.schema_tokens_est,
    max_fact_response_chars: s.max_fact_response_chars,
    max_fact_response_tokens_est: s.max_fact_response_tokens_est,
    initialize_latency_ms: s.initialize_latency_ms,
    tools_list_latency_ms: s.tools_list_latency_ms,
    handshake_latency_ms: s.handshake_latency_ms,
    max_call_latency_ms: s.max_call_latency_ms,
    median_call_latency_ms: s.median_call_latency_ms,
    call_count: s.call_count,
    auditor_notes: s.auditor_notes,
    calls: s.calls,
    followup_checks: followupsFor(data, s.slug),
    badge: `/badge/${s.slug}.svg`,
    evidence: `/api/v1/evidence.json`,
    dataset,
    scoring_version: SCORING_VERSION,
  };
}

function main() {
  const {data, audit, servers, dataset, recent, snapshots} = loadHistory(root);
  const depth = loadDepth(root);
  applyGrades(audit, depth);
  const publicDirRoot = join(root, "public");
  for (const dir of ["api/v1/server", "badge", "data/history", "mcp", ".well-known"]) rmSync(join(publicDirRoot, dir), {recursive:true, force:true});
  for (const dir of ["servers", "tasks", "reports"]) rmSync(join(root, dir), {recursive:true, force:true});
  buildLaw(root);
  write(join(publicDirRoot, "api/v1/history.json"), JSON.stringify({servers}) + "\n");
  cpSync(join(root, dataset), join(publicDirRoot, dataset));
  const liveCalls = data.servers.reduce((n, s) => n + (s.calls?.length ?? 0), 0);
  if (audit.summary.live !== data.servers.length) {
    throw new Error("Live count drifted from dataset");
  }
  if (audit.summary.failed_or_gated !== data.unreachable_or_limited.length) {
    throw new Error("Gated count drifted from dataset");
  }
  if (audit.summary.live_calls !== liveCalls) {
    throw new Error("Call count drifted from dataset");
  }

  const official = loadOfficial(join(root, "data/official"));
  const tasks = catalog(audit, data, recent, official.sources);
  const registers = loadRegisters(root);
  if (registers) write(join(root,"public/api/v1/registers.json"),JSON.stringify(registers)+"\n");
  if (depth) write(join(root,"public/api/v1/depth.json"),JSON.stringify(depth)+"\n");
  const inventory = loadInventory(root);
  if (inventory) write(join(root,"public/api/v1/servers.json"),JSON.stringify(inventory)+"\n");
  const ratings=reports(tasks);
  const pairs=[...new Set(ratings.map(r=>r.task))].sort().map(task=>comparison(root,task));
  const coverage=pairs.map(({task,method,started_at,completed_operators,matched_operators,coverage,sources})=>({task,method,started_at,completed_operators,matched_operators,coverage,channels:sources.length,path:"/api/v1/comparisons/"+task+".json"}));
  for (const pair of pairs) write(join(root,"public/api/v1/comparisons",pair.task+".json"),JSON.stringify(pair));
  write(join(root,"public/api/v1/comparisons.json"),JSON.stringify(coverage));
  write(join(root,"public/api/v1/ratings.json"),JSON.stringify({method:"https://sourceaudit.org/methodology#selection",window_days:30,ratings})+"\n");
  write(join(root, "public/api/v1/tasks.json"), JSON.stringify(tasks) + "\n");
  write(join(root, "public/api/v1/official.json"), JSON.stringify(official.latest) + "\n");
  for (const row of official.latest.sources) {
    const source = official.sources.find(s=>s.id===row.id);
    if (!source) throw Error("Unknown official source");
    write(join(root,"public",source.receipt), JSON.stringify({source,probes:row.checks},null,2)+"\n");
  }
  const scoresDoc = {
    audit: audit.audit,
    summary: audit.summary,
    findings: audit.findings,
    servers: audit.servers.map(compactServer),
    unreachable_or_gated: audit.unreachable_or_gated,
  };

  const evidenceDoc = {
    audit: audit.audit,
    summary: audit.summary,
    ground_truth: data.ground_truth,
    findings: audit.findings,
    servers: data.servers.map((rawServer) => {
      const scored = audit.servers.find((s) => s.slug === rawServer.key);
      return {
        scored: scored ? compactServer(scored) : null,
        raw: rawServer,
      };
    }),
    unreachable_or_limited: data.unreachable_or_limited,
    followup_checks: data.followup_checks,
    started_at: data.started_at,
    finished_at: data.finished_at,
  };

  const publicDir = join(root, "public");
  write(join(publicDir, "api/v1/scores.json"), JSON.stringify(scoresDoc, null, 2) + "\n");
  write(join(publicDir, "api/v1/evidence.json"), JSON.stringify(evidenceDoc, null, 2) + "\n");

  for (const s of audit.servers) {
    write(
      join(publicDir, `api/v1/server/${s.slug}.json`),
      JSON.stringify(serverReceipt(s, data, dataset), null, 2) + "\n",
    );
    write(join(publicDir, `badge/${s.slug}.svg`), gradeBadgeSvg(s.slug, s.grade, s.score));
  }
  for (const g of audit.unreachable_or_gated) {
    write(
      join(publicDir, `api/v1/server/${g.slug}.json`),
      JSON.stringify(
        {
          slug: g.slug,
          name: g.name,
          url: g.url,
          status: g.status,
          status_label: g.status_label,
          grade: null,
          score: null,
          trend: trend(servers[g.slug]),
          http_status: g.http_status,
          latency_ms: g.latency_ms,
          initialize_ok: g.initialize_ok,
          transport_error: g.transport_error,
          www_authenticate: g.www_authenticate,
          tool_count: g.tool_count,
          tool_names: g.tool_names,
          body_excerpt: g.body_excerpt,
          probe: g.probe,
          badge: `/badge/${g.slug}.svg`,
          dataset,
          scoring_version: SCORING_VERSION,
        },
        null,
        2,
      ) + "\n",
    );
    write(join(publicDir, `badge/${g.slug}.svg`), gatedBadgeSvg(g.slug, g.status));
  }

  const weeks = weeklyReports(snapshots);
  write(join(publicDir, "llms.txt"), renderLlmsTxt(audit, weeks));
  write(join(publicDir, "llms-full.txt"), renderLlmsFullTxt(audit, weeks));
  const version = packageVersion(root);
  write(join(root, "server.json"), pretty(serverJson(version)));
  write(join(publicDir, "server.json"), pretty(serverJson(version)));
  write(join(publicDir, "mcp/server-card"), pretty(serverCard(version)));
  write(join(publicDir, ".well-known/mcp/server-card.json"), pretty(serverCard(version)));
  write(join(publicDir, ".well-known/ai-catalog.json"), pretty(aiCatalog()));
  write(join(publicDir, "reports/feed.xml"), atomFeed(weeks));
  for (const snap of snapshots) {
    cpSync(join(root, snap.dataset), join(publicDir, snap.dataset));
  }

  const compact = {
    audit: audit.audit,
    summary: audit.summary,
    findings: audit.findings,
    servers: audit.servers.map((s) => ({
      slug: s.slug,
      name: s.name,
      url: s.url,
      category: s.category,
      grade: s.grade,
      grade_note: s.grade_note,
      score: s.score,
      trend: s.trend,
      flags: s.flags,
      max_call_latency_ms: s.max_call_latency_ms,
      max_fact_response_chars: s.max_fact_response_chars,
    })),
    unreachable_or_gated: audit.unreachable_or_gated.map((g) => ({
      slug: g.slug,
      name: g.name,
      status: g.status,
      status_label: g.status_label,
    })),
  };
  write(join(root, "src/generated/audit.json"), JSON.stringify(compact, null, 2) + "\n");

  const redirects = hashRedirects(audit, ratings);
  write(join(root, "index.html"), renderIndex(audit, ratings, redirects, homeJsonLd(audit, servers)));
  write(join(root, "methodology.html"), renderMethodology(audit));
  write(
    join(root, "servers.html"),
    renderServers(audit, inventory, new Set(audit.servers.map((x) => x.url.replace(/\/$/, "")))),
  );
  write(join(root, "tasks.html"), renderTasks(tasks, ratings, pairs, depth, registers));
  write(join(root, "about.html"), renderAbout());
  const findings = loadFindings(root);
  write(join(root, "findings.html"), renderFindings(findings));
  write(join(publicDir, "api/v1/findings.json"), JSON.stringify(findings, null, 1) + "\n");
  write(join(root, "reports.html"), renderReports(weeks));
  write(join(root, "404.html"), render404());

  const sitemap: { path: string; lastmod: string }[] = [
    { path: "/", lastmod: audit.audit.started_at },
    { path: "/methodology", lastmod: audit.audit.started_at },
    { path: "/servers", lastmod: audit.audit.started_at },
    { path: "/tasks", lastmod: tasks.as_of },
    { path: "/about", lastmod: audit.audit.started_at },
    { path: "/findings", lastmod: findings.published_at },
    { path: "/reports", lastmod: weeks.at(-1)!.startedAt },
  ];
  const slugs = new Set<string>();
  for (const s of [...audit.servers, ...audit.unreachable_or_gated]) {
    if (slugs.has(s.slug)) throw Error("Duplicate server page slug " + s.slug);
    slugs.add(s.slug);
    write(join(root, "servers", s.slug + ".html"), renderServerPage(s, audit, tasks, servers[s.slug]));
    sitemap.push({ path: "/servers/" + s.slug, lastmod: servers[s.slug]?.at(-1)?.date ?? audit.audit.started_at });
  }
  const taskIds = new Set<string>();
  const pairByTask = new Map(pairs.map((p) => [p.task, p]));
  for (const taskId of [...new Set(ratings.map((r) => r.task))]) {
    const slug = taskSlug(taskId);
    if (taskIds.has(slug)) throw Error("Duplicate task page slug " + slug);
    taskIds.add(slug);
    write(join(root, "tasks", slug + ".html"), renderTaskPage(taskId, tasks, ratings, pairByTask.get(taskId), audit));
    const checked = ratings.find((r) => r.task === taskId)?.checked_at ?? tasks.as_of;
    sitemap.push({ path: "/tasks/" + slug, lastmod: checked });
  }
  const weekIds = new Set<string>();
  for (const report of weeks) {
    if (weekIds.has(report.id)) throw Error("Duplicate weekly report " + report.id);
    weekIds.add(report.id);
    write(join(root, "reports", report.id + ".html"), renderReport(report));
    sitemap.push({ path: report.path, lastmod: reportLastmod(report) });
  }
  write(join(publicDir, "sitemap.xml"), sitemapXml(sitemap));
  write(join(publicDir, "og.png"), ogPng());
  write(join(publicDir, "favicon.ico"), faviconIco());
  cpSync(dataPath, join(publicDir, "data/pilot-2026-12-27.json"));

  console.log(
    `SourceAudit generate: ${audit.summary.live} scored, ${audit.summary.failed_or_gated} gated, ${audit.summary.live_calls} calls, ${sitemap.length} HTML URLs`,
  );
}

main();
