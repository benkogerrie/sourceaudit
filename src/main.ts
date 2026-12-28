import "@fontsource/ibm-plex-sans/latin-400.css";
import "@fontsource/ibm-plex-sans/latin-600.css";
import "@fontsource/ibm-plex-sans/latin-ext-400.css";
import "@fontsource/ibm-plex-sans/latin-ext-600.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-600.css";
import "@fontsource/source-serif-4/latin-600.css";
import "@fontsource/source-serif-4/latin-700.css";
import "./styles.css";

type RowPair = { row: HTMLTableRowElement; evidence: HTMLTableRowElement };

function pairs(tbody: HTMLTableSectionElement): RowPair[] {
  const out: RowPair[] = [];
  const rows = [...tbody.querySelectorAll<HTMLTableRowElement>("tr.server-row")];
  for (const row of rows) {
    const slug = row.dataset.slug;
    const evidence = tbody.querySelector<HTMLTableRowElement>(`tr.evidence-row[data-for="${slug}"]`);
    if (evidence) out.push({ row, evidence });
  }
  return out;
}

function apply() {
  const tbody = document.getElementById("leaderboard-body") as HTMLTableSectionElement | null;
  const cat = document.getElementById("filter-category") as HTMLSelectElement | null;
  const sort = document.getElementById("sort-by") as HTMLSelectElement | null;
  const empty = document.getElementById("filter-empty");
  if (!tbody || !cat || !sort) return;

  const all = pairs(tbody);
  const category = cat.value;
  const filtered = category
    ? all.filter((p) => {
        const c = p.row.dataset.category ?? "";
        return c === category || c.startsWith(`${category} / `);
      })
    : all;

  const key = sort.value;
  const byName = (a: RowPair, b: RowPair) =>
    (a.row.dataset.name ?? "").localeCompare(b.row.dataset.name ?? "");
  filtered.sort((a, b) => {
    if (key === "name") return byName(a, b);
    if (key === "latency") {
      return Number(b.row.dataset.latency) - Number(a.row.dataset.latency) || byName(a, b);
    }
    if (key === "tokens") {
      return Number(b.row.dataset.tokens) - Number(a.row.dataset.tokens) || byName(a, b);
    }
    if (key === "grade") {
      return (
        (a.row.dataset.grade ?? "").localeCompare(b.row.dataset.grade ?? "") ||
        Number(b.row.dataset.score) - Number(a.row.dataset.score) ||
        byName(a, b)
      );
    }
    return Number(b.row.dataset.score) - Number(a.row.dataset.score) || byName(a, b);
  });

  const frag = document.createDocumentFragment();
  filtered.forEach((p) => {
    const rank = p.row.querySelector(".col-rank");
    if (rank) rank.textContent = p.row.dataset.rank ?? rank.textContent;
    p.row.hidden = false;
    p.evidence.hidden = false;
    frag.append(p.row, p.evidence);
  });
  for (const p of all) {
    if (!filtered.includes(p)) {
      p.row.hidden = true;
      p.evidence.hidden = true;
    }
  }
  tbody.append(frag);
  if (empty) empty.classList.toggle("hidden", filtered.length > 0);
}

function init() {
  document.getElementById("filter-category")?.addEventListener("change", apply);
  document.getElementById("sort-by")?.addEventListener("change", apply);
}

init();
import "./picker";
import "./law-ui";

const search = document.querySelector<HTMLInputElement>("#rating-search");
const outcome = document.querySelector<HTMLSelectElement>("#rating-outcome");
if (search && outcome) {
  const rows = [...document.querySelectorAll<HTMLDetailsElement>(".rating-list details")];
  const filter = () => {
    let count = 0;
    for (const row of rows) {
      row.hidden = (!!outcome.value && row.dataset.outcome !== outcome.value) ||
        !row.textContent?.toLowerCase().includes(search.value.trim().toLowerCase());
      if (!row.hidden) count++;
    }
    document.getElementById("rating-count")!.textContent = count + " ratings";
  };
  function reveal() {
    const row = rows.find(r => "#" + r.id === location.hash);
    if (!row) return;
    search!.value = outcome!.value = "";
    filter();
    row.open = true;
    row.scrollIntoView();
  }
  search.oninput = outcome.onchange = filter;
  window.addEventListener("hashchange", reveal);
  reveal();
}

const pairedTask=document.querySelector<HTMLSelectElement>("#paired-task");
if(pairedTask){
 const panels=[...document.querySelectorAll<HTMLElement>("#comparisons article")];
 const showPair=()=>{
   const active=panels.find(p=>"#"+p.id===location.hash);
   if(!active)return;
   for(const p of panels)p.hidden=p!==active;
   pairedTask.value=active.id.slice(5);
   document.getElementById("comparisons")!.scrollIntoView();
 };
 pairedTask.onchange=()=>{
   if(pairedTask.value)location.hash="pair-"+pairedTask.value;
   else {panels.forEach(p=>p.hidden=true);location.hash="comparisons"}
 };
 window.addEventListener("hashchange",showPair);
 showPair();
}
