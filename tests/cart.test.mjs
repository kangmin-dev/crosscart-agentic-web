// Tests for the cart's rules and totals, worked out by hand from the demo catalog.
// Run from the workspace root with Node 22:
//   node --test "site-a/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";

import { CATALOG, findItem } from "../catalog.js";
import { CART_LIMITS, CartModel } from "../cart-model.js";

test("the catalog is eight pieces, all of them metal, leather or silk", () => {
  assert.equal(CATALOG.length, 8);
  assert.equal(new Set(CATALOG.map((item) => item.id)).size, 8);
  for (const item of CATALOG) {
    assert.equal(item.breakProof, true, item.id);
    assert.ok(item.priceEur >= 100 && item.priceEur <= 400, item.id);
    const material = item.material.toLowerCase();
    assert.ok(
      ["metal", "leather", "silk", "gold", "silver", "brass", "steel"].some((kind) => material.includes(kind)),
      `${item.id}: ${item.material}`,
    );
  }
});

test("adding a piece raises the version and the goods total", () => {
  const cart = new CartModel();
  assert.equal(cart.describe().version, 0);
  const result = cart.add("pen-brass", 2);
  assert.equal(result.ok, true);
  assert.equal(result.cart.version, 1);
  assert.equal(result.cart.itemCount, 2);
  assert.equal(result.cart.totalEur, 378);
  assert.equal(result.cart.weightGrams, 84);
  assert.equal(result.cart.categoryCount, 1);
});

test("two pieces of one category count as one tariff category with their values summed", () => {
  const cart = new CartModel();
  cart.add("pen-brass", 1);
  const result = cart.add("nib-gold", 1);
  assert.equal(result.ok, true);
  // 189 + 168 = 357 EUR of goods, all in the pen category.
  assert.equal(result.cart.totalEur, 357);
  assert.equal(result.cart.categoryCount, 1);
  assert.equal(result.cart.categories[0].valueEur, 357);
});

test("the cart refuses what it cannot do and changes nothing", () => {
  const cart = new CartModel();
  cart.add("pen-brass", 1);
  const before = cart.describe();
  assert.equal(cart.add("not-a-piece", 1).ok, false);
  assert.equal(cart.add("pen-brass", 0).ok, false);
  assert.equal(cart.add("pen-brass", CART_LIMITS.perLine).ok, false);
  assert.deepEqual(cart.describe(), before);
});

test("setting quantities checks every line before changing any", () => {
  const cart = new CartModel();
  cart.add("silk-scarf", 1);
  const before = cart.describe();
  const refused = cart.setQuantities([
    { id: "silk-scarf", quantity: 2 },
    { id: "nope", quantity: 1 },
  ]);
  assert.equal(refused.ok, false);
  assert.match(refused.field, /items\[1\]/);
  assert.deepEqual(cart.describe(), before);

  const changed = cart.setQuantities([{ id: "silk-scarf", quantity: 3 }]);
  assert.equal(changed.ok, true);
  assert.equal(changed.cart.itemCount, 3);
  assert.equal(changed.cart.totalEur, 495);
  assert.equal(changed.cart.version, before.version + 1);
});

test("removing the last piece is refused, and clearing is the page's own job", () => {
  const cart = new CartModel();
  cart.add("yugi-dish", 1);
  const refused = cart.setQuantities([{ id: "yugi-dish", quantity: 0 }]);
  assert.equal(refused.ok, false);
  assert.match(refused.reason, /empty/);
  assert.equal(cart.describe().itemCount, 1);
  const cleared = cart.clear();
  assert.equal(cleared.itemCount, 0);
  assert.equal(cleared.totalEur, 0);
});

test("every catalog piece has its own tariff category the shipping site prices", () => {
  const known = new Set(["pen", "leather", "grooming", "decor_metal", "silk", "brass", "silver"]);
  for (const item of CATALOG) {
    assert.ok(known.has(item.category), item.id);
    assert.ok(findItem(item.id));
  }
});
