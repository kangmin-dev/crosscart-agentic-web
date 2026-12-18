// Tests for the live A↔B communication log's model and trace mapping.
// Run from the workspace root with Node 22:
//   node --test "site-a/tests/*.test.mjs" "site-b/tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  CommLogModel,
  DIRECTIONS,
  announceCommEntry,
  attachBroadcastToCommLog,
  directionClass,
  formatClock,
  mapTraceEvent,
  summarize,
} from "../comm-log.js";

const context = { role: "A", ownHost: "127.0.0.1:8080" };

test("the log model keeps entries in order, trims to its bound and tells listeners", () => {
  const model = new CommLogModel({ maxEntries: 3 });
  const seen = [];
  const stop = model.subscribe((entry) => seen.push(entry));
  for (let index = 0; index < 5; index += 1) {
    model.add({ direction: DIRECTIONS.A_LOCAL, title: `call ${index}`, payload: { index } });
  }
  assert.equal(model.snapshot().length, 3);
  assert.deepEqual(model.snapshot().map((entry) => entry.title), ["call 2", "call 3", "call 4"]);
  assert.equal(seen.length, 5);
  assert.equal(model.snapshot()[0].seq, 3);
  model.clear();
  assert.equal(model.snapshot().length, 0);
  assert.equal(seen[seen.length - 1], null);
  stop();
  model.add({ title: "unseen" });
  assert.equal(seen.length, 6);
  assert.equal(model.snapshot().length, 1);
});

test("a local website_* tool call is logged as A local with its arguments and result", () => {
  const start = mapTraceEvent({
    kind: "tool",
    phase: "start",
    origin: "127.0.0.1:8080",
    tool: "website_add_to_cart",
    toolKind: "website",
    args: { id: "pen-brass", quantity: 1 },
  }, context);
  assert.equal(start.direction, DIRECTIONS.A_LOCAL);
  assert.equal(start.channel, "website tool");
  assert.equal(start.title, "website_add_to_cart");
  assert.equal(start.status, "pending");
  assert.deepEqual(start.payload, { id: "pen-brass", quantity: 1 });
  assert.match(start.summary, /pen-brass/);

  const end = mapTraceEvent({
    kind: "tool",
    phase: "end",
    origin: "127.0.0.1:8080",
    tool: "website_add_to_cart",
    toolKind: "website",
    resultPreview: "{\"ok\":true,\"cart\":{\"version\":1}}",
    status: "ok",
    durationMs: 12,
  }, context);
  assert.equal(end.direction, DIRECTIONS.A_LOCAL);
  assert.equal(end.status, "ok");
  assert.equal(end.durationMs, 12);
  assert.match(end.summary, /result/);
  assert.match(end.payload.resultPreview, /"ok":true/);
});

test("a partner's website_* tool call through the action bridge is A→B on start and B→A on end", () => {
  const start = mapTraceEvent({
    kind: "tool",
    phase: "start",
    origin: "localhost:8081",
    tool: "website_quote_landed_cost",
    toolKind: "website",
    args: { lane: "kr_to_de", items: [{ category: "pen", valueEur: 189, weightGrams: 42 }] },
  }, context);
  assert.equal(start.direction, DIRECTIONS.A_TO_B);
  assert.equal(start.channel, "action bridge");
  assert.equal(start.title, "website_quote_landed_cost");
  assert.match(start.summary, /bridge request/);

  const end = mapTraceEvent({
    kind: "tool",
    phase: "end",
    origin: "localhost:8081",
    tool: "website_quote_landed_cost",
    toolKind: "website",
    resultPreview: "{\"ok\":true,\"total\":{\"landedTotalEur\":269.34}}",
    status: "ok",
    durationMs: 31,
  }, context);
  assert.equal(end.direction, DIRECTIONS.B_TO_A);
  assert.equal(end.channel, "action bridge");
  assert.match(end.summary, /response/);
  assert.match(end.payload.resultPreview, /269\.34/);
});

test("a partner network hand-off, its fetch, its run and a consent note all map to A→B / B→A", () => {
  const handoff = mapTraceEvent({
    kind: "tool",
    phase: "start",
    origin: "127.0.0.1:8080",
    tool: "euroduty_ship",
    toolKind: "remote network",
    args: { request: "Quote KR→DE EMS: 1 pen 189 EUR 42 g" },
  }, context);
  assert.equal(handoff.direction, DIRECTIONS.A_TO_B);
  assert.equal(handoff.channel, "partner network");

  const fetched = mapTraceEvent({
    kind: "remote_fetch",
    phase: "start",
    origin: "127.0.0.1:8080",
    peerOrigin: "localhost:8081",
    url: "http://localhost:8081/euroduty_ship",
  }, context);
  assert.equal(fetched.direction, DIRECTIONS.A_TO_B);
  assert.equal(fetched.channel, "bridge");

  const loaded = mapTraceEvent({
    kind: "remote_fetch",
    phase: "end",
    peerOrigin: "localhost:8081",
    brand: "EuroDuty & Ship Agent",
    network: "euroduty_ship",
    fetchedUrls: { manifest: "http://localhost:8081/agent-manifest.json" },
    status: "ok",
  }, context);
  assert.equal(loaded.direction, DIRECTIONS.B_TO_A);
  assert.match(loaded.summary, /EuroDuty & Ship Agent/);

  const call = mapTraceEvent({
    kind: "remote_call",
    phase: "start",
    peerOrigin: "localhost:8081",
    network: "euroduty_ship",
    requestPayload: { user_message: { text: "Quote KR→DE EMS: 1 pen 189 EUR 42 g" } },
  }, context);
  assert.equal(call.direction, DIRECTIONS.A_TO_B);
  assert.match(call.summary, /Quote KR→DE/);

  const reply = mapTraceEvent({
    kind: "remote_call",
    phase: "end",
    peerOrigin: "localhost:8081",
    network: "euroduty_ship",
    responsePreview: "The parcel costs 269.34 EUR landed.",
    status: "ok",
    durationMs: 940,
  }, context);
  assert.equal(reply.direction, DIRECTIONS.B_TO_A);
  assert.match(reply.summary, /269\.34/);

  const consent = mapTraceEvent({
    kind: "consent",
    phase: "call",
    peerOrigin: "localhost:8081",
    decision: "declined",
  }, context);
  assert.equal(consent.direction, DIRECTIONS.A_TO_B);
  assert.equal(consent.channel, "consent");
  assert.equal(consent.status, "declined");
});

test("site B's own log marks its website_* calls as B local", () => {
  const start = mapTraceEvent({
    kind: "tool",
    phase: "start",
    origin: "localhost:8081",
    tool: "website_show_quote",
    toolKind: "website",
    args: { lane: "kr_to_de" },
  }, { role: "B", ownHost: "localhost:8081" });
  assert.equal(start.direction, DIRECTIONS.B_LOCAL);
  assert.equal(start.channel, "website tool");
});

test("unrelated events are ignored and helpers format direction and time", () => {
  assert.equal(mapTraceEvent({ kind: "model_call", phase: "start" }, context), null);
  assert.equal(mapTraceEvent({ kind: "tool", phase: "start", toolKind: "agent", tool: "handok_orders" }, context), null);
  assert.equal(mapTraceEvent(null, context), null);
  assert.equal(directionClass("A→B"), "dir-a2b");
  assert.equal(directionClass("B→A"), "dir-b2a");
  assert.equal(summarize({ a: 1, b: "x".repeat(500) }, 40).length, 40);
  assert.match(formatClock(Date.UTC(2026, 11, 17, 20, 1, 2, 3)), /^\d{2}:\d{2}:\d{2}\.\d{3}$/);
});

test("an entry announced on this origin's BroadcastChannel reaches an attached log", async () => {
  const model = new CommLogModel();
  const stop = attachBroadcastToCommLog(model);
  try {
    announceCommEntry({
      direction: DIRECTIONS.A_TO_B,
      channel: "action bridge",
      title: "website_quote_landed_cost",
      summary: "bridge request from another site",
      payload: { a: 1 },
      status: "pending",
    });
    await new Promise((resolve) => setTimeout(resolve, 60));
  } finally {
    stop();
  }
  assert.equal(model.snapshot().length, 1);
  assert.equal(model.snapshot()[0].direction, DIRECTIONS.A_TO_B);
  assert.equal(model.snapshot()[0].title, "website_quote_landed_cost");
});

test("site-b carries the same communication-log module", () => {
  const a = readFileSync(new URL("../comm-log.js", import.meta.url), "utf8");
  const b = readFileSync(new URL("../../site-b/comm-log.js", import.meta.url), "utf8");
  assert.equal(a, b);
});
