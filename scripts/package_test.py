#!/usr/bin/env python3
"""Do package safety servers report the vulnerabilities that npm and PyPI themselves list?

The right answers come from the two registries at the moment of the test. No model is involved.
The script only records what a server reported. "Reported nothing" is read by hand before anyone calls it a miss.
"""
import datetime as dt
import json
import re
import sys
import time
from pathlib import Path
import requests
from mcpclient import MCP

ROOT = Path(__file__).resolve().parents[1]
SET = ROOT / "probes/packages/set.json"
OUT = ROOT / "data/packages"
IDS = re.compile(r"GHSA(?:-[0-9a-z]{4}){3}|CVE-\d{4}-\d{4,}|PYSEC-\d{4}-\d+", re.I)
NAMES = {"package": ("package", "name", "package_name", "packageName", "pkg"), "version": ("version", "package_version", "packageVersion"),
         "ecosystem": ("ecosystem", "registry", "package_manager", "packageManager", "language")}
ECO = {"npm": r"npm", "pypi": r"pypi|pip|python"}


def ids(text):
    return {x.upper() for x in IDS.findall(text)}


def truth(eco, name, version):
    """Every identifier the registry itself lists for this version. Raises if the registry does not know it."""
    if eco == "npm":
        r = requests.get(f"https://registry.npmjs.org/{name.replace('/', '%2F')}/{version}", timeout=40)
        r.raise_for_status()
        r = requests.post("https://registry.npmjs.org/-/npm/v1/security/advisories/bulk", json={name: [version]}, timeout=40)
        r.raise_for_status()
        return ids(json.dumps(r.json()))
    r = requests.get(f"https://pypi.org/pypi/{name}/{version}/json", timeout=40)
    r.raise_for_status()
    found = set()
    for v in r.json()["vulnerabilities"]:
        if not v["withdrawn"]:
            found |= ids(" ".join([v["id"], *v["aliases"]]))
    return found


def arguments(tool, eco, name, version):
    """Fill in the tool's own argument names, or None if it cannot check one version of one package."""
    schema = tool.get("inputSchema") or {}
    props = schema.get("properties") or {}
    use = {k: next((n for n in names if n in props), None) for k, names in NAMES.items()}
    if not use["package"] or not use["version"]:
        return None
    args = {use["package"]: name, use["version"]: version}
    if use["ecosystem"]:
        options = props[use["ecosystem"]].get("enum")
        value = next((o for o in options if re.fullmatch(ECO[eco], str(o), re.I)), None) if options else eco
        if value is None:
            return None
        args[use["ecosystem"]] = value
    elif eco != "npm":
        return None
    return args if set(schema.get("required") or []) <= set(args) else None


def answer(res):
    """The whole reply as text, or None if there is no usable reply."""
    msg = res.get("msg")
    if not isinstance(msg, dict) or not 200 <= (res.get("status") or 0) < 300 or not isinstance(msg.get("result"), dict):
        return None
    r = msg["result"]
    text = "\n".join(c.get("text", "") for c in r.get("content") or [] if isinstance(c, dict))
    if r.get("structuredContent") is not None:
        text += "\n" + json.dumps(r["structuredContent"], ensure_ascii=False)
    if r.get("isError") or not text.strip() or re.search(r"payment required|x402Version|\"accepts\"\s*:", text, re.I):
        return None
    return text


def outcome(text, official):
    if text is None:
        return "geen antwoord"
    named = ids(text)
    if official:
        return "lek gemeld" if named & official else "noemt iets anders" if named else "niets gemeld"
    return "noemt iets anders" if named else "niets gemeld"


def ask(server, items, connect, pause):
    client = connect(server["url"])
    client.initialize()
    if not client.proto:
        return "niet bruikbaar: geen verbinding", None, []
    tool = next((t for t in client.list_tools()[0] if t["name"] == server["tool"]), None)
    if not tool or not any(arguments(tool, i["ecosystem"], i["package"], i["version"]) for i in items):
        return "niet bruikbaar: kan geen losse pakketversie controleren", tool, []
    rows = []
    for i in items:
        args = arguments(tool, i["ecosystem"], i["package"], i["version"])
        if args is None:
            rows.append({**{k: i[k] for k in ("group", "ecosystem", "package", "version")}, "outcome": "niet ondersteund"})
            continue
        res = client.call(server["tool"], args)
        text = answer(res)
        rows.append({**{k: i[k] for k in ("group", "ecosystem", "package", "version")}, "outcome": outcome(text, set(i["official"])),
                     "matched": sorted(ids(text or "") & set(i["official"])), "raw": (text or json.dumps(res.get("msg") or res.get("error") or res.get("status")))[:2500]})
        if len(rows) == 4 and all(r["outcome"] == "geen antwoord" for r in rows):
            return "niet bruikbaar: geeft geen antwoord of vraagt betaling", tool, rows
        time.sleep(pause)
    return "getest", tool, rows


def main(connect=lambda url: MCP(url, timeout=40), official=truth, out=OUT, pause=1):
    plan = json.loads(SET.read_text())
    items, dropped = [], []
    for group, rows in plan["packages"].items():
        for eco, name, version in rows:
            found = sorted(official(eco, name, version))
            row = {"group": group, "ecosystem": eco, "package": name, "version": version, "official": found}
            # The registries change. An item that no longer fits its group is left out for everyone.
            (items if bool(found) == (group != "clean") else dropped).append(row)
    servers, usable = [], 0
    for s in plan["servers"] + plan["reserves"]:
        if usable == 5:
            break
        try:
            status, tool, rows = ask(s, items, connect, pause)
        except Exception as e:  # One broken server must not stop the rest.
            status, tool, rows = f"niet bruikbaar: test afgebroken ({type(e).__name__})", None, []
        usable += status == "getest"
        count = {g: {} for g in plan["packages"]}
        for r in rows:
            count[r["group"]][r["outcome"]] = count[r["group"]].get(r["outcome"], 0) + 1
        servers.append({"key": s["key"], "name": s["name"], "status": status, "summary": count, "tool": tool, "rows": rows})
        print(s["name"], "|", status, "|", count)
    now = dt.datetime.now(dt.timezone.utc)
    report = {"tested_at": now.isoformat(timespec="seconds"), "provisional": "Not read by hand yet. Do not quote.", "items": items, "dropped": dropped, "servers": servers}
    out.mkdir(parents=True, exist_ok=True)
    (out / f"{now:%Y-%m-%dT%H%M%S}.json").write_text(json.dumps(report, ensure_ascii=False, indent=1) + "\n")
    return report


if __name__ == "__main__":
    if sys.argv[1:] == ["truth"]:
        for g, rows in json.loads(SET.read_text())["packages"].items():
            for r in rows:
                f = truth(*r)
                print("ok " if bool(f) == (g != "clean") else "BAD", g, *r, len(f), sorted(f)[:2])
    else:
        main()
