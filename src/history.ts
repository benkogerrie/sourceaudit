import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { scorePilot, withdrawInvalid } from "./engine/score";
import type { AuditIndex, PilotData } from "./engine/types";

export type HistorySnapshot = {
  date: string;
  data: PilotData;
  audit: AuditIndex;
  dataset: string;
};

export type HistoryPoint = {
  date: string;
  score: number | null;
  pillars: Record<string, number | null> | null;
  available: boolean | null;
  latency_ms: number | null;
};

type Point = HistoryPoint;

export function trend(points: Point[]) {
  const last = points.at(-1)!;
  const previous = points.at(-2);
  let streak = 0;
  for (let i = points.length - 1; i >= 0 && points[i].available; i--) {
    if (Date.parse(last.date) - Date.parse(points[i].date) !== streak * 86400000) break;
    streak++;
  }
  return {
    score_delta: last.score == null || previous?.score == null ? null : last.score - previous.score,
    availability_streak: streak,
  };
}

export function loadHistory(root: string) {
  const dir = join(root, "data/history");
  const files = new Map([["2026-12-27", "data/pilot-2026-12-27.json"]]);
  for (const file of existsSync(dir) ? readdirSync(dir).sort() : []) {
    if (!file.endsWith(".json")) continue;
    if (!/^\d{4}-\d\d-\d\d\.json$/.test(file)) throw Error(file);
    files.set(file.slice(0, 10), "data/history/" + file);
  }
  const servers: Record<string, Point[]> = Object.create(null);
  const recent: PilotData[] = [];
  const snapshots: HistorySnapshot[] = [];
  const cutoff = Date.parse([...files.keys()].sort().at(-1)!) - 29 * 86400000;
  function read(date: string, dataset: string) {
    const data = withdrawInvalid(JSON.parse(readFileSync(join(root, dataset), "utf8")));
    if (new Date(data.started_at).toISOString().slice(0, 10) !== date) throw Error(dataset);
    if (Date.parse(date) >= cutoff && dataset.includes("/history/")) recent.push(data);
    const audit = scorePilot(data);
    audit.audit.dataset = dataset;
    if (dataset.includes("/history/")) audit.audit.id = "daily-" + date;
    for (const s of [...audit.servers, ...audit.unreachable_or_gated]) {
      const points = servers[s.slug] ??= [];
      if (points.at(-1)?.date === date) throw Error("Duplicate slug " + s.slug);
      if ("score" in s) {
        const pillars = Object.fromEntries(Object.entries(s.pillars).map(([k,p]) => [k,p.score]));
        points.push({date, score: s.score, pillars, available: true, latency_ms: s.median_call_latency_ms});
        s.trend = trend(points);
      } else {
        points.push({date, score: null, pillars: null, available: s.status === "handshake_ok_unscored" ? null : false, latency_ms: s.latency_ms});
      }
    }
    const snapshot: HistorySnapshot = { date, data, audit, dataset };
    snapshots.push(snapshot);
    return snapshot;
  }
  let latest;
  for (const date of [...files.keys()].sort()) latest = read(date, files.get(date)!);
  return { ...latest!, servers, recent, snapshots };
}
