import { scorePilot } from "../src/engine/score.ts";
import { loadHistory, trend } from "../src/history.ts";
import assert from "node:assert/strict";
import { readFileSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";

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
  cfdocs: { score: 88, grade: "B" },
  rules: { score: 85, grade: "B" },
  sidetrip_countries: { score: 81, grade: "B" },
  astro: { score: 72, grade: "C" },
  context7: { score: 72, grade: "C" },
  aws: { score: 70, grade: "C" },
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
mustExist("llms.txt");
mustExist("favicon.svg");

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
    assert.equal(Object.keys(points.at(-1).pillars).length, 5);
  } else assert.equal(receipt.score, null);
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
  if (s.score !== exp.score || s.grade !== exp.grade) {
    fail(`${slug}: got ${s.grade} ${s.score}, expected ${exp.grade} ${exp.score}`);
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
if (!scores.servers.find((s) => s.slug === "astro")?.flags.includes("unrelated_unknown_results")) {
  fail("astro must flag unrelated_unknown_results");
}
if (!scores.servers.find((s) => s.slug === "aws")?.flags.includes("unrelated_unknown_results")) {
  fail("aws must flag unrelated_unknown_results");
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
if (!html.includes("Robbie Höll")) fail("index missing maintainer");
if (!html.includes("d up")) fail("index missing live server");
if (!html.includes("Unreachable")) fail("index missing gated section");

const method = readFileSync(join(dist, "methodology.html"), "utf8");
if (!method.includes("scripts/pilot.py")) fail("methodology missing pilot.py");
if (!method.includes("Factual Accuracy")) fail("methodology missing pillars");

const llms = readFileSync(join(dist, "llms.txt"), "utf8");
if (!llms.includes("/api/v1/scores.json")) fail("llms.txt missing scores endpoint");
if (!llms.includes("sourceaudit.org")) fail("llms.txt missing domain");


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
const homepage=readFileSync(join(dist,"index.html"),"utf8");
for(const r of ratings){
  const s=catalog.sources.find(x=>x.slug===r.slug);
  assert.equal(s.id,r.task);
  assert.ok(homepage.includes('id="rating-'+r.slug+'"'));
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
  assert.ok(homepage.includes('id="pair-'+item.task+'"'));
}
console.log("Verified paired tests for",paired.length,"tasks");
