import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { onRequest } from "../functions/mcp.ts";

const env = { ASSETS: { async fetch(req) {
  const path = new URL(req.url).pathname;
  assert.match(path, /^\/api\/v1\/(scores|comparisons|comparisons\/[a-z0-9_-]+|ratings|tasks|official|legal|law\/[a-z0-9]+\/[a-zA-Z0-9_-]+|server\/[a-z0-9_-]+)\.json$/);
  return new Response(await readFile("dist" + path));
}}};
const scores = JSON.parse(await readFile("dist/api/v1/scores.json"));
const [first, second] = scores.servers;
const endpoint = "https://sourceaudit.org/mcp";
function post(body, headers = {}, bindings = env) {
  const request = new Request(endpoint, {method:"POST", headers:{
    "Content-Type":"application/json", Accept:"application/json, text/event-stream", ...headers,
  }, body:JSON.stringify({jsonrpc:"2.0", ...body})});
  return onRequest({request,env:bindings});
}
async function rpc(method,params) {
  const response = await post({method,params,id:0});
  assert.equal(response.status,200);
  const msg = await response.json();
  assert.equal(msg.id,0);
  assert.equal(msg.jsonrpc,"2.0");
  return msg;
}
async function invoke(name,args) {
  const {result} = await rpc("tools/call",{name,arguments:args});
  assert.equal(result.isError,false);
  return JSON.parse(result.content[0].text);
}

test("initialize, notification, tools and transport guards",async () => {
  const protocolVersion = "2025-06-18";
  const {result} = await rpc("initialize",{protocolVersion,capabilities:{},clientInfo:{name:"test",version:"1"}});
  assert.equal(result.protocolVersion,protocolVersion);
  assert.deepEqual(result.capabilities,{tools:{}});
  assert.equal((await post({method:"notifications/initialized"})).status,202);
  const tools = (await rpc("tools/list")).result.tools;
  assert.equal(tools.length,13);
  assert.ok(tools.every(t => t.annotations.readOnlyHint && !t.inputSchema.additionalProperties));
  assert.equal((await onRequest({request:new Request(endpoint),env})).status,405);
  assert.equal((await post({}, {Origin:"https://example.org"})).status,403);
  assert.equal((await post({}, {"MCP-Protocol-Version":"bad"})).status,400);
  assert.equal((await rpc("write")).error.code,-32601);
});

test("tools read actual build artifacts",async () => {
  const list = await invoke("list_audited_sources",{category:first.category,min_score:first.score,limit:1});
  assert.deepEqual(list.sources.map(s=>s.slug),[first.slug]);
  const receipt = await invoke("get_source_audit",{slug:first.slug});
  const detail = JSON.parse(await readFile(`dist/api/v1/server/${first.slug}.json`));
  assert.deepEqual(receipt.pillars,detail.pillars);
  assert.deepEqual(receipt.flags,first.flags);
  assert.ok(receipt.evidence.length);
  const method = await invoke("get_methodology",{});
  assert.deepEqual(method.weights,scores.audit.weights);
  assert.deepEqual(method.grades,scores.audit.grade_bands);
  if (second) {
    const slugs = [second.slug,first.slug];
    const compare = await invoke("compare_sources",{slugs});
    assert.deepEqual(compare.sources.map(s=>s.slug),slugs);
  }
});

test("no unrelated results or silent failures",async () => {
  for (const [name,args] of [
    ["list_audited_sources",{category:"zz-no-such-category"}],
    ["get_source_audit",{slug:"../scores"}],
    ["get_source_audit",{slug:"zz-no-such-source"}],
    ["compare_sources",{slugs:[first.slug,"zz-no-such-source"]}],
    ["compare_sources",{slugs:[first.slug]}],
    ["list_audited_sources",{limit:51}],
  ]) {
    const {result} = await rpc("tools/call",{name,arguments:args});
    assert.ok(result.isError);
    assert.match(result.content[0].text,/not found|Expected/);
  }
  assert.equal((await rpc("tools/call",{name:"delete"})).error.code,-32602);
  const res = await post({method:"tools/call",id:2,params:{name:"get_methodology"}},{},{});
  assert.equal((await res.json()).error.code,-32603);
});

test("task discovery, unsupported scope and malformed filters", async () => {
  const list = await invoke("list_tasks",{query:"geocode"});
  assert.deepEqual(list.tasks.map(t=>t.id),["geocode_place"]);
  const unsupported = await invoke("recommend_source",{
    task:"Verify inspection company accreditation",jurisdiction:"NL",require_primary_source:true,
  });
  assert.equal(unsupported.status,"unsupported");
  assert.ok(!unsupported.recommendation);
  const mismatch = await invoke("recommend_source",{task:"sec_company",jurisdiction:"NL"});
  assert.equal(mismatch.status,"no_match");
  const invalid = await rpc("tools/call",{name:"recommend_source",arguments:{task:"population",require_current_data:"yes"}});
  assert.equal(invalid.result.isError,true);
});

test("official lookups reject URLs and never silently substitute a different record",async t=>{
  const data = JSON.parse(await readFile("dist/api/v1/official.json"));
  const catalog = JSON.parse(await readFile("dist/api/v1/tasks.json"));
  t.mock.method(Date,"now",()=>Date.parse(data.started_at)+3600000);
  const network=t.mock.method(globalThis,"fetch",async()=>{throw Error("offline")});
  for (const row of data.sources) {
    const task=row.id;
    const s=catalog.sources.find(x=>x.id===task);
    const selection=await invoke("recommend_source",{task,jurisdiction:s.jurisdiction,require_primary_source:true});
    assert.equal(selection.status,row.checks.every(c=>c.ok)?"matched":"no_match");
    if (selection.status==="matched"){
      assert.equal(selection.recommendation.score,null);
      assert.equal(selection.recommendation.tool,"lookup_official");
      const hit=await invoke("lookup_official",s.example_arguments);
      assert.equal(hit.mode,"snapshot");
      assert.deepEqual(hit.record,row.checks[0].record);
    }
    const before=network.mock.callCount();
    assert.ok((await rpc("tools/call",{name:"lookup_official",arguments:{task,key:"https://example.org"}})).result.isError);
    assert.equal(network.mock.callCount(),before);
  }
  const bad=await rpc("tools/call",{name:"lookup_official",arguments:{task:"nl_law",key:"BWBR9999999"}});
  assert.ok(bad.result.isError);
  const wrong=await invoke("recommend_source",{task:"nl_law",jurisdiction:"US"});
  assert.equal(wrong.status,"no_match");
});

test("legal texts preserve closing provisions and selected case links",async()=>{
  const coverage=await invoke("list_legal_coverage",{});
  assert.equal(coverage.cases.length,9);
  for(const [code,article,tail] of [
    ["bw6","162",/rekening komt\.$/],["awb","6:7",/zes weken\.$/],
    ["gdpr","82",/Article 79\(2\)\.$/],["usc17","107",/above factors\.$/]
  ]){
    const row=await invoke("get_legal_article",{code,article});
    assert.match(row.text,tail);
    assert.ok(row.edition);
    for(const case_id of row.cases){
      const c=await invoke("analyze_case",{case_id});
      assert.ok(c.related.includes(code+"/"+article));
      assert.ok(c.holding&&c.limit&&c.pinpoint&&c.url.startsWith("https://"));
    }
  }
});

test("unspecified facts remain unknown and screens never decide liability",async()=>{
  for(const {id:issue} of (await invoke("list_legal_coverage",{})).issues){
    const empty=await invoke("assess_applicability",{issue});
    assert.equal(empty.status,"incomplete");
    const facts=Object.fromEntries(empty.missing.map(q=>[q.key,false]));
    const all=await invoke("assess_applicability",{issue,facts});
    assert.equal(all.status,"requires_legal_review");
    assert.equal(all.analysis.length,empty.missing.length);
  }
  const check=await invoke("assess_applicability",{issue:"eu_privacy",facts:{harm:false}});
  assert.match(check.analysis[0].implication,/insufficient/);
  assert.ok(check.missing.some(x=>x.key==="cause"));
  for(const [name,args] of [
    ["get_legal_article",{code:"usc05",article:"3598"}],
    ["get_legal_article",{code:"gdpr",article:"../82"}],
    ["get_legal_article",{code:"awb",article:"6_7"}],
    ["analyze_case",{case_id:"unknown"}],
    ["assess_applicability",{issue:"us_fair_use",facts:{harm:true}}],
    ["assess_applicability",{issue:"eu_privacy",facts:{cause:"false"}}]
  ])assert.equal((await rpc("tools/call",{name,arguments:args})).result.isError,true);
});

test("task ratings keep all candidates and separate publisher checks",async()=>{
  const {ratings}=JSON.parse(await readFile("dist/api/v1/ratings.json"));
  for(const task of ["geocode_place","nl_judgment","ny_entity","company_search"]){
    const response=await invoke("get_task_ratings",{task});
    assert.deepEqual(response.ratings,ratings.filter(r=>r.task===task));
    if(task==="geocode_place")assert.equal(response.ratings.length,2);
    for(const r of response.ratings){
      assert.ok(!("score" in r));
      if(r.kind==="official")assert.notEqual(r.outcome,"probe_pass");
    }
  }
  for(const task of ["","unknown_task","../tasks",null]){
    assert.equal((await rpc("tools/call",{name:"get_task_ratings",arguments:{task}})).result.isError,true);
  }
});

test("every comparison is bound to an exact task and excludes duplicate operators",async()=>{
  const index=JSON.parse(await readFile("dist/api/v1/comparisons.json"));
  for(const item of index){
    const row=await invoke("compare_task_sources",{task:item.task});
    assert.equal(row.task,item.task);
    assert.equal(row.cases.length,2);
    assert.ok(row.sources.length>=3);
    const operators=new Set(row.sources.filter(s=>s.complete&&!s.archive&&s.operator!=="specialist").map(s=>s.operator));
    assert.equal(operators.size,item.completed_operators);
    assert.equal(row.coverage,operators.size>=3?"three_or_more":"limited");
  }
  for(const task of ["../tasks","__proto__","unknown",null]){
    assert.equal((await rpc("tools/call",{name:"compare_task_sources",arguments:{task}})).result.isError,true);
  }
});
