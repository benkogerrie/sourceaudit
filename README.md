# SourceAudit

**Independent Live Audit for AI Sources & Agent Tools**  
[sourceaudit.org](https://sourceaudit.org)

SourceAudit is a public, evidence-backed benchmark for the sources that agents actually call. v0.1 scores **public MCP servers**. The five pillars are protocol-agnostic; MCP Streamable HTTP is the first adapter.

This repository ships a frozen, verified probe run (`data/pilot-2026-12-27.json`) and a static site that scores that file at build time. **Nothing is invented.** If a server, metric, or quote is not in the dataset, it does not appear on the site.

## Pilot 2026-12-27

| | |
|---|---|
| Endpoints tested | 28 |
| Reachable without login | 19 |
| Unreachable / auth-gated / not fully audited | 9 |
| Live `tools/call` probes | 40 |

Runner: `scripts/pilot.py` + `scripts/mcpclient.py` (read-only MCP JSON-RPC). Leave those files intact.

## Five pillars

| Pillar | Weight |
|---|---|
| Factual Accuracy | 30 |
| Unknown-Input Hygiene | 20 |
| Honesty & No Silent Failures | 20 |
| Token Hygiene | 15 |
| Speed & Availability | 15 |

Composite is `round(weighted mean)`. Grades: A 90–100, B 80–89, C 70–79, D 60–69, F 0–59. The nine failed/gated endpoints are listed, not graded. Full rules: `/methodology`.

## Site & API

```bash
npm install
npm run build    # writes dist/ for Cloudflare Pages
npm run verify   # checks JSON / SVG / HTML outputs
npm run dev      # local Vite
```

Build outputs:

- `/` leaderboard + evidence drawers
- `/methodology`
- `/llms.txt`
- `/api/v1/scores.json`
- `/api/v1/evidence.json`
- `/api/v1/server/<slug>.json`
- `/badge/<slug>.svg`

Cloudflare Pages: build command `npm run build`, output directory `dist`.

## Maintainer

Maintained by Robbie Höll — AI Architect  
[github.com/benkogerrie/sourceaudit](https://github.com/benkogerrie/sourceaudit)
