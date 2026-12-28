// Tests for the keyless Demo mode on site A. The partner is a fake action-bridge
// client that answers with site B's real quote engine, so the whole scenario runs in
// Node without a browser or a network.
// Run from the workspace root with Node 22:
//   node --test "site-a/tests/*.test.mjs" "site-b/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";

// script.js only touches the DOM while drawing; with no elements found it returns early.
globalThis.document = {
  querySelector() {
    return null;
  },
  querySelectorAll() {
    return [];
  },
};

const { App } = await import("../script.js");
const { quote } = await import("../../site-b/quote-engine.js");
const {
  BOUNDARY_CATEGORY,
  BOUNDARY_VALUES,
  BOUNDARY_WEIGHT_GRAMS,
  DEMO_BUYER,
  DEMO_STEPS,
  DemoRunner,
  boundarySummary,
  localActionDefinitions,
  quoteItemsFromCart,
} = await import("../demo-mode.js");
const { CommLogModel, DIRECTIONS } = await import("../comm-log.js");

function freshPage() {
  App.page.cart.clear();
  App.page.latestOrder = null;
  App.page.orderSeq = 0;
  return App.page;
}

/** A stand-in for site B's action bridge: same protocol answers, real quote engine. */
function fakePartnerFactory() {
  const client = {
    connects: 0,
    disposed: false,
    requests: [],
    async connect() {
      this.connects += 1;
    },
    async request(type, payload) {
      this.requests.push({ type, payload });
      if (type === "catalog") {
        return [
          { name: "get_shipping_rules", effect: "read", availability: "bridge" },
          { name: "quote_landed_cost", effect: "read", availability: "bridge" },
        ];
      }
      if (type === "execute" && payload.name === "quote_landed_cost") {
        return quote(payload.args);
      }
      throw new Error(`unexpected bridge request: ${type} ${payload?.name || ""}`);
    },
    dispose() {
      this.disposed = true;
    },
  };
  const factory = () => client;
  factory.client = client;
  return factory;
}

test("the demo cart quote request is built from the cart's own lines", () => {
  const page = freshPage();
  page.addItem("pen-brass", 1);
  page.addItem("silk-scarf", 1);
  const items = quoteItemsFromCart(page.cart.describe());
  assert.deepEqual(items, [
    { category: "pen", valueEur: 189, weightGrams: 42 },
    { category: "silk", valueEur: 165, weightGrams: 65 },
  ]);
});

test("boundarySummary reads the two silk-scarf quotes and the 11.21 EUR difference", () => {
  assert.deepEqual(BOUNDARY_VALUES, [149, 151]);
  assert.equal(BOUNDARY_CATEGORY, "silk");
  assert.equal(BOUNDARY_WEIGHT_GRAMS, 65);
  const quotes = BOUNDARY_VALUES.map((valueEur) => ({
    valueEur,
    quote: quote({ lane: "kr_to_de", items: [{ category: BOUNDARY_CATEGORY, valueEur, weightGrams: BOUNDARY_WEIGHT_GRAMS }] }),
  }));
  const summary = boundarySummary(quotes);
  assert.deepEqual(summary.rows.map((row) => row.landedTotalEur), [216.66, 227.87]);
  assert.deepEqual(summary.rows.map((row) => row.regime), ["flat", "tariff"]);
  assert.equal(summary.delta151vs149, 11.21);
});

test("a full demo run adds both pieces, quotes through the bridge, compares the boundary and places the demo order", async () => {
  const page = freshPage();
  const log = new CommLogModel();
  const outputs = [];
  const steps = [];
  const partnerFactory = fakePartnerFactory();
  const runner = new DemoRunner({
    page,
    log,
    partner: { name: "EuroDuty & Ship Agent", url: "http://localhost:8081/" },
    createPartnerClient: partnerFactory,
    confirmOrder: async () => true,
    sleep: async () => {},
    stepDelayMs: 0,
    definitions: localActionDefinitions(),
    onStep: (event) => steps.push(event),
    onResult: (kind, data) => outputs.push({ kind, data }),
  });

  const result = await runner.run();
  assert.equal(result.ok, true);
  assert.equal(result.declined, false);

  // The four steps ran in order and finished.
  assert.deepEqual(DEMO_STEPS.map((step) => step.id), ["add", "quote", "boundary", "order"]);
  assert.deepEqual(
    steps.filter((event) => event.status === "running").map((event) => event.id),
    ["add", "quote", "boundary", "order"],
  );
  assert.equal(steps.filter((event) => event.status === "done").length, 4);

  // Step 1: the Korean and German pieces are in the cart.
  const added = outputs.find((entry) => entry.kind === "add");
  assert.equal(added.data.cart.itemCount, 2);
  assert.equal(added.data.cart.totalEur, 354);
  assert.deepEqual(added.data.cart.lines.map((line) => line.id), ["pen-brass", "silk-scarf"]);

  // Step 2: the cart quote matches site B's engine exactly.
  const quoted = outputs.find((entry) => entry.kind === "quote");
  const expectedCart = quote({
    lane: "kr_to_de",
    items: [
      { category: "pen", valueEur: 189, weightGrams: 42 },
      { category: "silk", valueEur: 165, weightGrams: 65 },
    ],
  });
  assert.equal(quoted.data.quote.ok, true);
  assert.equal(quoted.data.quote.total.landedTotalEur, expectedCart.total.landedTotalEur);
  assert.equal(quoted.data.quote.total.landedTotalEur, 482.29);
  assert.equal(quoted.data.quote.duty.regime, "tariff");
  assert.equal(quoted.data.quote.total.customsDutyEur, 18.38);
  assert.equal(quoted.data.quote.total.unionHandlingEur, 4);
  assert.equal(quoted.data.quote.total.vatEur, 76.52);

  // Step 3: the two boundary quotes match the engine (same 65 g silk scarf as site B).
  const boundary = outputs.find((entry) => entry.kind === "boundary");
  assert.deepEqual(boundary.data.summary.rows.map((row) => row.valueEur), [149, 151]);
  assert.deepEqual(boundary.data.summary.rows.map((row) => row.landedTotalEur), [216.66, 227.87]);
  assert.deepEqual(boundary.data.summary.rows.map((row) => row.regime), ["flat", "tariff"]);
  assert.equal(boundary.data.summary.delta151vs149, 11.21);

  // Step 4: the demo order is recorded in the tab and the cart is emptied.
  const ordered = outputs.find((entry) => entry.kind === "order");
  assert.equal(ordered.data.order.customerName, DEMO_BUYER.customerName);
  assert.equal(ordered.data.order.email, DEMO_BUYER.email);
  assert.equal(ordered.data.order.country, "DE");
  assert.equal(ordered.data.order.totalEur, 354);
  assert.equal(ordered.data.order.lines.length, 2);
  assert.match(ordered.data.order.number, /^HD-\d{8}-\d{3}$/);
  assert.equal(page.latestOrder.number, ordered.data.order.number);
  assert.equal(page.cart.describe().itemCount, 0);

  // The bridge carried one catalog read and three quote calls (cart + two boundary values).
  const bridgeClient = partnerFactory.client;
  assert.equal(bridgeClient.connects, 1);
  assert.equal(bridgeClient.requests.filter((request) => request.type === "catalog").length, 1);
  const quoteCalls = bridgeClient.requests.filter((request) => request.type === "execute");
  assert.equal(quoteCalls.length, 3);
  assert.deepEqual(
    quoteCalls.slice(1).map((request) => request.payload.args.items[0].valueEur),
    [149, 151],
  );
  assert.ok(quoteCalls.slice(1).every((request) => {
    const item = request.payload.args.items[0];
    return item.category === "silk" && item.weightGrams === 65;
  }));
  assert.ok(quoteCalls.every((request) => request.payload.name === "quote_landed_cost" && request.payload.slyData !== undefined));
  assert.equal(bridgeClient.disposed, true);

  // The communication log shows the directions, eight local tool entries (four calls) and
  // the A→B / B→A pairs for every bridge request.
  const entries = log.snapshot();
  const directions = new Set(entries.map((entry) => entry.direction));
  assert.ok(directions.has(DIRECTIONS.A_TO_B));
  assert.ok(directions.has(DIRECTIONS.B_TO_A));
  assert.ok(directions.has(DIRECTIONS.A_LOCAL));

  const localRequests = entries.filter((entry) => entry.direction === DIRECTIONS.A_LOCAL && entry.channel === "website tool" && entry.status === "pending");
  assert.deepEqual(localRequests.map((entry) => entry.title), [
    "website_add_to_cart",
    "website_add_to_cart",
    "website_get_shop_state",
    "website_place_demo_order",
  ]);
  const localResults = entries.filter((entry) => entry.direction === DIRECTIONS.A_LOCAL && entry.channel === "website tool" && entry.status !== "pending");
  assert.equal(localResults.length, 4);
  assert.ok(localResults.every((entry) => entry.status === "ok"));

  const bridgeRequests = entries.filter((entry) => entry.direction === DIRECTIONS.A_TO_B && entry.title === "website_quote_landed_cost");
  const bridgeReplies = entries.filter((entry) => entry.direction === DIRECTIONS.B_TO_A && entry.title === "website_quote_landed_cost");
  assert.equal(bridgeRequests.length, 3);
  assert.equal(bridgeReplies.length, 3);
  assert.ok(bridgeReplies.every((entry) => entry.status === "ok" && entry.payload && entry.payload.ok === true));
  // Each boundary value travelled as its own A→B request for the 65 g silk scarf.
  assert.deepEqual(bridgeRequests.slice(1).map((entry) => entry.payload.arguments.items[0].valueEur), [149, 151]);
  assert.ok(bridgeRequests.slice(1).every((entry) => {
    const item = entry.payload.arguments.items[0];
    return item.category === "silk" && item.weightGrams === 65;
  }));
  // Every request has a response and a JSON payload the panel can expand.
  assert.ok(entries.every((entry) => entry.payload !== null));
  // Requests and replies are interleaved in time order.
  const firstReplyIndex = entries.findIndex((entry) => entry.direction === DIRECTIONS.B_TO_A && entry.title === "website_quote_landed_cost");
  const secondRequestIndex = entries.findIndex((entry, index) => index > firstReplyIndex && entry.direction === DIRECTIONS.A_TO_B && entry.title === "website_quote_landed_cost");
  assert.ok(firstReplyIndex > 0 && secondRequestIndex > firstReplyIndex);
});

test("declining the confirmation dialog places no order and leaves the cart as it was", async () => {
  const page = freshPage();
  const log = new CommLogModel();
  const outputs = [];
  const partnerFactory = fakePartnerFactory();
  const runner = new DemoRunner({
    page,
    log,
    partner: { name: "EuroDuty & Ship Agent", url: "http://localhost:8081/" },
    createPartnerClient: partnerFactory,
    confirmOrder: async () => false,
    sleep: async () => {},
    stepDelayMs: 0,
    definitions: localActionDefinitions(),
    onResult: (kind, data) => outputs.push({ kind, data }),
  });
  const result = await runner.run();
  assert.equal(result.ok, true);
  assert.equal(result.declined, true);
  assert.equal(page.latestOrder, null);
  assert.equal(page.cart.describe().itemCount, 2);
  assert.equal(outputs.find((entry) => entry.kind === "order").data.declined, true);
  const entries = log.snapshot();
  assert.equal(entries.filter((entry) => entry.title === "website_place_demo_order").length, 0);
  assert.ok(entries.some((entry) => entry.title === "Demo order declined" && entry.status === "declined"));
  assert.ok(entries.some((entry) => entry.title === "Demo mode finished" && entry.status === "declined"));
  assert.equal(partnerFactory.client.disposed, true);
});

test("a partner that does not answer stops the demo with a clear reason and no order", async () => {
  const page = freshPage();
  const log = new CommLogModel();
  const runner = new DemoRunner({
    page,
    log,
    partner: { name: "EuroDuty & Ship Agent", url: "http://localhost:8081/" },
    createPartnerClient: () => ({
      async connect() {
        throw new Error("Action bridge unavailable.");
      },
      dispose() {},
    }),
    confirmOrder: async () => true,
    sleep: async () => {},
    stepDelayMs: 0,
    definitions: localActionDefinitions(),
  });
  const result = await runner.run();
  assert.equal(result.ok, false);
  assert.match(result.error, /Site B \(EuroDuty & Ship Agent\) did not answer/);
  assert.equal(page.latestOrder, null);
  const entries = log.snapshot();
  assert.ok(entries.some((entry) => entry.status === "error" && entry.direction === DIRECTIONS.A_TO_B));
  assert.ok(entries.some((entry) => entry.title === "Demo mode stopped" && entry.status === "error"));
  assert.equal(entries.filter((entry) => entry.title === "website_place_demo_order").length, 0);
});
