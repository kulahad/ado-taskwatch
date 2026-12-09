import test from "node:test";
import assert from "node:assert/strict";
import { mapItem, attention } from "../server/tasks.ts";

const w = { id: 7, fields: { "System.Title": "x", "System.WorkItemType": "Task", "System.State": "Active", "System.TeamProject": "My Proj", "System.IterationPath": "i", "System.ChangedDate": "2026-12-01T00:00:00Z" } };

test("mapItem builds url and nulls missing fields", () => {
  const t = mapItem("acme", w);
  assert.equal(t.url, "https://dev.azure.com/acme/My%20Proj/_workitems/edit/7");
  assert.equal(t.due, null);
  assert.equal(t.priority, null);
});

test("attention flags overdue and stale only", () => {
  const now = Date.parse("2026-12-07T00:00:00Z");
  const base = mapItem("a", w);
  const fresh = { ...base, changed: "2026-12-06T00:00:00Z" };
  assert.equal(attention([fresh], 14, now).length, 0);
  assert.equal(attention([{ ...fresh, due: "2026-12-01T00:00:00Z" }], 14, now)[0].overdue, true);
  assert.equal(attention([base], 3, now)[0].stale, true);
});

import { snippet } from "../server/tasks.ts";

test("snippet strips html, mentions and images", () => {
  const html = '<div><a href="#" data-vss-mention="version:2.0,x">@Bob</a>&nbsp;please check &amp; confirm</div>';
  assert.equal(snippet(html), "@Bob please check & confirm");
  assert.equal(snippet("Hi @<D155BEED-A9A2-6755-B621-F35E41B5C864> ![i](http://x/y.png) ok"), "Hi @someone ok");
  assert.ok(snippet("x".repeat(500), 50).length === 50);
});
