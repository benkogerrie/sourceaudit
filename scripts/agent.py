#!/usr/bin/env python3
"""Let a cheap model propose audit questions. A script, not the model, decides which ones count.

The model only supplies an input and the answer it expects. The source address is built from
control/agent.json, so the model cannot choose or invent a source.
"""
import argparse
import datetime as dt
import html
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path
import requests
from depth import HEADERS, load_sets, same

ROOT = Path(__file__).resolve().parents[1]
CONTROL = ROOT / "control/agent.json"
DATA = ROOT / "data/agent"
API = "https://api.deepseek.com/chat/completions"
FACTS, UNKNOWN, MAX_CALLS, MAX_TOKENS = 30, 4, 3, 6000


def now():
    return dt.datetime.now(dt.timezone.utc)


def validate(c):
    limit = c["monthly_limit_usd"]
    if type(c["enabled"]) is not bool or isinstance(limit, bool) or not isinstance(limit, (int, float)) or not 0 <= limit <= 100:
        raise ValueError("enabled must be true or false and the monthly limit between 0 and 100 dollars")
    if min(c["price_per_million_usd"][k] for k in ("input", "output")) <= 0:
        raise ValueError("Prices must be above zero, otherwise the limit does nothing")
    for name, s in c["servers"].items():
        if type(s["enabled"]) is not bool or not s["source_url"].startswith("https://"):
            raise ValueError(f"{name}: invalid settings")
        re.compile(s["input_pattern"])
    return c


def current_settings():
    """Read the switches from main right before every paid call, so Stop works during a run."""
    subprocess.run(["git", "fetch", "-q", "origin", "main"], cwd=ROOT, check=True, timeout=60)
    raw = subprocess.run(["git", "show", "origin/main:control/agent.json"], cwd=ROOT, check=True, capture_output=True, text=True).stdout
    return validate(json.loads(raw))


# Costs

def costs(folder=DATA):
    path = Path(folder) / "costs.jsonl"
    return [json.loads(l) for l in path.read_text().splitlines()] if path.exists() else []


def spent(month, folder=DATA):
    return sum(r["usd"] for r in costs(folder) if r["at"].startswith(month))


def price(c, tokens_in, tokens_out):
    p = c["price_per_million_usd"]
    return (tokens_in * p["input"] + tokens_out * p["output"]) / 1e6


class Stopped(Exception):
    pass


def ask(prompt, server, settings, folder=DATA, post=requests.post):
    c = settings()
    if not c["enabled"] or not c["servers"].get(server, {}).get("enabled"):
        raise Stopped("uitgezet")
    # One token per byte is more than any real text uses, so this is an upper bound.
    ceiling = price(c, len(prompt.encode()) + 500, MAX_TOKENS)
    if spent(now().strftime("%Y-%m"), folder) + ceiling > c["monthly_limit_usd"]:
        raise Stopped("maandlimiet bereikt")
    row = {"at": now().isoformat(timespec="seconds"), "server": server, "model": c["model"], "usd": round(ceiling, 6), "estimated": True}
    content = None
    try:
        r = post(API, timeout=300, headers={"Authorization": "Bearer " + os.environ["DEEPSEEK_API_KEY"]}, json={
            "model": c["model"], "max_tokens": MAX_TOKENS, "thinking": {"type": "disabled"},
            "response_format": {"type": "json_object"}, "messages": [{"role": "user", "content": prompt}]})
        if r.status_code != 200:
            # Never print the response headers or request: they can hold the key.
            raise Stopped(f"DeepSeek gaf fout {r.status_code}")
        body = r.json()
        u = body["usage"]
        row |= {"tokens_in": u["prompt_tokens"], "tokens_out": u["completion_tokens"], "estimated": False,
                "usd": round(price(c, u["prompt_tokens"], u["completion_tokens"]), 6)}
        content = body["choices"][0]["message"]["content"]
    except (requests.RequestException, ValueError, KeyError, IndexError, TypeError) as e:
        raise Stopped(f"DeepSeek gaf geen bruikbaar antwoord ({type(e).__name__})") from None
    finally:
        # Without a usage report the ceiling is booked: too high is safer than too low.
        Path(folder).mkdir(parents=True, exist_ok=True)
        with open(Path(folder) / "costs.jsonl", "a") as f:
            f.write(json.dumps(row) + "\n")
    return content


# Questions

def make_prompt(s, facts, unknown, used):
    return f"""Write test questions for a server that answers from an official source.
Subject: {s['about']}.
Give {facts} real inputs with the exact official answer, and {unknown} made-up inputs that look real but do not exist.
Choose real inputs that are easy to get wrong: similar names, exceptions, letters after numbers, little-known entries. Only use inputs you are sure of.
Input format: {s['input_format']}
Do not use these inputs: {'; '.join(sorted(used)) or 'none'}
Reply with JSON only: {{"facts":[{{"input":"...","answer":"..."}}],"made_up":["..."]}}"""


def parse(content):
    try:
        d = json.loads(content)
        facts = [(str(f["input"]).strip(), str(f["answer"]).strip()) for f in d["facts"]]
        return facts + [(str(x).strip(), None) for x in d["made_up"]]
    except (ValueError, KeyError, TypeError):
        return []


def page_text(raw):
    raw = re.sub(r"(?is)<(script|style)\b.*?</\1>", " ", raw)
    raw = re.sub(r"(?i)<(/?(p|div|h[1-6]|li|tr|table)\b|br)[^>]*>", "\n", raw)
    text = html.unescape(re.sub(r"<[^>]+>", "", raw)).replace("\xa0", " ")
    return "\n".join(" ".join(l.split()) for l in text.splitlines() if l.strip())


def fetch(url):
    for wait in (2, 5, 0):
        try:
            r = requests.get(url, headers=HEADERS, timeout=30)
            if r.status_code in (200, 404):
                return page_text(r.text)
        except requests.RequestException:
            pass
        time.sleep(wait)
    return None


def check(s, value, answer, used, get=fetch):
    """Return (accepted, reason, source, official answer)."""
    m = re.fullmatch(s["input_pattern"], value)
    if not m:
        return False, "Verkeerd geschreven invoer", None, None
    if value in used:
        return False, "Bestaat al", None, None
    url = s["source_url"].format(**m.groupdict())
    text = get(url)
    if not text:
        return False, "Officiële bron was niet bereikbaar", url, None
    found = re.search("(?m)^" + s["source_heading"].replace("{section}", re.escape(m["section"])), text)
    official = found["answer"].strip() if found else None
    if answer is None:
        if official:
            return False, "Zogenaamd verzonnen, maar bestaat echt", url, official
        if not re.search(s["source_missing"], text):
            return False, "Bron zegt niet duidelijk dat dit niet bestaat", url, None
        return True, "Bestaat niet volgens de bron", url, None
    if not official:
        return False, "Niet gevonden in de officiële bron", url, None
    if not same(answer, official):
        return False, "Antwoord wijkt af van de officiële bron", url, official
    return True, "Klopt met de officiële bron", url, official


def run(server, settings=current_settings, folder=DATA, post=requests.post, get=fetch, pause=1):
    s = settings()["servers"][server]
    used = {str(q["args"].get(s["argument"])) for x in load_sets() if x["server"] == server for q in x["questions"]}
    for old in (Path(folder) / "runs").glob(f"*-{server}.json"):
        used |= {q["input"] for q in json.loads(old.read_text())["questions"] if q["accepted"]}
    started, items, note = now(), [], None
    before = sum(r["usd"] for r in costs(folder))

    def count(unknown):
        return sum(q["accepted"] and q["made_up"] == unknown for q in items)

    for _ in range(MAX_CALLS):
        facts, unknown = FACTS - count(False), UNKNOWN - count(True)
        if facts <= 0 and unknown <= 0:
            break
        try:
            tried = used | {q["input"] for q in items}
            content = ask(make_prompt(s, facts + 6 if facts > 0 else 0, unknown + 2 if unknown > 0 else 0, tried), server, settings, folder, post)
        except Stopped as e:
            note = str(e)
            break
        for value, answer in parse(content)[:60]:
            ok, reason, url, official = check(s, value, answer, used | {q["input"] for q in items}, get)
            if ok and count(answer is None) >= (UNKNOWN if answer is None else FACTS):
                continue
            items.append({"input": value[:200], "answer": answer and answer[:500], "made_up": answer is None, "accepted": ok,
                          "reason": reason, "official": official, "source": url})
            time.sleep(pause)
    done = count(False) >= FACTS and count(True) >= UNKNOWN
    report = {"server": server, "started_at": started.isoformat(timespec="seconds"), "status": "klaar" if done else "gestopt" if note else "onvolledig",
              "note": note, "facts": count(False), "made_up": count(True), "rejected": sum(not q["accepted"] for q in items),
              "usd": round(sum(r["usd"] for r in costs(folder)) - before, 6), "questions": items}
    path = Path(folder) / "runs" / f"{started:%Y-%m-%dT%H%M%S}-{server}.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(report, ensure_ascii=False, indent=1) + "\n")
    write_index(folder)
    return report


def write_index(folder=DATA):
    days, servers = {}, {}
    for r in costs(folder):
        month = r["at"][:7]
        days[r["at"][:10]] = round(days.get(r["at"][:10], 0) + r["usd"], 6)
        servers.setdefault(month, {})
        servers[month][r["server"]] = round(servers[month].get(r["server"], 0) + r["usd"], 6)
    runs = []
    for p in sorted((Path(folder) / "runs").glob("*.json"), reverse=True)[:20]:
        runs.append({k: v for k, v in json.loads(p.read_text()).items() if k != "questions"} | {"file": p.name})
    (Path(folder) / "index.json").write_text(json.dumps({"cost_per_day": days, "cost_per_server": servers, "runs": runs}, ensure_ascii=False, indent=1) + "\n")


def change(c, action, server=None, limit=None):
    """The only edits that the control form can make."""
    if action in ("alles aan", "alles uit"):
        c["enabled"] = action == "alles aan"
    elif action in ("server aan", "server uit"):
        c["servers"][server]["enabled"] = action == "server aan"
    elif action == "maandlimiet":
        c["monthly_limit_usd"] = float(str(limit).replace(",", "."))
    else:
        raise ValueError("Unknown action")
    return validate(c)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("command", choices=("run", "set", "validate", "check-source"))
    a = p.parse_args()
    c = validate(json.loads(CONTROL.read_text()))
    if a.command == "validate":
        print("Settings valid")
    elif a.command == "set":
        change(c, os.environ["ACTION"], os.environ.get("SERVER"), os.environ.get("LIMIT"))
        CONTROL.write_text(json.dumps(c, ensure_ascii=False, indent=2) + "\n")
        print("Aan" if c["enabled"] else "Uit", "- limiet", c["monthly_limit_usd"], "dollar per maand")
    elif a.command == "check-source":
        # Live proof that the checker accepts the truth and refuses errors. Costs nothing.
        s, bad = c["servers"]["groundrules"], 0
        for value, answer, want in (("17 U.S.C. 107", "Limitations on exclusive rights: Fair use", True), ("5 U.S.C. 552a", "Records maintained on individuals", True),
                                    ("17 U.S.C. 107", "Fair use of music", False), ("17 U.S.C. 107", None, False), ("17 U.S.C. 9999", None, True), ("17 U.S.C. 9999", "Fair use", False)):
            got = check(s, value, answer, set())
            print("ok " if got[0] is want else "BAD", value, "|", answer, "->", got[1], "|", got[3])
            if got[0] is not want:
                bad += 1
                print("    page:", repr((fetch(got[2]) or "unreachable")[:1500]))
        sys.exit(bool(bad))
    else:
        if not c["enabled"]:
            return print("De vragenmaker staat uit. Er is niets gevraagd en niets uitgegeven.")
        if not os.environ.get("DEEPSEEK_API_KEY"):
            sys.exit("DEEPSEEK_API_KEY is nog niet ingesteld in GitHub.")
        for server, s in c["servers"].items():
            if s["enabled"]:
                r = run(server)
                print(server, r["status"], r["note"] or "", f"{r['facts']} feiten, {r['made_up']} verzonnen, {r['rejected']} afgekeurd, ${r['usd']:.4f}")


if __name__ == "__main__":
    main()
