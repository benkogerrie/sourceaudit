import { rating } from "./ratings";
import type { Catalog } from "./catalog";

export const filters = {
  jurisdiction: {
    type: "string",
    pattern: "^[A-Za-z]{2}(-[A-Za-z0-9]{1,3})?$",
  },
  require_primary_source: { type: "boolean" },
  require_current_data: {
    type: "boolean",
    description: "Latest value checked against live reference at audit time",
  },
  max_age_hours: { type: "integer", minimum: 1, maximum: 168, default: 48 },
  min_observations: { type: "integer", minimum: 1, maximum: 30, default: 1 },
  exclude_slugs: {
    type: "array",
    maxItems: 20,
    items: { type: "string", pattern: "^[a-z0-9_-]+$" },
  },
};
type Options = {
  task: string;
  jurisdiction?: string;
  require_primary_source?: boolean;
  require_current_data?: boolean;
  max_age_hours?: number;
  min_observations?: number;
  exclude_slugs?: string[];
};
export function valid(args: Record<string, unknown>): args is Options {
  return (
    typeof args.task === "string" &&
    !!args.task.trim() &&
    args.task.length <= 250 &&
    Object.keys(args).every((k) => k === "task" || Object.hasOwn(filters, k)) &&
    (args.jurisdiction === undefined ||
      (typeof args.jurisdiction === "string" &&
        new RegExp(filters.jurisdiction.pattern).test(args.jurisdiction))) &&
    [args.require_primary_source, args.require_current_data].every(
      (v) => v === undefined || typeof v === "boolean",
    ) &&
    [args.max_age_hours, args.min_observations].every(
      (v, i) =>
        v === undefined ||
        (typeof v === "number" &&
          Number.isInteger(v) &&
          v >= 1 &&
          v <= (i ? 30 : 168)),
    ) &&
    (args.exclude_slugs === undefined ||
      (Array.isArray(args.exclude_slugs) &&
        args.exclude_slugs.length <= 20 &&
        args.exclude_slugs.every(
          (v) => typeof v === "string" && /^[a-z0-9_-]+$/.test(v),
        )))
  );
}

const aliases: Record<string, RegExp> = {
  nl_law:
    /\b(bwbr\d*|wettenbank|grondwet|nederlandse wetgeving|dutch legislation|burgerlijk wetboek)\b/,
  nl_judgment:
    /\b(rechtspraak|hoge raad|dutch court|ecli:nl|nederlandse uitspraak)\b/,
  nl_gazette: /\b(staatsblad|stb-\d{4})\b/,
  nl_cpi:
    /\b(cbs|dutch|nederlandse?)\b.*\b(cpi|consumentenprijsindex|consumer price index)\b/,
  eu_celex: /\b(celex|eur-lex|3\d{4}[rdl]\d{4})\b/,
  ecb_rate:
    /\becb\b.*\b(exchange rate|rate|wisselkoers|referentiekoers|koers)\b/,
  eurostat_population: /\beurostat\b.*\b(population|bevolking|inwonertal)\b/,
  sec_cik: /\bcik\s*\d+\b|\bsec\b.*\bby cik\b/,
  us_debt:
    /\b(us public debt|us national debt|amerikaanse staatsschuld|debt to the penny)\b/,
  us_register: /\bfederal register\b/,
  ecfr_title: /\b(ecfr|cfr)\s+(title|titel)\b/,

  geocode_place:
    /\b(geocode|geocoding|coordinates|coördinaten|latitude|lengtegraad)\b/,
  country_profile: /\b(capital city|capital of|hoofdstad|country profile)\b/,
  population: /\b(population|inwonertal|bevolkingsaantal)\b/,
  pln_rate:
    /\b(nbp|pln|zloty)\b.*\b(rate|koers|wisselkoers)\b|\b(exchange rate|wisselkoers|koers)\b.*\b(nbp|pln|zloty)\b/,
  npm_version:
    /\bnpm\b.*\b(version|versie|latest)\b|\b(version|versie|laatste|latest)\b.*\bnpm\b/,
  arxiv_paper: /\barxiv\b/,
  sec_company:
    /\b(sec|edgar|cik)\b.*\b(issuer|company|ticker|lookup|bedrijf|cik)\b|\b(ticker|issuer|company|bedrijf)\b.*\b(sec|edgar|cik)\b/,
  eu_regulation:
    /\b(eu|european union|europese)\b.*\b(regulation|regulations|verordening|regelgeving|ai act)\b/,
  us_code: /\b(us code|u\.?s\.?c\.?|us statute)\b/,
  us_cfr: /\bcfr\b/,
  ny_entity: /\b(new york|ny)\b.*\b(company|entity|bedrijf)\b/,
  hf_model: /\bhugging face\b.*\b(model|metadata)\b/,
  repo_wiki: /\b(github|repository)\b.*\bwiki\b/,
  repo_readme: /\bgithub\b.*\breadme\b/,
  aws_regions: /\baws\b.*\b(region|regions|regio)\b/,
};

export function tasks(data: Catalog) {
  return [
    ...new Map(
      data.sources.map((s) => [
        s.id,
        { id: s.id, title: s.title, jurisdiction: s.jurisdiction },
      ]),
    ).values(),
  ];
}
function resolve(data: Catalog, input: string) {
  const q = input.trim().toLowerCase();
  const exact = tasks(data).find(
    (t) => t.id === q || t.title.toLowerCase() === q,
  );
  if (exact) return [exact.id];
  if (
    /\b(accreditation|accreditatie|rva|forecast|weersverwachting|stock price|weather|sanctions|legal advice)\b/.test(
      q,
    )
  )
    return [];
  const matches = Object.keys(aliases).filter(
    (id) => aliases[id].test(q) && data.sources.some((s) => s.id === id),
  );
  for (const [specific, generic] of [
    ["eu_celex", "eu_regulation"],
    ["eurostat_population", "population"],
    ["sec_cik", "sec_company"],
    ["ecfr_title", "us_cfr"],
  ]) {
    if (matches.includes(specific) && matches.includes(generic))
      matches.splice(matches.indexOf(generic), 1);
  }
  if (/\b(docs|documentation|documentatie)\b/.test(q)) {
    const words = q.split(/[^a-z0-9]+/);
    for (const s of data.sources) {
      const brand = s.id.startsWith("docs_")
        ? s.id.slice(5)
        : s.id.split("_docs")[0];
      if (
        (s.id.startsWith("docs_") || s.id.endsWith("_docs")) &&
        (words.includes(brand) ||
          (s.id === "docs_cdp" && words.includes("coinbase")))
      )
        matches.push(s.id);
    }
  }
  return [...new Set(matches)];
}

export function select(data: Catalog, args: Options, now = Date.now()) {
  const ids = resolve(data, args.task);
  const as_of =
    data.sources.find((s) => s.id === ids[0])?.checked_at ?? data.as_of;
  const age = (now - Date.parse(as_of)) / 3600000;
  const base = { as_of, audit_age_hours: Math.ceil(age), window_days: 30 };
  if (ids.length !== 1)
    return {
      ...base,
      status: ids.length ? "ambiguous" : "unsupported",
      candidates: ids,
      message:
        "Choose one supported task ID from list_tasks. No source selected.",
    } as const;
  const id = ids[0];
  const rejected: { slug: string; reasons: string[] }[] = [];
  const eligible = data.sources
    .filter((s) => s.id === id)
    .filter((s) => {
      const reasons = [...s.reasons];
      if (rating(s).outcome==="unrated" && !reasons.length) reasons.push("Incomplete current evidence");
      if (args.exclude_slugs?.includes(s.slug))
        reasons.push("Excluded by caller");
      if (
        args.jurisdiction &&
        args.jurisdiction.toUpperCase() !== s.jurisdiction
      )
        reasons.push("No verified match for this jurisdiction");
      if (args.require_primary_source && !s.primary)
        reasons.push("Not a verified first-party endpoint");
      if (args.require_current_data && !s.current_verified)
        reasons.push("No live latest-value check");
      if (!Number.isFinite(age) || age < 0 || age > (args.max_age_hours ?? 48))
        reasons.push("Audit outside freshness window");
      if (s.observations < (args.min_observations ?? 1))
        reasons.push("Insufficient observed days");
      if (
        (s.kind === "mcp" && s.score === null) ||
        !s.example_arguments ||
        reasons.length
      ) {
        rejected.push({ slug: s.slug, reasons });
        return false;
      }
      return true;
    });
  const rate = (s: Catalog["sources"][number]) =>
    s.successful_days / s.observations;
  eligible.sort(
    (a, b) =>
      rate(b) - rate(a) ||
      Number(b.primary) - Number(a.primary) ||
      b.honesty_score! - a.honesty_score! ||
      b.unknown_score! - a.unknown_score! ||
      b.score! - a.score! ||
      a.slug.localeCompare(b.slug),
  );
  const [best, ...alternatives] = eligible;
  if (!best)
    return { ...base, task: id, status: "no_match", rejected } as const;
  return {
    ...base,
    task: id,
    status: "matched",
    recommendation: {...best,rating:rating(best)},
    alternatives: alternatives.map(s=>({...s,rating:rating(s)})),
    rejected,
    basis:
      best.kind === "official"
        ? "Direct publisher. Both identifier and response checks passed. No MCP quality grade."
        : "Two passing tool checks required. Ranked by successful days / observed days, first-party status, honesty, unknown-input handling and overall score.",
    caution:
      (best.observations < 7 ? "Limited sample. " : "") +
      (best.kind === "official"
        ? "Replace the example key. Verify the publication date and scope."
        : "Examples are measured inputs. Verify the downstream response and its date before relying on it."),
  } as const;
}
