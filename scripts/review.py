#!/usr/bin/env python3
"""Let a second model from another maker read the questions next to the law.

`exam` lets it judge a list that was already read by hand and counts what it finds.
`run` reviews a new list, but only with a model and instructions that passed the exam.
The reviewer can only remove questions, never change a question or an answer.
"""
import hashlib
import json
import math
import re
import sys
from collections import Counter
from functools import lru_cache
from pathlib import Path
import requests
import agent

EXAM = "2026-12-29T132848-groundrules.json"
# Set before the first exam: find at least 6 of the 8 bad questions and reject at most 4 of the 22 good ones.
MIN_FOUND, MAX_WRONG = 6, 4
BATCH, RIVALS, WINDOW, STEP = 6, 4, 1200, 800

INSTRUCTIONS = """You are a strict reviewer of exam questions about United States law. An ordinary person asks the question. A search system gets credit only if it returns the section named "right".
Judge each question with these three checks. Use only the texts given.
1. "wrong": does the question state or assume something that the right section does not say, use a term with a different legal meaning, or turn the meaning around? Describe the mistake, or use "".
2. "vague": does the question leave out what the reader needs to know which subject, board, programme or kind of person it is about, so that other laws could fit as well? Describe what is missing, or use "".
3. "rival": would one of the other sections answer the question about as well as the right section? Give its letter, or use "".
Do not object to simple language, to missing details that do not matter, or to a question that covers only part of the section. Most questions are good.
Reply with JSON only: {"reviews":[{"id":1,"wrong":"","vague":"","rival":""}]}"""
VERSION = hashlib.sha256(json.dumps([INSTRUCTIONS, BATCH, RIVALS, WINDOW, STEP]).encode()).hexdigest()[:12]


def terms(text):
    return [w[:7] for w in re.findall(r"[a-z]{3,}", text.lower()) if w not in agent.SMALL]


@lru_cache
def passages(code):
    """Overlapping pieces of every section, with word weights, to find other sections about the same thing."""
    rows = []
    for key, (heading, text) in agent.official_sections(code).items():
        for i in range(0, max(1, len(text) - (WINDOW - STEP)), STEP):
            piece = text[i:i + WINDOW]
            rows.append((key, f"{heading}: {piece}", Counter(terms(heading + " " + piece))))
    seen = Counter(w for _, _, c in rows for w in c)
    idf = {w: math.log(len(rows) / n) for w, n in seen.items()}
    return [(k, t, c, math.sqrt(sum((1 + math.log(n)) ** 2 * idf[w] ** 2 for w, n in c.items())) or 1) for k, t, c in rows], idf


def rivals(code, section, question):
    """The passages from other sections that look most like the question and like the right section."""
    rows, idf = passages(code)

    def best(text):
        q = Counter(terms(text))
        score = {}
        for key, piece, c, size in rows:
            if key != section:
                v = sum((1 + math.log(n)) * (1 + math.log(c[w])) * idf[w] ** 2 for w, n in q.items() if w in c) / size
                if v > score.get(key, (0,))[0]:
                    score[key] = (v, piece)
        return sorted(score.items(), key=lambda x: -x[1][0])
    a, b = best(question), best(agent.official_sections(code)[section][1][:3000])
    out = {}
    for x in (y for pair in zip(a, b) for y in pair):
        out.setdefault(x[0], x[1][1])
        if len(out) == RIVALS:
            break
    return out


def judge(run, questions, call):
    """{input: reason} for every question that should go. A question without a verdict goes too."""
    law = agent.validate(json.loads(agent.CONTROL.read_text()))["servers"][run["server"]]["law"]
    out = {}
    for start in range(0, len(questions), BATCH):
        part, items = questions[start:start + BATCH], []
        for i, q in enumerate(part, 1):
            title, section = q["input"].split(" U.S.C. ")
            others = rivals(law[title], section, q["question"])
            q["_rivals"] = dict(zip("ABCDEFGH", others))
            items.append({"id": i, "question": q["question"], "right": f"{q['answer']}: {agent.official_sections(law[title])[section][1]}",
                          "others": {letter: others[k] for letter, k in q["_rivals"].items()}})
        try:
            verdicts = {int(x["id"]): x for x in json.loads(call(INSTRUCTIONS + "\n" + json.dumps(items, ensure_ascii=False)))["reviews"]}
        except (ValueError, KeyError, TypeError):
            verdicts = {}
        for i, q in enumerate(part, 1):
            others, title = q.pop("_rivals"), q["input"].split(" ")[0]
            v = verdicts.get(i)
            if not isinstance(v, dict) or not {"wrong", "vague", "rival"} <= set(v):
                out[q["input"]] = "No verdict"
                continue
            rival = others.get(str(v["rival"] or "").strip().upper()[:1])
            reasons = [f"{k}: {str(v[k]).strip()[:300]}" for k in ("wrong", "vague") if str(v[k] or "").strip()]
            if rival:
                reasons.append(f"also answered by {title} U.S.C. {rival}")
            if reasons:
                out[q["input"]] = "; ".join(reasons)
    return out


def load(path):
    run = json.loads(path.read_text())
    return run, [dict(q) for q in run["questions"] if q["accepted"] and not q["made_up"]]


def caller(run, settings, folder, post):
    return lambda prompt: agent.ask(prompt, run["server"], settings, folder, post, reviewer=True)


def exam(settings=agent.current_settings, folder=agent.DATA, post=requests.post):
    folder = Path(folder)
    # Every attempt stays on record: a pass after many tries says less than a first-time pass.
    last = json.loads((folder / "exam.json").read_text()) if (folder / "exam.json").exists() else None
    earlier = last["earlier"] + [{k: last[k] for k in ("model", "version", "taken_at", "passed", "found", "wrongly_rejected")}] if last else []
    run, questions = load(folder / "runs" / EXAM)
    bad = set(json.loads((folder / "reviews" / EXAM).read_text())["removed"])
    before = sum(r["usd"] for r in agent.costs(folder))
    removed = judge(run, questions, caller(run, settings, folder, post))
    good = {q["input"] for q in questions} - bad
    found, wrong = sorted(bad & set(removed)), sorted(good & set(removed))
    report = {"model": settings()["reviewer"]["model"], "version": VERSION, "taken_at": agent.now().isoformat(timespec="seconds"), "list": EXAM,
              "passed": len(found) >= MIN_FOUND and len(wrong) <= MAX_WRONG, "found": len(found), "errors": len(bad), "wrongly_rejected": len(wrong), "good": len(good),
              "attempt": len(earlier) + 1, "earlier": earlier, "missed": sorted(bad - set(removed)), "removed": removed, "usd": round(sum(r["usd"] for r in agent.costs(folder)) - before, 6)}
    (folder / "exam.json").write_text(json.dumps(report, ensure_ascii=False, indent=1) + "\n")
    agent.write_index(folder)
    return report


def review(settings=agent.current_settings, folder=agent.DATA, post=requests.post):
    folder, model = Path(folder), settings()["reviewer"]["model"]
    result = folder / "exam.json"
    e = json.loads(result.read_text()) if result.exists() else {}
    if not (e.get("passed") is True and e.get("model") == model and e.get("version") == VERSION):
        return print("De nalezer is nog niet geslaagd voor het examen. De lijst wacht op een andere lezer.")
    path = max((folder / "runs").glob("*.json"))
    target = folder / "reviews" / path.name
    if target.exists():
        return print("De laatste lijst is al nagelezen.")
    run, questions = load(path)
    if run["status"] == "gestopt" or not questions:
        return print("De laatste ronde is niet afgemaakt, dus er valt niets na te lezen.")
    removed = judge(run, questions, caller(run, settings, folder, post))
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps({"reviewed_by": f"Gemini ({model})", "automatic": True, "reviewed_at": agent.now().date().isoformat(),
                                  "run_sha256": hashlib.sha256(path.read_bytes()).hexdigest(), "removed": removed}, ensure_ascii=False, indent=1) + "\n")
    agent.write_index(folder)
    print(f"{path.name}: {len(questions) - len(removed)} vragen goed, {len(removed)} geschrapt")
    return removed


if __name__ == "__main__":
    try:
        if sys.argv[1:] == ["exam"]:
            e = exam()
            print("Geslaagd" if e["passed"] else "Gezakt", f"{e['found']} van {e['errors']} fouten gevonden, {e['wrongly_rejected']} van {e['good']} goede vragen ten onrechte afgekeurd, ${e['usd']:.4f}")
        elif sys.argv[1:] == ["run"]:
            review()
        else:
            sys.exit("Use: review.py exam|run")
    except agent.Stopped as e:
        sys.exit(f"Gestopt: {e}")
