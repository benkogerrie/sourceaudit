import { cases, issues, assess, notice } from "./legal";
const byId = (id: string) => document.getElementById(id)!;
const select = (id: string) => byId(id) as HTMLSelectElement;
function line(text: string) {
  const p = document.createElement("p");
  p.textContent = text;
  return p;
}
function link(text: string, url: string) {
  const a = document.createElement("a");
  a.textContent = text;
  a.href = url;
  return a;
}
const panel = byId("legal") as HTMLDetailsElement | null;
if (panel) {
  panel.addEventListener(
    "toggle",
    () =>
      start().catch(() => {
        byId("legal-status").textContent =
          "Legal index unavailable. Reload to retry.";
      }),
    { once: true },
  );
  if (location.hash === "#legal") panel.open = true;
}
async function start() {
  const index = await fetch("/api/v1/legal.json");
  if (!index.ok) throw Error();
  const {
    collections,
  }: {
    collections: {
      code: string;
      title: string;
      region: string;
      edition: string;
      articles: string[];
    }[];
  } = await index.json();
  byId("legal-status").textContent = notice;
  byId("law-controls").hidden = false;
  const code = select("law-code"),
    number = select("law-number"),
    decision = select("decision"),
    issue = select("issue");
  for (const c of collections)
    code.add(
      new Option(c.region + " · " + c.title + " · " + c.edition, c.code),
    );
  let request = 0;
  function showCase() {
    const c = cases.find((x) => x.id === decision.value);
    byId("reasoning").replaceChildren(
      ...(c
        ? [
            link(c.court + " · " + c.date + " · " + c.id, c.url),
            line(c.pinpoint + " — " + c.holding),
            line("Limits — " + c.limit),
            line("Related provisions — " + c.related.join(", ")),
          ]
        : []),
    );
  }
  async function read() {
    const seq = ++request;
    const body = byId("provision"),
      a = byId("publisher") as HTMLAnchorElement;
    body.textContent = "Loading…";
    body.scrollTop = 0;
    a.removeAttribute("href");
    decision.value = "";
    showCase();
    try {
      const res = await fetch(
        "/api/v1/law/" +
          code.value +
          "/" +
          number.value.replace(":", "_") +
          ".json",
      );
      if (!res.ok) throw Error();
      const row = await res.json();
      if (seq !== request) return;
      if (row.article !== number.value || row.code !== code.value)
        throw Error();
      body.textContent = row.text;
      a.href = row.source;
      a.textContent =
        "Publisher · " +
        row.title +
        " · " +
        row.article +
        " (" +
        row.edition +
        ")";
      decision.value = row.cases[0] ?? "";
      showCase();
    } catch {
      if (seq === request) {
        body.textContent = "Text unavailable. Try again later.";
        a.textContent = "";
      }
    }
  }
  function change() {
    const c = collections.find((c) => c.code === code.value)!;
    number.replaceChildren(...c.articles.map((n) => new Option(n, n)));
    if (c.code === "bw6") number.value = "162";
    void read();
  }
  code.onchange = change;
  number.onchange = read;
  decision.add(new Option("Select a decision (all jurisdictions)", ""));
  for (const c of cases) decision.add(new Option(c.title + " · " + c.id, c.id));
  decision.onchange = showCase;
  for (const i of issues) issue.add(new Option(i.title, i.id));
  function questions() {
    const i = issues.find((x) => x.id === issue.value)!;
    const facts: Record<string, boolean> = {};
    function update() {
      const s = assess(i.id, facts)!;
      byId("implications").replaceChildren(
        line(
          "Review " +
            i.refs.join(", ") +
            " · " +
            s.missing.length +
            " unanswered · Legal review required",
        ),
        ...s.analysis.map((x) =>
          line(
            x.question +
              " " +
              (x.answer ? "Yes" : "No") +
              " — " +
              x.implication,
          ),
        ),
        line("Related decisions — " + (s.cases.join(", ") || "None indexed")),
      );
    }
    byId("questions").replaceChildren(
      ...i.questions.map(([key, q]) => {
        const l = document.createElement("label"),
          input = document.createElement("select");
        input.add(new Option("Unknown", ""));
        input.add(new Option("Yes", "yes"));
        input.add(new Option("No", "no"));
        input.onchange = () => {
          if (input.value) facts[key] = input.value === "yes";
          else delete facts[key];
          update();
        };
        l.append(q, input);
        return l;
      }),
    );
    update();
  }
  issue.onchange = questions;
  questions();
  change();
}
