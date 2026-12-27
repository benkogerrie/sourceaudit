import { select, tasks } from "./select";
import type { Catalog } from "./catalog";

async function start(form: HTMLFormElement, output: HTMLElement) {
  const response = await fetch("/api/v1/tasks.json");
  if (!response.ok) throw Error();
  const data: Catalog = await response.json();
  const task = form.querySelector<HTMLSelectElement>("[name=task]")!;
  const area = form.querySelector<HTMLSelectElement>("[name=jurisdiction]")!;
  for (const t of tasks(data).sort((a, b) => a.title.localeCompare(b.title)))
    task.add(new Option(t.title, t.id));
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
      heading.textContent = (i ? "Alternative · " : "Best match · ") + s.name;
      const link = document.createElement("a");
      link.href = s.receipt;
      link.textContent = "Audit evidence ↗";
      const code = document.createElement("code");
      code.textContent = s.tool + "  " + s.endpoint;
      const note = document.createElement("p");
      note.textContent = [
        s.primary ? "First-party" : "Third-party",
        s.passed + "/" + s.checks + " factual checks",
        s.successful_days + "/" + s.observations + " successful days",
        "Overall score " + s.score + "/100",
      ].join(" · ");
      const limits = document.createElement("p");
      limits.textContent =
        s.limitation +
        (s.flags.length
          ? " Flags — " + s.flags.join(", ").replaceAll("_", " ")
          : "");
      row.append(heading, code, note, limits, link);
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
