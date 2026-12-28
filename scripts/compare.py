"""Read-only, daily paired source tests. No model calls, credentials or user URLs."""

import concurrent.futures
import datetime as dt
import hashlib
import json
import re
import time
from pathlib import Path
from urllib.parse import urlsplit, unquote
from indexes import extra, archive_links, SEM
from html import unescape
import requests
from mcpclient import MCP, result_text
from registry import compile_registry, read_registry

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data/comparisons"
NOW = dt.datetime.now(dt.timezone.utc)
SERVERS = {s["key"]: s for s in compile_registry(read_registry(), NOW.date())[0]}
HEADERS = {
    "User-Agent": "SourceAudit public checks https://sourceaudit.org (https://github.com/benkogerrie/sourceaudit)"
}


def fetch(url):
    with requests.get(url, headers=HEADERS, timeout=(6, 18), stream=True) as response:
        response.raise_for_status()
        if response.status_code != 200:
            raise ValueError("no content")
        body = bytearray()
        for block in response.iter_content(65536):
            body.extend(block)
            if len(body) > 9500000:
                raise ValueError("size limit")
        text = body.decode("utf8", "replace")
        if (
            not text.strip()
            or "Browsercontrole" in text
            or "Just a moment..." in text[:500]
        ):
            raise ValueError("no content")
        return text


def tokens(text):
    return set(re.findall(r"[a-z0-9]+", unquote(text.lower())))


def links(raw, host, query, mode):
    # The target path is deliberately unavailable to the candidate search.
    pattern = r"https?://" + re.escape(host) + r"/[^\s<>\])\"']*"
    ranked = {}
    words = tokens(query)
    for line in raw.splitlines():
        for match in re.finditer(pattern, line, re.I):
            path = urlsplit(match.group()).path.removesuffix(".md").rstrip("/")
            if not path or path in ranked:
                continue
            label = (
                line[max(0, match.start() - 150) : match.start()]
                if mode == "index"
                else ""
            )
            fields = tokens(label + " " + path)
            score = len(words & fields) / max(1, len(words | fields))
            if score or mode == "service":
                ranked[path] = score
    paths = (
        list(ranked)
        if mode == "service"
        else sorted(ranked, key=ranked.get, reverse=True)
    )
    return paths[:5]


def mcp_text(client, tool, args):
    if not client.proto:
        init = client.initialize()
        if not client.proto:
            raise ValueError("initialize " + str(init.get("status", "failed")))
    result = client.call(tool, args)
    msg = result.get("msg") or {}
    text = result_text(msg)
    if "result" not in msg or msg["result"].get("isError") or not text:
        raise ValueError("tool unavailable")
    return text


def measure(fn, check):
    start = time.monotonic()
    try:
        raw = fn()
        passed, evidence = check(raw)
        row = dict(
            status="pass" if passed else "miss",
            evidence=evidence,
            sha256=hashlib.sha256(raw.encode()).hexdigest(),
        )
    except requests.HTTPError as error:
        row = dict(
            status="unavailable", error="HTTP " + str(error.response.status_code)
        )
    except (
        requests.RequestException,
        ValueError,
        TypeError,
        KeyError,
        IndexError,
        StopIteration,
        AttributeError,
    ) as error:
        row = dict(status="unavailable", error=type(error).__name__)
    row["ms"] = round((time.monotonic() - start) * 1000)
    return row


def docs(task, context, archives):
    server = SERVERS[task]
    calls = server["calls"][:2]
    host = urlsplit(server["url"]).hostname
    home = "https://" + host
    cases = [
        dict(
            query=c["args"]["query"],
            reference=c["source"],
            target=urlsplit(c["source"]).path.removesuffix(".md").rstrip("/"),
        )
        for c in calls
    ]
    options = [
        ("Publisher MCP", host, server["url"], "service"),
        ("Publisher documentation index", host, home + "/llms.txt", "index"),
        ("Publisher sitemap", host, home + "/sitemap.xml", "sitemap"),
    ]
    rows = []
    client = MCP(server["url"], timeout=18)
    for name, operator, url, mode in options:
        results = []
        cache = {}
        for call, case in zip(calls, cases):

            def retrieve():
                if name == "Publisher MCP":
                    return mcp_text(client, call["tool"], call["args"])
                if url not in cache:
                    cache[url] = fetch(url)
                return cache[url]

            def check(text):
                paths = links(text, host, case["query"], mode)
                if not paths and mode != "service" and host not in text:
                    raise ValueError("missing index")
                return case["target"] in paths, paths

            results.append(measure(retrieve, check))
        rows.append(dict(name=name, operator=operator, url=url, results=results))
    return extra(
        dict(task=task, method="page_top5", cases=cases, sources=rows),
        host,
        context,
        archives,
        fetch,
        measure,
        links,
    )


def batch(tasks, run, workers=4):
    OUT.mkdir(exist_ok=True, parents=True)
    with concurrent.futures.ThreadPoolExecutor(workers) as pool:
        for report in pool.map(run, tasks):
            report["started_at"] = NOW.isoformat()
            summary = []
            for row in report["sources"]:
                states = [r["status"] for r in row["results"]]
                row["passed"] = states.count("pass")
                row["complete"] = "unavailable" not in states
                summary.append(row["passed"] if row["complete"] else "-")
            print(report["task"], summary, flush=True)
            (OUT / (report["task"] + ".json")).write_text(
                json.dumps(report, ensure_ascii=False, indent=2) + "\n"
            )


def run_docs(context):
    try:
        archives = archive_links(fetch(SEM))
    except (requests.RequestException, ValueError, TypeError, KeyError):
        archives = {}
    batch(
        [k for k in SERVERS if k.startswith("docs_")],
        lambda k: docs(k, context, archives),
    )


def static_check(text, expected):
    clean = re.sub(r"\s+", " ", unescape(re.sub(r"<[^>]*>", " ", text))).lower()
    matched = [word for word in expected if word.lower() in clean]
    return len(matched) == len(expected), matched


def compare(plan):
    task, keys, expected, routes = plan
    kind = expected
    if isinstance(expected, str):
        expected = []
        for url in routes[0][2]:
            try:
                raw = fetch(url)
                if kind == "npm":
                    expected.append([json.loads(raw)["version"]])
                elif kind == "nbp":
                    expected.append([str(json.loads(raw)["rates"][0]["mid"])])
                else:
                    import csv

                    expected.append(
                        [
                            str(
                                float(
                                    next(csv.DictReader(raw.splitlines()))["OBS_VALUE"]
                                )
                            )
                        ]
                    )
            except (
                ValueError,
                KeyError,
                IndexError,
                TypeError,
                StopIteration,
                requests.RequestException,
            ):
                expected.append([])
    cases = [
        dict(query=k, target=target, reference=url)
        for k, target, url in zip(keys, expected, routes[0][2])
    ]
    rows = []
    for name, operator, urls in routes:
        server = None
        if not operator:
            server = next(s for s in read_registry()["servers"] if s["key"] == name)
            urls = [server["url"]] * 2
            name = server["name"]
            operator = urlsplit(urls[0]).hostname
            client = MCP(urls[0], timeout=18)
        results = []
        for i, url in enumerate(urls):

            def retrieve():
                if server:
                    call = server["anchor"] if not i else server["rotating"][0]
                    if task == "ny_entity" and not i:
                        call = server["rotating"][1]
                    return mcp_text(client, call["tool"], call["args"])
                return fetch(url)

            def check(text):
                if not expected[i]:
                    raise ValueError("no reference")
                if task == "npm_version" and not server:
                    text = json.loads(text)["version"]
                    return text == expected[i][0], [text]
                if name == "mledoze Countries":
                    text = str(
                        next(
                            x["capital"]
                            for x in json.loads(text)
                            if x["cca2"] == keys[i]
                        )
                    )
                if name == "SEC exchange directory":
                    text = str(
                        next(
                            x for x in json.loads(text)["data"] if x[0] == int(keys[i])
                        )
                    )
                if name == "DataHub population":
                    import csv

                    text = next(
                        x["Value"]
                        for x in csv.DictReader(text.splitlines())
                        if x["Country Code"] == "DEU" and x["Year"] == keys[i][-4:]
                    )
                if name == "DBnomics ECB":
                    text = str(json.loads(text)["series"]["docs"][0]["value"][-1])
                if name == "Frankfurter NBP":
                    text = str(json.loads(text)["rate"])
                if name == "GitHub API":
                    import base64

                    text = base64.b64decode(json.loads(text)["content"]).decode()
                if name == "SEC" and task == "sec_company":
                    text = str(
                        next(
                            r["cik_str"]
                            for r in json.loads(text).values()
                            if r["ticker"] == keys[i]
                        )
                    )
                if name == "CBS StatLine":
                    text = str(
                        next(
                            x["CPI_1"]
                            for x in json.loads(text)["value"]
                            if x["Perioden"] == keys[i] + "JJ00"
                        )
                    )
                if task == "pln_rate" and name == "NBP table A":
                    text = str(
                        next(
                            x["mid"]
                            for x in json.loads(text)[0]["rates"]
                            if x["code"] == keys[i]
                        )
                    )
                if task == "ecb_rate" and name == "ECB daily XML":
                    import xml.etree.ElementTree as ET

                    text = str(
                        float(
                            next(
                                x.attrib["rate"]
                                for x in ET.fromstring(text).iter()
                                if x.get("currency") == keys[i]
                            )
                        )
                    )
                if task == "population":
                    text = re.sub(r"(?<=\d)[, ](?=\d{3}\b)", "", text)
                return static_check(text, expected[i])

            results.append(measure(retrieve, check))
        rows.append(
            dict(name=name, operator=operator, url=urls[0], urls=urls, results=results)
        )
    return dict(task=task, method="fields", cases=cases, sources=rows)


def run():
    from pairs import plans

    indexes = json.loads((ROOT / "probes/context-indexes.json").read_text())
    run_docs(indexes)
    batch(plans(), compare)


if __name__ == "__main__":
    run()
