import type { Catalog } from "./catalog";

type Source = Catalog["sources"][number];

export function rating(s: Source) {
  const latest = s.days.at(-1);
  const measured =
    latest?.date === s.checked_at.slice(0, 10) && latest.checks === 2;
  const outcome: keyof typeof labels =
    !measured || (s.kind === "mcp" && s.score === null)
      ? "unrated"
      : s.reasons.length || !latest.ok
        ? "not_qualified"
        : s.kind === "official"
          ? "retrieval_pass"
          : "probe_pass";
  return {
    outcome,
    evidence: s.observations < 7 ? "limited" : "repeated",
    default_expires_at: new Date(
      Date.parse(s.checked_at) + 48 * 3600000,
    ).toISOString(),
    report: "https://sourceaudit.org/#rating-" + s.slug,
  };
}

export function reports(data: Catalog) {
  return data.sources.map((s) => ({
    task: s.id,
    title: s.title,
    jurisdiction: s.jurisdiction,
    slug: s.slug,
    source: s.name,
    tool: s.tool,
    kind: s.kind,
    checked_at: s.checked_at,
    ...rating(s),
    scope: s.limitation,
    reference: s.reference_example,
    evidence_url: "https://sourceaudit.org" + s.receipt,
    observations: s.observations,
    successful_days: s.successful_days,
    passed: s.passed,
    checks: s.checks,
    days: s.days,
    reasons: s.reasons,
    flags: s.flags,
    primary: s.primary,
    current_verified: s.current_verified,
  }));
}
export type Report = ReturnType<typeof reports>[number];

export const labels = {
  probe_pass: "Tool checks passed",
  retrieval_pass: "Retrieval passed",
  not_qualified: "Did not qualify",
  unrated: "Unrated",
};
