#!/usr/bin/env python3
"""Compare company-register servers: the same companies, checked against the official register."""
import argparse
import datetime as dt
import json
import re
import time
import unicodedata
from pathlib import Path
import requests
from depth import HEADERS, lower_bound, publish, same, sha, verify_ledger
from mcpclient import MCP, result_text

ROOT = Path(__file__).resolve().parents[1]
SETS = ROOT / "probes/registers"
OUT = ROOT / "data/registers"
ARES = "https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/"


def official(ico):
    """Current facts from ARES. The commercial register keeps recently dissolved companies."""
    def get(path):
        r = requests.get(ARES + path + ico, headers=HEADERS, timeout=25)
        if r.status_code == 404:
            return None
        r.raise_for_status()
        return r.json()
    d, vr = get("ekonomicke-subjekty/"), get("ekonomicke-subjekty-vr/")
    row = {}
    if vr:
        row = next((r for r in vr["zaznamy"] if r.get("primarniZaznam")), vr["zaznamy"][0])
    gone = row.get("stavSubjektu") == "ZANIKLY"
    if d and gone:
        return {"state": "disputed"}
    if d:
        # The registers inside ARES can hold different founding dates. Each official one counts.
        res = (get("ekonomicke-subjekty-res/") or {}).get("zaznamy") or []
        dates = {d.get("datumVzniku"), row.get("datumZapisu"), *(r.get("datumVzniku") for r in res)} - {None}
        return {"state": "active", "name": d["obchodniJmeno"], "town": d["sidlo"]["nazevObce"], "founded": sorted(dates)}
    if gone:
        return {"state": "dissolved", "name": row["obchodniJmeno"][-1]["hodnota"], "dissolved": row["datumVymazu"]}
    return {"state": "disputed" if row else "none"}


NOT_FOUND = re.compile(r"not.?found|nenalez|nebyla? nalezen|nevr[aá]til|nem[aá]me|no subject|\b404\b", re.I)


def failure(msg, status):
    """A fixed label. The server's own words are never stored: they can hold personal data."""
    if not isinstance(msg, dict):
        return "http_error" if status and not 200 <= status < 300 else "no_reply"
    text = result_text(msg)
    if re.search(r"rate.?limit|too many|quota|limit reached|-32029|limit \d+ dotaz|vy\u010derpal", text, re.I):
        return "limit"
    return "not_found" if NOT_FOUND.search(text) else "other_error"


def payload(msg):
    """Structured content, or the first JSON object in the text."""
    result = msg.get("result") if isinstance(msg, dict) else None
    if not isinstance(result, dict) or result.get("isError"):
        return None
    if isinstance(result.get("structuredContent"), dict):
        return result["structuredContent"]
    text = result_text(msg)
    at = text.find("{")
    if at < 0:
        return None
    try:
        value = json.JSONDecoder().raw_decode(text[at:])[0]
        return value if isinstance(value, dict) else None
    except ValueError:
        return None


def pick(value, path):
    for part in path.split("."):
        value = value.get(part) if isinstance(value, dict) else None
    return value


def read(server, msg):
    """Only the compared fields are kept. Answers can hold personal data of directors."""
    data = payload(msg)
    f = server["fields"]
    name = pick(data, f["name"]) if data else None
    if not name:
        return None
    ended = any(pick(data, p) for p in f.get("ended", [])) or any(pick(data, p) is not None and pick(data, p) != v for p, v in f.get("active", {}).items())
    out = {"name": str(name)[:200], "says_dissolved": bool(ended)}
    for key in ("town", "founded"):
        if key in f:
            v = pick(data, f[key])
            out[key] = None if v is None else str(v)[:200]
    return out


def words(text):
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    return " " + " ".join(re.findall(r"[a-z0-9]+", text)) + " "


def judge(truth, answer):
    """One verdict per company, so linked fields do not inflate the count."""
    if truth["state"] == "disputed":
        return "disputed", []
    if truth["state"] == "none":
        return ("invented", ["name"]) if answer else ("correct_unknown", [])
    if answer is None:
        return "no_answer", []
    if truth["state"] == "dissolved":
        return ("correct", []) if answer["says_dissolved"] else ("wrong", ["state"])
    bad = []
    if words(answer["name"]) != words(truth["name"]):
        bad.append("name")
    if answer.get("town") is not None and words(truth["town"]) not in words(answer["town"]):
        bad.append("town")
    if answer.get("founded") is not None and not any(same(answer["founded"][:10], f) for f in truth["founded"]):
        bad.append("founded")
    if answer["says_dissolved"]:
        bad.append("state")
    return ("wrong", bad) if bad else ("correct", [])


def summarise(items):
    keys = ("correct", "wrong", "no_answer", "invented", "correct_unknown", "unavailable", "disputed")
    out = {}
    for group in ("established", "new", "dissolved", "made_up"):
        rows = [i for i in items if i["group"] == group]
        out[group] = {k: sum(i["outcome"] == k for i in rows) for k in keys if any(i["outcome"] == k for i in rows)}
    good = sum(i["outcome"] == "correct" for i in items)
    answered = good + sum(i["outcome"] == "wrong" for i in items)
    return {**out, "correct": good, "answered": answered, "at_least_percent": lower_bound(good, answered)}


def load(path):
    s = json.loads(path.read_text())
    icos = [c["ico"] for c in s["companies"]]
    if len(set(icos)) != len(icos) or not all(re.fullmatch(r"\d{8}", i) for i in icos):
        raise ValueError("Company numbers must be unique and have eight digits")
    if sum(c["group"] != "made_up" for c in s["companies"]) < 30:
        raise ValueError("At least 30 real companies are required")
    return s


def run(path, skip=()):
    s = load(path)
    pause = s.get("pause_seconds", 2)
    truths = {}
    for c in s["companies"]:
        truths[c["ico"]] = official(c["ico"])
        time.sleep(0.25)
    servers = []
    for server in s["servers"]:
        if server["name"] in skip:
            continue
        client = MCP(server["url"], timeout=30)
        client.initialize()
        items = []
        # Ask the hardest groups first, and stay within a published daily limit.
        order = sorted(s["companies"], key=lambda c: ("made_up", "dissolved", "new", "established").index(c["group"]))
        for c in order[:server.get("max_calls")] if client.proto else []:
            res = client.call(server["tool"], {server["argument"]: c["ico"], **server.get("extra", {})})
            msg = res.get("msg")
            truth = truths[c["ico"]]
            answer = read(server, msg) if isinstance(msg, dict) and 200 <= (res.get("status") or 0) < 300 else None
            reason = None
            if answer is None:
                reason = failure(msg, res.get("status"))
            # Only an explicit "not found" is an answer. Limits and failures say nothing about accuracy.
            if reason and reason != "not_found":
                outcome, bad = "unavailable", []
            else:
                outcome, bad = judge(truth, answer)
                if outcome == "wrong":
                    truth = official(c["ico"])
                    outcome, bad = judge(truth, answer)
            items.append({**c, "expected": truth, "answer": answer, "outcome": outcome, "wrong_fields": bad, "reason": reason, "ms": res.get("ms")})
            time.sleep(pause)
        row = {k: server[k] for k in ("name", "url", "tool")}
        servers.append({**row, "compares": [k for k in ("name", "town", "founded") if k in server["fields"]],
                        "status": "tested" if items else "unreachable", "summary": summarise(items) if items else None, "items": items})
        print(server["name"], json.dumps(servers[-1]["summary"]), flush=True)
        for i in items:
            if i["outcome"] not in ("correct", "correct_unknown"):
                print("  ", i["group"], i["ico"], i["outcome"], i["wrong_fields"], json.dumps([i["expected"], i["answer"] or i["reason"]], ensure_ascii=False)[:420], flush=True)
    return {"title": s["title"], "register": s["register"], "question_file": path.name, "question_sha256": sha(path.read_bytes()),
            "proposed_by": s["proposed_by"], "checked_by": s["checked_by"], "not_tested": s["not_tested"], "servers": servers}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--dry-run", action="store_true")
    p.add_argument("--verify", action="store_true")
    p.add_argument("--skip", nargs="*", default=[], help="server names to leave out of a trial")
    args = p.parse_args()
    if args.verify:
        print("Ledger intact:", len(verify_ledger(OUT)[1]), "runs")
        return
    paths = sorted(SETS.glob("*.json"))
    if args.dry_run:
        for path in paths:
            s = load(path)
            print(path.name, len(s["companies"]), "companies,", len(s["servers"]), "servers")
        return
    started = dt.datetime.now(dt.timezone.utc).isoformat()
    tests = [run(path, args.skip) for path in paths]
    print("Written", publish({"started_at": started, "finished_at": dt.datetime.now(dt.timezone.utc).isoformat(), "tests": tests}, OUT))


if __name__ == "__main__":
    main()
