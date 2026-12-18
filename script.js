// The HanDok Craft & Care page object.
//
// The catalog grid, the cart and the order form all call these methods, and so does
// site-actions.js, so the assistant and the page follow one set of rules.
//
// Nothing here needs the assistant: the page must keep working when it does not load.

import { CATALOG, SHOP_FACTS, catalogIds, findItem } from "./catalog.js";
import { CartModel } from "./cart-model.js";

const CURRENCY = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
const NUMBER = new Intl.NumberFormat("de-DE");

/** The page's query helper. */
function el(selector) {
  return document.querySelector(selector);
}

/**
 * The page: one instance at startup, exported as App.page.
 */
export class AppPage {
  constructor() {
    this.cart = new CartModel();
    /** The latest demo order in this tab, or null. */
    this.latestOrder = null;
    /** A counter for demo order numbers. */
    this.orderSeq = 0;
  }

  /**
   * The catalog ids, for the model's enum.
   *
   * :return: The ids.
   */
  static catalogIds() {
    return catalogIds();
  }

  /**
   * Today's date in the two forms the model needs.
   *
   * :return: {iso, long, weekday}.
   */
  static today() {
    const now = new Date();
    return {
      iso: now.toISOString().slice(0, 10),
      long: now.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" }),
      weekday: now.toLocaleDateString("en-GB", { weekday: "long" }),
    };
  }

  /**
   * Everything an agent needs to answer about this page.
   *
   * :return: Plain JSON: catalog, cart with its version, the facts, today and the last order.
   */
  getState() {
    return {
      site: SHOP_FACTS.brand,
      today: AppPage.today(),
      catalog: CATALOG.map((item) => ({
        id: item.id,
        name: item.name,
        maker: item.maker,
        origin: item.origin,
        originCity: item.originCity,
        material: item.material,
        breakProof: item.breakProof,
        priceEur: item.priceEur,
        weightGrams: item.weightGrams,
        category: item.category,
        blurb: item.blurb,
        care: item.care,
      })),
      cart: this.cart.describe(),
      facts: this.pageFacts(),
      latestOrder: this.latestOrder,
    };
  }

  /**
   * The page's own facts, from the one object that also renders the page's notes.
   *
   * :return: The facts, including the partner site and its link.
   */
  pageFacts() {
    return {
      dispatch: SHOP_FACTS.dispatch,
      packaging: SHOP_FACTS.packaging,
      giftWrap: SHOP_FACTS.giftWrap,
      insurance: SHOP_FACTS.insurance,
      payment: SHOP_FACTS.payment,
      returns: SHOP_FACTS.returns,
      cannotDo: SHOP_FACTS.cannotDo,
      partnerSite: { name: SHOP_FACTS.partner.name, url: SHOP_FACTS.partner.url },
      disclaimer: SHOP_FACTS.disclaimer,
    };
  }

  /**
   * Add a piece through the cart's own rules and redraw.
   *
   * :param id: Catalog id.
   * :param quantity: How many to add.
   * :return: {ok: true, cart} or a refusal that changed nothing.
   */
  addItem(id, quantity) {
    const result = this.cart.add(id, quantity);
    if (result.ok) {
      this.renderCart();
      this.clearOrderPanelMessage();
    }
    return result;
  }

  /**
   * Set exact quantities through the cart's own rules and redraw.
   *
   * :param items: Array of {id, quantity}; 0 removes.
   * :return: {ok: true, cart} or a refusal that changed nothing.
   */
  setCartQuantities(items) {
    const result = this.cart.setQuantities(items);
    if (result.ok) {
      this.renderCart();
      this.clearOrderPanelMessage();
    }
    return result;
  }

  /**
   * Empty the cart from the page's own button.
   *
   * :return: The empty cart.
   */
  clearCart() {
    const cart = this.cart.clear();
    this.renderCart();
    return cart;
  }

  /**
   * Check a demo order without changing anything. The order action and the assistant's
   * confirmation dialog both call this first.
   *
   * :param details: {customerName, email, country, note, expectedVersion}.
   * :return: {ok: true, ...} with what the order would be, or {ok: false, reason, field}.
   */
  checkOrder(details) {
    const cart = this.cart.describe();
    if (cart.itemCount === 0) {
      return { ok: false, reason: "The cart is empty.", field: "cart" };
    }
    const name = String(details?.customerName || "").trim();
    if (name.length < 2 || name.length > 80) {
      return { ok: false, reason: "Give a name of 2 to 80 characters.", field: "customerName" };
    }
    const email = String(details?.email || "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 120) {
      return { ok: false, reason: "That email address does not look complete.", field: "email" };
    }
    const country = String(details?.country || "");
    if (country !== "DE" && country !== "KR") {
      return { ok: false, reason: "Choose DE (Germany) or KR (Korea) as the destination.", field: "country" };
    }
    const note = String(details?.note || "");
    if (note.length > 280) {
      return { ok: false, reason: "The note can be 280 characters at most.", field: "note" };
    }
    const expected = Number(details?.expectedVersion);
    if (!Number.isInteger(expected) || expected !== cart.version) {
      return {
        ok: false,
        reason: `The cart changed. Its current version is ${cart.version}; read it again before ordering.`,
        field: "expectedVersion",
      };
    }
    return {
      ok: true,
      cart,
      customerName: name,
      email,
      country,
      countryLabel: country === "DE" ? "Germany" : "Korea",
      note,
      totalEur: cart.totalEur,
      pieces: cart.lines.map((line) => `${line.quantity} × ${line.name}`).join(", "),
    };
  }

  /**
   * Place the demo order: check, record it, empty the cart, show the receipt.
   *
   * :param details: {customerName, email, country, note, expectedVersion}.
   * :return: The receipt, or the check's refusal.
   */
  placeOrder(details) {
    const check = this.checkOrder(details);
    if (!check.ok) {
      return check;
    }
    this.orderSeq += 1;
    const number = `HD-${AppPage.today().iso.replaceAll("-", "")}-${String(this.orderSeq).padStart(3, "0")}`;
    const order = {
      number,
      placedAt: new Date().toISOString(),
      customerName: check.customerName,
      email: check.email,
      country: check.country,
      countryLabel: check.countryLabel,
      note: check.note,
      lines: check.cart.lines,
      totalEur: check.cart.totalEur,
      weightGrams: check.cart.weightGrams,
      categoryCount: check.cart.categoryCount,
      status: "demo order recorded in this tab",
    };
    this.latestOrder = order;
    this.cart.clear();
    this.renderCart();
    this.renderOrder(order);
    return { ok: true, order, next: "The shipping estimate is a separate step: site B quotes freight, insurance and duty." };
  }

  /**
   * Draw the catalog grid.
   */
  renderCatalog() {
    const grid = el("#catalog");
    if (!grid) {
      return;
    }
    grid.replaceChildren();
    for (const item of CATALOG) {
      const card = document.createElement("article");
      card.className = "piece";
      card.dataset.id = item.id;
      const figure = document.createElement("div");
      figure.className = "piece-art";
      const img = document.createElement("img");
      img.src = item.img;
      img.alt = "";
      img.loading = "lazy";
      figure.append(img);
      const title = document.createElement("h3");
      title.textContent = item.name;
      const maker = document.createElement("p");
      maker.className = "piece-maker";
      maker.textContent = `${item.maker} · ${item.originCity}, ${item.origin === "DE" ? "Germany" : "Korea"}`;
      const blurb = document.createElement("p");
      blurb.className = "piece-blurb";
      blurb.textContent = item.blurb;
      const meta = document.createElement("p");
      meta.className = "piece-meta";
      meta.textContent = `${CURRENCY.format(item.priceEur)} · ${NUMBER.format(item.weightGrams)} g · ${item.material}`;
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "Add to cart";
      button.addEventListener("click", () => {
        const result = this.addItem(item.id, 1);
        if (!result.ok) {
          this.showOrderPanelMessage(result.reason);
        }
      });
      card.append(figure, title, maker, blurb, meta, button);
      grid.append(card);
    }
  }

  /**
   * Draw the cart and its totals.
   */
  renderCart() {
    const list = el("#cart");
    const count = el("#cart-count");
    const cart = this.cart.describe();
    if (count) {
      count.textContent = cart.itemCount === 0
        ? "empty"
        : `${cart.itemCount} ${cart.itemCount === 1 ? "piece" : "pieces"} · ${CURRENCY.format(cart.totalEur)}`;
    }
    if (!list) {
      return;
    }
    list.replaceChildren();
    if (cart.itemCount === 0) {
      const empty = document.createElement("li");
      empty.className = "cart-empty";
      empty.textContent = "Nothing here yet. Add a piece, or ask the assistant to choose one for you.";
      list.append(empty);
      return;
    }
    for (const line of cart.lines) {
      const li = document.createElement("li");
      li.className = "cart-line";
      const name = document.createElement("span");
      name.className = "cart-name";
      name.textContent = line.name;
      const price = document.createElement("span");
      price.className = "cart-price";
      price.textContent = `${line.quantity} × ${CURRENCY.format(line.unitPriceEur)} = ${CURRENCY.format(line.lineTotalEur)}`;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "cart-remove";
      remove.textContent = "Remove";
      remove.addEventListener("click", () => {
        this.setCartQuantities([{ id: line.id, quantity: 0 }]);
      });
      li.append(name, price, remove);
      list.append(li);
    }
    const total = document.createElement("li");
    total.className = "cart-total";
    total.textContent = `Goods total ${CURRENCY.format(cart.totalEur)} · ${NUMBER.format(cart.weightGrams)} g packed · ${cart.categoryCount} tariff ${cart.categoryCount === 1 ? "category" : "categories"}`;
    list.append(total);
  }

  /**
   * Draw the demo order's receipt in the order panel.
   *
   * :param order: The recorded order.
   */
  renderOrder(order) {
    const panel = el("#order-result");
    if (!panel) {
      return;
    }
    const heading = document.createElement("p");
    heading.className = "order-number";
    heading.textContent = `Demo order ${order.number}`;
    const detail = document.createElement("p");
    detail.textContent = `${order.lines.map((line) => `${line.quantity} × ${line.name}`).join(", ")} · ${CURRENCY.format(order.totalEur)} · to ${order.countryLabel} · for ${order.customerName}`;
    const note = document.createElement("p");
    note.className = "order-note";
    note.textContent = "Recorded in this tab only. No payment, no parcel, no email.";
    panel.replaceChildren(heading, detail, note);
    panel.hidden = false;
  }

  /**
   * Show a message in the order panel, without moving focus.
   *
   * :param message: The text.
   */
  showOrderPanelMessage(message) {
    const panel = el("#order-result");
    if (!panel) {
      return;
    }
    const paragraph = document.createElement("p");
    paragraph.className = "order-note";
    paragraph.textContent = message;
    panel.replaceChildren(paragraph);
    panel.hidden = false;
  }

  /**
   * Clear the order panel's last message, so an old refusal never sits next to a new
   * result. Keeps focus where it is.
   */
  clearOrderPanelMessage() {
    const panel = el("#order-result");
    if (panel && panel.querySelector(".order-note") && !panel.querySelector(".order-number")) {
      panel.replaceChildren();
      panel.hidden = true;
    }
  }

  /**
   * Draw the page's facts from the one object the state reader also uses.
   */
  renderFacts() {
    const facts = SHOP_FACTS;
    const set = (selector, text) => {
      const node = el(selector);
      if (node) {
        node.textContent = text;
      }
    };
    set("#dispatch-note", facts.dispatch);
    set("#packaging-note", facts.packaging);
    set("#gift-note", facts.giftWrap);
    set("#insurance-note", facts.insurance);
    set("#payment-note", facts.payment);
    set("#returns-note", facts.returns);
    set("#disclaimer", facts.disclaimer);
    const partner = el("#partner-link");
    if (partner) {
      partner.href = facts.partner.url;
      partner.textContent = facts.partner.name;
    }
  }

  /**
   * Start the page: draw the catalog, the cart, the facts and the order form.
   */
  mount() {
    this.renderFacts();
    this.renderCatalog();
    this.renderCart();
    const form = el("#order-form");
    if (form) {
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        if (!form.reportValidity()) {
          return;
        }
        this.clearOrderPanelMessage();
        const result = this.placeOrder({
          customerName: form.elements.customerName.value,
          email: form.elements.email.value,
          country: form.elements.country.value,
          note: form.elements.note.value,
          expectedVersion: this.cart.version,
        });
        if (!result.ok) {
          this.showOrderPanelMessage(result.reason);
          const field = form.elements[result.field];
          if (field && field.setCustomValidity) {
            field.setCustomValidity(result.reason);
            field.reportValidity();
            field.setCustomValidity("");
          }
          return;
        }
        form.reset();
      });
    }
  }
}

// One page object at startup. site-actions.js and site.js import it by this name.
export class App {
  static page = new AppPage();
}

/** The catalog and facts, for site.js's dialog details. */
export { CATALOG, SHOP_FACTS, findItem };

if (typeof document !== "undefined" && document.querySelector("#catalog")) {
  App.page.mount();
}
