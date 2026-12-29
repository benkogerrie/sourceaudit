"""Trial, not part of the site: do law servers return the current text of recently amended US Code sections?

Rule fixed before any server was asked: titles 5, 17, 18, 26 and 42; per title the ten sections with the lowest
hash among those whose official source credit names a law of the 119th Congress (2025-2026), plus two others.
Truth: House XML, release point 119-162not155. A difference is only a lead. It is read by hand.
"""
import difflib, hashlib, io, json, re, sys, time, zipfile
from pathlib import Path
import requests
from lxml import etree
sys.path.insert(0, "scripts")
from mcpclient import MCP
NS = "{http://xml.house.gov/schemas/uslm/1.0}"
REL = "https://uscode.house.gov/download/releasepoints/us/pl/119/162not155/xml_usc%s@119-162not155.zip"
INLINE = {"ref", "i", "b", "sup", "sub", "inline", "term", "date", "em"}
words = lambda t: re.findall(r"[a-z0-9]+", t.lower())


def text(el):
    if not isinstance(el.tag, str): return el.tail or ""
    tag = el.tag.replace(NS, "")
    if tag in ("sourceCredit", "notes", "note", "toc") or "footnoteRef" in (el.get("class") or ""): return " " + (el.tail or "")
    gap = "" if tag in INLINE else " "
    return gap + (el.text or "") + "".join(text(c) for c in el) + gap + (el.tail or "")


def sections():
    out = []
    for n in ("05", "17", "18", "26", "42"):
        z = zipfile.ZipFile(io.BytesIO(requests.get(REL % n, timeout=300).content))
        root = etree.fromstring(z.read(next(x for x in z.namelist() if x.endswith(".xml"))), etree.XMLParser(huge_tree=True))
        new, old = [], []
        for s in root.iter(NS + "section"):
            m = re.fullmatch(r"/us/usc/t(\d+)/s([0-9A-Za-z\-–]+)", s.get("identifier") or "")
            if not m or s.get("status"): continue
            credit = " ".join("".join(c.itertext()) for c in s.findall(NS + "sourceCredit"))
            body = text(s)
            if not 60 <= len(words(body)) <= 6000: continue
            (new if re.search(r"Pub\. L\. 119[–-]", credit) else old).append(
                {"title": m[1], "section": m[2].replace("–", "-"), "credit": credit[-260:], "text": body})
        key = lambda x: hashlib.sha256((x["title"] + "/" + x["section"]).encode()).hexdigest()
        print("title", n, "amended by the 119th Congress:", len(new), "others:", len(old), flush=True)
        out += [{**x, "amended": True} for x in sorted(new, key=key)[:10]] + [{**x, "amended": False} for x in sorted(old, key=key)[:2]]
    return out


def strings(x):
    if isinstance(x, str): yield x
    for y in (x.values() if isinstance(x, dict) else x if isinstance(x, list) else ()): yield from strings(y)


def reply(res):
    r = (res.get("msg") or {}).get("result") if isinstance(res.get("msg"), dict) else None
    if not isinstance(r, dict) or r.get("isError"): return None
    parts = []
    for c in r.get("content") or []:
        t = c.get("text") or (c.get("resource") or {}).get("text") or ""
        try: t = "\n".join(strings(json.loads(t)))
        except ValueError: pass
        parts.append(t)
    if r.get("structuredContent"): parts += strings(r["structuredContent"])
    return re.sub(r"\]\([^)]*\)|</?[a-z][^>]*>", " ", "\n".join(parts))


def ask(k, c, t, s):
    cite = f"{t} U.S.C. {s}"
    if k == "groundrules": return c.call("law_get_section", {"citation": cite})
    if k == "us-codex": return c.call("fetch", {"citation": cite, "notes": False})
    if k == "uscode-ecfr": return c.call("get_section", {"path": f"/title/{t}/section/{s}", "length": 60000})
    if k == "uscode-caseyjhand": return c.call("uscode_get_section", {"citations": [cite], "detail": "text"})
    found = c.call("law.search", {"query": f"{t} U.S.C. § {s}", "jurisdiction": "US", "limit": 10})
    raw = "\n".join(x.get("text", "") for x in ((found.get("msg") or {}).get("result") or {}).get("content") or [])
    m = re.search(rf"{t} U\.S\.C\. § {re.escape(s)}(?![0-9A-Za-z-])[\s\S]*?([0-9a-f]{{8}}-[0-9a-f-]{{27}})", raw)
    time.sleep(7)
    return c.call("law.get_node", {"id": m[1]}) if m else {"error": "not found by citation: " + raw[:200]}


def compare(official, got):
    a, b = words(official), words(got)
    blocks = difflib.SequenceMatcher(None, a, b, autojunk=False).get_matching_blocks()
    kept, missing, at = 0, [], 0
    for i, _, n in blocks:
        if i > at: missing.append(" ".join(a[max(0, at - 4):at]) + " [[" + " ".join(a[at:i]) + "]] " + " ".join(a[i:i + 4]))
        kept += n; at = i + n
    return round(kept / len(a), 4), sorted(missing, key=len, reverse=True)[:6]


# Second look: only sections that differed. Spaces are ignored, so glued words no longer count. Full texts are kept.
before = json.loads(Path("trial/law.json").read_text())["servers"]
items = {f"{x['title']} U.S.C. {x['section']}": x for x in sections()}
plan = json.loads(Path("control/agent.json").read_text())["search_tests"]
out = {}
for k, v in plan.items():
    c = MCP(v["url"], timeout=60); c.initialize(); out[k] = []
    for r in before[k]:
        if r.get("share", 1) >= .995 and k != "us-codex": continue
        x = items[r["cite"]]
        try: got = reply(ask(k, c, x["title"], x["section"]))
        except Exception as e: got = None
        if not got: out[k].append({"cite": r["cite"], "error": True}); continue
        glued = "".join(words(got))
        w, gone = words(x["text"]), []
        # A run of eight official words that does not occur anywhere in the answer, spaces ignored.
        for i in range(0, max(1, len(w) - 7)):
            if "".join(w[i:i + 8]) not in glued: gone.append(i)
        row = {"cite": r["cite"], "words": len(w), "gone": len(gone)}
        if gone: row |= {"credit": x["credit"], "first": " ".join(w[max(0, gone[0] - 5):gone[0] + 40]), "official": x["text"][:9000], "answer": got[:14000]}
        out[k].append(row); time.sleep(7 if k == "corpus" else 1)
    print(k, "checked", len(out[k]), "really different", [(r["cite"], r.get("gone")) for r in out[k] if r.get("gone") or r.get("error")], flush=True)
    Path("trial/law2.json").write_text(json.dumps(out, indent=1, ensure_ascii=False))
