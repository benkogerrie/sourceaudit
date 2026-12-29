import { isoDate, taskSlug } from "../routes";
import type { Report } from "../ratings";
import type { HistoryPoint } from "../history";
import { escapeHtml } from "./escape";
import { SITE_URL } from "./score";
import type { AuditIndex, GatedEndpoint, ScoredServer } from "./types";

export function canonicalUrl(path: string): string {
  if (path === "/") return SITE_URL + "/";
  return SITE_URL + path;
}

export function personNode() {
  return {
    "@type": "Person",
    "@id": `${SITE_URL}/#person`,
    name: "Robbie Höll",
    jobTitle: "AI Architect",
    url: `${SITE_URL}/about`,
  };
}

export function organizationNode() {
  return {
    "@type": "Organization",
    "@id": `${SITE_URL}/#organization`,
    name: "SourceAudit",
    url: SITE_URL,
    employee: { "@id": `${SITE_URL}/#person` },
  };
}

export function websiteNode() {
  return {
    "@type": "WebSite",
    "@id": `${SITE_URL}/#website`,
    name: "SourceAudit",
    url: SITE_URL,
    publisher: { "@id": `${SITE_URL}/#organization` },
  };
}

export function datasetNode(audit: AuditIndex, history: Record<string, HistoryPoint[]>) {
  const dates = Object.values(history)
    .flatMap((points) => points.map((p) => p.date))
    .sort();
  const modified = isoDate(audit.audit.finished_at || audit.audit.started_at);
  const files = [
    "/api/v1/scores.json",
    "/api/v1/evidence.json",
    "/api/v1/ratings.json",
    "/api/v1/tasks.json",
    "/api/v1/history.json",
  ];
  return {
    "@type": "Dataset",
    "@id": `${SITE_URL}/#dataset`,
    name: "SourceAudit MCP Server Benchmark",
    description: audit.audit.tagline,
    url: SITE_URL + "/",
    creator: { "@id": `${SITE_URL}/#person` },
    temporalCoverage: dates.length ? `${dates[0]}/${dates.at(-1)}` : isoDate(audit.audit.started_at),
    dateModified: modified,
    distribution: files.map((path) => ({
      "@type": "DataDownload",
      encodingFormat: "application/json",
      contentUrl: SITE_URL + path,
    })),
  };
}

export function mcpApiNode() {
  return {
    "@type": ["WebAPI", "SoftwareApplication"],
    "@id": `${SITE_URL}/mcp#api`,
    name: "SourceAudit MCP",
    url: `${SITE_URL}/mcp`,
    description:
      "Read-only Model Context Protocol endpoint for published SourceAudit scores, task ratings and official lookups.",
    documentation: `${SITE_URL}/llms.txt`,
    applicationCategory: "DeveloperApplication",
    operatingSystem: "Any",
  };
}

export function breadcrumbList(items: { name: string; path: string }[]) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: item.name,
      item: canonicalUrl(item.path),
    })),
  };
}

export function itemList(name: string, items: { name: string; path: string }[]) {
  return {
    "@type": "ItemList",
    name,
    numberOfItems: items.length,
    itemListElement: items.map((item, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: item.name,
      url: canonicalUrl(item.path),
    })),
  };
}

function jsonLdTag(nodes: unknown[]): string {
  return nodes
    .map(
      (node) =>
        `<script type="application/ld+json">${JSON.stringify(node).replaceAll("<", "\\u003c")}</script>`,
    )
    .join("\n  ");
}

export function articleNode(opts: {
  headline: string;
  description: string;
  path: string;
  datePublished: string;
  dateModified: string;
}) {
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: opts.headline,
    description: opts.description,
    datePublished: opts.datePublished,
    dateModified: opts.dateModified,
    author: {
      "@type": "Person",
      name: "Robbie Höll",
      jobTitle: "AI Architect",
      url: `${SITE_URL}/about`,
    },
    publisher: {
      "@type": "Organization",
      name: "SourceAudit",
      url: SITE_URL,
    },
    image: `${SITE_URL}/og.png`,
    mainEntityOfPage: canonicalUrl(opts.path),
  };
}

export function head(opts: {
  title: string;
  description: string;
  path: string;
  extra?: string;
  noindex?: boolean;
  jsonLd?: unknown[];
  ogType?: string;
}): string {
  const url = canonicalUrl(opts.path);
  const robots = opts.noindex ? "noindex,follow" : "index,follow";
  const ld = opts.jsonLd?.length ? jsonLdTag(opts.jsonLd) : "";
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(opts.title)}</title>
  <meta name="description" content="${escapeHtml(opts.description)}" />
  <meta name="theme-color" content="#161410" />
  <link rel="icon" href="/favicon.ico" sizes="any" />
  <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
  <link rel="canonical" href="${escapeHtml(url)}" />
  <link rel="alternate" type="application/atom+xml" title="SourceAudit weekly reports" href="${SITE_URL}/reports/feed.xml" />
  <meta property="og:title" content="${escapeHtml(opts.title)}" />
  <meta property="og:description" content="${escapeHtml(opts.description)}" />
  <meta property="og:type" content="${escapeHtml(opts.ogType ?? "website")}" />
  <meta property="og:url" content="${escapeHtml(url)}" />
  <meta property="og:site_name" content="SourceAudit" />
  <meta property="og:image" content="${SITE_URL}/og.png" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content="SourceAudit — Independent MCP Server Benchmark" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(opts.title)}" />
  <meta name="twitter:description" content="${escapeHtml(opts.description)}" />
  <meta name="twitter:image" content="${SITE_URL}/og.png" />
  <meta name="robots" content="${robots}" />
  ${ld}
  ${opts.extra ?? ""}
</head>
`;
}

export function homeJsonLd(audit: AuditIndex, history: Record<string, HistoryPoint[]>) {
  return [personNode(), organizationNode(), websiteNode(), datasetNode(audit, history), mcpApiNode()];
}

export function scoredDescription(s: ScoredServer, date: string): string {
  return `${s.name} (${s.slug}) scored ${s.score}/100 (grade ${s.grade}) in the SourceAudit MCP audit on ${date}. Five pillars: factual, unknown-input, honesty, tokens and speed.`;
}

export function gatedDescription(g: GatedEndpoint, date: string): string {
  const http = g.http_status != null ? ` HTTP ${g.http_status}.` : "";
  return `${g.name} (${g.slug}) was probed in the SourceAudit MCP run on ${date} and was not given a 0–100 score. ${g.status_label}.${http}`;
}

export function taskPageDescription(taskId: string, heading: string, date: string, n: number): string {
  return `Independent SourceAudit tests for ${heading} (task ${taskId}) on ${date}. ${n} source${n === 1 ? "" : "s"} measured.`;
}

export function sitemapXml(urls: { path: string; lastmod: string }[]): string {
  const body = urls
    .map(
      (u) =>
        `  <url><loc>${escapeHtml(canonicalUrl(u.path))}</loc><lastmod>${escapeHtml(isoDate(u.lastmod))}</lastmod></url>`,
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${body}
</urlset>
`;
}

export function hashRedirects(audit: AuditIndex, ratings: Report[]): Record<string, string> {
  const map: Record<string, string> = {
    ratings: "/tasks",
    comparisons: "/tasks",
    "board-h": "/servers",
    "gated-h": "/servers",
    depth: "/methodology#depth",
  };
  for (const s of audit.servers) map[s.slug] = "/servers/" + s.slug;
  for (const g of audit.unreachable_or_gated) map[g.slug] = "/servers/" + g.slug;
  for (const r of ratings) {
    map["rating-" + r.slug] = "/tasks/" + taskSlug(r.task) + "#source-" + r.slug;
    map["pair-" + r.task] = "/tasks/" + taskSlug(r.task) + "#comparison";
  }
  return map;
}
