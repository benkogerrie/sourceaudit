import { gradeFor, scorePilot } from "../src/engine/score.ts";
import { loadHistory, trend } from "../src/history.ts";
import { taskSlug } from "../src/routes.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { extname, join, relative } from "node:path";

const dist = join(process.cwd(), "dist");
const fail = (msg) => {
  console.error(`verify-dist: ${msg}`);
  process.exit(1);
};

const EXPECTED_SCORES = {
  packages: { score: 99, grade: "A" },
  deepwiki: { score: 97, grade: "A" },
  dogoda: { score: 96, grade: "A" },
  mslearn: { score: 96, grade: "A" },
  groundrules: { score: 95, grade: "A" },
  nbp: { score: 94, grade: "A" },
  regulations_ai: { score: 94, grade: "A" },
  sidetrip_weather: { score: 94, grade: "A" },
  countrystats: { score: 93, grade: "A" },
  hf: { score: 93, grade: "A" },
  papers: { score: 90, grade: "A" },
  cfdocs: { score: 85, grade: "B" },
  rules: { score: 85, grade: "B" },
  sidetrip_countries: { score: 81, grade: "B" },
  astro: { score: 93, grade: "A" },
  context7: { score: 72, grade: "C" },
  aws: { score: 89, grade: "B" },
  greyridge: { score: 67, grade: "D" },
  gitmcp: { score: 50, grade: "F" },
};

const EXPECTED_GATED = [
  "exa",
  "firecrawl",
  "sancera",
  "beefi",
  "knowra",
  "dynamicfeed",
  "eurocomply",
  "frtracker",
  "agent-reference",
];

function mustExist(rel) {
  const p = join(dist, rel);
  if (!existsSync(p)) fail(`missing ${rel}`);
  if (statSync(p).size < 8) fail(`empty ${rel}`);
  return p;
}

function json(rel) {
  const p = mustExist(rel);
  try {
    return JSON.parse(readFileSync(p, "utf8"));
  } catch (err) {
    fail(`invalid JSON ${rel}: ${err.message}`);
  }
}

mustExist("index.html");
mustExist("methodology.html");
mustExist("servers.html");
mustExist("tasks.html");
mustExist("about.html");
mustExist("reports.html");
mustExist("404.html");
mustExist("llms.txt");
mustExist("llms-full.txt");
mustExist("favicon.svg");
mustExist("favicon.ico");
mustExist("og.png");
mustExist("sitemap.xml");
mustExist("robots.txt");
mustExist("server.json");
mustExist("mcp/server-card");
mustExist(".well-known/mcp/server-card.json");
mustExist(".well-known/ai-catalog.json");
mustExist("reports/feed.xml");

const current = json("api/v1/scores.json");
const evidence = json("api/v1/evidence.json");

const history = json("api/v1/history.json").servers;
assert.deepEqual(history, {...loadHistory(process.cwd()).servers});
assert.equal(current.summary.tested, evidence.servers.length + current.unreachable_or_gated.length);
for (const s of [...current.servers, ...current.unreachable_or_gated]) {
  const receipt = json(`api/v1/server/${s.slug}.json`);
  const points = history[s.slug];
  assert.equal(points.at(-1).score, s.score ?? null);
  assert.deepEqual(receipt.trend, trend(points));
  if (s.grade) {
    const svg = readFileSync(mustExist(`badge/${s.slug}.svg`), "utf8");
    assert.ok(svg.includes(s.grade));
    const tested = json("api/v1/depth.json").servers.find((d) => d.server === s.slug)?.summary;
    assert.ok(tested && tested.correct + tested.wrong + tested.no_answer >= 30, `${s.slug} has a letter without a depth test`);
  } else if (s.pillars) assert.ok(readFileSync(mustExist(`badge/${s.slug}.svg`), "utf8").includes("Not graded"));
  if (s.pillars) assert.equal(Object.keys(points.at(-1).pillars).length, 5);
  else assert.equal(receipt.score, null);
}
const scores = scorePilot(json("data/pilot-2026-12-27.json"));
if (scores.summary.tested !== 28) fail(`tested=${scores.summary.tested}, expected 28`);
if (scores.summary.live !== 19) fail(`live=${scores.summary.live}, expected 19`);
if (scores.summary.failed_or_gated !== 9) fail(`gated=${scores.summary.failed_or_gated}, expected 9`);
if (scores.summary.live_calls !== 40) fail(`live_calls=${scores.summary.live_calls}, expected 40`);
if (scores.servers.length !== 19) fail("scores.servers length");
if (scores.unreachable_or_gated.length !== 9) fail("unreachable length");

for (const [slug, exp] of Object.entries(EXPECTED_SCORES)) {
  const s = scores.servers.find((x) => x.slug === slug);
  if (!s) fail(`missing scored slug ${slug}`);
  if (s.score !== exp.score || gradeFor(s.score) !== exp.grade) {
    fail(`${slug}: got ${gradeFor(s.score)} ${s.score}, expected ${exp.grade} ${exp.score}`);
  }

}
if (!scores.servers.find((s) => s.slug === "gitmcp")?.flags.includes("silent_false_negative")) {
  fail("gitmcp must flag silent_false_negative");
}
if (!scores.servers.find((s) => s.slug === "cfdocs")?.flags.includes("token_bloat_response")) {
  fail("cfdocs must flag token_bloat_response");
}
if (!scores.servers.find((s) => s.slug === "rules")?.flags.includes("token_bloat_response")) {
  fail("rules must flag token_bloat_response");
}
if (!scores.servers.find((s) => s.slug === "hf")?.flags.includes("token_bloat_schema")) {
  fail("hf must flag token_bloat_schema");
}
if (scores.servers.find((s) => s.slug === "astro")?.pillars.unknown.score !== null) {
  fail("astro searches documentation, so unknown input must not apply");
}
if (scores.servers.find((s) => s.slug === "aws")?.pillars.unknown.score !== null) {
  fail("aws searches documentation, so unknown input must not apply");
}
if (!scores.servers.find((s) => s.slug === "context7")?.flags.includes("unrelated_unknown_results")) {
  fail("context7 must flag unrelated_unknown_results");
}
if (!scores.servers.find((s) => s.slug === "greyridge")?.flags.includes("non_working_upsell_stub")) {
  fail("greyridge must flag non_working_upsell_stub");
}

for (const slug of EXPECTED_GATED) {
  const g = scores.unreachable_or_gated.find((x) => x.slug === slug);
  if (!g) fail(`missing gated slug ${slug}`);


}

if (!evidence.ground_truth) fail("evidence missing ground_truth");
if (!Array.isArray(evidence.followup_checks)) fail("evidence missing followup_checks");

const html = readFileSync(join(dist, "index.html"), "utf8");
if (!html.includes("SourceAudit")) fail("index missing brand");
if (!html.includes("d up")) fail("index missing live server");
if (!html.includes("unscored")) fail("index missing unscored mention");
if (statSync(join(dist, "index.html")).size > 150_000) {
  fail(`homepage is ${statSync(join(dist, "index.html")).size} bytes, expected under 150KB`);
}

const method = readFileSync(join(dist, "methodology.html"), "utf8");
if (!method.includes("scripts/pilot.py")) fail("methodology missing pilot.py");
if (!method.includes("Factual Accuracy")) fail("methodology missing pillars");

const llms = readFileSync(join(dist, "llms.txt"), "utf8");
if (!llms.startsWith("# SourceAudit\n")) fail("llms.txt must start with '# SourceAudit'");
if (!llms.includes("\n> ")) fail("llms.txt missing blockquote");
if (!llms.includes("/api/v1/scores.json")) fail("llms.txt missing scores endpoint");
if (!llms.includes("sourceaudit.org")) fail("llms.txt missing domain");
if (!llms.includes("/llms-full.txt")) fail("llms.txt missing llms-full.txt");
if (!llms.includes("org.sourceaudit/sourceaudit")) fail("llms.txt missing registry name");
const llmsFull = readFileSync(join(dist, "llms-full.txt"), "utf8");
if (!llmsFull.includes("org.sourceaudit/sourceaudit")) fail("llms-full.txt missing registry name");


const catalog = json("api/v1/tasks.json");
assert.equal(catalog.as_of,current.audit.started_at);
const official=json("api/v1/official.json");
assert.equal(official.started_at,catalog.official_as_of);
assert.equal(catalog.sources.length,official.sources.length+JSON.parse(readFileSync("probes/registry.json","utf8")).servers.length);
for (const s of catalog.sources) {
  assert.ok(s.passed <= s.checks && s.successful_days <= s.observations && s.observations <= 30);
  if (s.kind==="official") {
    const receipt=json(s.receipt.slice(1));
    assert.equal(s.score,null);
    assert.equal(receipt.source.id,s.id);
    assert.equal(receipt.probes.length,2);
    assert.equal(s.reasons.length===0,receipt.probes.every(c=>c.ok));
    continue;
  }
  if (!s.reasons.length) {
    const receipt = json(s.receipt.slice(1));
    assert.equal(receipt.url,s.endpoint);
    assert.ok(receipt.tool_names.includes(s.tool));
    assert.equal(receipt.score,s.score);
    assert.ok(s.example_arguments && s.successful_days > 0);
  }
}
assert.ok(llms.includes("recommend_source") && html.includes('id="pick"'));
console.log("verify-dist: ok — baseline, history, task catalog and receipts valid");

const law=json("api/v1/legal.json");
const counts={bw3:307,bw6:339,aw:157,awb:551,gdpr:99,aia:113,usc05:1125,usc17:150};
assert.equal(law.collections.length,Object.keys(counts).length);
for(const {code,articles,url,edition} of law.collections){
  assert.equal(new Set(articles).size,counts[code]);
  for(const article of articles){
    const row=json("api/v1/law/"+code+"/"+article.replace(":","_")+".json");
    assert.equal(row.code,code);
    assert.equal(row.article,article);
    assert.equal(row.edition,edition);
    assert.equal(row.source.split("#")[0],url);
    assert.ok(row.text.trim());
  }
}
console.log("Verified legal texts and edition references");

const {ratings}=json("api/v1/ratings.json");
assert.equal(ratings.length,catalog.sources.length);
assert.equal(new Set(ratings.map(r=>r.slug)).size,ratings.length);
for(const r of ratings){
  const s=catalog.sources.find(x=>x.slug===r.slug);
  assert.equal(s.id,r.task);
  const taskPage = readFileSync(join(dist, "tasks", taskSlug(r.task) + ".html"), "utf8");
  assert.ok(taskPage.includes('id="source-'+r.slug+'"'));
  mustExist(new URL(r.evidence_url).pathname.slice(1));
  assert.equal(r.observations,new Set(r.days.map(d=>d.date)).size);
  assert.equal(r.successful_days,r.days.filter(d=>d.ok).length);
  assert.equal(r.passed,r.days.reduce((n,d)=>n+d.passed,0));
  assert.equal(r.checks,r.days.reduce((n,d)=>n+d.checks,0));
  assert.equal(r.evidence,r.observations<7?"limited":"repeated");
  assert.equal(Date.parse(r.default_expires_at)-Date.parse(s.checked_at),48*3600000);
  if(!s.reasons.length){
    assert.equal(r.outcome,s.kind==="official"?"retrieval_pass":"probe_pass");
    assert.ok(r.days.at(-1).ok);
    assert.equal(r.days.at(-1).date,s.checked_at.slice(0,10));
  } else assert.ok(["not_qualified","unrated"].includes(r.outcome));
}
console.log("Verified",ratings.length,"task reports");

const paired=json("api/v1/comparisons.json");
assert.deepEqual(paired.map(p=>p.task),[...new Set(ratings.map(r=>r.task))].sort());
for(const item of paired){
  const pair=json(item.path.slice(1));
  assert.equal(pair.task,item.task);
  assert.equal(pair.sources.length,item.channels);
  assert.equal(pair.completed_operators,item.completed_operators);
  const taskPage = readFileSync(join(dist, "tasks", taskSlug(item.task) + ".html"), "utf8");
  assert.ok(taskPage.includes('id="comparison"'));
}
console.log("Verified paired tests for",paired.length,"tasks");

function walkHtml(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walkHtml(p, acc);
    else if (extname(name) === ".html") acc.push(p);
  }
  return acc;
}

function attr(html, name) {
  const m = html.match(new RegExp(`<meta[^>]+(?:name|property)="${name}"[^>]+content="([^"]*)"`, "i"))
    || html.match(new RegExp(`<meta[^>]+content="([^"]*)"[^>]+(?:name|property)="${name}"`, "i"));
  return m?.[1] ?? null;
}

function tag(html, name) {
  const m = html.match(new RegExp(`<${name}[^>]*>([^<]*)</${name}>`, "i"));
  return m?.[1] ?? null;
}

function canonicalPath(html) {
  const m = html.match(/<link rel="canonical" href="([^"]+)"/);
  if (!m) return null;
  const url = new URL(m[1]);
  return url.pathname;
}

const pages = walkHtml(dist);
const titles = new Map();
const descriptions = new Map();
const canonicals = new Map();
const indexable = [];
for (const file of pages) {
  const body = readFileSync(file, "utf8");
  const title = tag(body, "title");
  const description = attr(body, "description");
  const canonical = canonicalPath(body);
  const rel = relative(dist, file).replaceAll("\\", "/");
  if (!title) fail(`${rel} missing title`);
  if (!description) fail(`${rel} missing description`);
  if (!canonical) fail(`${rel} missing canonical`);
  if (titles.has(title)) fail(`duplicate title "${title}" (${titles.get(title)} and ${rel})`);
  titles.set(title, rel);
  if (descriptions.has(description)) fail(`duplicate description on ${descriptions.get(description)} and ${rel}`);
  descriptions.set(description, rel);
  if (canonicals.has(canonical)) fail(`duplicate canonical ${canonical}`);
  canonicals.set(canonical, rel);
  if (!body.includes('property="og:url"') || !body.includes('property="og:site_name"')) fail(`${rel} missing og:url or og:site_name`);
  if (!body.includes('property="og:image"') || !body.includes("/og.png")) fail(`${rel} missing og:image`);
  if (!body.includes('name="twitter:card"') || !body.includes("summary_large_image")) fail(`${rel} missing twitter card`);
  if (!body.includes("/favicon.ico")) fail(`${rel} missing favicon.ico`);
  const ldBlocks = [...body.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  for (const block of ldBlocks) {
    let parsed;
    try { parsed = JSON.parse(block[1]); }
    catch (err) { fail(`${rel} invalid JSON-LD: ${err.message}`); }
    const types = [].concat(parsed["@type"] ?? []);
    if (!types.length) fail(`${rel} JSON-LD missing @type`);
    const blob = JSON.stringify(parsed);
    if (blob.includes("AggregateRating") || blob.includes('"@type":"Review"')) fail(`${rel} must not use AggregateRating/Review`);
  }
  const robots = attr(body, "robots") ?? "";
  if (!robots.includes("noindex")) indexable.push({ rel, canonical, body, file });
  if (rel === "404.html" && !robots.includes("noindex")) fail("404.html must be noindex");
}

const sitemap = readFileSync(join(dist, "sitemap.xml"), "utf8");
const loc = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
const lastmod = [...sitemap.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)].map((m) => m[1]);
if (loc.length !== lastmod.length) fail("sitemap loc/lastmod mismatch");
if (lastmod.some((d) => !/^\d{4}-\d{2}-\d{2}/.test(d))) fail("sitemap lastmod is not a real date");
if (lastmod.some((d) => d.slice(0, 10) > current.audit.started_at.slice(0, 10) && d.slice(0, 10) > catalog.as_of.slice(0, 10))) {
  fail("sitemap lastmod is after the published measurement dates");
}
const sitemapSet = new Set(loc);
for (const page of indexable) {
  if (!sitemapSet.has(page.canonical)) fail(`sitemap missing ${page.canonical}`);
}
for (const path of loc) {
  if (![...canonicals.keys()].includes(path)) fail(`sitemap extra ${path}`);
}
if (sitemapSet.has("/404") || sitemap.includes("404.html")) fail("sitemap must not list the 404 page");

const robotsTxt = readFileSync(join(dist, "robots.txt"), "utf8");
if (!robotsTxt.includes("https://sourceaudit.org/sitemap.xml")) fail("robots.txt must point at sitemap.xml");
if (/Sitemap:\s*https:\/\/sourceaudit.org\/llms\.txt/.test(robotsTxt)) fail("robots.txt still declares llms.txt as sitemap");

const knownVirtual = new Set(["/mcp"]);
function distFileFor(pathname) {
  if (pathname === "/") return join(dist, "index.html");
  const clean = pathname.replace(/\/$/, "");
  const candidates = [
    join(dist, clean.slice(1) + ".html"),
    join(dist, clean.slice(1), "index.html"),
    join(dist, clean.slice(1)),
  ];
  return candidates.find((p) => existsSync(p));
}
for (const page of [...indexable, { rel: "404.html", body: readFileSync(join(dist, "404.html"), "utf8") }]) {
  const hrefs = [...page.body.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
  for (const href of hrefs) {
    if (href.startsWith("http") || href.startsWith("mailto:") || href.startsWith("//") || href.startsWith("#")) continue;
    const url = new URL(href, "https://sourceaudit.org/");
    if (knownVirtual.has(url.pathname)) continue;
    if (!distFileFor(url.pathname)) fail(`${page.rel} broken internal link ${href}`);
  }
}

for (const s of current.servers) {
  mustExist(`servers/${s.slug}.html`);
  const page = readFileSync(join(dist, `servers/${s.slug}.html`), "utf8");
  assert.ok(page.includes(`${s.score}/100`));
  assert.ok(page.includes(s.grade ? `Grade ${s.grade}` : "Not graded"));
}
for (const g of current.unreachable_or_gated) {
  mustExist(`servers/${g.slug}.html`);
  const page = readFileSync(join(dist, `servers/${g.slug}.html`), "utf8");
  assert.ok(page.includes("Not scored"));
  assert.ok(!page.includes("received a SourceAudit composite of"));
}

const redirects = existsSync(join(dist, "_redirects")) ? readFileSync(join(dist, "_redirects"), "utf8") : "";
for (const line of redirects.split("\n")) {
  const text = line.replace(/#.*/g, "").trim();
  if (!text) continue;
  const [from, to] = text.split(/\s+/);
  if (!from || !to) continue;
  const a = from.replace(/\/$/, "");
  const b = to.replace(/\.html$/, "").replace(/\/$/, "");
  if (a === b) fail(`_redirects maps ${from} to its own HTML (${to})`);
}

for (const file of pages) {
  const body = readFileSync(file, "utf8");
  if (/>Permalink</.test(body)) fail(`${relative(dist, file)} still has generic Permalink link text`);
  if (/>JSON receipt</.test(body)) fail(`${relative(dist, file)} still has generic JSON receipt link text`);
  if (/>\s*badge\s*</i.test(body)) fail(`${relative(dist, file)} still has generic badge link text`);
}

assert.ok(html.includes("Independent MCP"));
assert.ok(method.includes("canonical") || method.includes("og:url"));
console.log("Verified SEO: unique titles/descriptions/canonicals, JSON-LD, sitemap, 404, redirects");

if (!sitemapSet.has("/about")) fail("sitemap missing /about");
if (!sitemapSet.has("/reports")) fail("sitemap missing /reports");
if (!sitemapSet.has("/findings")) fail("sitemap missing /findings");
const findingsJson = json("api/v1/findings.json");
const findingsPage = readFileSync(mustExist("findings.html"), "utf8");
if (!findingsPage.includes(`datetime="${findingsJson.published_at}"`)) fail("findings missing publication time");
for (const s of findingsJson.law.servers) for (const o of s.outdated) if (!findingsPage.includes(o.section)) fail(`findings missing ${o.section}`);
const reportLocs = loc.filter((p) => /^\/reports\/\d{4}-w\d{2}$/.test(p));
if (!reportLocs.length) fail("sitemap missing weekly report URLs");
for (const path of reportLocs) {
  mustExist(path.slice(1) + ".html");
}

const about = readFileSync(join(dist, "about.html"), "utf8");
for (const page of [html, about, method]) if (/Robbie Höll|AI Architect/.test(page)) fail("personal name on a public page");
if (!about.includes("cannot buy")) fail("about missing independence policy");
if (!about.toLowerCase().includes("license to be announced")) fail("about missing license placeholder");
if (!about.includes("github.com/benkogerrie/sourceaudit/issues")) fail("about missing dispute process");
const GLAMA_HREF = "https://glama.ai/mcp/connectors/org.sourceaudit/sourceaudit";
if (!about.includes(`href="${GLAMA_HREF}"`)) fail("about missing Glama listing href");
if (!html.includes(`href="${GLAMA_HREF}"`)) fail("index missing Glama listing href");
if (!about.includes("<h2>Listings</h2>")) fail("about missing Listings heading");
if (/<img[^>]+glama/i.test(about) || /<img[^>]+glama/i.test(html)) fail("must not embed a Glama image");
if (/glama\.ai\/[^"']*badge/i.test(about) || /glama\.ai\/[^"']*badge/i.test(html)) fail("must not embed a Glama badge");

try {
  execFileSync("python3", ["-c", "import xml.etree.ElementTree as ET, sys; ET.parse(sys.argv[1])", join(dist, "reports/feed.xml")], { stdio: "pipe" });
} catch (err) {
  fail(`reports/feed.xml is not well-formed XML: ${err.message}`);
}
const feed = readFileSync(join(dist, "reports/feed.xml"), "utf8");
if (!feed.includes('xmlns="http://www.w3.org/2005/Atom"')) fail("feed missing Atom namespace");
if (!feed.includes("<entry>")) fail("feed missing entries");
if (!feed.includes("/reports/")) fail("feed missing report links");

let articleCount = 0;
for (const file of pages) {
  const rel = relative(dist, file).replaceAll("\\", "/");
  if (!/^reports\/\d{4}-w\d{2}\.html$/.test(rel)) continue;
  const body = readFileSync(file, "utf8");
  const blocks = [...body.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  const article = blocks.find((b) => b["@type"] === "Article");
  if (!article) fail(`${rel} missing Article JSON-LD`);
  if (!article.headline) fail(`${rel} Article missing headline`);
  if (!article.datePublished) fail(`${rel} Article missing datePublished`);
  if (!article.dateModified) fail(`${rel} Article missing dateModified`);
  if (article.author?.["@type"] !== "Organization" || article.author?.name !== "SourceAudit") fail(`${rel} Article author`);
  if (article.publisher?.["@type"] !== "Organization" || article.publisher?.name !== "SourceAudit") fail(`${rel} Article publisher`);
  if (!body.includes("How to cite")) fail(`${rel} missing cite line`);
  articleCount++;
}
if (articleCount !== reportLocs.length) fail(`Article JSON-LD on ${articleCount} reports, sitemap has ${reportLocs.length}`);

const pkg = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8"));
const registry = json("server.json");
assert.equal(registry.name, "org.sourceaudit/sourceaudit");
assert.equal(registry.version, pkg.version);
assert.equal(registry.$schema, "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json");
assert.equal(registry.remotes[0].type, "streamable-http");
assert.equal(registry.remotes[0].url, "https://sourceaudit.org/mcp");
assert.ok(registry.description.length <= 100);

const cardWellKnown = json(".well-known/mcp/server-card.json");
const cardMcp = JSON.parse(readFileSync(mustExist("mcp/server-card"), "utf8"));
assert.deepEqual(cardWellKnown, cardMcp);
assert.equal(cardWellKnown.$schema, "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json");
assert.equal(cardWellKnown.name, registry.name);
assert.equal(cardWellKnown.version, pkg.version);
assert.equal(cardWellKnown.remotes[0].type, "streamable-http");
assert.equal(cardWellKnown.remotes[0].url, "https://sourceaudit.org/mcp");

const aiCatalog = json(".well-known/ai-catalog.json");
assert.equal(aiCatalog.specVersion, "1.0");
const cardEntry = aiCatalog.entries.find((e) => e.type === "application/mcp-server-card+json");
if (!cardEntry) fail("ai-catalog.json missing mcp-server-card entry");
assert.equal(cardEntry.url, "https://sourceaudit.org/mcp/server-card");

const scoredPage = readFileSync(join(dist, "servers", current.servers[0].slug + ".html"), "utf8");
if (!scoredPage.includes(`/badge/${current.servers[0].slug}.svg`)) fail("server page missing badge snippet");
if (!scoredPage.includes("Embed this SourceAudit badge")) fail("server page missing badge heading");

console.log("Verified about, weekly reports, Atom feed, Article JSON-LD, llms.txt shape, discovery files");
