import type { AuditIndex, ScoredServer } from "./engine/types";
import { SITE_URL } from "./engine/types";
import { displayDate, isoDate } from "./routes";
import type { HistorySnapshot } from "./history";

export type WeeklyFinding = {
  id: string;
  title: string;
  body: string;
  slugs: string[];
};

export type WeeklyRow = {
  slug: string;
  name: string;
  grade: string;
  score: number;
};

export type WeeklyReport = {
  id: string;
  label: string;
  path: string;
  year: number;
  week: number;
  snapshotDate: string;
  /** True once a snapshot from a later ISO week exists, so this week can receive no newer measurement. */
  final: boolean;
  startedAt: string;
  finishedAt: string;
  dataset: string;
  previous: { id: string; label: string; path: string; snapshotDate: string } | null;
  findings: WeeklyFinding[];
  top: WeeklyRow[];
  bottom: WeeklyRow[];
  summary: AuditIndex["summary"];
  cite: string;
};

const TOP_N = 5;

export function isoWeekParts(date: string): { year: number; week: number } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw Error("Invalid snapshot date " + date);
  const d = new Date(date + "T00:00:00.000Z");
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const year = d.getUTCFullYear();
  const yearStart = new Date(Date.UTC(year, 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return { year, week };
}

export function isoWeekId(date: string): { year: number; week: number; id: string; label: string; path: string } {
  const { year, week } = isoWeekParts(date);
  const ww = String(week).padStart(2, "0");
  const id = `${year}-w${ww}`;
  return { year, week, id, label: `${year}-W${ww}`, path: `/reports/${id}` };
}

function fmt(n: number): string {
  return n.toLocaleString("en-US");
}

function names(servers: ScoredServer[]): string {
  return servers.map((s) => s.name).join(", ");
}

export function weeklyFindings(
  audit: AuditIndex,
  previous: AuditIndex | null,
  dates: { current: string; previous: string } | null = null,
): WeeklyFinding[] {
  const live = audit.servers;
  const L = live.length;
  const N = audit.summary.tested;
  const G = audit.summary.failed_or_gated;
  const C = audit.summary.live_calls;
  const out: WeeklyFinding[] = [];

  out.push({
    id: "coverage",
    title: "Endpoints tested",
    body: `SourceAudit tested ${N} public MCP endpoints in this week's latest snapshot. ${L} of ${N} completed the five-pillar protocol without login; ${G} of ${N} were unreachable, auth-gated, or not fully audited. The run recorded ${C} live tools/call probes.`,
    slugs: [],
  });

  const silent = live.filter((s) => s.flags.includes("silent_false_negative")).sort((a, b) => a.slug.localeCompare(b.slug));
  const silentVerb = silent.length === 1 ? "was" : "were";
  out.push({
    id: "silent-failures",
    title: "Silent failures",
    body:
      silent.length === 0
        ? `${silent.length} of ${L} live servers were flagged silent_false_negative (a silent miss on a known input).`
        : `${silent.length} of ${L} live servers ${silentVerb} flagged silent_false_negative (a silent miss on a known input): ${names(silent)}.`,
    slugs: silent.map((s) => s.slug),
  });

  const byChars = [...live].sort(
    (a, b) => b.max_fact_response_chars - a.max_fact_response_chars || a.slug.localeCompare(b.slug),
  );
  const largest = byChars[0];
  if (largest) {
    out.push({
      id: "largest-tokens",
      title: "Largest token outputs",
      body: `The largest fact-probe response among ${L} live servers was ${largest.name} at ${fmt(largest.max_fact_response_chars)} characters (~${fmt(largest.max_fact_response_tokens_est)} estimated tokens).`,
      slugs: [largest.slug],
    });
  }

  const bloat = live
    .filter((s) => s.flags.includes("token_bloat_response") || s.flags.includes("token_bloat_schema"))
    .sort((a, b) => a.slug.localeCompare(b.slug));
  out.push({
    id: "token-bloat",
    title: "Token-bloat flags",
    body:
      bloat.length === 0
        ? `${bloat.length} of ${L} live servers were flagged token_bloat_response or token_bloat_schema.`
        : `${bloat.length} of ${L} live servers were flagged token_bloat_response or token_bloat_schema: ${names(bloat)}.`,
    slugs: bloat.map((s) => s.slug),
  });

  const noise = live.filter((s) => s.flags.includes("unrelated_unknown_results")).sort((a, b) => a.slug.localeCompare(b.slug));
  out.push({
    id: "unknown-noise",
    title: "Unknown-input noise",
    body:
      noise.length === 0
        ? `${noise.length} of ${L} live servers returned unrelated documentation or library hits for a nonsense query instead of a clean not-found.`
        : `${noise.length} of ${L} live servers returned unrelated documentation or library hits for a nonsense query instead of a clean not-found: ${names(noise)}.`,
    slugs: noise.map((s) => s.slug),
  });

  if (previous && dates) {
    const days = Math.round((Date.parse(dates.current) - Date.parse(dates.previous)) / 86400000);
    const prevBySlug = new Map(previous.servers.map((s) => [s.slug, s]));
    const deltas = live
      .map((s) => {
        const p = prevBySlug.get(s.slug);
        if (!p) return null;
        return { slug: s.slug, name: s.name, from: p.score, to: s.score, delta: s.score - p.score };
      })
      .filter((row): row is NonNullable<typeof row> => row !== null)
      .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.slug.localeCompare(b.slug));
    if (deltas.length) {
      const biggest = deltas[0];
      const sign = biggest.delta > 0 ? "+" : "";
      out.push({
        id: "score-change",
        title: "Biggest score change since the previous report",
        body: `Between ${displayDate(dates.previous)} and ${displayDate(dates.current)} (${days} day${days === 1 ? "" : "s"}), among ${deltas.length} servers scored on both dates, the largest composite-score change was ${biggest.name}: ${sign}${biggest.delta} (from ${biggest.from} to ${biggest.to}).`,
        slugs: [biggest.slug],
      });
    }
  }

  if (out.length < 3 || out.length > 6) {
    throw Error(`Weekly findings must be 3–6, got ${out.length}`);
  }
  return out;
}

function rows(servers: ScoredServer[]): WeeklyRow[] {
  return servers.map((s) => ({ slug: s.slug, name: s.name, grade: s.grade, score: s.score }));
}

export function buildWeeklyReport(snap: HistorySnapshot, previous: HistorySnapshot | null, final: boolean): WeeklyReport {
  const week = isoWeekId(snap.date);
  const prevWeek = previous ? isoWeekId(previous.date) : null;
  const ranked = [...snap.audit.servers];
  const top = rows(ranked.slice(0, TOP_N));
  const bottom = rows([...ranked].reverse().slice(0, TOP_N).reverse());
  const findings = weeklyFindings(
    snap.audit,
    previous?.audit ?? null,
    previous ? { current: snap.date, previous: previous.date } : null,
  );
  const cite = `SourceAudit, Weekly Report ${week.label}, ${SITE_URL}${week.path}, ${final ? "" : "provisional, measured "}${displayDate(snap.date)}.`;
  return {
    id: week.id,
    label: week.label,
    path: week.path,
    year: week.year,
    week: week.week,
    snapshotDate: snap.date,
    final,
    startedAt: snap.audit.audit.started_at,
    finishedAt: snap.audit.audit.finished_at,
    dataset: snap.dataset,
    previous: prevWeek
      ? { id: prevWeek.id, label: prevWeek.label, path: prevWeek.path, snapshotDate: previous!.date }
      : null,
    findings,
    top,
    bottom,
    summary: snap.audit.summary,
    cite,
  };
}

export function weeklyReports(snapshots: HistorySnapshot[]): WeeklyReport[] {
  const byWeek = new Map<string, HistorySnapshot>();
  for (const snap of snapshots) {
    const id = isoWeekId(snap.date).id;
    const held = byWeek.get(id);
    if (!held || snap.date >= held.date) byWeek.set(id, snap);
  }
  const weeks = [...byWeek.values()].sort((a, b) => a.date.localeCompare(b.date) || a.dataset.localeCompare(b.dataset));
  if (!weeks.length) throw Error("No weekly snapshots");
  return weeks.map((snap, i) => buildWeeklyReport(snap, i > 0 ? weeks[i - 1] : null, i < weeks.length - 1));
}

function xmlEscape(s: string): string {
  return s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

export function atomFeed(reports: WeeklyReport[]): string {
  const latest = reports.at(-1);
  if (!latest) throw Error("Atom feed needs at least one report");
  const updated = latest.finishedAt || latest.startedAt;
  const entries = [...reports].reverse().map((r) => {
    const summary = r.findings.map((f) => f.body).join(" ");
    return `  <entry>
    <title>${xmlEscape(`SourceAudit weekly report ${r.label}${r.final ? "" : " (provisional)"}`)}</title>
    <link rel="alternate" href="${xmlEscape(SITE_URL + r.path)}"/>
    <id>${xmlEscape(SITE_URL + r.path)}</id>
    <published>${xmlEscape(r.startedAt)}</published>
    <updated>${xmlEscape(r.finishedAt || r.startedAt)}</updated>
    <author><name>Robbie Höll</name></author>
    <summary>${xmlEscape(summary)}</summary>
  </entry>`;
  });
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>SourceAudit weekly reports</title>
  <link rel="self" href="${SITE_URL}/reports/feed.xml"/>
  <link rel="alternate" href="${SITE_URL}/reports"/>
  <id>${SITE_URL}/reports/feed.xml</id>
  <updated>${xmlEscape(updated)}</updated>
  <author><name>Robbie Höll</name></author>
  <subtitle>ISO-week reports of SourceAudit MCP measurements. The current week is provisional. Maintained by Robbie Höll — AI Architect.</subtitle>
${entries.join("\n")}
</feed>
`;
}

export function latestReport(reports: WeeklyReport[]): WeeklyReport {
  const last = reports.at(-1);
  if (!last) throw Error("No weekly reports");
  return last;
}

export function reportLastmod(report: WeeklyReport): string {
  return isoDate(report.finishedAt || report.startedAt);
}
