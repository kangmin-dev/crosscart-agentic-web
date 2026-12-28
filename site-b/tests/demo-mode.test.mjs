// Tests for site B's keyless Demo mode: the website_* tool calls run in order, the
// page's result panel receives the quote, and every call lands in the communication
// log with the B local direction. The example parcel is one 165 EUR silk scarf.
// Run from the workspace root with Node 22:
//   node --test "site-a/tests/*.test.mjs" "site-b/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";

// script.js touches the DOM only while drawing; with no elements found it returns early.
globalThis.document = {
  querySelector() {
    return null;
  },
  querySelectorAll() {
    return [];
  },
};

const { App } = await import("../script.js");
const { DEMO_STEPS, DemoRunner, localActionDefinitions } = await import("../demo-mode.js");
const { CommLogModel, DIRECTIONS } = await import("../comm-log.js");

function freshPage() {
  App.page.latestQuote = null;
  App.page.quoteCount = 0;
  return App.page;
}

test("the keyless demo runs all four website_* steps and draws the 165 EUR silk scarf quote on the page", async () => {
  const page = freshPage();
  const log = new CommLogModel();
  const outputs = [];
  const steps = [];
  const runner = new DemoRunner({
    page,
    log,
    sleep: async () => {},
    stepDelayMs: 0,
    definitions: localActionDefinitions(),
    onStep: (event) => steps.push(event),
    onResult: (kind, data) => outputs.push({ kind, data }),
  });

  const result = await runner.run();
  assert.equal(result.ok, true);

  assert.deepEqual(DEMO_STEPS.map((step) => step.id), ["rules", "quote", "boundary", "show"]);
  assert.deepEqual(
    steps.filter((event) => event.status === "running").map((event) => event.id),
    ["rules", "quote", "boundary", "show"],
  );
  assert.equal(steps.filter((event) => event.status === "done").length, 4);

  // Step 2: the 165 EUR silk scarf quote is the engine's quote.
  const quoted = outputs.find((entry) => entry.kind === "quote");
  assert.deepEqual(quoted.data.request.items, [{ category: "silk", valueEur: 165, weightGrams: 65 }]);
  assert.equal(quoted.data.quote.total.landedTotalEur, 246.01);
  assert.equal(quoted.data.quote.duty.regime, "tariff");
  assert.equal(quoted.data.quote.total.customsDutyEur, 11.39);
  assert.equal(quoted.data.quote.total.unionHandlingEur, 2);
  assert.equal(quoted.data.quote.total.vatEur, 38.9);

  // Step 3: the two boundary quotes match the chart's figures.
  const boundary = outputs.find((entry) => entry.kind === "boundary");
  assert.deepEqual(boundary.data.rows.map((row) => row.goodsValueEur), [149, 151]);
  assert.deepEqual(boundary.data.rows.map((row) => row.landedTotalEur), [216.66, 227.87]);
  assert.deepEqual(boundary.data.rows.map((row) => row.regime), ["flat", "tariff"]);
  assert.equal(boundary.data.delta.deltaEur, 11.21);

  // Step 4: show_quote really replaced the page's result panel state.
  assert.equal(page.quoteCount, 1);
  assert.equal(page.latestQuote.total.landedTotalEur, 246.01);
  const shown = outputs.find((entry) => entry.kind === "show");
  assert.equal(shown.data.quote.total.landedTotalEur, 246.01);

  // The communication log has one request and one result per tool call, all B local.
  const entries = log.snapshot();
  assert.ok(entries.every((entry) => entry.direction === DIRECTIONS.B_LOCAL));
  const requests = entries.filter((entry) => entry.channel === "website tool" && entry.status === "pending");
  assert.deepEqual(requests.map((entry) => entry.title), [
    "website_get_shipping_rules",
    "website_quote_landed_cost",
    "website_quote_landed_cost",
    "website_quote_landed_cost",
    "website_show_quote",
  ]);
  const results = entries.filter((entry) => entry.channel === "website tool" && entry.status !== "pending");
  assert.equal(results.length, 5);
  assert.ok(results.every((entry) => entry.status === "ok"));
  assert.ok(entries.some((entry) => entry.title === "Demo mode finished" && entry.status === "ok"));
});
