import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { providers, type Snapshot } from "./official";

export function loadOfficial(dir: string) {
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .slice(-30);
  const history = files.map((f) => {
    const snapshot: Snapshot = JSON.parse(readFileSync(join(dir, f), "utf8"));
    if (
      new Date(snapshot.started_at).toISOString().slice(0, 10) + ".json" !==
      f
    )
      throw Error(f);
    if (
      new Set(snapshot.sources.map((s) => s.id)).size !==
      snapshot.sources.length
    )
      throw Error("Duplicate source");
    return snapshot;
  });
  const latest = history.at(-1)!;
  const cutoff = Date.parse(latest.started_at.slice(0, 10)) - 29 * 86400000;
  const sources = providers.map((p) => {
    const row = latest.sources.find((s) => s.id === p.id);
    if (!row || row.checks.length !== 2)
      throw Error("Incomplete checks for " + p.id);
    for (const [i, c] of row.checks.entries()) {
      if (
        c.key !== p.samples[i] ||
        typeof c.ok !== "boolean" ||
        (new URL(c.url).origin !== new URL(p.url(c.key)).origin &&
          !(
            p.id === "nl_law" &&
            c.url ===
              "https://repository.officiele-overheidspublicaties.nl/bwb/" +
                c.key +
                "/" +
                c.key +
                ".WTI"
          )) ||
        (c.ok
          ? !Number.isFinite(Date.parse(c.retrieved_at)) ||
            !JSON.stringify(c.record).includes(p.expected[i])
          : !c.error)
      )
        throw Error("Invalid official evidence for " + p.id);
    }
    const checks = history
      .filter((d) => Date.parse(d.started_at) >= cutoff)
      .flatMap((d) =>
        d.sources
          .filter((s) => s.id === p.id)
          .map((s) => ({ date: d.started_at.slice(0, 10), checks: s.checks })),
      );
    const passed = checks.flatMap((d) => d.checks).filter((c) => c.ok).length;
    return {
      id: p.id,
      title: p.title,
      jurisdiction: p.jurisdiction,
      limitation: p.help,
      slug: p.id,
      name: p.name,
      kind: "official" as const,
      checked_at: latest.started_at,
      endpoint: "https://sourceaudit.org/mcp",
      tool: "lookup_official",
      primary: true,
      current_verified: !!p.latest && row.checks.every((c) => c.ok),
      reference_example: row.checks[0].url,
      example_arguments: { task: p.id, key: p.samples[0] },
      receipt: "/api/v1/official/" + p.id + ".json",
      reasons: row.checks.every((c) => c.ok)
        ? []
        : ["Official lookup incomplete or stale"],
      score: null,
      flags: [] as string[],
      unknown_score: null,
      honesty_score: null,
      days: checks.map(({ date, checks: rows }) => ({
        date,
        checks: rows.length,
        passed: rows.filter((c) => c.ok).length,
        ok: rows.length === 2 && rows.every((c) => c.ok),
      })),
      observations: checks.length,
      successful_days: checks.filter(
        ({ checks: day }) => day.length === 2 && day.every((c) => c.ok),
      ).length,
      checks: checks.reduce((sum, d) => sum + d.checks.length, 0),
      passed,
    };
  });
  return { latest, sources };
}
