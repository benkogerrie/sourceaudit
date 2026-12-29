import { labels, rating } from "./ratings";
import { taskHeading, taskPath } from "./routes";
import { select, tasks } from "./select";
import type { Catalog } from "./catalog";

async function start(form: HTMLFormElement, output: HTMLElement) {
  const response = await fetch("/api/v1/tasks.json");
  if (!response.ok) throw Error();
  const data: Catalog = await response.json();
  const task = form.querySelector<HTMLSelectElement>("[name=task]")!;
  const area = form.querySelector<HTMLSelectElement>("[name=jurisdiction]")!;
  for (const [region, label] of [
    ["NL", "Netherlands"],
    ["EU", "European Union"],
    ["US", "United States"],
    ["", "Audited MCP servers"],
  ]) {
    const group = document.createElement("optgroup");
    group.label = region ? label + " · official" : label;
    for (const t of tasks(data).sort((a, b) =>
      a.title.localeCompare(b.title),
    )) {
      const official = data.sources.some(
        (s) => s.id === t.id && s.kind === "official",
      );
      if (region ? official && t.jurisdiction === region : !official)
        group.append(new Option(t.title, t.id));
    }
    task.add(group);
  }
  for (const code of [
    ...new Set(data.sources.map((s) => s.jurisdiction)),
  ].sort()) {
    if (code !== "global") area.add(new Option(code, code));
  }
  form.querySelector("button")!.disabled = false;
  form.onchange = () => output.replaceChildren();
  form.onsubmit = (event) => {
    event.preventDefault();
    const fields = new FormData(form);
    const choice = select(data, {
      task: task.value,
      jurisdiction: area.value || undefined,
      require_primary_source: fields.has("primary"),
      require_current_data: fields.has("current"),
      min_observations: fields.has("week") ? 7 : 1,
    });
    output.replaceChildren();
    if (choice.status !== "matched") {
      output.textContent =
        choice.status === "no_match"
          ? "No qualifying source. " +
            [...new Set(choice.rejected.flatMap((r) => r.reasons))].join(" · ")
          : choice.message;
      return;
    }
    for (const [i, s] of [
      choice.recommendation,
      ...choice.alternatives,
    ].entries()) {
      const row = document.createElement("article");
      const heading = document.createElement("strong");
      heading.textContent =
        (i
          ? "Alternative · "
          : choice.alternatives.length
            ? "First match · "
            : "Only qualifying source · ") + s.name;
      const link = document.createElement("a");
      link.href = taskPath(s.id);
      link.textContent = "Open " + taskHeading(s.id, s.title) + " task page";
      const code = document.createElement("code");
      code.textContent =
        s.kind === "official"
          ? s.tool + " · " + s.id
          : s.tool + "  " + s.endpoint;
      const note = document.createElement("p");
      note.textContent = [
        labels[rating(s).outcome],
        rating(s).evidence + " evidence",
        s.primary ? "First-party" : "Third-party",
        s.passed +
          "/" +
          s.checks +
          (s.kind === "official" ? " retrieval checks" : " factual checks"),
        s.successful_days + "/" + s.observations + " successful days",
        s.kind === "official"
          ? "Checked " + s.checked_at.slice(0, 10)
          : "Separate MCP score " + s.score + "/100",
      ].join(" · ");
      const limits = document.createElement("p");
      limits.textContent =
        s.limitation +
        (s.flags.length
          ? " Flags — " + s.flags.join(", ").replaceAll("_", " ")
          : "");
      row.append(heading, code, note, limits, link);
      if (s.kind === "official")
        row.append(lookupForm(s.id, s.example_arguments.key));
      output.append(row);
    }
    output.append(choice.caution);
  };
}
const form = document.querySelector<HTMLFormElement>("#pick");
const output = document.getElementById("selection");
if (form && output)
  start(form, output).catch(() => {
    output.textContent = "Task data unavailable. Try again later.";
  });

function lookupForm(task: string, example: string) {
  const box = document.createElement("form");
  box.className = "record-query";
  const key = document.createElement("input");
  key.setAttribute("aria-label", "Public record identifier");
  key.required = true;
  key.maxLength = 64;
  key.value = example;
  const submit = document.createElement("button");
  submit.textContent = "Look up record";
  const result = document.createElement("div");
  box.append(key, submit, result);
  box.onsubmit = async (event) => {
    event.preventDefault();
    submit.disabled = true;
    key.readOnly = true;
    result.textContent = "Checking the publisher…";
    try {
      const res = await fetch("/mcp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: {
            name: "lookup_official",
            arguments: { task, key: key.value },
          },
        }),
      });
      const msg = await res.json();
      const body = msg.result.content[0].text;
      if (msg.result.isError) {
        result.textContent = body;
        return;
      }
      const item = JSON.parse(body);
      const link = document.createElement("a");
      link.href = item.url;
      link.textContent = "Open publisher record ↗";
      const fields = document.createElement("dl");
      for (const [name, value] of Object.entries(item.record)) {
        const dt = document.createElement("dt"),
          dd = document.createElement("dd");
        dt.textContent = name.replaceAll("_", " ");
        dd.textContent = String(value);
        fields.append(dt, dd);
      }
      result.replaceChildren(
        (item.mode === "live"
          ? "Live lookup"
          : "Stored snapshot · live lookup failed") +
          " · " +
          item.retrieved_at,
        fields,
        link,
      );
    } catch {
      result.textContent = "Record unavailable. Please try again later.";
    } finally {
      submit.disabled = false;
      key.readOnly = false;
    }
  };
  return box;
}
