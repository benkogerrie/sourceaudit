export const AUDIT_ID = "pilot-2026-12-27";
export const SCORING_VERSION = "0.2.0";
export const SITE_URL = "https://sourceaudit.org";

export const WEIGHTS = {
  factual: 30,
  unknown: 20,
  honesty: 20,
  tokens: 15,
  speed: 15,
} as const;

export type PillarId = keyof typeof WEIGHTS;

export const PILLAR_LABELS: Record<PillarId, string> = {
  factual: "Factual Accuracy",
  unknown: "Unknown-Input Hygiene",
  honesty: "Honesty & No Silent Failures",
  tokens: "Token Hygiene",
  speed: "Speed & Availability",
};

export type Grade = "A" | "B" | "C" | "D" | "F";

export type DefectFlag =
  | "silent_false_negative"
  | "unrelated_unknown_results"
  | "false_positive_unknown"
  | "ambiguous_not_found"
  | "non_working_upsell_stub"
  | "token_bloat_schema"
  | "token_bloat_response"
  | "unknown_token_waste"
  | "upstream_timeout"
  | "slow_handshake"
  | "slow_calls";

export type LiveStatus = "scored";
export type GatedStatus =
  | "unreachable"
  | "auth_gated"
  | "handshake_ok_unscored";

export interface GroundTruth {
  [key: string]: unknown;
  npm_react: string;
  nbp_eur: { mid: number; effectiveDate: string; no: string };
  worldbank_deu_pop_2024: number;
  ny_apple_bank: unknown[];
  github_facebook_react_redirect: string;
  ny_dos_apple_bank: string;
  ny_dos_apple_b_first: string[];
  open_meteo_geocode_prague: {
    latitude: number;
    longitude: number;
    timezone: string;
  };
}

export interface RawCall {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  expected: string;
  http_status: number | null;
  latency_ms: number | null;
  transport_error: string | null;
  rpc_error: boolean;
  tool_is_error: boolean;
  response_chars: number;
  response_tokens_est: number;
  response_text: string;
  auto_label: string;
}

export interface RawServer {
  key: string;
  name: string;
  url: string;
  category: string;
  initialize: {
    http_status: number | null;
    latency_ms: number | null;
    ok: boolean;
    session_id_issued: boolean;
    protocol: string | null;
    serverInfo: Record<string, unknown> | null;
    error: string | null;
  };
  tools_list?: {
    latency_ms: number;
    tool_count: number;
    schema_chars: number;
    schema_tokens_est: number;
    tool_names: string[];
  };
  calls?: RawCall[];
  manual_verdict?: {
    fact?: string;
    unknown?: string;
    note?: string;
  };
}

export interface RawUnreachable {
  reason?: "auth" | "missing_reference" | "invalid_probe" | null;
  key?: string; name?: string;
  url: string;
  http_status: number | null;
  latency_ms: number | null;
  initialize_ok: boolean;
  transport_error: string | null;
  www_authenticate: string | null;
  body_excerpt?: string | null;
  tool_count?: number;
  tool_names?: string[];
  probe_call?: {
    tool: string;
    args: Record<string, unknown>;
    latency_ms: number;
    response_text: string;
  };
}

export interface FollowupCheck {
  server: string;
  note: string;
  tool: string;
  args: Record<string, unknown>;
  latency_ms: number;
  response_chars: number;
  response_text: string;
}

export interface PilotData {
  started_at: string;
  finished_at: string;
  ground_truth: GroundTruth;
  servers: RawServer[];
  unreachable_or_limited: RawUnreachable[];
  followup_checks: FollowupCheck[];
}

export interface PillarScore {
  id: PillarId;
  label: string;
  weight: number;
  /** Null when the check does not apply to this kind of tool. */
  score: number | null;
  notes: string[];
}

export interface ScoredCall {
  id: string;
  role: "fact" | "unknown";
  tool: string;
  args: Record<string, unknown>;
  expected: string;
  http_status: number | null;
  latency_ms: number | null;
  transport_error: string | null;
  rpc_error: boolean;
  tool_is_error: boolean;
  response_chars: number;
  response_tokens_est: number;
  auto_label: string;
  excerpt: string;
}

export interface ScoredServer {
  trend?: { score_delta: number | null; availability_streak: number };
  slug: string;
  name: string;
  url: string;
  category: string;
  status: LiveStatus;
  /** Null until a depth test of at least 30 facts supports a letter. See src/grade.ts. */
  grade: Grade | null;
  grade_note: string;
  score: number;
  pillars: Record<PillarId, PillarScore>;
  flags: DefectFlag[];
  protocol: string | null;
  server_info: Record<string, unknown> | null;
  tool_count: number;
  tool_names: string[];
  schema_chars: number;
  schema_tokens_est: number;
  max_fact_response_chars: number;
  max_fact_response_tokens_est: number;
  initialize_latency_ms: number;
  tools_list_latency_ms: number;
  handshake_latency_ms: number;
  max_call_latency_ms: number;
  median_call_latency_ms: number;
  call_count: number;
  auditor_notes: RawServer["manual_verdict"];
  calls: ScoredCall[];
}

export interface GatedEndpoint {
  slug: string;
  name: string;
  url: string;
  status: GatedStatus;
  status_label: string;
  http_status: number | null;
  latency_ms: number | null;
  initialize_ok: boolean;
  transport_error: string | null;
  www_authenticate: string | null;
  tool_count: number | null;
  tool_names: string[];
  body_excerpt: string | null;
  probe: RawUnreachable["probe_call"] | null;
}

export interface AuditIndex {
  audit: {
    id: string;
    version: string;
    scoring_version: string;
    brand: string;
    tagline: string;
    started_at: string;
    finished_at: string;
    dataset: string;
    weights: typeof WEIGHTS;
    grade_bands: Record<Grade, string>;
  };
  summary: {
    tested: number;
    live: number;
    failed_or_gated: number;
    live_calls: number;
  };
  findings: { id: string; title: string; body: string; slugs: string[] }[];
  servers: ScoredServer[];
  unreachable_or_gated: GatedEndpoint[];
}
