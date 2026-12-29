#!/usr/bin/env python3
"""Make audit questions the way a user would ask them.

The script picks sections from the official text in data/law, so the right answer is known before
any model is involved. The model only words the question. A second, blind call must then find the
same section among look-alikes, and a third must back every detail with words from the law. The
script looks those words up itself. Both calls can only reject a question, never change its answer.
"""
import argparse
import datetime as dt
import functools
import gzip
import json
import os
import random
import re
import subprocess
import sys
import time
from pathlib import Path
import requests

ROOT = Path(__file__).resolve().parents[1]
CONTROL = ROOT / "control/agent.json"
DATA = ROOT / "data/agent"
API = "https://api.deepseek.com/chat/completions"
REVIEW_API = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
REVIEW_TOKENS = 8000
FACTS, UNKNOWN, BATCH, MAX_BATCHES, MAX_TOKENS = 30, 4, 10, 6, 4000
LONGEST = 8000  # characters: the fact check must be able to read the whole section


def now():
    return dt.datetime.now(dt.timezone.utc)


def validate(c):
    limit = c["monthly_limit_usd"]
    if type(c["enabled"]) is not bool or isinstance(limit, bool) or not isinstance(limit, (int, float)) or not 0 <= limit <= 100:
        raise ValueError("enabled must be true or false and the monthly limit between 0 and 100 dollars")
    if min(x["price_per_million_usd"][k] for x in (c, c["reviewer"]) for k in ("input", "output")) <= 0:
        raise ValueError("Prices must be above zero, otherwise the limit does nothing")
    if not re.fullmatch(r"[a-z0-9.-]+", c["reviewer"]["model"]) or "deepseek" in c["reviewer"]["model"]:
        raise ValueError("The reviewer must be a different model")
    for name, t in c["search_tests"].items():
        if not t["url"].startswith("https://") or not t["name"]:
            raise ValueError(f"{name}: invalid search test")
    for name, s in c["servers"].items():
        if type(s["enabled"]) is not bool or not s["source_url"].startswith("https://"):
            raise ValueError(f"{name}: invalid settings")
        if not s["law"] or not all((ROOT / "data/law" / code).is_dir() for code in s["law"].values()):
            raise ValueError(f"{name}: no stored official text")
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


def deepseek(c, prompt):
    def read(body):
        u = body["usage"]
        return body["choices"][0]["message"]["content"], u["prompt_tokens"], u["completion_tokens"]
    return API, {"Authorization": "Bearer " + os.environ["DEEPSEEK_API_KEY"]}, {
        "model": c["model"], "max_tokens": MAX_TOKENS, "thinking": {"type": "disabled"},
        "response_format": {"type": "json_object"}, "messages": [{"role": "user", "content": prompt}]}, MAX_TOKENS, read


def gemini(c, prompt):
    def read(body):
        u = body["usageMetadata"]
        text = "".join(x.get("text", "") for x in body["candidates"][0]["content"]["parts"])
        return text, u["promptTokenCount"], u.get("candidatesTokenCount", 0) + u.get("thoughtsTokenCount", 0)
    return REVIEW_API.format(model=c["model"]), {"x-goog-api-key": os.environ["GEMINI_API_KEY"]}, {
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {"responseMimeType": "application/json", "maxOutputTokens": REVIEW_TOKENS}}, REVIEW_TOKENS, read


def ask(prompt, server, settings, folder=DATA, post=requests.post, reviewer=False, wait=45):
    """The only place that calls a paid model. Writer and reviewer share the switches and the monthly limit."""
    c = settings()
    if not c["enabled"] or not c["servers"].get(server, {}).get("enabled"):
        raise Stopped("uitgezet")
    limit = c["monthly_limit_usd"]
    c, name = (c["reviewer"], "Gemini") if reviewer else (c, "DeepSeek")
    url, headers, body, most, read = (gemini if reviewer else deepseek)(c, prompt)
    # One token per byte is more than any real text uses, so this is an upper bound.
    ceiling = price(c, len(prompt.encode()) + 500, most)
    if spent(now().strftime("%Y-%m"), folder) + ceiling > limit:
        raise Stopped("maandlimiet bereikt")
    row = {"at": now().isoformat(timespec="seconds"), "server": server, "model": c["model"], "usd": round(ceiling, 6), "estimated": True}
    content = None
    try:
        for attempt in range(5):
            reply = post(url, timeout=300, headers=headers, json=body)
            if reply.status_code not in (429, 503) or attempt == 4:
                break
            time.sleep(wait)  # Busy, or over the few calls per minute of the free tier.
        if reply.status_code != 200:
            # Never print the response headers or request: they can hold the key.
            raise Stopped(f"{name} gaf fout {reply.status_code}")
        content, tokens_in, tokens_out = read(reply.json())
        row |= {"tokens_in": tokens_in, "tokens_out": tokens_out, "estimated": False, "usd": round(price(c, tokens_in, tokens_out), 6)}
    except (requests.RequestException, ValueError, KeyError, IndexError, TypeError) as e:
        raise Stopped(f"{name} gaf geen bruikbaar antwoord ({type(e).__name__})") from None
    finally:
        # Without a usage report the ceiling is booked: too high is safer than too low.
        Path(folder).mkdir(parents=True, exist_ok=True)
        with open(Path(folder) / "costs.jsonl", "a") as f:
            f.write(json.dumps(row) + "\n")
    return content


# Official text

@functools.lru_cache
def official_sections(code):
    """Number -> (heading, text) from the pinned official release in data/law."""
    rows = {}
    for path in sorted((ROOT / "data/law" / code).glob("*.gz")):
        rows |= json.loads(gzip.decompress(path.read_bytes()))
    if not rows:
        raise ValueError(f"No stored law text for {code}")
    out = {}
    for key, row in rows.items():
        lines = row["text"].split("\n")
        out[key] = (lines[1].strip(), " ".join(lines[2:]).strip())
    return out


SMALL = set("a an and any are as at be by for from in into is it its not of on or other than that the this to under with".split())


def words(text):
    return {w for w in re.findall(r"[a-z]+", text.lower()) if w not in SMALL}


def alike(a, b):
    a, b = words(a), words(b)
    return len(a & b) / len(a | b) if a | b else 0


def look_alikes(law, section, n):
    """The other sections with the most similar headings."""
    heading = law[section][0]
    return sorted((k for k in law if k != section), key=lambda k: (-alike(heading, law[k][0]), k))[:n]


def pick(s, used, rng, sections=official_sections):
    """Sections with a heading of their own, those with the closest look-alikes first. Titles take turns."""
    queues = []
    for title, code in s["law"].items():
        law = sections(code)
        seen = [h.lower() for h, _ in law.values()]
        fit = [k for k, (h, text) in law.items() if seen.count(h.lower()) == 1 and len(words(h)) >= 2 and 300 <= len(text) <= LONGEST
               and s["citation"].format(title=title, section=k) not in used]
        score = {k: alike(law[k][0], law[look_alikes(law, k, 1)[0]][0]) for k in fit}
        hard = sorted(fit, key=lambda k: (-score[k], k))
        half = hard[:max(FACTS * 2, len(hard) // 2)]
        rng.shuffle(half)
        queues.append([(title, k) for k in half])
    return [q[i] for i in range(max(map(len, queues))) for q in queues if i < len(q)]


def made_up(s, used, rng, sections=official_sections):
    """Numbers beyond the last section. A gap between existing numbers could be a repealed section."""
    out = []
    titles = list(s["law"].items())
    while len(out) < UNKNOWN:
        title, code = titles[len(out) % len(titles)]
        last = max(int(re.match(r"\d+", k)[0]) for k in sections(code))
        value = s["citation"].format(title=title, section=rng.randint(last + 100, last * 3))
        if value not in used and value not in out:
            out.append(value)
    return out


# Questions

def write_prompt(rows):
    items = [{"id": i, "heading": r["answer"], "text": r["text"]} for i, r in enumerate(rows, 1)]
    return f"""For each section of United States law below, write one question that an ordinary person might ask and that this section answers.
Describe a situation or a need in everyday English, one sentence, at most 30 words. Make it specific enough that only this section fits.
Use only facts from the text. Do not add examples, parties or situations that the text does not cover.
Do not mention a section number, the law's name or the heading, and do not copy the heading's wording.
Reply with JSON only: {{"questions":[{{"id":1,"question":"..."}}]}}
{json.dumps(items, ensure_ascii=False)}"""


def blind_prompt(rows):
    items = [{"id": i, "question": r["question"], "options": r["options"]} for i, r in enumerate(rows, 1)]
    return f"""For each question, choose the one section of law that answers it. Choose "none" if no option answers it or if more than one does equally well.
Reply with JSON only: {{"answers":[{{"id":1,"choice":"A"}}]}}
{json.dumps(items, ensure_ascii=False)}"""


def facts_prompt(rows):
    items = [{"id": i, "question": r["question"], "text": r["text"]} for i, r in enumerate(rows, 1)]
    return f"""You are checking exam questions for mistakes. Each question must be answered by the text next to it, and every detail in it must agree with that text.
Break each question into its details: who, what, when, under which condition. For each detail, copy the shortest passage of at least three words from the text that supports it, word for word. Use an empty quote if the text does not support the detail, says something different, or is about another kind of person, product or situation.
Set "clear" to false if the question is so vague that a reader could not tell which subject it is about.
Reply with JSON only: {{"checks":[{{"id":1,"clear":true,"details":[{{"detail":"...","quote":"..."}}]}}]}}
{json.dumps(items, ensure_ascii=False)}"""


def plain(text):
    return " ".join(re.sub(r"[^a-z0-9]+", " ", text.lower().translate(str.maketrans("", "", "'’‘"))).split())


def unsupported(content, rows):
    """{id: reason} for every question whose details the script cannot find in the law."""
    try:
        checks = {int(x["id"]): x for x in json.loads(content)["checks"]}
    except (ValueError, KeyError, TypeError):
        checks = {}
    out = {}
    for i, r in enumerate(rows, 1):
        law = f" {plain(r['answer'] + ' ' + r['text'])} "
        try:
            c = checks[i]
            details = [(" ".join(str(d["detail"]).split())[:120], plain(str(d["quote"]))) for d in c["details"]]
            if c["clear"] is not True:
                out[i] = "Te vaag"
            elif not details:
                out[i] = "Feitencontrole gaf geen bruikbaar antwoord"
            else:
                bad = [d for d, quote in details if len(quote.split()) < 3 or f" {quote} " not in law]
                if bad:
                    out[i] = "Staat niet zo in de wet: " + "; ".join(bad)
        except (KeyError, TypeError):
            out[i] = "Feitencontrole gaf geen bruikbaar antwoord"
    return out


def parse(content, key, field):
    """{id: text} from a model reply. Anything malformed counts as missing."""
    try:
        return {int(x["id"]): " ".join(str(x[field]).split()) for x in json.loads(content)[key]}
    except (ValueError, KeyError, TypeError):
        return {}


def flaw(question, row):
    """What a script can see is wrong with a question."""
    if not question or not question.endswith("?") or not 20 <= len(question) <= 300:
        return "Geen bruikbare vraag"
    if re.search(r"(?i)u\.?\s?s\.?\s?c\b|\bsection\s+\d|\btitle\s+\d|§", question) or re.search(rf"\b{re.escape(row['section'])}\b", question):
        return "Noemt het wetsartikel"
    heading = words(row["answer"])
    if len(heading & words(question)) / len(heading) > .75:
        return "Geeft de titel van het artikel al weg"
    return None


def batch(rows, s, rng, call, sections):
    """Fill in question, accepted and reason for each row."""
    replies = parse(call(write_prompt(rows)), "questions", "question")
    left = []
    for i, r in enumerate(rows, 1):
        r["question"] = replies.get(i, "")[:300]
        r["reason"] = flaw(r["question"], r)
        if not r["reason"]:
            law = sections(s["law"][r["title"]])
            keys = [r["section"], *look_alikes(law, r["section"], 5)]
            rng.shuffle(keys)
            r["options"] = {chr(65 + n): f"{law[k][0]}: {law[k][1][:300]}" for n, k in enumerate(keys)}
            r["right"] = chr(65 + keys.index(r["section"]))
            left.append(r)
    choices = parse(call(blind_prompt(left)), "answers", "choice") if left else {}
    for i, r in enumerate(left, 1):
        if choices.get(i, "").upper() != r["right"]:
            r["reason"] = "Past niet duidelijk op één artikel"
    left = [r for r in left if not r["reason"]]
    wrong = unsupported(call(facts_prompt(left)), left) if left else {}
    for i, r in enumerate(left, 1):
        r["accepted"] = i not in wrong
        r["reason"] = wrong.get(i, "Past op één artikel en elk detail staat in de wet")


def run(server, settings=current_settings, folder=DATA, post=requests.post, sections=official_sections, rng=None):
    s = settings()["servers"][server]
    started, items, note = now(), [], None
    rng = rng or random.Random(started.isoformat())
    before = sum(r["usd"] for r in costs(folder))
    used = set()
    for old in (Path(folder) / "runs").glob(f"*-{server}.json"):
        used |= {q["input"] for q in json.loads(old.read_text())["questions"] if q["accepted"] and (q.get("question") or q["made_up"])}
    queue = pick(s, used, rng, sections)

    def good():
        return sum(q["accepted"] for q in items)

    for _ in range(MAX_BATCHES):
        if good() >= FACTS or not queue:
            break
        size = min(BATCH, FACTS - good() + 3)
        rows, queue = queue[:size], queue[size:]
        rows = [{"title": t, "section": k, "answer": sections(s["law"][t])[k][0], "text": sections(s["law"][t])[k][1], "accepted": False} for t, k in rows]
        try:
            batch(rows, s, rng, lambda prompt: ask(prompt, server, settings, folder, post), sections)
        except Stopped as e:
            note = str(e)
            break
        for r in rows:
            if r["accepted"] and good() >= FACTS:
                continue
            items.append({"input": s["citation"].format(**r), "question": r["question"], "answer": r["answer"], "made_up": False, "accepted": r["accepted"],
                          "reason": r["reason"], "official": None, "source": s["source_url"].format(**r)})
    facts = good()
    if not note:
        items += [{"input": x, "question": None, "answer": None, "made_up": True, "accepted": True, "reason": "Hoger dan het laatste artikel, bestaat dus niet",
                   "official": None, "source": None} for x in made_up(s, used, rng, sections)]
    report = {"server": server, "started_at": started.isoformat(timespec="seconds"), "status": "klaar" if facts >= FACTS else "gestopt" if note else "onvolledig",
              "note": note, "facts": facts, "made_up": sum(q["made_up"] for q in items), "rejected": sum(not q["accepted"] for q in items),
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
        review = Path(folder) / "reviews" / p.name
        if review.exists():
            v = json.loads(review.read_text())
            runs[-1]["review"] = {"by": v["reviewed_by"], "removed": len(v["removed"])}
        result = Path(folder) / "results" / p.name
        if result.exists():
            v = json.loads(result.read_text())
            runs[-1]["results"] = [{k: x[k] for k in ("name", "tested_at", "ways")} for x in v["servers"].values()]
                for x in runs[-1]["results"]:
                    x["ways"] = {w: {k: y[k] for k in ("status", "note", "summary")} for w, y in x["ways"].items()}
    exam = Path(folder) / "exam.json"
    exam = {k: v for k, v in json.loads(exam.read_text()).items() if k in ("model", "taken_at", "passed", "found", "errors", "wrongly_rejected", "good", "attempt")} if exam.exists() else None
    (Path(folder) / "index.json").write_text(json.dumps({"exam": exam, "cost_per_day": days, "cost_per_server": servers, "runs": runs}, ensure_ascii=False, indent=1) + "\n")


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
    p.add_argument("command", choices=("run", "set", "validate", "index"))
    a = p.parse_args()
    c = validate(json.loads(CONTROL.read_text()))
    if a.command == "validate":
        print("Settings valid")
    elif a.command == "index":
        write_index()
    elif a.command == "set":
        change(c, os.environ["ACTION"], os.environ.get("SERVER"), os.environ.get("LIMIT"))
        CONTROL.write_text(json.dumps(c, ensure_ascii=False, indent=2) + "\n")
        print("Aan" if c["enabled"] else "Uit", "- limiet", c["monthly_limit_usd"], "dollar per maand")
    else:
        if not c["enabled"]:
            return print("De vragenmaker staat uit. Er is niets gevraagd en niets uitgegeven.")
        if not os.environ.get("DEEPSEEK_API_KEY"):
            sys.exit("DEEPSEEK_API_KEY is nog niet ingesteld in GitHub.")
        for server, s in c["servers"].items():
            if s["enabled"]:
                r = run(server)
                print(server, r["status"], r["note"] or "", f"{r['facts']} vragen, {r['made_up']} verzonnen, {r['rejected']} afgekeurd, ${r['usd']:.4f}")


if __name__ == "__main__":
    main()
