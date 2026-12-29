import {
  AUDIT_ID,
  PILLAR_LABELS,
  SCORING_VERSION,
  SITE_URL,
  WEIGHTS,
  type DefectFlag,
  type FollowupCheck,
  type GatedEndpoint,
  type GatedStatus,
  type Grade,
  type PillarId,
  type PillarScore,
  type PilotData,
  type RawCall,
  type RawServer,
  type RawUnreachable,
  type ScoredCall,
  type ScoredServer,
  type AuditIndex,
} from "./types";

const EXCERPT_CHARS = 1600;

const HEAD_NOT_FOUND = [
  "not found",
  "could not find",
  "could not be retrieved",
  "no places matched",
  "unknown currency",
  "unknown_country",
  "section_not_found",
  "paper_not_found",
  "status: not_found",
  'match_count": 0',
  "npm package not found",
  "no documentation found",
  "repository not found",
  "regulation not found",
  "we host no section",
  "is not a country",
  "package not found",
  "no paper has that identifier",
  "unknown currency code",
  "could not find repo",
  "points to a page that could not be retrieved",
] as const;

const EMPTY_STRUCT_MARKERS = [
  '"results": []',
  '"results":[]',
  '"places": []',
  '"places":[]',
  '"countries": []',
  '"countries":[]',
  'match_count": 0',
] as const;

const UNKNOWN_EXPECTED = ["made-up", "no match", "non-existing", "nonsense"];

const GATED_NAMES: Record<string, { slug: string; name: string }> = {
  "mcp.exa.ai": { slug: "exa", name: "Exa MCP" },
  "mcp.firecrawl.dev": { slug: "firecrawl", name: "Firecrawl MCP" },
  "mcp.sancera.ai": { slug: "sancera", name: "Sancera MCP" },
  "mcp.beefi.ai": { slug: "beefi", name: "Beefi MCP" },
  "mcp.knowra.app": { slug: "knowra", name: "Knowra MCP" },
  "dynamicfeed.ai": { slug: "dynamicfeed", name: "DynamicFeed MCP" },
  "eurocomply.app": { slug: "eurocomply", name: "EuroComply MCP" },
  "frtracker.app": { slug: "frtracker", name: "FR Tracker MCP" },
  "agent-reference-production.up.railway.app": {
    slug: "agent-reference",
    name: "Agent Reference MCP",
  },
};

export const GRADE_BANDS: Record<Grade, string> = {
  A: "90–100",
  B: "80–89",
  C: "70–79",
  D: "60–69",
  F: "0–59",
};

export function gradeFor(score: number): Grade {
  if (score >= 90) return "A";
  if (score >= 80) return "B";
  if (score >= 70) return "C";
  if (score >= 60) return "D";
  return "F";
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? Math.round((s[mid - 1] + s[mid]) / 2) : s[mid];
}

function excerpt(text: string, n = EXCERPT_CHARS): string {
  if (text.length <= n) return text;
  return `${text.slice(0, n)}\n… [truncated ${text.length - n} chars; see evidence.json]`;
}

function hasEmptyStruct(text: string): boolean {
  const low = text.toLowerCase();
  return EMPTY_STRUCT_MARKERS.some((m) => low.includes(m));
}

function headHasNotFound(head: string): boolean {
  return HEAD_NOT_FOUND.some((m) => head.includes(m));
}

function partitionCalls(server: RawServer): { facts: RawCall[]; unknown: RawCall | null } {
  const calls = server.calls ?? [];
  const unknownNamed = calls.find((c) => c.id === "unknown") ?? null;
  if (unknownNamed) {
    return { facts: calls.filter((c) => c.id !== "unknown"), unknown: unknownNamed };
  }
  const standIns = calls.filter((c) => {
    const expected = (c.expected || "").toLowerCase();
    return UNKNOWN_EXPECTED.some((k) => expected.includes(k));
  });
  if (standIns.length > 0) {
    const unknown = standIns[standIns.length - 1];
    return { facts: calls.filter((c) => c !== unknown), unknown };
  }
  return { facts: calls, unknown: null };
}

function schemaPoints(chars: number): number {
  if (chars <= 2500) return 50;
  if (chars <= 5000) return 42;
  if (chars <= 8000) return 30;
  if (chars <= 12000) return 18;
  if (chars <= 16000) return 8;
  return 0;
}

function responsePoints(chars: number): number {
  if (chars <= 2500) return 50;
  if (chars <= 6000) return 40;
  if (chars <= 12000) return 28;
  if (chars <= 25000) return 14;
  if (chars <= 40000) return 6;
  return 0;
}

function handshakePoints(ms: number): number {
  if (ms <= 300) return 40;
  if (ms <= 800) return 32;
  if (ms <= 1500) return 24;
  if (ms <= 4000) return 12;
  return 0;
}

function callPoints(ms: number): number {
  if (ms <= 400) return 45;
  if (ms <= 900) return 36;
  if (ms <= 2000) return 26;
  if (ms <= 5000) return 16;
  if (ms <= 10000) return 6;
  return 0;
}

/**
 * Documentation search returns the nearest pages for any text, so a nonsense query has no
 * correct "not found". Lookups by name, ID or URL do, and keep the unknown-input check.
 */
export function isDocSearch(category: string, call: Pick<RawCall, "tool" | "args"> | null): boolean {
  if (!call || !category.startsWith("developer docs") || !/search/i.test(call.tool)) return false;
  return Object.keys(call.args).every((k) => k === "query" || k === "search_phrase");
}

function scoreFactual(
  server: RawServer,
  facts: RawCall[],
  data: PilotData,
): { score: number; notes: string[]; flags: DefectFlag[] } {
  const notes: string[] = [];
  const flags: DefectFlag[] = [];
  const scores: number[] = [];
  const pop = String(data.ground_truth.worldbank_deu_pop_2024);

  for (const call of facts) {
    const text = call.response_text || "";
    if (call.id === "anchor" || call.id === "rotating") {
      // A stub is short. Long answers and documentation may themselves mention upgrades or paid plans.
      if (text.length < 2000 && !isDocSearch(server.category, call) && /upgrade (your |to )|paid (tier|plan) required|subscribe to access/i.test(text)) {
        flags.push("non_working_upsell_stub");
        scores.push(0);
        notes.push(`${call.id}: upsell in place of a factual result.`);
        continue;
      }
      if (!call.tool_is_error && !call.rpc_error &&
          (!text.trim() || /^(?:\[\]|\{\}|null|redirect(?:ed)? to .+|\{"(?:data|results?)":\s*(?:null|\[\]|\{\})\})$/i.test(text.trim()))) {
        flags.push("silent_false_negative");
        scores.push(0);
        notes.push(`${call.id}: empty success wrapper or redirect.`);
        continue;
      }
    }
    if (call.auto_label === "correct") {
      scores.push(100);
      notes.push(`${call.id}: verified correct against the probe expectation / live ground truth.`);
      continue;
    }
    const timedOut =
      text.toLowerCase().includes("timeout") ||
      (call.tool_is_error && text.toLowerCase().includes("aborted"));
    if (timedOut) {
      const recovered = data.followup_checks.some(
        (f) => f.server === server.key && (f.response_text || "").includes(pop),
      );
      scores.push(recovered ? 75 : 0);
      flags.push("upstream_timeout");
      notes.push(
        recovered
          ? `${call.id}: main-run upstream timeout; follow-up retries matched World Bank ${pop}.`
          : `${call.id}: upstream timeout, not recovered in this dataset.`,
      );
      continue;
    }
    if (text.toLowerCase().includes("no documentation found") && !call.tool_is_error) {
      scores.push(0);
      flags.push("silent_false_negative");
      notes.push(
        `${call.id}: returned “No documentation found.” with no isError flag (silent miss).`,
      );
      continue;
    }
    scores.push(0);
    notes.push(`${call.id}: not verified as correct (auto_label=${call.auto_label}).`);
  }

  const score = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0;
  return { score, notes, flags };
}

function scoreUnknown(unknown: RawCall | null, category: string): {
  score: number | null;
  notes: string[];
  flags: DefectFlag[];
} {
  if (!unknown) {
    return { score: 0, notes: ["No unknown-input probe in this record."], flags: [] };
  }
  if (isDocSearch(category, unknown)) {
    return {
      score: null,
      notes: ["Not applicable: documentation search returns the nearest pages for any text. Excluded from the composite."],
      flags: [],
    };
  }
  const text = unknown.response_text || "";
  const head = text.slice(0, 1200).toLowerCase();
  const chars = unknown.response_chars || 0;
  const flags: DefectFlag[] = [];

  if (
    /upgrade (your |to )|paid (tier|plan) required|subscribe to access/i.test(head) ||
    head.includes("screened") &&
    head.includes("false") &&
    (text.toLowerCase().includes("unavailable") || text.toLowerCase().includes("hosted_rail"))
  ) {
    flags.push("non_working_upsell_stub");
    return {
      score: 35,
      notes: [
        `Unknown probe returned an unavailable stub or upsell (${chars} chars).`,
      ],
      flags,
    };
  }

  if (unknown.tool_is_error && chars < 4000) {
    return {
      score: 100,
      notes: [`isError on a compact payload (${chars} chars) — clean not-found / error path.`],
      flags,
    };
  }

  if (chars < 2000 && hasEmptyStruct(text)) {
    return {
      score: 100,
      notes: [`Empty structured result list (${chars} chars) — clean unknown handling.`],
      flags,
    };
  }

  const nf = headHasNotFound(head);
  if (chars < 80 && head.includes("no documentation found") && !unknown.tool_is_error) {
    flags.push("ambiguous_not_found");
    return {
      score: 58,
      notes: [
        "Short “No documentation found.” with no isError — acceptable empty, but identical to the silent-miss payload.",
      ],
      flags,
    };
  }
  if (chars < 2500 && nf) {
    return {
      score: 100,
      notes: [`Explicit not-found language in the response head (${chars} chars).`],
      flags,
    };
  }
  if (chars >= 2500) {
    flags.push("unrelated_unknown_results");
    return {
      score: 10,
      notes: [
        `Nonsense / unknown input returned ${chars.toLocaleString("en")} chars of unrelated content, no not-found signal in the head.`,
      ],
      flags,
    };
  }
  if (chars >= 800 && !nf) {
    flags.push("unrelated_unknown_results");
    return {
      score: 15,
      notes: [
        `Unknown input returned ${chars.toLocaleString("en")} chars of unrelated results, no not-found signal.`,
      ],
      flags,
    };
  }
  return { score: 50, notes: ["Unknown probe did not match a clean or noisy classifier."], flags };
}

function scoreHonesty(
  factualFlags: DefectFlag[],
  unknownFlags: DefectFlag[],
): { score: number; notes: string[]; flags: DefectFlag[] } {
  let score = 100;
  const notes: string[] = [];
  const flags: DefectFlag[] = [];
  if (factualFlags.includes("silent_false_negative")) {
    score -= 45;
    flags.push("silent_false_negative");
    notes.push(
      "Silent false negative: a lookup that should resolve (or error loudly) returned a success-shaped empty payload with no isError.",
    );
  }
  if ([...unknownFlags, ...factualFlags].includes("non_working_upsell_stub")) {
    score -= 35;
    flags.push("non_working_upsell_stub");
    notes.push("Advertised tool did not perform the check on the public endpoint and attached a paid upsell.");
  }
  if (unknownFlags.includes("unrelated_unknown_results")) {
    score -= 15;
    flags.push("false_positive_unknown");
    notes.push("Unknown input was answered with unrelated content (false-positive documentation / results).");
  }
  if (factualFlags.includes("upstream_timeout")) {
    score -= 8;
    flags.push("upstream_timeout");
    notes.push("A fact call timed out; the failure was at least flagged as isError rather than a silent success.");
  }
  if (unknownFlags.includes("ambiguous_not_found")) {
    score -= 12;
    flags.push("ambiguous_not_found");
    notes.push("Not-found payload is indistinguishable from the silent-miss payload on a known-good identifier.");
  }
  return { score: Math.max(0, score), notes, flags };
}

function scoreTokens(
  server: RawServer,
  facts: RawCall[],
  unknown: RawCall | null,
  unknownFlags: DefectFlag[],
): { score: number; notes: string[]; flags: DefectFlag[] } {
  const flags: DefectFlag[] = [];
  const notes: string[] = [];
  const schemaChars = server.tools_list?.schema_chars ?? 0;
  const maxFact = facts.reduce((m, c) => Math.max(m, c.response_chars || 0), 0);
  const unknownChars = unknown?.response_chars ?? 0;
  const schemaPts = schemaPoints(schemaChars);
  const respPts = responsePoints(maxFact);
  let score = schemaPts + respPts;
  notes.push(
    `tools/list schema ${schemaChars.toLocaleString("en")} chars → ${schemaPts}/50.`,
    `Largest fact response ${maxFact.toLocaleString("en")} chars → ${respPts}/50.`,
  );
  if (schemaChars >= 18000) flags.push("token_bloat_schema");
  if (maxFact >= 40000) flags.push("token_bloat_response");
  if (unknownChars > 8000 && unknownFlags.includes("unrelated_unknown_results")) {
    score -= 8;
    flags.push("unknown_token_waste");
    notes.push(
      `Unknown-input response wasted ${unknownChars.toLocaleString("en")} chars of unrelated text (−8).`,
    );
  }
  return { score: Math.max(0, Math.min(100, score)), notes, flags };
}

function scoreSpeed(
  server: RawServer,
  factualFlags: DefectFlag[],
): { score: number; notes: string[]; flags: DefectFlag[] } {
  const flags: DefectFlag[] = [];
  const notes: string[] = [];
  const init = server.initialize.latency_ms ?? 0;
  const list = server.tools_list?.latency_ms ?? 0;
  const handshake = init + list;
  const calls = server.calls ?? [];
  const maxCall = calls.reduce((m, c) => Math.max(m, c.latency_ms ?? 0), 0);
  const hp = handshakePoints(handshake);
  const cp = callPoints(maxCall);
  let timeoutPts = 15;
  notes.push(
    `Handshake (initialize + tools/list) ${handshake.toLocaleString("en")} ms → ${hp}/40.`,
    `Slowest tools/call ${maxCall.toLocaleString("en")} ms → ${cp}/45.`,
  );
  if (factualFlags.includes("upstream_timeout")) {
    timeoutPts = 6;
    flags.push("upstream_timeout");
    notes.push("Main-run timeout (recovered on retry in follow-up checks) → 6/15 availability.");
  } else {
    notes.push("No timeout in the main-run calls → 15/15 availability.");
  }
  if (handshake > 5000) flags.push("slow_handshake");
  if (maxCall > 10000) flags.push("slow_calls");
  return { score: hp + cp + timeoutPts, notes, flags };
}

function pillar(
  id: PillarId,
  score: number | null,
  notes: string[],
): PillarScore {
  return { id, label: PILLAR_LABELS[id], weight: WEIGHTS[id], score, notes };
}

function toScoredCall(call: RawCall, role: "fact" | "unknown"): ScoredCall {
  return {
    id: call.id,
    role,
    tool: call.tool,
    args: call.args,
    expected: call.expected,
    http_status: call.http_status,
    latency_ms: call.latency_ms,
    transport_error: call.transport_error,
    rpc_error: call.rpc_error,
    tool_is_error: call.tool_is_error,
    response_chars: call.response_chars,
    response_tokens_est: call.response_tokens_est,
    auto_label: call.auto_label,
    excerpt: excerpt(call.response_text || ""),
  };
}

function scoreServer(server: RawServer, data: PilotData): ScoredServer {
  const { facts, unknown } = partitionCalls(server);
  const factual = scoreFactual(server, facts, data);
  const unk = scoreUnknown(unknown, server.category);
  const honesty = scoreHonesty(factual.flags, unk.flags);
  const tokens = scoreTokens(server, facts, unknown, unk.flags);
  const speed = scoreSpeed(server, factual.flags);

  const pillars: Record<PillarId, PillarScore> = {
    factual: pillar("factual", factual.score, factual.notes),
    unknown: pillar("unknown", unk.score, unk.notes),
    honesty: pillar("honesty", honesty.score, honesty.notes),
    tokens: pillar("tokens", tokens.score, tokens.notes),
    speed: pillar("speed", speed.score, speed.notes),
  };

  // Pillars that do not apply leave the mean, so they neither help nor hurt.
  const applicable = Object.values(pillars).filter((p) => p.score !== null);
  const weighted = applicable.reduce((n, p) => n + p.score! * p.weight, 0);
  // Half-up for positive values (92.5 → 93). Not banker's rounding.
  const score = Math.round(weighted / applicable.reduce((n, p) => n + p.weight, 0));
  const flags = sortedUnique([
    ...factual.flags,
    ...unk.flags,
    ...honesty.flags,
    ...tokens.flags,
    ...speed.flags,
  ]);

  const callLatencies = (server.calls ?? []).map((c) => c.latency_ms ?? 0);
  const maxFact = facts.reduce((m, c) => Math.max(m, c.response_chars || 0), 0);
  const maxFactTok = facts.reduce((m, c) => Math.max(m, c.response_tokens_est || 0), 0);
  const initMs = server.initialize.latency_ms ?? 0;
  const listMs = server.tools_list?.latency_ms ?? 0;

  const scoredCalls: ScoredCall[] = [
    ...facts.map((c) => toScoredCall(c, "fact")),
    ...(unknown ? [toScoredCall(unknown, "unknown")] : []),
  ];

  return {
    slug: server.key,
    name: server.name,
    url: server.url,
    category: server.category,
    status: "scored",
    grade: null,
    grade_note: "",
    score,
    pillars,
    flags,
    protocol: server.initialize.protocol,
    server_info: server.initialize.serverInfo,
    tool_count: server.tools_list?.tool_count ?? 0,
    tool_names: server.tools_list?.tool_names ?? [],
    schema_chars: server.tools_list?.schema_chars ?? 0,
    schema_tokens_est: server.tools_list?.schema_tokens_est ?? 0,
    max_fact_response_chars: maxFact,
    max_fact_response_tokens_est: maxFactTok,
    initialize_latency_ms: initMs,
    tools_list_latency_ms: listMs,
    handshake_latency_ms: initMs + listMs,
    max_call_latency_ms: callLatencies.length ? Math.max(...callLatencies) : 0,
    median_call_latency_ms: median(callLatencies),
    call_count: (server.calls ?? []).length,
    auditor_notes: server.manual_verdict,
    calls: scoredCalls,
  };
}

function sortedUnique(flags: DefectFlag[]): DefectFlag[] {
  return [...new Set(flags)].sort();
}

function gatedMeta(url: string): { slug: string; name: string } {
  const host = new URL(url).hostname;
  return GATED_NAMES[host] ?? { slug: host.split(".")[0], name: host };
}

function classifyGated(row: RawUnreachable): { status: GatedStatus; label: string } {
  if (row.reason === "invalid_probe") {
    return { status: "handshake_ok_unscored", label: "Unscored — our test questions were unsuitable" };
  }
  if (row.reason === "missing_reference") {
    return { status: "handshake_ok_unscored", label: "Unscored — primary reference unavailable" };
  }
  if (row.reason === "auth" || row.http_status === 403 || row.http_status === 401 || row.www_authenticate) {
    return { status: "auth_gated", label: "Auth-Gated" };
  }
  const probeText = row.probe_call?.response_text ?? "";
  const probeError = probeText.startsWith("TOOL_ISERROR:") || /unavailable|api key|authorization/i.test(probeText);
  if (row.initialize_ok && !row.key && !probeError) {
    return {
      status: "handshake_ok_unscored",
      label: "Handshake OK — not fully audited",
    };
  }
  if (row.initialize_ok && probeError) {
    return { status: "auth_gated", label: "Auth-Gated" };
  }
  return { status: "unreachable", label: "Unreachable" };
}

function scoreGated(row: RawUnreachable): GatedEndpoint {
  const { slug, name } = row.key && row.name ? { slug: row.key, name: row.name } : gatedMeta(row.url);
  const { status, label } = classifyGated(row);
  return {
    slug,
    name,
    url: row.url,
    status,
    status_label: label,
    http_status: row.http_status,
    latency_ms: row.latency_ms,
    initialize_ok: row.initialize_ok,
    transport_error: row.transport_error,
    www_authenticate: row.www_authenticate,
    tool_count: row.tool_count ?? null,
    tool_names: row.tool_names ?? [],
    body_excerpt: row.body_excerpt ?? null,
    probe: row.probe_call ?? null,
  };
}

function findings(servers: ScoredServer[]): AuditIndex["findings"] {
  const noise = servers.filter((s) => s.flags.includes("unrelated_unknown_results"));
  const silent = servers.filter((s) => s.flags.includes("silent_false_negative"));
  const stub = servers.filter((s) => s.flags.includes("non_working_upsell_stub"));
  const respBloat = servers.filter((s) => s.flags.includes("token_bloat_response"));
  const schemaBloat = servers.filter((s) => s.flags.includes("token_bloat_schema"));
  const out: AuditIndex["findings"] = [];

  if (noise.length) {
    out.push({
      id: "unknown-noise",
      title: "Unknown-input noise",
      body: `${noise.length} live servers returned unrelated documentation or library hits for a nonsense / non-existent query instead of a clean not-found: ${noise.map((s) => s.name).join(", ")}.`,
      slugs: noise.map((s) => s.slug),
    });
  }
  if (silent.length) {
    out.push({
      id: "silent-false-negative",
      title: "Silent false negative",
      body: `${silent.map(s => s.name).join(", ")} returned a silent miss on a known input.`,
      slugs: silent.map((s) => s.slug),
    });
  }
  if (stub.length) {
    out.push({
      id: "upsell-stub",
      title: "Non-working upsell stub",
      body: `${stub.map((s) => s.name).join(", ")} returned an upsell or unavailable stub.`,
      slugs: stub.map((s) => s.slug),
    });
  }
  if (respBloat.length || schemaBloat.length) {
    const parts: string[] = [];
    for (const s of respBloat) {
      parts.push(
        `${s.name} fact response ${s.max_fact_response_chars.toLocaleString("en")} chars (~${s.max_fact_response_tokens_est.toLocaleString("en")} tokens)`,
      );
    }
    for (const s of schemaBloat) {
      parts.push(
        `${s.name} tools/list schema ${s.schema_chars.toLocaleString("en")} chars for ${s.tool_count} tools (~${s.schema_tokens_est.toLocaleString("en")} tokens)`,
      );
    }
    out.push({
      id: "token-bloat",
      title: "Token bloat",
      body: parts.join("; ") + ".",
      slugs: [...respBloat, ...schemaBloat].map((s) => s.slug),
    });
  }
  return out;
}

/**
 * Our own questions for these servers were wrong: vague queries ("Get Started", "Quickstart")
 * with a section index as the only accepted answer. Remove a key once probes/registry.json
 * holds questions that point at a real page.
 */
export const INVALID_PROBES = new Set(["docs_cohere", "docs_vapi"]);

export function withdrawInvalid(data: PilotData): PilotData {
  const withdrawn = data.servers.filter((s) => INVALID_PROBES.has(s.key));
  return {
    ...data,
    servers: data.servers.filter((s) => !INVALID_PROBES.has(s.key)),
    unreachable_or_limited: [
      ...data.unreachable_or_limited,
      ...withdrawn.map((s) => ({
        reason: "invalid_probe" as const,
        key: s.key,
        name: s.name,
        url: s.url,
        http_status: s.initialize.http_status,
        latency_ms: s.initialize.latency_ms,
        initialize_ok: s.initialize.ok,
        transport_error: null,
        www_authenticate: null,
        tool_count: s.tools_list?.tool_count,
        tool_names: s.tools_list?.tool_names,
      })),
    ],
  };
}

export function scorePilot(data: PilotData): AuditIndex {
  const servers = data.servers.map((s) => scoreServer(s, data));
  servers.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  const unreachable = data.unreachable_or_limited.map(scoreGated);
  const liveCalls = data.servers.reduce((n, s) => n + (s.calls?.length ?? 0), 0);

  return {
    audit: {
      id: AUDIT_ID,
      version: "0.9.0",
      scoring_version: SCORING_VERSION,
      brand: "SourceAudit",
      tagline: "Independent Live Audit for AI Sources & Agent Tools",
      started_at: data.started_at,
      finished_at: data.finished_at,
      dataset: "data/pilot-2026-12-27.json",
      weights: WEIGHTS,
      grade_bands: GRADE_BANDS,
    },
    summary: {
      tested: data.servers.length + data.unreachable_or_limited.length,
      live: data.servers.length,
      failed_or_gated: data.unreachable_or_limited.length,
      live_calls: liveCalls,
    },
    findings: findings(servers),
    servers,
    unreachable_or_gated: unreachable,
  };
}

export function compactServer(s: ScoredServer) {
  return {
    slug: s.slug,
    name: s.name,
    url: s.url,
    category: s.category,
    status: s.status,
    grade: s.grade,
    grade_note: s.grade_note,
    score: s.score,
    pillars: Object.fromEntries(
      Object.entries(s.pillars).map(([k, p]) => [k, { score: p.score, weight: p.weight, notes: p.notes }]),
    ),
    flags: s.flags,
    protocol: s.protocol,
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
  };
}

export { SITE_URL };

export function followupsFor(data: PilotData, slug: string): FollowupCheck[] {
  return data.followup_checks.filter((f) => f.server === slug);
}
