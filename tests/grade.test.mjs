import { test } from "node:test";
import assert from "node:assert/strict";
import { applyGrades } from "../src/grade.ts";

const summary = { correct: 30, wrong: 0, no_answer: 0, invented: 0, correct_unknown: 4 };
const run = (over = {}, date = "2026-12-29T07:00:00Z", status = "tested") =>
  ({ started_at: date, servers: [{ server: "x", status, summary: { ...summary, ...over } }] });
const grade = (depth, score = 95) => {
  const audit = { audit: { started_at: "2026-12-29T12:00:00Z" }, servers: [{ slug: "x", score }] };
  applyGrades(audit, depth);
  return audit.servers[0].grade;
};

test("a letter needs a recent depth test with at least 30 facts", () => {
  assert.equal(grade(run()), "A");
  assert.equal(grade(null), null);
  assert.equal(grade(run({ correct: 29 })), null);
  assert.equal(grade(run({}, "2026-11-20T07:00:00Z")), null);
  assert.equal(grade(run({}, undefined, "unreachable")), null);
  assert.equal(grade({ ...run(), servers: [] }), null);
});

test("the letter follows the lower of the daily score and the depth test", () => {
  assert.equal(grade(run(), 72), "C");
  assert.equal(grade(run({ correct: 15, wrong: 15 })), "F");
  assert.equal(grade(run({ correct: 28, no_answer: 2, correct_unknown: 0, invented: 4 })), "B");
});
