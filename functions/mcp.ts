import type {Report} from "../src/ratings";
import {editions, cases, issues, assess, notice} from "../src/legal";
import { providers,lookup,type Snapshot } from "../src/official";
import { filters, select, tasks, valid } from "../src/select";
import type { Catalog } from "../src/catalog";
import { PILLAR_LABELS, type PillarId, type ScoredServer } from "../src/engine/types";

type Assets = { fetch(request: Request): Promise<Response> };
type Context = { request: Request; env: { ASSETS: Assets } };
type Args = Record<string, unknown>;
type Scores = {
  audit: { started_at: string; weights: Record<PillarId, number>; grade_bands: Record<string,string> };
  servers: ScoredServer[];
  unreachable_or_gated: { slug: string }[];
};
const versions = ["2025-11-25", "2025-06-18", "2025-03-26"];
const slug = { type: "string", pattern: "^[a-z0-9_-]+$", maxLength: 100 };
function tool(name: string, description: string, properties: Args, required: string[] = []) {
  return { name, description, annotations: { readOnlyHint: true },
    inputSchema: { type: "object", properties, required, additionalProperties: false } };
}
const tools = [
  tool("compare_task_sources","Two matched tests for every channel of one exact list_tasks ID. Inspect operator coverage and limitations.",{task:slug},["task"]),
  tool("get_task_ratings","All measured sources for one exact list_tasks ID, including failed and unrated results. Historical evidence only.",{task:slug},["task"]),
  tool("list_legal_coverage","Available codes, case IDs and legal issue screens. Article numbers are strings.",{}),
  tool("get_legal_article","Full statutory text from one fixed edition. Examples bw6 162, awb 6:7, gdpr 82, usc17 107.",{
    code:{type:"string",enum:Object.keys(editions)},article:{type:"string",maxLength:24}
  },["code","article"]),
  tool("analyze_case","Selected decision by exact ID. Holding, pinpoint, limits and related provisions.",{case_id:{type:"string"}},["case_id"]),
  tool("assess_applicability","Call with issue alone for questions. Pass known boolean facts for conditional analysis. No verdict.",{
    issue:{type:"string",enum:issues.map(i=>i.id)},facts:{type:"object",additionalProperties:{type:"boolean"}}
  },["issue"]),
  tool("lookup_official","Read one official NL/EU/US record. Use a task ID and public key from recommend_source. Check retrieval mode and date.",{
    task:{type:"string",enum:providers.map(p=>p.id)},key:{type:"string",minLength:1,maxLength:64}
  },["task","key"]),
  tool("list_tasks", "Supported task IDs and scopes. Optional text filter.", {
    query: {type:"string",maxLength:80},
  }),
  tool("recommend_source", "Select an audited MCP tool by task ID or short English/Dutch task. Does not execute it. Check status and limitations.", {
    task:{type:"string",minLength:1,maxLength:250}, ...filters,
  }, ["task"]),
  tool("list_audited_sources", "Ranked scores. Exact category, default 10.", {
    category: { type: "string", minLength: 1 },
    min_score: { type: "number", minimum: 0, maximum: 100 },
    limit: { type: "integer", minimum: 1, maximum: 50 },
  }),
  tool("get_source_audit", "Pillars, flags and short evidence.", { slug }, ["slug"]),
  tool("compare_sources", "Compare 2–5 distinct scored sources.", {
    slugs: { type: "array", items: slug, minItems: 2, maxItems: 5, uniqueItems: true },
  }, ["slugs"]),
  tool("get_methodology", "Pillar definitions, weights and grades.", {}),
];

function object(v: unknown): v is Args {
  return !!v && typeof v === "object" && !Array.isArray(v);
}
function validSlug(v: unknown): v is string {
  return typeof v === "string" && v.length <= slug.maxLength && new RegExp(slug.pattern).test(v);
}
function result(value: unknown, isError = false) {
  return { content: [{ type: "text", text: isError ? String(value) : JSON.stringify(value) }], isError };
}
const invalid = (message: string) => result(message, true);

function compact(s: ScoredServer) {
  const {slug, name, category, grade, grade_note, score} = s;
  const pillars = Object.fromEntries(Object.entries(s.pillars).map(([id,p]) => [id, p.score]));
  return {slug, name, category, score, grade, grade_note, pillars};
}

async function call(ctx: Context, name: string, args: Args) {
  const spec = tools.find(t => t.name === name)!;
  if (Object.keys(args).some(k => !Object.hasOwn(spec.inputSchema.properties, k))) {
    return invalid("Unexpected argument");
  }
  async function asset<T>(path: string): Promise<T> {
    const response = await ctx.env.ASSETS.fetch(new Request(new URL("/api/v1/" + path, ctx.request.url)));
    if (!response.ok) throw Error("Asset unavailable");
    return response.json() as Promise<T>;
  }
  if (name === "list_legal_coverage")
    return result({editions,cases:cases.map(({id,title})=>({id,title})),issues:issues.map(({id,title})=>({id,title})),notice});
  if (name === "get_legal_article") {
    const {code,article}=args;
    if(typeof code!=="string"||!Object.hasOwn(editions,code)||typeof article!=="string"||!/^[a-zA-Z0-9:-]{1,24}$/.test(article))
      return invalid("Invalid code or article");
    const index=await asset<{collections:{code:string,articles:string[]}[]}>("legal.json");
    if(!index.collections.some(c=>c.code===code&&c.articles.includes(article))) return invalid("Article not found in selected edition");
    return result(await asset("law/"+code+"/"+article.replace(":","_")+".json"));
  }
  if(name==="analyze_case"){
    const hit=cases.find(c=>c.id===args.case_id);
    return hit?result({...hit,notice}):invalid("Case not found");
  }
  if(name==="assess_applicability"){
    const screen=assess(args.issue,args.facts);
    return screen?result(screen):invalid("Unknown issue or invalid facts. Omit unknown answers.");
  }
  if (name === "lookup_official") {
    const p = providers.find(p=>p.id===args.task);
    if (!p) return invalid("Official task not found");
    if (typeof args.key !== "string" || args.key.length>64 || !p.pattern.test(args.key.trim().toUpperCase()))
      return invalid("Invalid key. "+p.help);
    const key=args.key.trim().toUpperCase();
    try {
      const hit = await lookup(p,key);
      return result({publisher:p.name,mode:"live",...hit,scope:p.help});
    } catch {
      const snapshot=await asset<Snapshot>("official.json");
      const archive=snapshot.cpi;
      if(p.id==="nl_cpi" && archive && Number.isFinite(archive.values[key]) && Date.now()-Date.parse(archive.retrieved_at)<48*3600000)
        return result({publisher:p.name,mode:"snapshot",key,url:archive.url,retrieved_at:archive.retrieved_at,
          record:{year:key,cpi:archive.values[key],base:"2015 = 100"},scope:p.help,warning:"Live lookup failed. Stored CBS series."});
      const saved=snapshot.sources.find(s=>s.id===p.id)?.checks.find(c=>c.key===key);
      if (saved?.ok && Date.now()-Date.parse(saved.retrieved_at)<48*3600000)
        return result({publisher:p.name,mode:"snapshot",...saved,scope:p.help,warning:"Live lookup failed. This is a stored observation."});
      return invalid("No verified record returned. Check the identifier or try the publisher later.");
    }
  }
  if(name==="compare_task_sources"){
    if(typeof args.task!=="string"||!/^[a-z0-9_-]{1,100}$/.test(args.task))return invalid("Invalid task ID");
    const index=await asset<{task:string}[]>("comparisons.json");
    if(!index.some(r=>r.task===args.task))return invalid("Task not found");
    return result(await asset("comparisons/"+args.task+".json"));
  }
  if(name==="get_task_ratings"){
    if(typeof args.task!=="string"||!/^[a-z0-9_-]{1,100}$/.test(args.task))return invalid("Invalid task ID");
    const {ratings,method,window_days}=await asset<{ratings:Report[],method:string,window_days:number}>("ratings.json");
    const matches=ratings.filter(r=>r.task===args.task);
    if(!matches.length)return invalid("Task not found");
    return result({method,window_days,ratings:matches,caution:"Historical checks only. Retrieval measures access. Use recommend_source for freshness and eligibility."});
  }
  if (name === "list_tasks" || name === "recommend_source") {
    const data = await asset<Catalog>("tasks.json");
    if (name === "recommend_source") {
      if (!valid(args)) return invalid("Invalid task or selection constraints");
      return result(select(data,args));
    }
    const query = args.query ?? "";
    if (typeof query !== "string" || query.length > 80) return invalid("Invalid query");
    const matches = tasks(data).filter(t => (t.id+" "+t.title+" "+t.jurisdiction).toLowerCase().includes(query.trim().toLowerCase()));
    return result({as_of:data.as_of,official_as_of:data.official_as_of,tasks:matches});
  }
  const { audit, servers, unreachable_or_gated } = await asset<Scores>("scores.json");
  const bySlug = new Map(servers.map(s => [s.slug,s]));
  const as_of = audit.started_at;
  if (name === "get_methodology") {
    return result({ pillars: PILLAR_LABELS, weights: audit.weights, grades: audit.grade_bands,
      formula: "Round the weighted mean of five 0–100 scores. Incomplete audits are unscored." });
  }
  if (name === "list_audited_sources") {
    const { category, min_score = 0, limit = 10 } = args;
    if (category !== undefined && !servers.some(s => s.category === category)) return invalid("Category not found");
    if (typeof min_score !== "number" || min_score < 0 || min_score > 100 ||
        typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > 50) {
      return invalid("Expected min_score 0–100 and integer limit 1–50");
    }
    const matches = servers.filter(s => (category === undefined || s.category === category) && s.score >= min_score);
    return result({ as_of, total: matches.length, sources: matches.slice(0, limit).map(compact) });
  }
  if (name === "compare_sources") {
    const ids = args.slugs;
    if (!Array.isArray(ids) || ids.length < 2 || ids.length > 5 || new Set(ids).size !== ids.length) {
      return invalid("Expected 2–5 distinct slugs");
    }
    if (!ids.every(id => validSlug(id) && bySlug.has(id))) return invalid("Scored source not found");
    return result({ as_of, sources: ids.map(id => compact(bySlug.get(id)!)) });
  }
  const id = args.slug;
  if (!validSlug(id)) return invalid("Source not found");
  if (!bySlug.has(id)) {
    return invalid(unreachable_or_gated.some(s => s.slug === id) ? "Source currently unscored" : "Source not found");
  }
  const s = await asset<ScoredServer>("server/" + id + ".json");
  if (s.slug !== id || s.score !== bySlug.get(id)?.score) throw Error("Inconsistent receipt");
  const evidence = s.calls.map(c => ({
    tool: c.tool, role: c.role, expected: c.expected, label: c.auto_label,
    latency_ms: c.latency_ms, excerpt: c.excerpt.slice(0, 180),
  }));
  return result({ as_of, ...compact(s), url: s.url, pillars: s.pillars, flags: s.flags, evidence,
    receipt: "/api/v1/server/" + id + ".json", raw: "/api/v1/evidence.json" });
}

export async function onRequest(ctx: Context): Promise<Response> {
  const req = ctx.request;
  const origin = req.headers.get("origin");
  if (origin !== null && origin !== new URL(req.url).origin) return new Response(null, {status:403});
  if (req.method !== "POST") return new Response(null, {status:405, headers:{Allow:"POST"}});
  const version = req.headers.get("MCP-Protocol-Version");
  if (version !== null && !versions.includes(version)) return new Response(null, {status:400});
  if (req.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    return new Response(null, {status:415});
  }
  const accept = req.headers.get("accept") ?? "*/*";
  if (!/application\/json|\*\/\*/i.test(accept)) return new Response(null,{status:406});
  let id: string | number | null = null;
  const error = (code: number, message: string, status = 200) =>
    Response.json({jsonrpc:"2.0", id, error:{code,message}}, {status});
  const ok = (result: unknown) => Response.json({jsonrpc:"2.0", id, result});
  let body: unknown;
  try { body = await req.json(); } catch { return error(-32700, "Parse error", 400); }
  if (!object(body) || body.jsonrpc !== "2.0") return error(-32600,"Invalid request",400);
  const accepted = () => new Response(null,{status:202});
  if (typeof body.method !== "string") {
    if ("id" in body && ("result" in body || "error" in body)) return accepted();
    return error(-32600,"Invalid request",400);
  }
  if (!("id" in body)) return accepted();
  if (typeof body.id !== "string" && !Number.isInteger(body.id)) return error(-32600,"Invalid id",400);
  id = body.id as string | number;
  const {method, params = {}} = body;
  if (!object(params)) return error(-32602,"Invalid params");
  if (method === "initialize") {
    const requested = params.protocolVersion;
    if (typeof requested !== "string" || !object(params.capabilities) || !object(params.clientInfo)) {
      return error(-32602,"Invalid initialize params");
    }
    return ok({ protocolVersion: versions.includes(requested) ? requested : versions[0],
      capabilities: {tools:{}}, serverInfo: {name:"sourceaudit", version:"0.9.0"} });
  }
  if (method === "ping") return ok({});
  if (method === "tools/list") return ok({tools});
  if (method !== "tools/call") return error(-32601,"Method not found");
  const {name, arguments: args = {}} = params;
  if (typeof name !== "string" || !tools.some(t => t.name === name)) return error(-32602,"Tool not found");
  if (!object(args)) return error(-32602,"Invalid arguments");
  try { return ok(await call(ctx, name, args)); }
  catch { return error(-32603,"Audit data unavailable"); }
}
