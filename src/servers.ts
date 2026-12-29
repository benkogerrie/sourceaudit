import "./main";
import type { Inventory, InventoryServer } from "./inventory";

const rows = document.getElementById("server-rows");
const query = document.getElementById("server-query") as HTMLInputElement | null;
const count = document.getElementById("server-count");
const LIMIT = 100;
type Entry = { s: InventoryServer; text: string };
let loading: Promise<Entry[]> | undefined;

async function load(): Promise<Entry[]> {
  const r = await fetch("/api/v1/servers.json");
  if (!r.ok) throw new Error(String(r.status));
  const list: Inventory = await r.json();
  return list.servers.map((s) => ({ s, text: [s.title, s.name, s.description, s.url, ...s.tool_names].join(" ").toLowerCase() }));
}

if (rows && query && count) {
  const rated = new Set<string>(JSON.parse(rows.dataset.rated ?? "[]"));
  const draw = async () => {
    if (query.value.trim().length < 2) {
      rows.replaceChildren();
      count.textContent = "Type at least two letters.";
      return;
    }
    let index: Entry[];
    try {
      if (!loading) count.textContent = "Loading the list…";
      index = await (loading ??= load());
    } catch {
      loading = undefined;
      count.textContent = "The list could not be loaded. Please try again later.";
      return;
    }
    const words = query.value.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.join("").length < 2) return;
    const hits = index.filter((x) => words.every((w) => x.text.includes(w)));
    // Publisher text is untrusted, so it is only ever set as text.
    rows.replaceChildren(...hits.slice(0, LIMIT).map(({ s }) => {
      const tr = document.createElement("tr");
      const name = tr.insertCell();
      const small = document.createElement("small");
      small.style.cssText = "display:block;overflow-wrap:anywhere";
      small.textContent = `${s.description} · ${s.url}`;
      name.append(s.title, small);
      tr.insertCell().textContent = rated.has(s.url.replace(/\/$/, "")) ? "Yes" : "Not tested";
      tr.insertCell().textContent = String(s.tools);
      return tr;
    }));
    count.textContent = `${hits.length.toLocaleString("en")} servers found${hits.length > LIMIT ? `. Showing the first ${LIMIT}; add a word to narrow down` : ""}.`;
  };
  let timer: number | undefined;
  query.addEventListener("input", () => { clearTimeout(timer); timer = window.setTimeout(draw, 150); });
}
