// The cart: plain data and plain methods, so the page, the site's actions and Node
// tests share one set of rules. No DOM here.
//
// Every change bumps a version number. The demo order takes the version the visitor
// saw, so nobody confirms one cart and orders another.

import { CATALOG, findItem } from "./catalog.js";

/** The most pieces of one kind, and in one cart. */
export const CART_LIMITS = { perLine: 9, lines: CATALOG.length, items: 12 };

/**
 * A cart of catalog pieces, with a version that changes on every edit.
 */
export class CartModel {
  constructor() {
    /** Catalog id → quantity. */
    this.quantities = new Map();
    this.version = 0;
  }

  /**
   * Add a quantity of one piece, keeping the rest of the cart.
   *
   * :param id: Catalog id.
   * :param quantity: How many to add, 1 to CART_LIMITS.perLine.
   * :return: {ok: true, cart} with the new version, or {ok: false, reason, field} with no change.
   */
  add(id, quantity) {
    const item = findItem(id);
    if (!item) {
      return { ok: false, reason: `"${id}" is not in the catalog.`, field: "id" };
    }
    const count = Number(quantity);
    if (!Number.isInteger(count) || count < 1 || count > CART_LIMITS.perLine) {
      return { ok: false, reason: `Add between 1 and ${CART_LIMITS.perLine} of one piece.`, field: "quantity" };
    }
    const current = this.quantities.get(id) || 0;
    const next = current + count;
    if (next > CART_LIMITS.perLine) {
      return {
        ok: false,
        reason: `The cart already holds ${current} of "${item.name}", and ${CART_LIMITS.perLine} is the most of one piece.`,
        field: "quantity",
      };
    }
    if (!this.quantities.has(id) && this.quantities.size >= CART_LIMITS.lines) {
      return { ok: false, reason: `The cart holds ${CART_LIMITS.lines} different pieces already, which is the most.`, field: "id" };
    }
    if (this.itemCount() + count > CART_LIMITS.items) {
      return { ok: false, reason: `The cart holds ${CART_LIMITS.items} pieces at most.`, field: "quantity" };
    }
    this.quantities.set(id, next);
    this.version += 1;
    return { ok: true, cart: this.describe() };
  }

  /**
   * Set the exact quantity of each listed piece; 0 removes it. Checks every line before
   * changing any.
   *
   * :param items: Array of {id, quantity}.
   * :return: {ok: true, cart} with the new version, or {ok: false, reason, field} with no change.
   */
  setQuantities(items) {
    if (!Array.isArray(items) || items.length === 0) {
      return { ok: false, reason: "List at least one piece to change.", field: "items" };
    }
    const next = new Map(this.quantities);
    for (const [index, line] of items.entries()) {
      const item = findItem(line?.id);
      if (!item) {
        return { ok: false, reason: `"${line?.id}" is not in the catalog.`, field: `items[${index}].id` };
      }
      const count = Number(line.quantity);
      if (!Number.isInteger(count) || count < 0 || count > CART_LIMITS.perLine) {
        return {
          ok: false,
          reason: `Set between 0 and ${CART_LIMITS.perLine} of "${item.name}".`,
          field: `items[${index}].quantity`,
        };
      }
      if (count === 0) {
        next.delete(item.id);
      } else {
        next.set(item.id, count);
      }
    }
    const total = [...next.values()].reduce((sum, count) => sum + count, 0);
    if (total > CART_LIMITS.items) {
      return { ok: false, reason: `The cart holds ${CART_LIMITS.items} pieces at most.`, field: "items" };
    }
    if (total === 0) {
      return { ok: false, reason: "The cart would be empty. Use the page to clear it if that is what you want.", field: "items" };
    }
    this.quantities = next;
    this.version += 1;
    return { ok: true, cart: this.describe() };
  }

  /**
   * Empty the cart, as the page's own clear button does.
   *
   * :return: The empty cart.
   */
  clear() {
    this.quantities = new Map();
    this.version += 1;
    return this.describe();
  }

  /**
   * How many pieces the cart holds.
   *
   * :return: The count.
   */
  itemCount() {
    return [...this.quantities.values()].reduce((sum, count) => sum + count, 0);
  }

  /**
   * The cart as plain data: lines, totals, versions, weights and tariff categories.
   *
   * :return: A copy, never live objects.
   */
  describe() {
    const lines = [];
    const categories = new Map();
    let totalEur = 0;
    let weightGrams = 0;
    for (const [id, quantity] of this.quantities) {
      const item = findItem(id);
      const lineTotal = item.priceEur * quantity;
      totalEur += lineTotal;
      weightGrams += item.weightGrams * quantity;
      lines.push({
        id,
        name: item.name,
        maker: item.maker,
        origin: item.origin,
        quantity,
        unitPriceEur: item.priceEur,
        lineTotalEur: lineTotal,
        category: item.category,
        weightGrams: item.weightGrams * quantity,
      });
      const group = categories.get(item.category) || { category: item.category, quantity: 0, valueEur: 0, weightGrams: 0 };
      group.quantity += quantity;
      group.valueEur += lineTotal;
      group.weightGrams += item.weightGrams * quantity;
      categories.set(item.category, group);
    }
    return {
      version: this.version,
      lines,
      itemCount: this.itemCount(),
      totalEur,
      weightGrams,
      categoryCount: categories.size,
      categories: [...categories.values()],
    };
  }
}
