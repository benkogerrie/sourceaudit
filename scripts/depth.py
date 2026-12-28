#!/usr/bin/env python3
"""Depth tests: at least 30 facts per server, checked against a reference."""
import argparse
import datetime as dt
import hashlib
import json
import re
import time
import unicodedata
from pathlib import Path
import requests
from mcpclient import MCP

ROOT = Path(__file__).resolve().parents[1]
SETS = ROOT / "probes/depth"
OUT = ROOT / "data/depth"
HEADERS = {"User-Agent": "SourceAudit public checks https://sourceaudit.org (https://github.com/benkogerrie/sourceaudit)"}
LIVE = {"npm", "nbp", "hf", "sec"}
ENDPOINTS = {"techcodex": ("TechCodex", "https://techcodex.org/mcp")}
SAME_MAINTAINER = {"techcodex"}


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def load_sets(folder=SETS):
    registry = json.loads((ROOT / "probes/registry.json").read_text())
    known = {s["key"]: (s["name"], s["url"]) for s in registry["servers"]} | ENDPOINTS
    sets, seen = [], set()
    for path in sorted(Path(folder).glob("*.json")):
        raw = path.read_bytes()
        s = json.loads(raw)
        where = path.name
        if s["server"] not in known:
            raise ValueError(f"{where}: unknown server")
        if not s["proposed_by"] or s["checked_by"] == s["proposed_by"]:
            raise ValueError(f"{where}: the checker must differ from the proposer")
        if not s["scope"] or not s["reference"] or not s["get"]:
            raise ValueError(f"{where}: missing scope, reference or get")
        for q in s["questions"]:
            identity = (s["server"], q["tool"], json.dumps(q["args"], sort_keys=True))
            if identity in seen:
                raise ValueError(f"{where} {q['id']}: duplicate question")
            seen.add(identity)
            kinds = [k for k in ("unknown", "want", "live") if q.get(k)]
            if len(kinds) != 1:
                raise ValueError(f"{where} {q['id']}: use one of unknown, want, live")
            if kinds != ["unknown"] and not q.get("source", "").startswith("https://"):
                raise ValueError(f"{where} {q['id']}: a fact needs a source")
            if "live" in q and q["live"]["kind"] not in LIVE:
                raise ValueError(f"{where} {q['id']}: unknown live reference")
        name, url = known[s["server"]]
        sets.append({**s, "file": where, "sha256": sha(raw), "name": name, "url": url})
    return sets


def fetch_reference(kind, key, cache):
    def get(url):
        if url not in cache:
            r = requests.get(url, headers=HEADERS, timeout=25)
            r.raise_for_status()
            cache[url] = r.json()
        return cache[url]
    if kind == "npm":
        value = get(f"https://registry.npmjs.org/{key}/latest")["version"]
    elif kind == "nbp":
        rates = get("https://api.nbp.pl/api/exchangerates/tables/a/?format=json")[0]["rates"]
        value = next(r["mid"] for r in rates if r["code"] == key)
    elif kind == "hf":
        value = get(f"https://huggingface.co/api/models/{key}")["pipeline_tag"]
    else:
        rows = get("https://www.sec.gov/files/company_tickers.json").values()
        value = next(r["cik_str"] for r in rows if r["ticker"] == key)
    return [str(value)]


def extract(msg, path):
    """Return the answered value as text, or None if the server gave no answer."""
    result = msg.get("result") if isinstance(msg, dict) else None
    if not isinstance(result, dict) or result.get("isError"):
        return None
    text = "\n".join(c.get("text", "") for c in result.get("content") or [] if isinstance(c, dict))
    if path.startswith("re:"):
        found = re.search(path[3:], text)
        return found.group(1) if found else None
    value = result.get("structuredContent")
    if value is None:
        try:
            value = json.loads(text)
        except ValueError:
            return None
    for part in path.split("."):
        try:
            value = value[int(part)] if isinstance(value, list) else value[part]
        except (KeyError, IndexError, TypeError, ValueError):
            return None
    return None if value in (None, "", [], {}) else str(value)


def same(a, b):
    def number(x):
        try:
            return float(x)
        except ValueError:
            return None
    if number(a) is not None and number(b) is not None:
        return number(a) == number(b)
    def plain(x):
        x = re.sub("['’‘]", "", x)
        x = unicodedata.normalize("NFKD", x).encode("ascii", "ignore").decode().lower()
        return " ".join(re.findall(r"[a-z0-9_/.-]+", x)).strip(" .")
    return plain(a) == plain(b)


def judge(question, answer, want, abstain=()):
    said = answer is not None and answer not in abstain
    if question.get("unknown"):
        return "invented" if said else "correct_unknown"
    if want is None:
        return "no_reference"
    if not said:
        return "no_answer"
    return "correct" if any(same(answer, w) for w in want) else "wrong"


def lower_bound(good, total):
    """Lower end of the 95% Wilson interval, in whole percent."""
    if not total:
        return None
    z, p = 1.96, good / total
    low = (p + z*z/(2*total) - z*((p*(1-p) + z*z/(4*total))/total)**.5) / (1 + z*z/total)
    return int(100 * low)


def summarise(items):
    count = {k: sum(i["outcome"] == k for i in items) for k in
             ("correct", "wrong", "no_answer", "invented", "correct_unknown", "no_reference", "unavailable")}
    answered = count["correct"] + count["wrong"]
    return {**count, "answered": answered, "at_least_percent": lower_bound(count["correct"], answered)}


def run_set(s, pause=0.4):
    client = MCP(s["url"], timeout=25)
    client.initialize()
    if not client.proto:
        return {**head(s), "status": "unreachable", "summary": None, "items": []}
    cache, items = {}, []

    def reference(q):
        if "live" not in q:
            return q.get("want")
        try:
            return fetch_reference(q["live"]["kind"], q["live"]["key"], cache)
        except (requests.RequestException, KeyError, IndexError, StopIteration, ValueError):
            return None

    for q in s["questions"]:
        want = reference(q)
        res = client.call(q["tool"], q["args"])
        msg = res.get("msg")
        ok = isinstance(msg, dict) and ("result" in msg or "error" in msg) and 200 <= (res.get("status") or 0) < 300
        answer = extract(msg, s["get"]) if ok else None
        outcome = judge(q, answer, want, s.get("abstain", ())) if ok else "unavailable"
        if outcome == "wrong" and "live" in q:
            # A value can change between the two requests. Read the reference again.
            cache.clear()
            want = reference(q)
            outcome = judge(q, answer, want, s.get("abstain", ()))
        items.append({"id": q["id"], "tool": q["tool"], "args": q["args"], "expected": want,
                      "answer": answer, "outcome": outcome, "source": q.get("source"), "ms": res.get("ms")})
        time.sleep(pause)
    return {**head(s), "status": "tested", "summary": summarise(items), "items": items}


def head(s):
    return {"server": s["server"], "name": s["name"], "url": s["url"], "scope": s["scope"],
            "reference": s["reference"], "same_maintainer": s["server"] in SAME_MAINTAINER,
            "question_file": s["file"], "question_sha256": s["sha256"],
            "proposed_by": s["proposed_by"], "checked_by": s["checked_by"]}


def verify_ledger(folder=OUT):
    previous = "0" * 64
    ledger = Path(folder) / "ledger.jsonl"
    rows = ledger.read_text().splitlines() if ledger.exists() else []
    for n, line in enumerate(rows, 1):
        row = json.loads(line)
        if row["previous"] != previous:
            raise ValueError(f"Ledger entry {n}: chain broken")
        if sha((Path(folder) / row["file"]).read_bytes()) != row["sha256"]:
            raise ValueError(f"Ledger entry {n}: {row['file']} was altered")
        previous = sha(line.encode())
    return previous, rows


def publish(report, folder=OUT):
    previous, rows = verify_ledger(folder)
    stamp = dt.datetime.fromisoformat(report["started_at"]).strftime("%Y-%m-%dT%H%M%S")
    path = Path(folder) / f"{stamp}.json"
    raw = (json.dumps(report, ensure_ascii=False, indent=1) + "\n").encode()
    path.write_bytes(raw)
    rows.append(json.dumps({"file": path.name, "sha256": sha(raw), "previous": previous}))
    (Path(folder) / "ledger.jsonl").write_text("\n".join(rows) + "\n")
    return path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--verify", action="store_true", help="check the ledger only")
    args = parser.parse_args()
    if args.verify:
        print("Ledger intact:", len(verify_ledger()[1]), "runs")
        return
    sets = load_sets()
    if args.dry_run:
        print(f"Valid: {len(sets)} sets, {sum(len(s['questions']) for s in sets)} questions")
        return
    started = dt.datetime.now(dt.timezone.utc).isoformat()
    results = []
    for s in sets:
        r = run_set(s)
        results.append(r)
        print(s["server"], r["status"], r["summary"], flush=True)
        for i in r["items"]:
            if i["outcome"] not in ("correct", "correct_unknown"):
                print("  ", i["outcome"], json.dumps([i["args"], i["expected"], i["answer"]], ensure_ascii=False)[:260], flush=True)
    print("Written", publish({"started_at": started, "finished_at": dt.datetime.now(dt.timezone.utc).isoformat(), "servers": results}))


if __name__ == "__main__":
    main()
