import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { select, valid, tasks } from "../src/select.ts";
import { catalog } from "../src/catalog.ts";
import { scorePilot } from "../src/engine/score.ts";

const pilot = JSON.parse(readFileSync("data/history/2026-12-27.json"));
const data = catalog(scorePilot(pilot), pilot, [pilot]);
const now = Date.parse(data.as_of);
const choose = (task, options = {}) => select(data, { task, ...options }, now);

test("rank equivalent tools and fail over without relaxing requirements", () => {
  const result = choose("Zoek de coördinaten van Praag");
  assert.equal(result.status, "matched");
  const best = result.recommendation;
  assert.equal(best.tool, "search_places");
  assert.equal(best.passed, 2);
  assert.equal(best.observations, 1);
  assert.equal(result.alternatives[0].tool, "geocode_place");
  const next = choose("geocode_place", { exclude_slugs: [best.slug] });
  assert.deepEqual(next.recommendation, result.alternatives[0]);
  assert.equal(
    choose("geocode_place", {
      exclude_slugs: [best.slug, next.recommendation.slug],
    }).status,
    "no_match",
  );
});

test("evidence, source, time and jurisdiction are independent constraints", () => {
  assert.equal(
    choose("us_code", { jurisdiction: "US" }).recommendation.tool,
    "law_get_section",
  );
  assert.equal(choose("us_code", { jurisdiction: "EU" }).status, "no_match");
  assert.equal(
    choose("eu_regulation", { require_primary_source: true }).status,
    "no_match",
  );
  assert.equal(
    choose("Search OpenAI docs", { require_primary_source: true })
      .recommendation.tool,
    "search_openai_docs",
  );
  assert.equal(
    choose("latest npm version", { require_current_data: true }).recommendation
      .tool,
    "latest_version",
  );
  assert.equal(
    choose("arxiv_paper", { require_current_data: true }).status,
    "no_match",
  );
  assert.equal(
    choose("population", { min_observations: 7 }).status,
    "no_match",
  );
  assert.equal(
    select(data, { task: "population" }, now + 49 * 3600000).status,
    "no_match",
  );
  assert.equal(choose("company_search").status, "no_match");
  assert.equal(choose("ny_entity").status, "no_match");
  assert.equal(choose("arxiv and latest npm version").status, "ambiguous");
  assert.equal(choose("weather forecast for Prague").status, "unsupported");
  assert.equal(valid({ task: " ", min_observations: 0 }), false);
  assert.equal(valid({ task: "population", max_age_hours: 0 }), false);
});

test("each recommendation has a real measured tool and passing inputs", () => {
  for (const t of tasks(data)) {
    const choice = choose(t.id);
    if (choice.status !== "matched") continue;
    for (const source of [choice.recommendation, ...choice.alternatives]) {
      const row = pilot.servers.find((s) => s.url === source.endpoint);
      assert.ok(row.tools_list.tool_names.includes(source.tool));
      const facts = row.calls.filter(
        (c) => c.id !== "unknown" && c.tool === source.tool,
      );
      assert.equal(facts.length, 2);
      assert.ok(facts.every((c) => c.auto_label === "correct"));
      assert.deepEqual(source.example_arguments, facts[0].args);
    }
  }
});
