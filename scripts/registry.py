"""Offline compilation of one anchor and one weekly lookup per endpoint."""
import datetime
import json
from pathlib import Path
from jsonschema import validate

ROOT = Path(__file__).resolve().parents[1] / "probes"


def read_registry():
    return json.loads((ROOT / "registry.json").read_text())


def compile_registry(registry, date):
    validate(registry, json.loads((ROOT / "schema.json").read_text()))
    # ISO weeks start on Monday. Count from a Monday to avoid W53 -> W01 repeats.
    week = (date - datetime.date(1970, 1, 5)).days // 7
    servers = []
    keys = set()
    urls = set(registry["candidates"])
    for row in registry["servers"]:
        key = row["key"]
        if key in keys or row["url"] in urls:
            raise ValueError(f"Duplicate server {key}")
        keys.add(key)
        urls.add(row["url"])
        pool = row["rotating"]
        seen = set()
        for call in [row["anchor"], *pool, row["unknown"]]:
            identity = (call["tool"], json.dumps(call["args"], sort_keys=True))
            if identity in seen:
                raise ValueError(f"Duplicate input in {key}")
            seen.add(identity)
        selected = pool[(week + sum(key.encode())) % len(pool)]
        calls = []
        for role, spec in [("anchor", row["anchor"]), ("rotating", selected), ("unknown", row["unknown"])]:
            expected = spec["expect"]
            if "source" in spec:
                expected += " — " + spec["source"]
            calls.append(dict(spec, id=role, expect=expected))
        servers.append({**{k: row[k] for k in ("key","name","url","category")}, "calls": calls})
    return servers, registry["candidates"]
