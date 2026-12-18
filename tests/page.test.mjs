// Tests for the page object's order guard, with a minimal document stand-in: the page's
// drawing functions get no elements back and return, which leaves the rules under test.
// Run from the workspace root with Node 22:
//   node --test "site-a/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";

// The page script touches the DOM only while drawing. With no element found, drawing
// returns early, so the cart and order rules can be tested on their own.
const found = [];
globalThis.document = {
  querySelector(selector) {
    found.push(selector);
    return null;
  },
  querySelectorAll() {
    return [];
  },
};

const { App } = await import("../script.js");

test("the order needs the cart version the visitor saw", () => {
  const page = App.page;
  page.cart.clear();
  page.addItem("pen-brass", 1);
  const stale = page.checkOrder({ customerName: "Mina Park", email: "mina@example.com", country: "DE", expectedVersion: page.cart.version - 1 });
  assert.equal(stale.ok, false);
  assert.equal(stale.field, "expectedVersion");

  const fresh = page.checkOrder({ customerName: "Mina Park", email: "mina@example.com", country: "DE", expectedVersion: page.cart.version });
  assert.equal(fresh.ok, true);
  assert.equal(fresh.totalEur, 189);
  assert.equal(fresh.countryLabel, "Germany");
});

test("an empty cart, a short name, a broken email and a long note are refused", () => {
  const page = App.page;
  page.cart.clear();
  assert.equal(page.checkOrder({ customerName: "Mina Park", email: "mina@example.com", country: "DE", expectedVersion: page.cart.version }).field, "cart");

  page.addItem("silk-scarf", 1);
  const version = page.cart.version;
  const base = { customerName: "Mina Park", email: "mina@example.com", country: "DE", expectedVersion: version };
  assert.equal(page.checkOrder({ ...base, customerName: "M" }).field, "customerName");
  assert.equal(page.checkOrder({ ...base, email: "mina@" }).field, "email");
  assert.equal(page.checkOrder({ ...base, country: "FR" }).field, "country");
  assert.equal(page.checkOrder({ ...base, note: "x".repeat(281) }).field, "note");
  assert.equal(page.checkOrder(base).ok, true);
});

test("a placed order clears the cart, keeps the receipt and moves the version", () => {
  const page = App.page;
  page.cart.clear();
  page.addItem("grooming-solingen", 1);
  page.addItem("silver-bookmark", 2);
  const version = page.cart.version;
  const before = page.cart.describe();
  assert.equal(before.totalEur, 599);

  const placed = page.placeOrder({
    customerName: "  Mina Park  ",
    email: " mina@example.com ",
    country: "KR",
    note: "Gift, please wrap it",
    expectedVersion: version,
  });
  assert.equal(placed.ok, true);
  assert.equal(placed.order.customerName, "Mina Park");
  assert.equal(placed.order.email, "mina@example.com");
  assert.equal(placed.order.totalEur, 599);
  assert.equal(placed.order.weightGrams, 350);
  assert.match(placed.order.number, /^HD-\d{8}-\d{3}$/);
  assert.equal(page.cart.describe().itemCount, 0);
  assert.ok(page.cart.version > version);
  assert.equal(App.page.latestOrder.number, placed.order.number);
});

test("a refused order changes nothing", () => {
  const page = App.page;
  page.cart.clear();
  page.addItem("yugi-dish", 1);
  const before = page.cart.describe();
  const refused = page.placeOrder({ customerName: "Mina Park", email: "nope", country: "DE", expectedVersion: page.cart.version });
  assert.equal(refused.ok, false);
  assert.deepEqual(page.cart.describe(), before);
});
