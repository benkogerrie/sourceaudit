import "./main";
import type { Inventory, InventoryServer } from "./inventory";

const rows = document.getElementById("server-rows");
const query = document.getElementById("server-query") as HTMLInputElement | null;
const open = document.getElementById("server-open") as HTMLInputElement | null;
const count = document.getElementById("server-count");
const LIMIT = 200;
const labels: Record<InventoryServer["status"], string> = {
  open: "Answers", key_required: "Needs a key", unreachable: "No response", no_mcp_answer: "No valid MCP answer", no_tool_list: "No tool list",
};

async function start() {
  if (!rows || !query || !open || !count) return;
  let list: Inventory;
  try {
    const r = await fetch("/api/v1/servers.json");
    if (!r.ok) throw new Error(String(r.status));
    list = await r.json();
  } catch {
    count.textContent = "The list could not be loaded. Please try again later.";
    return;
  }
  const rated = new Set<string>(JSON.parse(rows.dataset.rated ?? "[]"));
  const index = list.servers.map((s) => ({ s, text: [s.title, s.name, s.description, s.url, ...(s.tool_names ?? [])].join(" ").toLowerCase() }));
  // Publisher text is untrusted, so it is only ever set as text.
  const draw = () => {
    const words = query.value.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = index.filter((x) => (!open.checked || x.s.status === "open") && words.every((w) => x.text.includes(w)));
    rows.replaceChildren(...hits.slice(0, LIMIT).map(({ s }) => {
      const tr = document.createElement("tr");
      const name = tr.insertCell();
      name.append(s.title);
      const small = document.createElement("small");
      small.style.display = "block";
      small.style.overflowWrap = "anywhere";
      small.textContent = `${s.description} · ${s.url}`;
      name.append(small);
      tr.insertCell().textContent = labels[s.status] + (rated.has(s.url.replace(/\/$/, "")) ? " · Rated" : "");
      tr.insertCell().textContent = s.tools === undefined ? "–" : String(s.tools);
      return tr;
    }));
    count.textContent = `${hits.length.toLocaleString("en")} servers found${hits.length > LIMIT ? `. Showing the first ${LIMIT}; type to narrow down` : ""}.`;
  };
  query.addEventListener("input", draw);
  open.addEventListener("change", draw);
  draw();
}
void start();
