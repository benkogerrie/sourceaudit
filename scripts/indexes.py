"""Secondary discovery indexes. Archives do not count as live competitors."""

import csv
import requests
import json
from urllib.parse import urlsplit, urlencode

SEM = "https://huggingface.co/datasets/sempite/llmstxt-corpus/resolve/dbb5ec94fbae04256ecacfea29988ab27dd3f5ec/data/llmstxt_links.csv"
CC = "https://datasets-server.huggingface.co/search?"
CONFIG = "CC-MAIN-2026-30"


def archive_links(csv_text):
    hosts = {}
    for row in csv.DictReader(csv_text.splitlines()):
        host = urlsplit(row["src_llmstxt"]).hostname
        if host and urlsplit(row["link_url"]).hostname == host:
            hosts.setdefault(host, []).append(row["link_url"])
    return {k: "\n".join(v) for k, v in hosts.items()}


def common_url(host):
    return CC + urlencode(
        dict(
            dataset="commoncrawl/llms.txt",
            config=CONFIG,
            split="train",
            query=host,
            length=5,
        )
    )


def crawl_index(text, host):
    for hit in json.loads(text)["rows"]:
        row = hit["row"]
        if row["WARC-Target-URI"] == "https://" + host + "/llms.txt" and isinstance(
            row["content"], str
        ):
            return row["content"]
    raise ValueError("No matching archived index")


def extra(report, host, context, archives, fetch, measure, links):
    def append(name, operator, url, reader, mode):
        results = []
        for case in report["cases"]:

            def check(text):
                paths = links(text, host, case["query"], mode)
                return case["target"] in paths, paths

            results.append(measure(lambda: reader(case), check))
        report["sources"].append(
            dict(
                name=name,
                operator=operator,
                url=url,
                results=results,
                archive=mode != "service",
            )
        )

    if report["task"] in context:
        from urllib.parse import quote

        url = context[report["task"]]
        append(
            "Context7",
            "context7.com",
            url,
            lambda c: fetch(url + "?topic=" + quote(c["query"])),
            "service",
        )
    if host in archives:
        append(
            "Sempite sample · Aug 2026",
            "sempite",
            SEM,
            lambda c: archives[host],
            "sitemap",
        )
    url = common_url(host)
    try:
        index = crawl_index(fetch(url), host)
    except (requests.RequestException, ValueError, TypeError, KeyError, IndexError):
        index = None
    if index:
        append("Common Crawl · July 2026", "commoncrawl", url, lambda c: index, "index")
    return report
