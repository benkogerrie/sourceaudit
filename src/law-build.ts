import { readFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { cases, issues, editions, notice } from "./legal";

export function buildLaw(root: string) {
  const src = join(root, "data/law"),
    out = join(root, "public/api/v1");
  const manifest = JSON.parse(readFileSync(join(src, "manifest.json"), "utf8"));
  rmSync(join(out, "law"), { recursive: true, force: true });
  const refs = new Set<string>();
  const collections = Object.entries(editions).map(
    ([code, [region, title, edition]]) => {
      const { url, original_sha256, chunks } = manifest[code];
      const articles: string[] = [];
      mkdirSync(join(out, "law", code), { recursive: true });
      for (const [index, chunk] of chunks.entries()) {
        const buf = readFileSync(join(src, code, index + ".gz"));
        if (createHash("sha256").update(buf).digest("hex") !== chunk.sha256)
          throw Error("Invalid legal archive");
        const rows = JSON.parse(gunzipSync(buf).toString());
        for (const article of chunk.keys) {
          const { text, anchor } = rows[article];
          const ref = code + "/" + article;
          if (
            !/^[a-zA-Z0-9:-]+$/.test(article) ||
            !text.trim() ||
            refs.has(ref)
          )
            throw Error(ref);
          refs.add(ref);
          articles.push(article);
          const body = {
            code,
            region,
            title,
            edition,
            article,
            text,
            source: url + (anchor ? "#" + anchor : ""),
            cases: cases
              .filter((c) => c.related.includes(ref))
              .map((c) => c.id),
            notice,
          };
          writeFileSync(
            join(out, "law", code, article.replace(":", "_") + ".json"),
            JSON.stringify(body),
          );
        }
      }
      return { code, region, title, edition, url, original_sha256, articles };
    },
  );
  for (const ref of [
    ...cases.flatMap((c) => c.related),
    ...issues.flatMap((i) => i.refs),
  ])
    if (!refs.has(ref)) throw Error(ref);
  writeFileSync(
    join(out, "legal.json"),
    JSON.stringify({ collections, cases, issues, notice }),
  );
}
