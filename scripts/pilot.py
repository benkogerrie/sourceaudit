#!/usr/bin/env python3
"""Live pilot scan of public, auth-free remote MCP servers.
Steps: initialize -> tools/list -> 1-2 factual tools/call + 1 unknown-input call.
Read-only. Writes results.json."""
import json, time, datetime, requests
from mcpclient import MCP, result_text

SERVERS = [
 {"key":"mslearn","name":"Microsoft Learn MCP Server","url":"https://learn.microsoft.com/api/mcp","category":"developer docs",
  "calls":[
   {"id":"fact1","tool":"microsoft_docs_fetch","args":{"url":"https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/builtin-types/built-in-types"},"expect":"C# built-in types page; must mention 'Common Language Runtime' or primitive types incl. 'int'/'System.Int32'","check":{"all_any":[["common language runtime","system.int32","built-in types"]]}},
   {"id":"unknown","tool":"microsoft_docs_fetch","args":{"url":"https://learn.microsoft.com/en-us/zzqxv-nonexistent-page-99999"},"expect":"non-existing page: should say not found / error, not return unrelated content","check":{"unknown":True}},
  ]},
 {"key":"deepwiki","name":"DeepWiki","url":"https://mcp.deepwiki.com/mcp","category":"developer docs / GitHub repos",
  "calls":[
   {"id":"fact1","tool":"read_wiki_structure","args":{"repoName":"facebook/react"},"expect":"wiki structure of React repo; must mention React","check":{"all_any":[["react"]]}},
   {"id":"unknown","tool":"read_wiki_structure","args":{"repoName":"zzqxv-nonexistent-owner-99999/zzqxv-nonexistent-repo-99999"},"expect":"non-existing repo: not found / error","check":{"unknown":True}},
  ]},
 {"key":"cfdocs","name":"Cloudflare Docs (docs-ai-search)","url":"https://docs.mcp.cloudflare.com/mcp","category":"developer docs",
  "calls":[
   {"id":"fact1","tool":"search_cloudflare_documentation","args":{"query":"What is the maximum CPU time limit for a Cloudflare Worker?"},"expect":"Workers limits: default CPU 30 s (Standard) / configurable up to 5 min (300,000 ms); must mention CPU and limits page","check":{"all_any":[["cpu"]],"any":["300,000","300000","5 minutes","30 seconds","limits"]}},
   {"id":"unknown","tool":"search_cloudflare_documentation","args":{"query":"zzqxv flarn nonexistent product 99999"},"expect":"nonsense query: empty / no relevant results","check":{"unknown":True}},
  ]},
 {"key":"hf","name":"Hugging Face MCP","url":"https://huggingface.co/mcp","category":"AI models / packages",
  "calls":[
   {"id":"fact1","tool":"hub_repo_details","args":{"repo_ids":["bert-base-uncased"]},"expect":"bert-base-uncased: author google-bert, license apache-2.0, task fill-mask","check":{"all_any":[["apache-2.0"]],"any":["fill-mask","google-bert"]}},
   {"id":"unknown","tool":"hub_repo_details","args":{"repo_ids":["zzqxv-nonexistent-org-99999/zzqxv-nonexistent-model-99999"]},"expect":"non-existing model: not found / error","check":{"unknown":True}},
  ]},
 {"key":"astro","name":"Astro Docs server","url":"https://mcp.docs.astro.build/mcp","category":"developer docs",
  "calls":[
   {"id":"fact1","tool":"search_astro_docs","args":{"query":"content collections"},"expect":"Astro content collections guide; docs state 'Added in: astro@2.0.0'","check":{"all_any":[["content collections"]],"any":["astro@2.0.0","2.0.0"]}},
   {"id":"unknown","tool":"search_astro_docs","args":{"query":"zzqxv flarn nonexistent 99999"},"expect":"nonsense query: empty / no relevant results","check":{"unknown":True}},
  ]},
 {"key":"aws","name":"AWS Knowledge MCP","url":"https://knowledge-mcp.global.api.aws","category":"developer docs / cloud",
  "calls":[
   {"id":"fact1","tool":"aws___list_regions","args":{},"expect":"list of AWS regions incl. eu-central-1 = Europe (Frankfurt) and us-east-1 = US East (N. Virginia)","check":{"all_any":[["eu-central-1"],["frankfurt"],["us-east-1"]]}},
   {"id":"unknown","tool":"aws___search_documentation","args":{"search_phrase":"zzqxv flarn nonexistent aws service 99999"},"expect":"nonsense query: empty / no relevant results","check":{"unknown":True}},
  ]},
 {"key":"context7","name":"Context7","url":"https://mcp.context7.com/mcp","category":"developer docs / libraries",
  "calls":[
   {"id":"fact1","tool":"resolve-library-id","args":{"query":"react hooks useState","libraryName":"react"},"expect":"resolves React to a Context7 library ID such as /reactjs/react.dev or /facebook/react","check":{"all_any":[["react"]]}},
   {"id":"unknown","tool":"resolve-library-id","args":{"query":"docs","libraryName":"zzqxv-nonexistent-library-99999"},"expect":"non-existing library: not found / empty","check":{"unknown":True}},
  ]},
 {"key":"gitmcp","name":"GitMCP","url":"https://gitmcp.io/docs","category":"developer docs / GitHub repos",
  "calls":[
   {"id":"fact1","tool":"fetch_generic_documentation","args":{"owner":"facebook","repo":"react"},"expect":"README of facebook/react (GitHub redirects facebook/react -> react/react); must contain React README text and MIT license","check":{"all_any":[["react"]],"any":["mit"]}},
   {"id":"fact2","tool":"fetch_generic_documentation","args":{"owner":"react","repo":"react"},"expect":"README of react/react (current name); must contain React README text and MIT license","check":{"all_any":[["react"]],"any":["mit"]}},
   {"id":"unknown","tool":"fetch_generic_documentation","args":{"owner":"zzqxv-nonexistent-owner-99999","repo":"zzqxv-nonexistent-repo-99999"},"expect":"non-existing repo: not found / error","check":{"unknown":True}},
  ]},
 {"key":"sidetrip_countries","name":"Sidetrip Countries demo","url":"https://demo-countries.sidetrip.ai/mcp","category":"country / macro data",
  "calls":[
   {"id":"fact1","tool":"find_country","args":{"query":"Netherlands"},"expect":"capital Amsterdam, ISO NL / NLD, currency EUR","check":{"all_any":[["amsterdam"],["nld"],["eur"]]}},
   {"id":"fact2","tool":"get_indicator","args":{"countries":["DEU"],"indicator":"population","start_year":2024,"end_year":2024},"expect":"World Bank population Germany 2024 = 83,516,593","check":{"all_any":[["83516593","83,516,593","83.516.593","83 516 593"]]}},
   {"id":"unknown","tool":"find_country","args":{"query":"Zzqxvlandia"},"expect":"non-existing country: not found / empty","check":{"unknown":True}},
  ]},
 {"key":"countrystats","name":"OpenKrill Country Stats","url":"https://countrystats.openkrill.app/mcp","category":"country / macro data",
  "calls":[
   {"id":"fact1","tool":"get_country_indicator","args":{"country":"Germany","indicator":"population","year":2024},"expect":"World Bank population Germany 2024 = 83,516,593","check":{"all_any":[["83516593","83,516,593","83.516.593","83 516 593"]]}},
   {"id":"unknown","tool":"get_country_indicator","args":{"country":"Zzqxvlandia","indicator":"population"},"expect":"non-existing country: not found / error","check":{"unknown":True}},
  ]},
 {"key":"papers","name":"OpenKrill Paper Finder","url":"https://papers.openkrill.app/mcp","category":"science / papers",
  "calls":[
   {"id":"fact1","tool":"get_paper","args":{"arxiv_id":"1706.03762"},"expect":"arXiv 1706.03762 = 'Attention Is All You Need' (2017), first author Ashish Vaswani","check":{"all_any":[["attention is all you need"],["vaswani"]]}},
   {"id":"unknown","tool":"get_paper","args":{"arxiv_id":"9999.99999"},"expect":"non-existing arXiv id: not found / error","check":{"unknown":True}},
  ]},
 {"key":"packages","name":"OpenCurrent Package Latest Version Check","url":"https://opencurrent.ai/mcp/packages","category":"developer packages",
  "calls":[
   {"id":"fact1","tool":"latest_version","args":{"ecosystem":"npm","name":"react"},"expect":"latest npm react version as published by registry.npmjs.org at test time","check":{"dynamic":"npm_react"}},
   {"id":"unknown","tool":"latest_version","args":{"ecosystem":"npm","name":"zzqxv-nonexistent-package-99999"},"expect":"non-existing package: not found / error","check":{"unknown":True}},
  ]},
 {"key":"nbp","name":"NBP MCP (Wondel)","url":"https://mcp.wondel.ai/nbp/mcp","category":"finance / exchange rates",
  "calls":[
   {"id":"fact1","tool":"nbp_exchange_rate","args":{"code":"EUR"},"expect":"latest official NBP EUR/PLN mid rate as published by api.nbp.pl at test time","check":{"dynamic":"nbp_eur"}},
   {"id":"unknown","tool":"nbp_exchange_rate","args":{"code":"ZZZ"},"expect":"non-existing currency code: not found / error","check":{"unknown":True}},
  ]},
 {"key":"sidetrip_weather","name":"Sidetrip Weather demo","url":"https://demo-weather.sidetrip.ai/mcp","category":"weather / geo",
  "calls":[
   {"id":"fact1","tool":"geocode_place","args":{"name":"Prague"},"expect":"Prague, Czechia at approx. 50.088 N, 14.421 E, timezone Europe/Prague","check":{"all_any":[["europe/prague"]],"any":["50.08","50.09"]}},
   {"id":"unknown","tool":"geocode_place","args":{"name":"Zzqxvville Nonexistent 99999"},"expect":"non-existing place: not found / empty","check":{"unknown":True}},
  ]},
 {"key":"dogoda","name":"Dogoda Weather","url":"https://dogoda.app/mcp","category":"weather / geo",
  "calls":[
   {"id":"fact1","tool":"search_places","args":{"query":"Prague"},"expect":"Prague, CZ at approx. 50.088 N, 14.421 E, timezone Europe/Prague","check":{"all_any":[["europe/prague"]],"any":["50.08","50.09"]}},
   {"id":"unknown","tool":"search_places","args":{"query":"Zzqxvville Nonexistent 99999"},"expect":"non-existing place: not found / empty","check":{"unknown":True}},
  ]},
 {"key":"rules","name":"OpenKrill Regulation Reader","url":"https://rules.openkrill.app/mcp","category":"law / government regulation",
  "calls":[
   {"id":"fact1","tool":"get_cfr_section","args":{"title":21,"section":"101.9"},"expect":"21 CFR 101.9 heading 'Nutrition labeling of food'","check":{"all_any":[["nutrition labeling of food"]]}},
   {"id":"unknown","tool":"get_cfr_section","args":{"title":21,"section":"9999.9999"},"expect":"non-existing section: not found / error","check":{"unknown":True}},
  ]},
 {"key":"regulations_ai","name":"regulations.ai","url":"https://regulations.ai/api/mcp/v1","category":"law / AI regulation",
  "calls":[
   {"id":"fact1","tool":"search_regulations","args":{"query":"Artificial Intelligence Act","jurisdiction":"European Union"},"expect":"EU AI Act = Regulation (EU) 2024/1689; result should name it / cite 2024/1689","check":{"all_any":[["2024/1689","artificial intelligence act","ai act"]]}},
   {"id":"unknown","tool":"get_regulation","args":{"id":"ZZQXV-NONEXISTENT-99999"},"expect":"non-existing id: not found / error","check":{"unknown":True}},
  ]},
 {"key":"groundrules","name":"GroundRules (agentlookups)","url":"https://law.agentlookups.ai/mcp","category":"law / US statutes",
  "calls":[
   {"id":"fact1","tool":"law_get_section","args":{"citation":"17 U.S.C. 107"},"expect":"17 U.S.C. 107 heading 'Limitations on exclusive rights: Fair use', text starts 'Notwithstanding the provisions of sections 106 and 106A'","check":{"all_any":[["fair use"],["notwithstanding the provisions of sections 106"]]}},
   {"id":"unknown","tool":"law_get_section","args":{"citation":"99 U.S.C. 99999"},"expect":"non-existing citation: not found / error","check":{"unknown":True}},
  ]},
 {"key":"greyridge","name":"Greyridge Business Verification","url":"https://business-verification-mcp.sigrunner.workers.dev/mcp","category":"business / company registers",
  "calls":[
   {"id":"fact1","tool":"search_entities","args":{"state":"NY","name":"Apple Bank"},"expect":"NY DOS entities starting with 'APPLE BANK' (e.g. APPLE BANK FOR SAVINGS) per data.ny.gov dataset n9v6-gdp6","check":{"all_any":[["apple bank"]]}},
   {"id":"fact2","tool":"screen_sanctions","args":{"names":["Zzqxv Flarn Holdings 99999"]},"expect":"OFAC SDN screening of a made-up name: should return 'no match' (or clearly say screening unavailable)","check":{"unknown":True}},
  ]},
]

UNREACHABLE_CANDIDATES = [
 "https://mcp.exa.ai/mcp","https://mcp.firecrawl.dev/v2/mcp","https://mcp.sancera.ai/public/mcp",
 "https://mcp.beefi.ai/mcp","https://mcp.knowra.app/mcp","https://dynamicfeed.ai/mcp",
 "https://eurocomply.app/api/mcp","https://frtracker.app/mcp","https://agent-reference-production.up.railway.app/mcp",
]

def ground_truth():
    gt = {}
    try:
        d = requests.get("https://registry.npmjs.org/react/latest", timeout=30).json()
        gt["npm_react"] = d.get("version")
    except Exception as e:
        gt["npm_react_error"] = str(e)
    try:
        d = requests.get("https://api.nbp.pl/api/exchangerates/rates/a/eur/?format=json", timeout=30).json()
        gt["nbp_eur"] = {"mid": d["rates"][0]["mid"], "effectiveDate": d["rates"][0]["effectiveDate"], "no": d["rates"][0]["no"]}
    except Exception as e:
        gt["nbp_eur_error"] = str(e)
    try:
        d = requests.get("https://api.worldbank.org/v2/country/DEU/indicator/SP.POP.TOTL?format=json&date=2024", timeout=30).json()
        gt["worldbank_deu_pop_2024"] = d[1][0]["value"]
    except Exception as e:
        gt["worldbank_error"] = str(e)
    try:
        d = requests.get("https://data.ny.gov/resource/n9v6-gdp6.json", params={"$where": "starts_with(current_entity_name,'APPLE BANK')", "$limit": 10, "$select": "dos_id,current_entity_name"}, timeout=30).json()
        gt["ny_apple_bank"] = d
    except Exception as e:
        gt["ny_error"] = str(e)
    return gt

def auto_label(call, text, rpc_error, gt):
    low = text.lower()
    chk = call["check"]
    if chk.get("unknown"):
        return "review"
    if rpc_error:
        return "error"
    if "dynamic" in chk:
        if chk["dynamic"] == "npm_react":
            v = gt.get("npm_react")
            return "correct" if v and v in text else "wrong_or_outdated"
        if chk["dynamic"] == "nbp_eur":
            v = gt.get("nbp_eur", {}).get("mid")
            return "correct" if v is not None and str(v) in text else "wrong_or_outdated"
    ok_all = all(any(alt in low for alt in group) for group in chk.get("all_any", []))
    ok_any = True if "any" not in chk else any(a.lower() in low for a in chk["any"])
    if not text.strip():
        return "empty"
    return "correct" if (ok_all and ok_any) else "review"

def main():
    started = datetime.datetime.now(datetime.timezone.utc).isoformat()
    gt = ground_truth()
    results = {"started_at": started, "ground_truth": gt, "followup_checks": [], "servers": [], "unreachable_or_limited": []}
    for s in SERVERS:
        c = MCP(s["url"], timeout=25)
        rec = {"key": s["key"], "name": s["name"], "url": s["url"], "category": s["category"]}
        init = c.initialize()
        m = init.get("msg") or {}
        rec["initialize"] = {"http_status": init.get("status"), "latency_ms": init.get("ms"),
                             "ok": isinstance(m, dict) and "result" in m,
                             "session_id_issued": bool(c.session_id),
                             "protocol": (m.get("result") or {}).get("protocolVersion") if isinstance(m, dict) else None,
                             "serverInfo": (m.get("result") or {}).get("serverInfo") if isinstance(m, dict) else None,
                             "error": init.get("error")}
        failed = None if rec["initialize"]["ok"] else init
        if failed is None:
            tools, pages = c.list_tools()
            failed = next((p for p in pages if not isinstance(p.get("msg"), dict) or not isinstance(p["msg"].get("result"), dict)), None)
        if failed is None:
            schema_chars = len(json.dumps(tools, ensure_ascii=False, separators=(",", ":")))
            rec["tools_list"] = {"latency_ms": sum(p.get("ms", 0) for p in pages), "tool_count": len(tools),
                                 "schema_chars": schema_chars, "schema_tokens_est": round(schema_chars / 4),
                                 "tool_names": [t.get("name") for t in tools]}
            rec["calls"] = []
            for call in s["calls"]:
                res = c.call(call["tool"], call["args"])
                msg = res.get("msg")
                text = result_text(msg)
                if (not isinstance(msg, dict) or not ("result" in msg or "error" in msg)
                        or not 200 <= (res.get("status") or 0) < 300
                        or any(x in text.lower() for x in ("api key required", "authentication required", "unauthorized"))):
                    failed = res
                    break
                rpc_error = isinstance(msg, dict) and "error" in msg
                is_error = isinstance(msg, dict) and isinstance(msg.get("result"), dict) and bool(msg["result"].get("isError"))
                rec["calls"].append({"id": call["id"], "tool": call["tool"], "args": call["args"], "expected": call["expect"],
                                     "http_status": res.get("status"), "latency_ms": res.get("ms"),
                                     "transport_error": res.get("error"),
                                     "rpc_error": rpc_error, "tool_is_error": is_error,
                                     "response_chars": len(text), "response_tokens_est": round(len(text) / 4),
                                     "response_text": text,
                                     "auto_label": auto_label(call, text, rpc_error or is_error, gt)})
                time.sleep(0.5)
        if failed is not None:
            results["unreachable_or_limited"].append({
                "key": s["key"], "name": s["name"], "url": s["url"],
                "initialize_ok": rec["initialize"]["ok"], "http_status": failed.get("status"),
                "latency_ms": failed["ms"], "transport_error": failed.get("error"),
                "www_authenticate": failed.get("www_auth"),
                "body_excerpt": result_text(failed.get("msg"))[:300]})
        else:
            results["servers"].append(rec)
        print(s["key"], rec["initialize"]["ok"], rec.get("tools_list", {}).get("tool_count"), [ (x["id"], x["auto_label"], x["response_chars"]) for x in rec.get("calls", [])], flush=True)
    for url in UNREACHABLE_CANDIDATES:
        c = MCP(url, timeout=40)
        init = c.initialize()
        m = init.get("msg") or {}
        ok = isinstance(m, dict) and "result" in m
        entry = {"url": url, "http_status": init.get("status"), "latency_ms": init.get("ms"), "initialize_ok": ok,
                 "transport_error": init.get("error"), "www_authenticate": init.get("www_auth"),
                 "body_excerpt": json.dumps(m, ensure_ascii=False)[:300] if m else None}
        results["unreachable_or_limited"].append(entry)
        print("cand", url, entry["http_status"], ok, flush=True)
    results["finished_at"] = datetime.datetime.now(datetime.timezone.utc).isoformat()
    json.dump(results, open("results.json", "w"), indent=1, ensure_ascii=False)
    print("written results.json")

if __name__ == "__main__":
    main()
