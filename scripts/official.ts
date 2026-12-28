import {
  annualCpi,
  cpiUrl,
  providers,
  check,
  type Snapshot,
} from "../src/official";
import { mkdirSync, writeFileSync } from "node:fs";
const snapshot: Snapshot = {
  started_at: new Date().toISOString(),
  sources: [],
};
await Promise.all(
  providers.map(async (p) => {
    const checks = [];
    for (const [i, key] of p.samples.entries())
      checks.push(await check(p, key, i));
    snapshot.sources.push({ id: p.id, checks });
    console.log(
      p.id,
      checks.map((c) => (c.ok ? "ok" : c.error)),
    );
  }),
);
if (!snapshot.sources.some((s) => s.checks.every((c) => c.ok)))
  throw Error("No complete official checks");
try {
  const response = await fetch(cpiUrl, {
    signal: AbortSignal.timeout(20000),
    redirect: "error",
  });
  if (!response.ok) throw Error("CBS " + response.status);
  snapshot.cpi = {
    url: cpiUrl,
    retrieved_at: new Date().toISOString(),
    values: annualCpi(await response.text()),
  };
} catch {
  console.warn("CBS archive unavailable");
}
snapshot.sources.sort((a, b) => a.id.localeCompare(b.id));
mkdirSync("data/official", { recursive: true });
writeFileSync(
  "data/official/" + snapshot.started_at.slice(0, 10) + ".json",
  JSON.stringify(snapshot, null, 2) + "\n",
);
