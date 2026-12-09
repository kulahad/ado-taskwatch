import test from "node:test";
import assert from "node:assert/strict";
import { attention } from "../src/lib/tasks.ts";

const now = Date.parse("2026-12-07T00:00:00Z");
const base = { changed: "2026-12-06T00:00:00Z", due: null, priority: 3 };

test("fresh task with no due date is not flagged", () => {
  assert.equal(attention(base, now).reasons.length, 0);
});

test("overdue outranks due-soon, P1 and idle", () => {
  const overdue = attention({ ...base, due: "2026-12-01T00:00:00Z" }, now);
  const soon = attention({ ...base, due: "2026-12-09T00:00:00Z" }, now);
  const p1 = attention({ ...base, priority: 1 }, now);
  const idle = attention({ ...base, changed: "2026-11-01T00:00:00Z" }, now);
  assert.equal(overdue.reasons[0].variant, "destructive");
  assert.ok(overdue.score > soon.score && soon.score > p1.score && p1.score > idle.score);
});
