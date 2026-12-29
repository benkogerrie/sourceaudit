#!/usr/bin/env python3
"""Ask every server the same reviewed user questions and see whether the right section comes back.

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
TOP = 10
NAMES = ("bovenaan", "lager", "gemist", "terecht niets", "verzonnen antwoord", "onleesbaar", "niet bereikbaar")
FIELDS = ("citation", "legalCitation", "inlineCitation", "path", "url", "link", "key")
USC = re.compile(r"(?:^|\b)(\d+)\s*U\.?\s*S\.?\s*C\.?A?\.?\s*§*\s*([0-9]+[A-Za-z]*(?:-[0-9A-Za-z]+)*)|/(?:title|usc)/(\d+)/(?:section/)?([0-9]+[A-Za-z]*(?:-[0-9A-Za-z]+)*)")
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


def usc(text):
    m = USC.search(text)
    return m and f"{m[1] or m[3]} U.S.C. {m[2] or m[4]}"


def citations(msg, pattern=None):
    """Sections of the United States Code in the order the server lists them, or None if unreadable."""
    result = msg.get("result") if isinstance(msg, dict) else None
    if not isinstance(result, dict) or result.get("isError"):
        return None
    text = "\n".join(c.get("text", "") for c in result.get("content") or [] if isinstance(c, dict))
    if pattern:
        found = [f"{a} U.S.C. {b}" for a, b in re.findall(pattern, text)]
        if found:
            return list(dict.fromkeys(found))
        return [] if re.search(r"(?i)\bno (results|matches|documents)|\b0 (of \d+ )?results|nothing matches", text) else None
    data = result.get("structuredContent")
    if data is None:
        try:
            data = json.loads(text)
        except ValueError:
            return None

    def lists(x):
        if isinstance(x, list):
            yield x
        for y in x.values() if isinstance(x, dict) else x if isinstance(x, list) else ():
            yield from lists(y)
    found = list(lists(data))
    # A list of hits is one in which every entry says where it comes from.
    hits = next((l for l in found if l and all(isinstance(h, dict) and any(isinstance(h.get(f), str) for f in FIELDS) for h in l)), None)
    if hits is None:
        # An empty list is a real answer: nothing found. Anything else is a format we cannot judge.
        return [] if found and not any(found) else None
    cited = [next(filter(None, (usc(h[f]) for f in FIELDS if isinstance(h.get(f), str))), None) for h in hits]
    return list(dict.fromkeys(filter(None, cited)))


WAYS = ("vraag", "woorden")


def wording(t, question, way):
    """Every server gets each question twice: as asked, and as loose words. Some only match words and find nothing for a sentence."""
    if way == "woorden":
        return t.get("join", " ").join(dict.fromkeys(w for w in re.findall(r"[a-z]+", question.lower()) if w not in STOP and len(w) > 2))
    return question[:t.get("max_question", 1000)]


STOP = agent.SMALL | set("""i my me we our you your they their he she who what when where which why how can could may might must shall should will would do does did
am was were been being have has had if then than there here so about after before get got just only like also someone""".split())


def test(t, questions, client, pause=0.5, way="vraag"):
    client.initialize()
    if not client.proto:
        return "onbereikbaar", "De server gaf geen antwoord", [], None
    tool = next((x for x in client.list_tools()[0] if x["name"] == t["search_tool"]), None)
    argument = tool and query_argument(tool)
    extra = t.get("search_extra", {})
    if argument and not set(extra) <= set(tool["inputSchema"]["properties"]):
        argument = None
    if not argument:
        return "onleesbaar", f"{t['search_tool']} ontbreekt of vraagt gegevens die wij niet kennen", [], tool
    items = []
    for q in questions:
        if q["made_up"]:
            if not t.get("get_tool") or way != "vraag":
                continue
            call = (t["get_tool"], {t["get_argument"]: q["input"]})
        else:
            call = (t["search_tool"], {argument: wording(t, q["question"], way), **extra})
        res = client.call(*call)
        msg, item = res.get("msg"), {"input": q["input"], "question": q["question"], "rank": None, "found": None}
        if not isinstance(msg, dict) or not 200 <= (res.get("status") or 0) < 300 or "error" in msg:
            item["outcome"] = "niet bereikbaar"
        elif q["made_up"]:
            item["found"] = extract(msg, t["get_path"])
            item["outcome"] = "verzonnen antwoord" if item["found"] else "terecht niets"
        else:
            hits = citations(msg, t.get("hit_pattern"))
            item["found"] = hits and hits[:TOP]
            item["rank"] = hits.index(q["input"]) + 1 if q["input"] in (hits or [])[:TOP] else None
            item["outcome"] = "onleesbaar" if hits is None else "bovenaan" if item["rank"] == 1 else "lager" if item["rank"] else "gemist"
        # Keep some raw answers, so that anyone can check how we read them.
        if item["outcome"] in ("onleesbaar", "niet bereikbaar") or len(items) < 2:
            item["raw"] = json.dumps(msg if msg is not None else res.get("error"), ensure_ascii=False)[:3000]
        items.append(item)
        time.sleep(pause)
    broken = sum(i["outcome"] in ("onleesbaar", "niet bereikbaar") for i in items)
    if broken > len(items) / 10:
        return "onleesbaar", f"{broken} van {len(items)} antwoorden konden wij niet lezen, dus geen oordeel", items, tool
    return "getest", None, items, tool


def main(folder=agent.DATA, connect=lambda url: MCP(url, timeout=25), only_new=False, pause=None):
    tests = json.loads(agent.CONTROL.read_text())["search_tests"]
    for path in sorted((Path(folder) / "runs").glob("*.json"), reverse=True):
        questions = reviewed(path, folder)
        out = Path(folder) / "results" / path.name
        if only_new and (questions is None or out.exists()):
            return print("Geen nieuwe nagelezen vragenlijst, dus geen zoektest.")
        if questions is None:
            continue
        servers = {}
        for key, t in tests.items():
            servers[key] = {"name": t["name"], "tested_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "ways": {}}
            for way in WAYS:
                try:
                    status, note, items, tool = test(t, questions, connect(t["url"]), t.get("pause", 0.5) if pause is None else pause, way)
                except Exception as e:  # One broken server must not spoil the comparison.
                    status, note, items, tool = "onleesbaar", f"Test afgebroken ({type(e).__name__})", [], None
                servers[key]["tool"] = tool or servers[key].get("tool")
                servers[key]["ways"][way] = {"status": status, "note": note, "summary": {n: sum(i["outcome"] == n for i in items) for n in NAMES}, "items": items}
                print(key, way, status, note or "", servers[key]["ways"][way]["summary"])
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps({"run": path.name, "servers": servers}, ensure_ascii=False, indent=1) + "\n")
        agent.write_index(folder)
        return servers
    sys.exit("Er is nog geen nagelezen vragenlijst.")


if __name__ == "__main__":
    main(only_new="--new" in sys.argv)
