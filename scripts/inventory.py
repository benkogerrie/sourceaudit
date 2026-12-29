#!/usr/bin/env python3
"""Inventory of public MCP servers from the official registry.

Sends only initialize and tools/list. It never calls a tool: an unknown tool may change something.
"""
import argparse
import collections
import concurrent.futures as cf
import datetime as dt
import ipaddress
import json
import random
import re
import socket
import threading
import time
from pathlib import Path
from urllib.parse import urlsplit
import requests
import urllib3
from mcpclient import PROTO

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data/inventory"
REGISTRY = "https://registry.modelcontextprotocol.io/v0/servers"
OFFICIAL = "io.modelcontextprotocol.registry/official"
UA = "SourceAudit inventory (https://sourceaudit.org; https://github.com/benkogerrie/sourceaudit)"
MAX_BYTES = 3_000_000
PER_HOST = 5


def clean(value, limit):
    """Registry and server text is untrusted: one line, printable, short."""
    value = "".join(c if c.isprintable() else " " for c in str(value or ""))
    return " ".join(value.split())[:limit]


def candidates(entries):
    """Unique latest, active, remote HTTP endpoints."""
    found = {}
    for e in entries:
        s, meta = e.get("server") or {}, (e.get("_meta") or {}).get(OFFICIAL) or {}
        if meta.get("status", "active") != "active" or meta.get("isLatest") is False:
            continue
        for r in s.get("remotes") or []:
            url = str(r.get("url") or "")
            if r.get("type") != "streamable-http" or not url.startswith("https://") or len(url) > 300:
                continue
            needs = "{" in url or any(h.get("isRequired") for h in r.get("headers") or [])
            found.setdefault(url.rstrip("/"), {
                "name": clean(s.get("name"), 120), "title": clean(s.get("title") or s.get("name"), 100),
                "description": clean(s.get("description"), 140), "url": url, "needs_key": needs})
    return sorted(found.values(), key=lambda x: x["url"])


def public_host(url):
    try:
        parts = urlsplit(url)
        return bool(parts.hostname) and not parts.username and parts.port in (None, 443)
    except ValueError:
        return False


_resolve = socket.getaddrinfo
_connect = urllib3.util.connection.create_connection
_open = threading.local()


def public_only(*args, **kwargs):
    """The addresses returned here are the ones connected to, so a second lookup cannot differ."""
    found = [a for a in _resolve(*args, **kwargs) if ipaddress.ip_address(a[4][0].split("%")[0]).is_global]
    if not found:
        raise socket.gaierror("No public address")
    return found


def tracked_connection(*args, **kwargs):
    """Keep a second handle, so a deadline can end the connection even during TLS or headers."""
    sock = _connect(*args, **kwargs)
    if hasattr(_open, "handles"):
        _open.handles.append(sock.dup())
    return sock


def shut(handles):
    for h in list(handles):
        try:
            h.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass


def install_guards():
    socket.getaddrinfo = public_only
    urllib3.util.connection.create_connection = tracked_connection


def post(session, url, body, headers, seconds=15):
    """One bounded request. Stops at the matching reply, a size limit or a deadline."""
    end = time.monotonic() + seconds
    if not hasattr(_open, "handles"):
        _open.handles = []
    timer = threading.Timer(seconds, shut, [_open.handles])
    timer.daemon = True
    timer.start()
    try:
        return exchange(session, url, body, headers, end)
    finally:
        timer.cancel()


def exchange(session, url, body, headers, end):
    with session.post(url, json=body, headers=headers, timeout=10, allow_redirects=False, stream=True) as r:
        raw = b""
        stream = "text/event-stream" in r.headers.get("content-type", "")
        # read1 returns what has arrived, so a server that drips bytes cannot hold us.
        while time.monotonic() < end and len(raw) <= MAX_BYTES:
            chunk = r.raw.read1(65536, decode_content=True)
            if not chunk:
                break
            raw += chunk
            if stream and "id" in body and reply(raw, True, body["id"]):
                break
        return r.status_code, r.headers, reply(raw, stream, body.get("id"))


def reply(raw, stream, id_):
    text = raw.decode("utf-8", "replace")
    parts = [text]
    if stream:
        parts = ["\n".join(l[5:].lstrip() for l in block.splitlines() if l.startswith("data:"))
                 for block in re.split(r"\r?\n\r?\n", text)]
    for p in parts:
        try:
            m = json.loads(p)
        except (ValueError, RecursionError):
            continue
        for x in m if isinstance(m, list) else [m]:
            if isinstance(x, dict) and x.get("id") == id_ and ("result" in x or "error" in x):
                return x
    return None


def probe(entry):
    row = {k: entry[k] for k in ("name", "title", "description", "url")}
    if entry["needs_key"]:
        return {**row, "status": "key_required"}
    if not public_host(entry["url"]):
        return {**row, "status": "unreachable"}
    headers = {"Accept": "application/json, text/event-stream", "User-Agent": UA}
    started = time.monotonic()
    try:
        with requests.Session() as s:
            code, h, msg = post(s, entry["url"], {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {
                "protocolVersion": PROTO, "capabilities": {},
                "clientInfo": {"name": "sourceaudit-inventory", "version": "1"}}}, headers)
            if code in (401, 402, 403):
                return {**row, "status": "key_required"}
            result = (msg or {}).get("result")
            if not isinstance(result, dict) or not isinstance(result.get("protocolVersion"), str):
                return {**row, "status": "no_mcp_answer" if code < 500 else "unreachable"}
            row["ms"] = round(1000 * (time.monotonic() - started))
            headers["MCP-Protocol-Version"] = result["protocolVersion"][:20]
            if h.get("mcp-session-id"):
                headers["Mcp-Session-Id"] = h["mcp-session-id"]
            post(s, entry["url"], {"jsonrpc": "2.0", "method": "notifications/initialized"}, headers)
            code, _, msg = post(s, entry["url"], {"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}}, headers)
            if code in (401, 402, 403):
                return {**row, "status": "key_required"}
            tools = ((msg or {}).get("result") or {}).get("tools")
            if not isinstance(tools, list):
                return {**row, "status": "no_tool_list"}
            tools = [t for t in tools if isinstance(t, dict) and isinstance(t.get("name"), str)]
            read_only = [t for t in tools if isinstance(t.get("annotations"), dict) and t["annotations"].get("readOnlyHint") is True]
            return {**row, "status": "open", "tools": len(tools), "read_only_tools": len(read_only),
                    "tool_names": [clean(t["name"], 60) for t in tools[:8]]}
    except (requests.RequestException, urllib3.exceptions.HTTPError, OSError, ValueError, AttributeError, TypeError, RecursionError):
        return {**row, "status": "unreachable"}
    finally:
        for h in getattr(_open, "handles", []):
            h.close()
        _open.handles = []


def fetch_registry(limit_pages=3000):
    entries, cursor, seen = [], None, set()
    for n in range(limit_pages):
        params = {"limit": 100, "version": "latest", **({"cursor": cursor} if cursor else {})}
        for attempt in range(4):
            try:
                r = requests.get(REGISTRY, params=params, headers={"User-Agent": UA}, timeout=30)
                r.raise_for_status()
                break
            except requests.RequestException:
                if attempt == 3:
                    raise
                time.sleep(5 * (attempt + 1))
        page = r.json()
        entries += page.get("servers") or []
        cursor = (page.get("metadata") or {}).get("nextCursor")
        if n % 100 == 0:
            print(f"page {n}, {len(entries)} entries, next {str(cursor)[:60]!r}", flush=True)
        if not cursor:
            return entries
        if cursor in seen:
            raise RuntimeError("Registry pagination repeats itself")
        seen.add(cursor)
        time.sleep(0.05)
    raise RuntimeError("Registry pagination did not end")


def select(found, per_host=PER_HOST):
    """At most a few endpoints per host, so shared platforms are not flooded."""
    hosts, chosen, skipped = collections.defaultdict(list), [], 0
    for c in found:
        hosts[urlsplit(c["url"]).hostname].append(c)
    for group in hosts.values():
        chosen.append(group[:per_host])
        skipped += len(group[per_host:])
    return chosen, skipped


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--limit", type=int, help="only a fixed sample of N hosts")
    p.add_argument("--minutes", type=float, default=60, help="stop starting new checks after this time")
    args = p.parse_args()
    started = dt.datetime.now(dt.timezone.utc)
    install_guards()
    entries = fetch_registry()
    found = candidates(entries)
    groups, skipped = select(found)
    random.Random(1).shuffle(groups)
    groups = groups[:args.limit]
    print(f"{len(entries)} registry entries, {len(found)} remote endpoints, {len(groups)} hosts", flush=True)

    stop = time.monotonic() + 60 * args.minutes

    def host(group):
        out = []
        for e in group:
            if time.monotonic() > stop:
                break
            out.append(probe(e))
            time.sleep(0.5)
        return out

    rows = []
    with cf.ThreadPoolExecutor(64) as pool:
        for n, done in enumerate(cf.as_completed([pool.submit(host, g) for g in groups]), 1):
            rows += done.result()
            if n % 500 == 0:
                print(f"{n} hosts done, {time.monotonic() - stop + 60 * args.minutes:.0f} s", flush=True)
    rows.sort(key=lambda r: r["url"])
    planned = sum(len(g) for g in groups)
    if len(found) < 100 or not any(r["status"] == "open" for r in rows):
        raise SystemExit("Implausibly few servers. Nothing written.")
    counts = dict(sorted(collections.Counter(r["status"] for r in rows).items()))
    report = {"checked_at": started.isoformat(timespec="seconds"), "source": REGISTRY,
              "registry_entries": len(entries), "remote_endpoints": len(found), "checked": len(rows),
              "not_checked_host_limit": skipped,
              "not_checked_time_limit": planned - len(rows), "counts": counts,
              "servers": [{k: v for k, v in r.items() if k != "status"} for r in rows if r["status"] == "open"]}
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "latest.json").write_text(json.dumps(report, ensure_ascii=False, separators=(",", ":")).replace("},{", "},\n{") + "\n")
    with open(OUT / "history.jsonl", "a") as f:
        f.write(json.dumps({k: report[k] for k in ("checked_at", "registry_entries", "remote_endpoints", "checked", "counts")}) + "\n")
    print(json.dumps({k: v for k, v in report.items() if k != "servers"}))
    words = re.compile(r"law|regulat|statist|census|registry|compan|weather|currency|exchange|standard|patent|geograph|population|tax", re.I)
    for r in [r for r in rows if r["status"] == "open" and words.search(r["description"])][:120]:
        print("FACT?", r["title"], "|", r["url"], "|", ",".join(r["tool_names"][:6]), "|", r["description"][:110])


if __name__ == "__main__":
    main()
