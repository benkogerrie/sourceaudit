"""Offline import of pinned publisher downloads. Requires beautifulsoup4 and lxml."""
import gzip
import hashlib
import io
import json
import re
import sys
import zipfile
from collections import Counter
from pathlib import Path
from bs4 import BeautifulSoup
from lxml import etree

root = Path("data/law")
manifest = {}
for code, url in {
    "bw3": "https://wetten.overheid.nl/BWBR0005291/2025-07-01",
    "bw6": "https://wetten.overheid.nl/BWBR0005289/2026-12-09",
    "awb": "https://wetten.overheid.nl/BWBR0005537/2026-12-17",
    "aw": "https://wetten.overheid.nl/BWBR0001886/2026-01-01",
    "gdpr": "https://publications.europa.eu/resource/cellar/5f2552c2-cc45-11e6-ad7c-01aa75ed71a1.0022.03/DOC_1",
    "aia": "https://publications.europa.eu/resource/cellar/dc8116a1-3fe6-11ef-865a-01aa75ed71a1.0006.03/DOC_1",
    **{"usc"+n: f"https://uscode.house.gov/download/releasepoints/us/pl/119/162not155/xml_usc{n}@119-162not155.zip" for n in ("05","17")}
}.items():
    raw = (Path(sys.argv[1])/code).read_bytes()
    rows = {}

    def add(key, lines, anchor=""):
        body = "\n".join(re.sub(r"\s+", " ", line).strip() for line in lines if line.strip())
        if key in rows or not body or not re.fullmatch("[a-zA-Z0-9:-]+", key):
            raise ValueError((code, key))
        rows[key] = dict(text=body, anchor=anchor)

    if code.startswith("usc"):
        archive = zipfile.ZipFile(io.BytesIO(raw))
        doc = etree.fromstring(archive.read(code+".xml"))
        counts = Counter(s.get("identifier") for s in doc.iter("{*}section") if not s.get("status"))
        print("Ambiguous", [k for k,v in counts.items() if k and v>1][:10])
        for section in doc.iter("{*}section"):
            path = section.get("identifier","")
            if counts[path] > 1 or section.get("status") or not re.fullmatch(r"/us/usc/t\d+/s[\w-]+", path):
                continue
            lines = []
            for part in section:
                if not isinstance(part.tag, str) or etree.QName(part).localname in ("sourceCredit","notes"):
                    continue
                for num in part.iter("{*}num"):
                    num.text = "\n"+(num.text or "")
                    num.tail = " "+(num.tail or "")
                lines.extend("".join(part.itertext()).splitlines())
            add(path.split("/s")[-1],lines)
    else:
        eu = code in ("gdpr","aia")
        doc = BeautifulSoup(raw.decode(), "xml" if eu else "lxml")
        for tag in doc.select("div[id^=art_]" if eu else "div.artikel[id]"):
            anchor = tag["id"]
            if eu:
                if not re.fullmatch("art_[0-9]+",anchor):
                    continue
                key = anchor[4:]
            else:
                if anchor.startswith("Bijlage"):
                    continue
                key = anchor.split("Artikel")[-1]
                tag.select_one(".article__header--law").decompose()
                if not tag.get_text(strip=True):
                    continue
            add(key,[p.get_text(" ",strip=True) for p in tag.find_all(recursive=False)],anchor)
    chunks = []
    batch = {}
    folder = root/code
    folder.mkdir(parents=True,exist_ok=True)
    for i,(key,row) in enumerate(rows.items()):
        batch[key] = row
        if sum(len(r["text"]) for r in batch.values()) >= 270000 or i==len(rows)-1:
            name = str(len(chunks))
            data = gzip.compress(json.dumps(batch,ensure_ascii=False).encode(),mtime=0)
            (folder/(name+".gz")).write_bytes(data)
            chunks.append(dict(keys=list(batch),sha256=hashlib.sha256(data).hexdigest()))
            batch = {}
    manifest[code] = dict(url=url,original_sha256=hashlib.sha256(raw).hexdigest(),chunks=chunks)
    print(code,len(rows),max(len(r["text"]) for r in rows.values()))
(root/"manifest.json").write_text(json.dumps(manifest,indent=2)+"\n")
