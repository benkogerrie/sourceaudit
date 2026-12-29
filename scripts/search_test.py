#!/usr/bin/env python3
"""Ask a server the reviewed user questions and see whether the right section comes back.

Costs nothing: no model is involved. Results stay out of the public ranking.
Only lists that somebody other than the question model has read are used.
"""
import datetime as dt
import hashlib
import json
import re
import sys
import time
from pathlib import Path
import agent
from depth import extract
from mcpclient import MCP

ROOT = Path(__file__).resolve().parents[1]
QUERY = ("query", "q", "question", "text", "search")


def reviewed(path, folder):
    """The questions that survived the review, or None without a valid review."""
    review = Path(folder) / "reviews" / path.name
    if not review.exists():
        return None
    v, raw = json.loads(review.read_text()), path.read_bytes()
    run = json.loads(raw)
    if v["run_sha256"] != hashlib.sha256(raw).hexdigest():
        raise ValueError(f"{path.name}: changed after the review")
    if not v["reviewed_by"] or "deepseek" in v["reviewed_by"].lower():
        raise ValueError(f"{path.name}: the reviewer must differ from the question model")
    unknown = set(v["removed"]) - {q["input"] for q in run["questions"]}
    if unknown:
        raise ValueError(f"{path.name}: review removes unknown questions {sorted(unknown)}")
    return [q for q in run["questions"] if q["accepted"] and q["input"] not in v["removed"]]


def query_argument(tool):
    """The argument that takes the question. None if the tool needs something we do not know."""
    schema = tool.get("inputSchema") or {}
    name = next((n for n in QUERY if n in (schema.get("properties") or {})), None)
    return name if name and set(schema.get("required") or []) <= {name} else None


def citations(msg):
    """Sections of the United States Code in the order the server lists them, or None if unreadable."""
    result = msg.get("result") if isinstance(msg, dict) else None
    if not isinstance(result, dict) or result.get("isError"):
        return None
    data = result.get("structuredContent")
    if data is None:
        try:
            data = json.loads("".join(c.get("text", "") for c in result.get("content") or [] if isinstance(c, dict)))
        except ValueError:
            return None

    def lists(x):
        if isinstance(x, list):
            yield x
        for y in x.values() if isinstance(x, dict) else x if isinstance(x, list) else ():
            yield from lists(y)
    found = list(lists(data))
    hits = next((l for l in found if l and all(isinstance(h, dict) and isinstance(h.get("citation"), str) for h in l)), None)
    if hits is None:
        # An empty list is a real answer: nothing found. Anything else is a format we cannot judge.
        return [] if found and not any(found) else None
    out = []
    for h in hits:
        m = re.match(r"\s*(\d+)\s*U\.?\s*S\.?\s*C\.?\s*§*\s*([0-9]+[A-Za-z]*(?:-[0-9A-Za-z]+)*)", h["citation"])
        value = m and f"{m[1]} U.S.C. {m[2]}"
        if value and value not in out:
            out.append(value)
    return out


def test(s, questions, client, pause=0.5):
    t = s["test"]
    client.initialize()
    if not client.proto:
        return "onbereikbaar", "De server gaf geen antwoord", [], None
    tool = next((x for x in client.list_tools()[0] if x["name"] == t["search_tool"]), None)
    argument = tool and query_argument(tool)
    if argument and not set(t.get("search_extra", {})) <= set(tool["inputSchema"]["properties"]):
        argument = None
    if not argument:
        return "onleesbaar", f"{t['search_tool']} ontbreekt of vraagt gegevens die wij niet kennen", [], tool
    items = []
    for q in questions:
        call = (t["get_tool"], {t["get_argument"]: q["input"]}) if q["made_up"] else (t["search_tool"], {argument: q["question"], **t.get("search_extra", {})})
        res = client.call(*call)
        msg, item = res.get("msg"), {"input": q["input"], "question": q["question"], "rank": None, "found": None}
        if not isinstance(msg, dict) or not 200 <= (res.get("status") or 0) < 300:
            item["outcome"] = "niet bereikbaar"
        elif q["made_up"]:
            item["found"] = extract(msg, t["get_path"])
            item["outcome"] = "verzonnen antwoord" if item["found"] else "terecht niets"
        else:
            hits = citations(msg)
            item["found"] = hits and hits[:10]
            item["rank"] = hits.index(q["input"]) + 1 if q["input"] in (hits or []) else None
            item["outcome"] = "onleesbaar" if hits is None else "bovenaan" if item["rank"] == 1 else "lager" if item["rank"] else "gemist"
        if item["outcome"] == "onleesbaar":
            item["raw"] = json.dumps(msg, ensure_ascii=False)[:3000]
        items.append(item)
        time.sleep(pause)
    broken = sum(i["outcome"] in ("onleesbaar", "niet bereikbaar") for i in items)
    if broken > len(items) / 10:
        return "onleesbaar", f"{broken} van {len(items)} antwoorden konden wij niet lezen, dus geen oordeel", items, tool
    return "getest", None, items, tool


def main(folder=agent.DATA, connect=lambda url: MCP(url, timeout=25)):
    servers = json.loads(agent.CONTROL.read_text())["servers"]
    for path in sorted((Path(folder) / "runs").glob("*.json"), reverse=True):
        questions = reviewed(path, folder)
        if questions is None:
            continue
        server = json.loads(path.read_text())["server"]
        status, note, items, tool = test(servers[server], questions, connect(servers[server]["test"]["url"]))
        names = ("bovenaan", "lager", "gemist", "terecht niets", "verzonnen antwoord", "onleesbaar", "niet bereikbaar")
        report = {"server": server, "tested_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "status": status, "note": note,
                  "summary": {n: sum(i["outcome"] == n for i in items) for n in names}, "tool": tool, "items": items}
        out = Path(folder) / "results" / path.name
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(report, ensure_ascii=False, indent=1) + "\n")
        agent.write_index(folder)
        print(path.name, status, note or "", report["summary"])
        return report
    sys.exit("Er is nog geen nagelezen vragenlijst.")


if __name__ == "__main__":
    main()
