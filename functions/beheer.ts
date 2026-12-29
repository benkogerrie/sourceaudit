// Read-only control panel. It reads the current state from main, so a switch shows without a new deployment.
// Changes go through GitHub forms: only people with write access can use them, and no extra password or token exists.
const REPO = "benkogerrie/sourceaudit";
const RAW = `https://raw.githubusercontent.com/${REPO}/main/`;
const ACTIONS = `https://github.com/${REPO}/actions/workflows/`;

type Settings = { enabled: boolean; monthly_limit_usd: number; model: string; servers: Record<string, { enabled: boolean }> };
type Run = { server: string; started_at: string; status: string; note: string | null; facts: number; made_up: number; rejected: number; usd: number; file: string;
  review?: { by: string; removed: number }; results?: Result[] };
type Way = { status: string; note: string | null; summary: Record<string, number> };
type Result = { name: string; tested_at: string; ways: Record<string, Way> };
type Exam = { model: string; taken_at: string; passed: boolean; found: number; errors: number; wrongly_rejected: number; good: number; attempt: number };
type Index = { cost_per_day: Record<string, number>; cost_per_server: Record<string, Record<string, number>>; runs: Run[]; exam?: Exam | null };
type Question = { input: string; question?: string | null; answer: string | null; made_up: boolean; accepted: boolean; reason: string; official: string | null; source: string | null };
type Board = { updated: string; items: { title: string; state: string; who: string; next: string; link?: string }[] };

const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const link = (url: string | null | undefined, text: string) => url?.startsWith("https://") ? `<a href="${esc(url)}">${esc(text)}</a>` : "";
const usd = (n: number) => "$" + n.toFixed(n > 0 && n < 1 ? 3 : 2).replace(".", ",");
const day = (s: string) => new Date(s).toLocaleDateString("nl-NL", { day: "numeric", month: "long", timeZone: "Europe/Amsterdam" });
const STATES: Record<string, string> = { live: "Live", bezig: "Mee bezig", wacht: "Wacht", klaar: "Afgerond" };

async function read<T>(path: string): Promise<T | null> {
  try {
    const r = await fetch(RAW + path, { signal: AbortSignal.timeout(8000) });
    return r.ok ? await r.json() as T : null;
  } catch { return null; }
}

export function render(settings: Settings | null, index: Index | null, board: Board | null, questions: Question[] | null, today = new Date()): string {
  const month = today.toISOString().slice(0, 7);
  const perServer = index?.cost_per_server[month] ?? {};
  const total = Object.values(perServer).reduce((a, b) => a + b, 0);
  const limit = settings?.monthly_limit_usd ?? 0;
  const missing = "<p class=\"warn\">Deze gegevens konden nu niet worden geladen. Ververs de pagina over een minuut.</p>";
  const last = index?.runs[0];
  const rejected = questions?.filter((q) => !q.accepted) ?? [];
  const accepted = questions?.filter((q) => q.accepted) ?? [];
  const tested = index?.runs.find((r) => r.results?.length);
  const exam = index?.exam;
  const first = (w?: Way) => w?.status === "getest" ? w.summary["bovenaan"] / (w.summary["bovenaan"] + w.summary["lager"] + w.summary["gemist"] || 1) : -1;
  const best = (r: Result) => Math.max(...Object.values(r.ways).map(first));
  const way = (label: string, w?: Way) => !w ? "" : w.status !== "getest" ? `${label}: geen uitslag. ${esc(w.note)}. `
    : `${label}: ${w.summary["bovenaan"]} van ${w.summary["bovenaan"] + w.summary["lager"] + w.summary["gemist"]} bovenaan, ${w.summary["lager"]} lager, ${w.summary["gemist"]} niet gevonden. `;
  const outcome = (rows: Result[]) => `<ul class="rows">${[...rows].sort((a, b) => best(b) - best(a)).map((r) =>
    `<li><span class="tag${best(r) < 0 ? " wacht" : ""}">${best(r) < 0 ? "Geen uitslag" : Math.round(best(r) * 100) + "%"}</span><b>${esc(r.name)}</b><small>${way("Gewone vraag", r.ways["vraag"])}</small><small>${way("Losse woorden", r.ways["woorden"])}</small></li>`).join("")}</ul><p><small>Hoe vaak het juiste artikel bovenaan stond, op ${esc(day(rows[0].tested_at))}. Het percentage is de beste van de twee manieren. Proefuitslag, telt niet mee in de ranglijst.</small></p>`;
  const list = (rows: Question[]) => `<ul class="rows">${rows.map((q) => `<li><b>${esc(q.question || q.input)}</b> ${q.made_up ? "<i>verzonnen artikel</i>" : q.question ? "" : esc(q.answer)}<small>${q.question ? `Goede antwoord: ${esc(q.input)}, ${esc(q.answer)}. ` : ""}${esc(q.reason)}${!q.accepted && q.official ? `. De bron zegt: ${esc(q.official)}` : ""} ${link(q.source, "Bron")}</small></li>`).join("")}</ul>`;
  return `<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Beheer SourceAudit</title><link rel="icon" href="/favicon.svg"><style>
:root{--paper:#f3efe6;--ink:#161410;--muted:#5c574c;--rule:#cfc6b4;--card:#faf7f0;--red:#8c1d1d;--green:#1b4332}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.5 "IBM Plex Sans","Segoe UI",Roboto,Arial,sans-serif}
main{width:min(960px,calc(100% - 32px));margin:auto;padding:28px 0 60px}h1,h2{font-family:"Source Serif 4",Palatino,Georgia,serif;letter-spacing:-.02em;line-height:1.2}h1{font-size:1.7rem;margin:0}h2{font-size:1.3rem;margin:40px 0 10px}
a{color:var(--red)}.top{border-bottom:2px solid var(--ink);padding-bottom:16px}.top p,small{color:var(--muted)}.top p{margin:4px 0 0}
.now{display:flex;flex-wrap:wrap;gap:20px 48px;align-items:center;background:var(--card);border:1px solid var(--rule);padding:20px;margin-top:20px}.now strong{display:block;font-size:1.5rem;line-height:1.2}.on{color:var(--green)}.off{color:var(--red)}
.meter{height:8px;background:var(--rule);width:180px;margin-top:8px}.meter i{display:block;height:100%;background:var(--ink)}
.btn{display:inline-block;background:var(--ink);color:var(--paper);padding:11px 18px;text-decoration:none;font-weight:600}.btn.stop{background:var(--red)}.btn.alt{background:none;color:var(--ink);border:1px solid var(--ink)}.btns{display:flex;flex-wrap:wrap;gap:10px;margin-top:14px}
.rows{list-style:none;margin:0;padding:0;border-top:1px solid var(--rule)}.rows li{padding:11px 0;border-bottom:1px solid var(--rule);overflow-wrap:anywhere}.rows small{display:block}.rows i{color:var(--muted)}
.tag{float:right;margin-left:12px;font-size:.85rem;font-weight:600}.tag.live{color:var(--green)}.tag.bezig{color:var(--red)}.tag.wacht,.tag.klaar{color:var(--muted)}summary{cursor:pointer;padding:10px 0;font-weight:600}.warn{color:var(--red)}
</style></head><body><main>
<div class="top"><h1>Beheer SourceAudit</h1><p>Hier zie je wat er loopt, wat het kost en wat op jou wacht.</p></div>
${settings ? `<div class="now"><div><small>Vragenmaker (${esc(settings.model)})</small><strong class="${settings.enabled ? "on" : "off"}">${settings.enabled ? "Aan" : "Uit"}</strong></div>
<div><small>Kosten deze maand</small><strong>${index ? usd(total) : "Onbekend"}</strong><small>van maximaal ${usd(limit)}</small><div class="meter"><i style="width:${limit ? Math.min(100, Math.round(100 * total / limit)) : 0}%"></i></div></div>
<div><small>Servers aan</small><strong>${Object.values(settings.servers).filter((s) => s.enabled).length} van ${Object.keys(settings.servers).length}</strong></div></div>
<div class="btns"><a class="btn ${settings.enabled ? "stop" : ""}" href="${ACTIONS}agent-control.yml">${settings.enabled ? "Stoppen of aanpassen" : "Aanzetten of aanpassen"}</a><a class="btn alt" href="${ACTIONS}agent.yml">Nu een ronde starten</a></div>
<p><small>De knop opent GitHub. Klik daar op “Run workflow”, kies wat je wilt en bevestig. Alleen jij en anderen met schrijfrechten kunnen dit. Een wijziging is hier binnen ongeveer vijf minuten zichtbaar.</small></p>` : missing}
<h2>Wacht op jou</h2><ul class="rows" id="prs"><li>Voorstellen worden geladen…</li></ul>
<h2>Waar wordt aan gewerkt</h2>${board ? `<ul class="rows">${board.items.map((i) => `<li><span class="tag ${i.state in STATES ? i.state : ""}">${esc(STATES[i.state] ?? i.state)}</span><b>${esc(i.title)}</b><small>${esc(i.who)}. Volgende stap: ${esc(i.next)}. ${link(i.link, "Bekijken")}</small></li>`).join("")}</ul><p><small>Bijgewerkt op ${esc(day(board.updated))}. Alle AI’s houden deze lijst bij.</small></p>` : missing}
${tested ? `<h2>Laatste zoektest</h2>${outcome(tested.results!)}` : ""}${exam ? `<h2>Examen van de nalezer</h2><p><b class="${exam.passed ? "on" : "off"}">${exam.passed ? "Geslaagd" : "Gezakt"}</b> op ${esc(day(exam.taken_at))}: ${exam.found} van ${exam.errors} foute vragen gevonden, ${exam.wrongly_rejected} van ${exam.good} goede vragen ten onrechte afgekeurd (${esc(exam.model)}, poging ${exam.attempt}).</p>` : ""}<h2>Laatste vragen</h2>${!index ? missing : !last ? "<p>Er is nog geen ronde gedraaid.</p>" : `<p>${esc(last.server)}, ${esc(day(last.started_at))}: ${last.facts} vragen en ${last.made_up} verzonnen artikelen goedgekeurd, ${last.rejected} afgekeurd. Kosten: ${usd(last.usd)}.${last.note ? ` <span class="warn">Gestopt: ${esc(last.note)}.</span>` : ""}</p><p><small>${last.review ? `Nagelezen door ${esc(last.review.by)}: ${last.review.removed} vragen geschrapt.` : "Nog niet nagelezen door een andere AI, dus nog niet gebruikt voor een test."}</small></p>${questions ? `<details open><summary>Afgekeurd (${rejected.length})</summary>${list(rejected)}</details><details><summary>Goedgekeurd (${accepted.length})</summary>${list(accepted)}</details>` : missing}`}
${index && index.runs.length > 1 ? `<h2>Eerdere rondes</h2><ul class="rows">${index.runs.slice(1).map((r) => `<li><span class="tag">${usd(r.usd)}</span>${esc(r.server)}, ${esc(day(r.started_at))}<small>${esc(r.status)}: ${r.facts + r.made_up} goedgekeurd, ${r.rejected} afgekeurd</small></li>`).join("")}</ul>` : ""}
${Object.keys(perServer).length ? `<h2>Kosten per server deze maand</h2><ul class="rows">${Object.entries(perServer).map(([k, v]) => `<li><span class="tag">${usd(v)}</span>${esc(k)}</li>`).join("")}</ul><p><small>Berekend met het hoogste tarief, ook voor gratis gebruik van Gemini. De echte rekening valt dus gelijk of lager uit.</small></p>` : ""}
</main><script>${SCRIPT}</script></body></html>`;
}

const SCRIPT = `(async()=>{const ul=document.getElementById("prs");const say=t=>{ul.replaceChildren(Object.assign(document.createElement("li"),{textContent:t}))};
try{const r=await fetch("https://api.github.com/repos/${REPO}/pulls?state=open&per_page=50");if(!r.ok)throw 0;const p=await r.json();if(!p.length)return say("Niets. Er staat geen voorstel open.");
ul.replaceChildren(...p.sort((a,b)=>a.draft-b.draft).map(x=>{const li=document.createElement("li"),a=document.createElement("a"),t=document.createElement("span"),s=document.createElement("small");
a.href="https://github.com/${REPO}/pull/"+Number(x.number);a.textContent=x.title;t.className="tag "+(x.draft?"wacht":"bezig");t.textContent=x.draft?"Nog in de maak":"Klaar voor jouw besluit";
const w=x.head.ref.split("/")[0];s.textContent="Van "+({claude:"Claude",codex:"ChatGPT",cursor:"Cursor"}[w]||"onbekend")+", laatst gewijzigd "+new Date(x.updated_at).toLocaleDateString("nl-NL",{day:"numeric",month:"long"});li.append(t,a,s);return li}))}catch{say("De open voorstellen konden niet worden geladen. Ververs de pagina later.")}})()`;

export async function onRequestGet(): Promise<Response> {
  const [settings, index, board] = await Promise.all([read<Settings>("control/agent.json"), read<Index>("data/agent/index.json"), read<Board>("control/board.json")]);
  const file = index?.runs[0]?.file;
  const run = file ? await read<{ questions: Question[] }>("data/agent/runs/" + encodeURIComponent(file)) : null;
  return new Response(render(settings, index, board, run?.questions ?? null), { headers: {
    "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex", "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY", "Referrer-Policy": "strict-origin-when-cross-origin",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self'; connect-src https://api.github.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  } });
}
