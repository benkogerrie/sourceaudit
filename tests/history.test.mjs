import test from "node:test";
import assert from "node:assert/strict";
import { trend, loadHistory } from "../src/history.ts";

test("baseline has no previous score and no invented observations", () => {
  const { servers } = loadHistory(process.cwd());
  for (const series of Object.values(servers)) {
    assert.equal(trend(series.slice(0,1)).score_delta, null);
    assert.equal(trend(series.slice(0,1)).availability_streak, series[0].available ? 1 : 0);
    assert.deepEqual(series.map(p => p.date), [...new Set(series.map(p => p.date))].sort());
    for (const point of series) {
      if (!point.available) assert.equal(point.score, null);
    }
  }
});
