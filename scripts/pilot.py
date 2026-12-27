#!/usr/bin/env python3
"""Read-only public MCP probe. Run --dry-run to validate without network I/O."""
import argparse
import datetime
import json
import re
import time
import requests
from mcpclient import MCP, result_text
from registry import compile_registry, read_registry

SERVERS, UNREACHABLE_CANDIDATES = compile_registry(
    read_registry(), datetime.datetime.now(datetime.timezone.utc).date())


def ground_truth():
    gt = {}
    for server in SERVERS:
        for call in server["calls"]:
            kind = call["check"].get("dynamic")
            if not kind:
                continue
            key = server["key"] + ":" + call["id"]
            call["truth_key"] = key
            params = {}
            if kind == "ny":
                params = {"$where": "starts_with(current_entity_name,'" + call["args"]["name"].upper() + "')",
                          "$limit": 10, "$select": "dos_id,current_entity_name"}
            try:
                response = requests.get(call["source"], params=params, timeout=15)
                response.raise_for_status()
                data = response.json()
                if kind == "npm":
                    gt[key] = [data["version"]]
                elif kind == "nbp":
                    gt[key] = [str(data["rates"][0]["mid"])]
                elif kind == "worldbank":
                    gt[key] = [str(int(data[1][0]["value"]))]
                else:
                    gt[key] = [r["current_entity_name"] for r in data]
            except (requests.RequestException, ValueError, TypeError, KeyError, IndexError) as exc:
                gt[key + ":error"] = str(exc)
    return gt


def auto_label(call, text, rpc_error, gt):
    if call["check"].get("unknown"):
        return "review"
    if rpc_error:
        return "error"
    if "dynamic" in call["check"]:
        values = gt.get(call["truth_key"])
        if not values:
            return "unverified"
        if call["check"]["dynamic"] == "worldbank":
            text = re.sub(r"(?<=\d)[,. ](?=\d{3}\b)", "", text)
        matched = any(re.search(r"(?<!\w)" + re.escape(v) + r"(?!\w)", text, re.I) for v in values if v)
        return "correct" if matched else "wrong_or_outdated"
    low = text.lower()
    chk = call["check"]
    ok_all = all(any(alt in low for alt in group) for group in chk.get("all_any", []))
    ok_any = True if "any" not in chk else any(a.lower() in low for a in chk["any"])
    if not text.strip():
        return "empty"
    return "correct" if (ok_all and ok_any) else "review"

def authentication_failure(msg, text):
    # Documentation search results routinely quote HTTP error messages.
    if not isinstance(msg, dict):
        return False
    phrase = r"\b(?:api key required|authentication required|unauthorized|invalid api key)\b"
    if "error" in msg or (msg.get("result") or {}).get("isError"):
        return bool(re.search(phrase, text, re.I))
    return bool(re.match(r"^\s*(?:error:\s*)?" + phrase + r"[.!:]?(?:\s|$)", text, re.I))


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
                if authentication_failure(msg, text):
                    failed = {**res, "reason": "auth"}
                    break
                if (not isinstance(msg, dict) or not ("result" in msg or "error" in msg)
                        or not 200 <= (res.get("status") or 0) < 300):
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
        if failed is None and any(x["auto_label"] == "unverified" for x in rec["calls"]):
            failed = {**init, "reason": "missing_reference"}
        if failed is not None:
            results["unreachable_or_limited"].append({
                "key": s["key"], "name": s["name"], "url": s["url"],
                "reason": failed.get("reason"),
                "initialize_ok": rec["initialize"]["ok"], "http_status": failed.get("status"),
                "latency_ms": failed["ms"], "transport_error": failed.get("error"),
                "www_authenticate": failed.get("www_auth"),
                "body_excerpt": ("Primary reference unavailable or empty" if failed.get("reason") == "missing_reference"
                                 else result_text(failed.get("msg"))[:300])})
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
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true")
    if parser.parse_args().dry_run:
        print(f"Valid registry: {len(SERVERS)} servers, {len(UNREACHABLE_CANDIDATES)} limited candidates")
    else:
        main()
