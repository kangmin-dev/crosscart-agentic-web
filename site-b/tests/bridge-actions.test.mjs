// Tests for the actions site B shares through its action bridge: the same quote engine
// answers, and each bridge call is announced to site B's own communication log.
// Run from the workspace root with Node 22:
//   node --test "site-a/tests/*.test.mjs" "site-b/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";

import { registerActions } from "../bridge/bridge-actions.js";
import { CommLogModel, DIRECTIONS, attachBroadcastToCommLog } from "../comm-log.js";

function sharedActions() {
  const definitions = new Map();
  registerActions({ register: (definition) => definitions.set(definition.name, definition) });
  return definitions;
}

test("the bridge shares two reads: get_shipping_rules and quote_landed_cost, open to any caller", () => {
  const definitions = sharedActions();
  assert.deepEqual([...definitions.keys()].sort(), ["get_shipping_rules", "quote_landed_cost"]);
  for (const definition of definitions.values()) {
    assert.equal(definition.effect, "read");
    assert.equal(definition.availability, "bridge");
    assert.deepEqual(definition.callerOrigins, ["*"]);
  }
});

test("a partner's quote_landed_cost call is computed by quote-engine.js and announced as A→B then B→A", async () => {
  const definitions = sharedActions();
  const model = new CommLogModel();
  const stop = attachBroadcastToCommLog(model);
  let result;
  try {
    result = await definitions.get("quote_landed_cost").execute(
      { lane: "kr_to_de", items: [{ category: "pen", valueEur: 189, weightGrams: 42 }] },
      { requestId: "test-1", callerOrigin: "http://127.0.0.1:8080", slyData: {} },
    );
    await new Promise((resolve) => setTimeout(resolve, 60));
  } finally {
    stop();
  }
  assert.equal(result.ok, true);
  assert.equal(result.total.landedTotalEur, 269.34);
  assert.equal(result.duty.regime, "tariff");

  const entries = model.snapshot();
  assert.equal(entries.length, 2);
  assert.equal(entries[0].direction, DIRECTIONS.A_TO_B);
  assert.equal(entries[0].title, "website_quote_landed_cost");
  assert.equal(entries[0].status, "pending");
  assert.equal(entries[0].payload.callerOrigin, "http://127.0.0.1:8080");
  assert.equal(entries[1].direction, DIRECTIONS.B_TO_A);
  assert.equal(entries[1].status, "ok");
  assert.equal(entries[1].payload.result.total.landedTotalEur, 269.34);
});

test("the bridge's get_shipping_rules read returns the published tables and announces the exchange", async () => {
  const definitions = sharedActions();
  const model = new CommLogModel();
  const stop = attachBroadcastToCommLog(model);
  let result;
  try {
    result = await definitions.get("get_shipping_rules").execute({}, { requestId: "test-2", callerOrigin: "https://shop.example", slyData: {} });
    await new Promise((resolve) => setTimeout(resolve, 60));
  } finally {
    stop();
  }
  assert.equal(result.euImport.flatDutyEurPerCategory, 3);
  assert.equal(result.euImport.unionHandlingEurPerCategory, 2);
  assert.equal(model.snapshot().length, 2);
  assert.deepEqual(model.snapshot().map((entry) => entry.direction), [DIRECTIONS.A_TO_B, DIRECTIONS.B_TO_A]);
});
