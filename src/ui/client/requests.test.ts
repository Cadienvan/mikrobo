import { test } from "node:test";
import assert from "node:assert/strict";
import { apiHeaders, apiUrl, noticeAutoHide, routeInput } from "./requests.js";

test("apiUrl appends the tab with ? or &, encoded, and never the token", () => {
  assert.equal(apiUrl("/api/stop", "t1"), "/api/stop?tab=t1");
  assert.equal(apiUrl("/api/analytics?from=2026-01-01", "a b"), "/api/analytics?from=2026-01-01&tab=a%20b");
  assert.doesNotMatch(apiUrl("/api/stream", "t1"), /token/);
});

test("apiHeaders: token always, JSON content type only on POST", () => {
  assert.deepEqual(apiHeaders("abc", false), { "x-mikrobo-token": "abc" });
  assert.deepEqual(apiHeaders("abc", true), { "x-mikrobo-token": "abc", "content-type": "application/json" });
});

test("routeInput sends plain text to main's open question, commands and the rest to input", () => {
  const mainQ = { id: 3, agent: "main", text: "?", recommended: "y", options: [] };
  const subQ = { id: 4, agent: "a1", text: "?", recommended: "y", options: [] };
  assert.deepEqual(routeInput(" yes ", [subQ, mainQ]), { path: "/api/answer", body: { ids: [3], text: "yes" } });
  assert.deepEqual(routeInput("/help", [mainQ]), { path: "/api/input", body: { text: "/help" } });
  assert.deepEqual(routeInput("go", [subQ]), { path: "/api/input", body: { text: "go" } });
  assert.equal(routeInput("   ", [mainQ]), null);
});

test("noticeAutoHide only for single-line successes", () => {
  assert.equal(noticeAutoHide("ok", false), true);
  assert.equal(noticeAutoHide("a\nb", false), false);
  assert.equal(noticeAutoHide("ok", true), false);
});
