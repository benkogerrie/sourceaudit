/** URL slugs and display titles for HTML pages. Task IDs in JSON stay unchanged. */

const DOCS_BRAND: Record<string, string> = {
  openai: "OpenAI",
  agno: "Agno",
  base: "Base",
  bland: "Bland",
  browserbase: "Browserbase",
  cartesia: "Cartesia",
  cdp: "CDP",
  cohere: "Cohere",
  coingecko: "CoinGecko",
  dodopayments: "Dodo Payments",
  e2b: "E2B",
  fireworks: "Fireworks",
  getunleash: "Unleash",
  gumloop: "Gumloop",
  helicone: "Helicone",
  immutable: "Immutable",
  kalshi: "Kalshi",
  litellm: "LiteLLM",
  lovable: "Lovable",
  mem0: "Mem0",
  morphllm: "Morph",
  openclaw: "OpenClaw",
  parallel: "Parallel",
  perplexity: "Perplexity",
  pinecone: "Pinecone",
  polymarket: "Polymarket",
  privy: "Privy",
  replit: "Replit",
  retellai: "Retell AI",
  runpod: "RunPod",
  stagehand: "Stagehand",
  tavily: "Tavily",
  together: "Together",
  trychroma: "Chroma",
  turso: "Turso",
  unstructured: "Unstructured",
  vapi: "Vapi",
  z: "Z",
};

export function taskSlug(taskId: string): string {
  if (taskId.startsWith("docs_")) {
    return `${taskId.slice(5).replaceAll("_", "-")}-documentation`;
  }
  return taskId.replaceAll("_", "-");
}

export function taskPath(taskId: string): string {
  return "/tasks/" + taskSlug(taskId);
}

export function serverPath(slug: string): string {
  return "/servers/" + slug;
}

export function taskHeading(taskId: string, catalogTitle: string): string {
  if (!taskId.startsWith("docs_")) return catalogTitle;
  const key = taskId.slice(5);
  const brand =
    DOCS_BRAND[key] ??
    key
      .split("_")
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ");
  return brand + " documentation";
}

export function isoDate(iso: string): string {
  return iso.slice(0, 10);
}

export function displayDate(iso: string): string {
  const [y, m, d] = isoDate(iso).split("-").map(Number);
  const months = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];
  return `${d} ${months[m - 1]} ${y}`;
}

export function serverDocumentTitle(name: string): string {
  const base = /mcp server/i.test(name)
    ? name
    : /\bmcp\b/i.test(name)
      ? `${name} Server`
      : `${name} MCP Server`;
  return `${base} Review: Accuracy, Reliability and Token Use — SourceAudit`;
}

export function taskDocumentTitle(heading: string): string {
  return `Best MCP Servers for ${heading} — Independent Tests | SourceAudit`;
}

export const HOME_TITLE = "SourceAudit — Independent MCP Server Benchmark and Ratings";
export const SERVERS_TITLE = "Audited MCP Servers — Independent Benchmark | SourceAudit";
export const TASKS_TITLE = "MCP Tasks SourceAudit Tests — Independent Ratings";
export const METHODOLOGY_TITLE = "Methodology — How SourceAudit Scores MCP Servers";
export const ABOUT_TITLE = "About SourceAudit — Independent MCP Ratings, Maintainer and Policy";
export const REPORTS_TITLE = "SourceAudit Weekly Reports — Immutable MCP Audit Findings";
export const NOT_FOUND_TITLE = "Page not found — SourceAudit";

export function reportDocumentTitle(label: string, date: string): string {
  return `SourceAudit Weekly Report ${label} (${date}) — MCP Audit Findings`;
}
