import type { loadOfficial } from "./official-catalog";
import registry from "../probes/registry.json";
import type { AuditIndex, PilotData } from "./engine/types";

// A task describes exactly the operation measured, never the entire server.
type Scope = [
  id: string,
  title: string,
  jurisdiction: string,
  limitation: string,
  publisher?: string,
];
const geo: Scope = [
  "geocode_place",
  "Find coordinates for a city",
  "global",
  "City names only. Check the returned country before use.",
];
const scopes: Record<string, Scope> = {
  dogoda: geo,
  sidetrip_weather: geo,
  sidetrip_countries: [
    "country_profile",
    "Look up a country and its capital",
    "global",
    "Tested with European countries.",
  ],
  countrystats: [
    "population",
    "Look up historical population by country and year",
    "global",
    "Tested on Germany against World Bank data.",
  ],
  nbp: [
    "pln_rate",
    "Find the latest NBP exchange rate against PLN",
    "PL",
    "Official mid rate at probe time. Check the effective date.",
  ],
  packages: [
    "npm_version",
    "Find the latest npm package version",
    "global",
    "Latest tag at probe time. Check the registry again before installing.",
  ],
  us_public_data: [
    "sec_company",
    "Look up a US SEC company by ticker",
    "US",
    "Checks SEC identifiers for listed issuers, not state registrations.",
  ],
  greyridge: [
    "ny_entity",
    "Search New York registered entities",
    "US-NY",
    "Name lookup only. Confirm identity with the state register.",
  ],
  atlas: [
    "company_search",
    "Search a company directory by name",
    "global",
    "Directory search cannot verify legal status.",
  ],
  papers: [
    "arxiv_paper",
    "Find paper metadata by arXiv ID",
    "global",
    "Metadata only. No validation of the paper's conclusions.",
  ],
  regulations_ai: [
    "eu_regulation",
    "Find an EU regulation by title",
    "EU",
    "Discovery only. Confirm text and applicability in EUR-Lex.",
  ],
  groundrules: [
    "us_code",
    "Retrieve a US Code section",
    "US",
    "Tested on Title 17. Verify current text with the US House.",
  ],
  rules: [
    "us_cfr",
    "Retrieve a US CFR section",
    "US",
    "Tested on Title 21. Verify current text with eCFR.",
  ],
  mslearn: [
    "microsoft_docs",
    "Fetch a Microsoft Learn page by URL",
    "global",
    "Tested on C# reference pages.",
    "learn.microsoft.com",
  ],
  hf: [
    "hf_model",
    "Find Hugging Face model metadata",
    "global",
    "First-party hub metadata only. Verify model claims separately.",
    "huggingface.co",
  ],
  deepwiki: [
    "repo_wiki",
    "Read a GitHub repository wiki structure",
    "global",
    "Derived wiki, not the repository contents.",
  ],
  gitmcp: [
    "repo_readme",
    "Fetch GitHub repository documentation",
    "global",
    "Redirects can produce silent misses.",
  ],
  context7: [
    "library_id",
    "Resolve a Context7 library ID",
    "global",
    "Verify owner and project before use.",
  ],
  aws: [
    "aws_regions",
    "List AWS regions",
    "global",
    "Region codes only, not service availability.",
    "knowledge-mcp.global.api.aws",
  ],
  cfdocs: [
    "cloudflare_docs",
    "Search Cloudflare documentation",
    "global",
    "Search hits require checking the linked page.",
    "docs.mcp.cloudflare.com",
  ],
  astro: [
    "astro_docs",
    "Search Astro documentation",
    "global",
    "Search hits require checking the linked page.",
    "mcp.docs.astro.build",
  ],
};

export function catalog(
  audit: AuditIndex,
  data: PilotData,
  recent: PilotData[],
  official: ReturnType<typeof loadOfficial>["sources"] = [],
) {
  const sources = registry.servers.map((spec) => {
    const { key, url, anchor } = spec;
    const host = new URL(url).hostname;
    const scope: Scope = key.startsWith("docs_")
      ? [
          key,
          "Search " + host + " documentation",
          "global",
          "Page retrieval only. Confirm the linked page answers the question.",
          new URL(anchor.source).hostname === host ? host : undefined,
        ]
      : scopes[key];
    if (!scope) throw Error("Missing task for " + key);
    const [id, title, jurisdiction, limitation, publisher] = scope;
    const current = audit.servers.find((s) => s.slug === key && s.url === url);
    const tool = anchor.tool;
    const samples = recent.flatMap((snapshot) => {
      const row = snapshot.servers.find((s) => s.key === key && s.url === url);
      const measured =
        row?.calls?.filter(
          (c) => c.tool === tool && ["anchor", "rotating"].includes(c.id),
        ) ?? [];
      if (
        !measured.length &&
        !snapshot.unreachable_or_limited.some((s) => s.url === url)
      )
        return [];
      const passes = measured.filter(
        (c) =>
          c.auto_label === "correct" &&
          !c.tool_is_error &&
          !c.rpc_error &&
          !c.transport_error &&
          c.http_status === 200 &&
          c.response_chars > 0,
      );
      return [
        {
          date: snapshot.started_at.slice(0,10), checks: measured.length,
          passed: passes.length,
          ok: measured.length === 2 && passes.length === 2 && new Set(passes.map(c=>c.id)).size===2,
        },
      ];
    });
    const facts =
      current?.calls.filter((c) => c.role === "fact" && c.tool === tool) ?? [];
    const currentVerified =
      (key === "packages" || key === "nbp") &&
      ["anchor", "rotating"].every((role) => {
        const values = data.ground_truth[key + ":" + role];
        return (
          Array.isArray(values) &&
          values.length &&
          facts.some((c) => c.id === role && c.auto_label === "correct")
        );
      });
    const reasons: string[] = [];
    if (!current)
      reasons.push(
        audit.unreachable_or_gated.find((g) => g.slug === key)?.status_label ??
          "No current audit",
      );
    else {
      if (!current.tool_names.includes(tool))
        reasons.push("Tool missing from tools/list");
      if (
        facts.length !== 2 ||
        samples.at(-1)?.date !== data.started_at.slice(0,10) || !samples.at(-1)?.ok ||
        current.pillars.factual.score !== 100
      )
        reasons.push("Two passing factual checks required for this tool");
      if (
        current.flags.includes("silent_false_negative") ||
        current.flags.includes("non_working_upsell_stub")
      )
        reasons.push("Silent miss or unavailable tool flagged");
    }
    const example = facts.find((c) => c.id === "anchor");
    return {
      kind:"mcp" as const, checked_at:data.started_at,
      id,
      title,
      jurisdiction,
      limitation,
      slug: key,
      name: spec.name,
      endpoint: url,
      tool,
      primary: publisher === host,
      current_verified: !!currentVerified,
      reference_example: anchor.source,
      example_arguments: example?.args ?? null,
      receipt: "/api/v1/server/" + key + ".json",
      reasons,
      score: current?.score ?? null,
      flags: current?.flags ?? [],
      unknown_score: current?.pillars.unknown.score ?? null,
      honesty_score: current?.pillars.honesty.score ?? null,
      days:samples, observations: samples.length,
      successful_days: samples.filter((s) => s.ok).length,
      checks: samples.reduce((n, s) => n + s.checks, 0),
      passed: samples.reduce((n, s) => n + s.passed, 0),
    };
  });
  return { as_of: data.started_at, official_as_of:official[0]?.checked_at, sources:[...official,...sources] };
}
export type Catalog = ReturnType<typeof catalog>;
