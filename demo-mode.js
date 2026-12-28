// demo-mode.js — the keyless one-click demo on CrossCart.
//
// A judge without an Otari or OpenRouter key presses "Run demo" and watches the
// whole story run step by step:
//   1. two pieces, one Korean and one German, go into the cart (website_add_to_cart)
//   2. the cart is priced through site B's real action bridge (quote_landed_cost)
//   3. the same 65 g silk scarf at 149 / 151 EUR shows the 150 EUR customs boundary (two bridge calls)
//   4. the demo order is confirmed in a dialog and placed (website_place_demo_order)
//
// Every call goes through the same site action definitions the assistant uses and
// the same hidden-frame action bridge the runtime uses for a partner. Each request
// and response lands in the live communication log (#comm-log-list).
//
// The runner takes its dependencies as arguments, so Node tests can run it without
// a browser or a network.

import { App, findItem } from "./script.js";
import { PARTNER_SITE } from "./catalog.js";
import { registerActions as registerSiteActions } from "./site-actions.js";
import { commLog, DIRECTIONS, summarize } from "./comm-log.js";
import { ActionBridgeClient } from "./runtime/action-transport.js";

/** The mock buyer used by every demo run. The same demo details the sample queries show. */
export const DEMO_BUYER = Object.freeze({
  customerName: "Mina Park",
  email: "mina@example.com",
  country: "DE",
  note: "Gift wrap, please.",
});

/** The two pieces the demo adds: a German workshop pen and a Korean silk scarf. */
export const DEMO_CART = Object.freeze([
  { id: "pen-brass", quantity: 1 },
  { id: "silk-scarf", quantity: 1 },
]);

/** The boundary comparison matches site B's chart: one 65 g silk scarf at 149 and 151 €. */
export const BOUNDARY_VALUES = Object.freeze([149, 151]);
export const BOUNDARY_CATEGORY = "silk";
export const BOUNDARY_WEIGHT_GRAMS = 65;

/** What the demo's step list shows. */
export const DEMO_STEPS = Object.freeze([
  {
    id: "add",
    title: "Add a Korean and a German piece",
    description: "website_add_to_cart ×2: Nocturne Brass Fountain Pen (DE, 189 €) and Sangsang Silk Scarf (KR, 165 €).",
  },
  {
    id: "quote",
    title: "Price the parcel through site B",
    description: "A→B action bridge: quote_landed_cost for the cart (EMS freight, insurance, EU duty, handling fee, VAT).",
  },
  {
    id: "boundary",
    title: "Compare 149 € / 151 €",
    description: "A→B action bridge ×2: one 65 g silk scarf at 149 € and 151 € shows the flat 3 € duty turn into duty by commodity code.",
  },
  {
    id: "order",
    title: "Place the demo order",
    description: "website_get_shop_state to read the cart version, a browser confirmation dialog, then website_place_demo_order.",
  },
]);

const EUR = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });

/**
 * The item lines site B expects, built from the cart's own lines.
 *
 * :param cart: The cart description from CartModel.describe() or get_shop_state.
 * :return: [{category, valueEur, weightGrams}].
 */
export function quoteItemsFromCart(cart) {
  return (cart?.lines || []).map((line) => ({
    category: line.category,
    valueEur: line.lineTotalEur,
    weightGrams: line.weightGrams,
  }));
}

/**
 * Read the two boundary quotes into one comparison.
 *
 * :param quotes: [{valueEur, quote}] in ascending goods value.
 * :return: {rows, delta151vs149}.
 */
export function boundarySummary(quotes) {
  const rows = quotes.map(({ valueEur, quote }) => ({
    valueEur,
    regime: quote.duty.regime,
    goodsEur: quote.total.goodsEur,
    shippingEur: quote.total.shippingEur,
    insuranceEur: quote.total.insuranceEur,
    customsDutyEur: quote.total.customsDutyEur,
    unionHandlingEur: quote.total.unionHandlingEur,
    vatEur: quote.total.vatEur,
    landedTotalEur: quote.total.landedTotalEur,
  }));
  const low = rows.find((row) => row.valueEur === 149) || rows[0];
  const mid = rows.find((row) => row.valueEur === 151) || rows[1];
  const delta = low && mid ? Math.round((mid.landedTotalEur - low.landedTotalEur) * 100) / 100 : 0;
  return { rows, delta151vs149: delta };
}

/**
 * Register the site's action definitions in a small lookup, the same way the runtime
 * registry does, so the demo calls the exact definitions the assistant calls.
 *
 * :return: Map of action name (without website_) to its definition.
 */
export function localActionDefinitions() {
  const definitions = new Map();
  registerSiteActions({ register: (definition) => definitions.set(definition.name, definition) });
  return definitions;
}

/**
 * The default partner client: the runtime's own hidden-frame action bridge client.
 */
export function defaultPartnerClient(url, brand) {
  const base = url.replace(/\/$/, "");
  return new ActionBridgeClient(`${base}/bridge/action-bridge.html`, brand);
}

/**
 * Ask the visitor to confirm the demo order, with the same dialog shape the assistant
 * uses for an irreversible action. Only in a browser.
 *
 * :param args: The place_demo_order arguments.
 * :param cart: The current cart description.
 * :return: A Promise that resolves true when the visitor confirms.
 */
export function askOrderConfirmation(args, cart) {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = "assistant-review";
    dialog.setAttribute("aria-labelledby", "demo-review-title");
    const badge = document.createElement("div");
    badge.className = "review-badge";
    badge.textContent = "Confirmation · Demo order only";
    const heading = document.createElement("h2");
    heading.id = "demo-review-title";
    heading.textContent = "Place this demo order?";
    heading.tabIndex = -1;
    heading.autofocus = true;
    const sentence = document.createElement("p");
    sentence.textContent = "Demo mode records a demo order in this tab only. No payment is taken, no parcel is sent and no email goes out.";
    const list = document.createElement("dl");
    const rows = [
      ["Pieces", cart.lines.map((line) => `${line.quantity} × ${line.name}`).join(", ")],
      ["Goods total", `${EUR.format(cart.totalEur)} (shipping and duty not included)`],
      ["Send to", args.country === "DE" ? "Germany" : "Korea"],
      ["Name", args.customerName],
      ["Email", args.email],
    ];
    if (args.note) {
      rows.push(["Note", args.note]);
    }
    for (const [label, value] of rows) {
      const dt = document.createElement("dt");
      dt.textContent = label;
      const dd = document.createElement("dd");
      dd.textContent = String(value);
      list.append(dt, dd);
    }
    const exact = document.createElement("details");
    const exactLabel = document.createElement("summary");
    exactLabel.textContent = "Technical details";
    const exactText = document.createElement("pre");
    exactText.textContent = `place_demo_order on ${location.origin} (irreversible)\n${JSON.stringify(args, null, 2)}`;
    exact.append(exactLabel, exactText);
    const actions = document.createElement("div");
    actions.className = "assistant-review-actions";
    const confirmButton = document.createElement("button");
    confirmButton.className = "assistant-confirm";
    confirmButton.textContent = "Place demo order";
    confirmButton.addEventListener("click", () => dialog.close("confirm"));
    const declineButton = document.createElement("button");
    declineButton.className = "assistant-decline";
    declineButton.textContent = "Don't order";
    declineButton.addEventListener("click", () => dialog.close("decline"));
    actions.append(confirmButton, declineButton);
    dialog.addEventListener("close", () => {
      dialog.remove();
      resolve(dialog.returnValue === "confirm");
    });
    dialog.append(badge, heading, sentence, list, exact, actions);
    document.body.append(dialog);
    dialog.showModal();
  });
}

/**
 * The scripted demo runner.
 */
export class DemoRunner {
  /**
   * @param {object} options
   * @param {object} [options.page] The page object (App.page).
   * @param {object} [options.log] The CommLogModel to write to.
   * @param {object} [options.partner] PARTNER_SITE-like {name, url}.
   * @param {Function} [options.createPartnerClient] Factory (url, brand) => client.
   * @param {Function} [options.confirmOrder] (args, cart) => Promise<boolean>.
   * @param {Function} [options.sleep] (ms) => Promise.
   * @param {number} [options.stepDelayMs] Pause before each step, so a visitor can follow.
   * @param {Function} [options.onStep] Called {id, status, message?} as steps change.
   * @param {Function} [options.onResult] Called (kind, data) after each step.
   * @param {Map} [options.definitions] Site action definitions; defaults to the real ones.
   */
  constructor({
    page = App.page,
    log = commLog,
    partner = PARTNER_SITE,
    createPartnerClient = defaultPartnerClient,
    confirmOrder = askOrderConfirmation,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    stepDelayMs = 450,
    onStep = () => {},
    onResult = () => {},
    definitions = localActionDefinitions(),
  } = {}) {
    this.page = page;
    this.log = log;
    this.partner = partner;
    this.createPartnerClient = createPartnerClient;
    this.confirmOrder = confirmOrder;
    this.sleep = sleep;
    this.stepDelayMs = stepDelayMs;
    this.onStep = onStep;
    this.onResult = onResult;
    this.definitions = definitions;
    this.running = false;
    this._partner = null;
    this._partnerCatalog = null;
    this._requestSeq = 0;
  }

  /**
   * Run the whole scenario in order.
   *
   * :return: {ok: true, declined} or {ok: false, error}.
   */
  async run() {
    if (this.running) {
      return { ok: false, error: "The demo is already running." };
    }
    this.running = true;
    this.log.add({
      direction: DIRECTIONS.A_LOCAL,
      channel: "demo",
      title: "Demo mode started",
      summary: "No API key: the scripted scenario runs the same website_* actions and the A→B action bridge as the assistant.",
      payload: { steps: DEMO_STEPS.map((step) => step.id), partner: this.partner.name },
      status: "pending",
    });
    try {
      if (this.page.cart.describe().itemCount > 0) {
        this.page.clearCart();
      }
      await this.stepped("add", () => this.addPieces());
      await this.stepped("quote", () => this.quoteCart());
      await this.stepped("boundary", () => this.compareBoundary());
      const order = await this.stepped("order", () => this.placeDemoOrder());
      const declined = !!order?.declined;
      this.log.add({
        direction: DIRECTIONS.A_LOCAL,
        channel: "demo",
        title: "Demo mode finished",
        summary: declined
          ? "Stopped at the confirmation dialog; nothing was ordered."
          : "All four steps completed. The order is a demo record in this tab only.",
        payload: { steps: DEMO_STEPS.map((step) => step.id), declined },
        status: declined ? "declined" : "ok",
      });
      return { ok: true, declined };
    } catch (error) {
      const message = String(error?.message || error);
      this.log.add({
        direction: DIRECTIONS.A_LOCAL,
        channel: "demo",
        title: "Demo mode stopped",
        summary: `error ← ${message}`,
        payload: { error: message },
        status: "error",
      });
      return { ok: false, error: message };
    } finally {
      this._partner?.dispose?.();
      this._partner = null;
      this._partnerCatalog = null;
      this.running = false;
    }
  }

  /**
   * Mark one step running, run it, and report its end.
   */
  async stepped(id, work) {
    this.onStep({ id, status: "running" });
    await this.sleep(this.stepDelayMs);
    try {
      const result = await work();
      this.onStep({ id, status: "done" });
      return result;
    } catch (error) {
      this.onStep({ id, status: "error", message: String(error?.message || error) });
      throw error;
    }
  }

  /**
   * Call one of this page's own site actions, logging request and response.
   */
  async callLocal(name, args) {
    const definition = this.definitions.get(name);
    if (!definition) {
      throw new Error(`No site action named ${name}.`);
    }
    const tool = `website_${name}`;
    const startedAt = Date.now();
    this.log.add({
      direction: DIRECTIONS.A_LOCAL,
      channel: "website tool",
      title: tool,
      summary: `call ${summarize(args, 120)}`,
      payload: args ?? {},
      status: "pending",
    });
    try {
      const result = await definition.execute(args ?? {});
      const refused = result && result.ok === false;
      this.log.add({
        direction: DIRECTIONS.A_LOCAL,
        channel: "website tool",
        title: tool,
        summary: `${refused ? "refused" : "result"} ← ${summarize(result, 130)}`,
        payload: result ?? null,
        status: refused ? "refused" : "ok",
        durationMs: Date.now() - startedAt,
      });
      return result;
    } catch (error) {
      const message = String(error?.message || error);
      this.log.add({
        direction: DIRECTIONS.A_LOCAL,
        channel: "website tool",
        title: tool,
        summary: `error ← ${message}`,
        payload: { error: message },
        status: "error",
        durationMs: Date.now() - startedAt,
      });
      throw error;
    }
  }

  /**
   * Open the hidden-frame bridge to site B once and read its shared action catalog.
   */
  async ensurePartner() {
    if (this._partner) {
      return this._partner;
    }
    const url = String(this.partner.url || "").replace(/\/$/, "");
    const bridgeUrl = `${url}/bridge/action-bridge.html`;
    const startedAt = Date.now();
    this.log.add({
      direction: DIRECTIONS.A_TO_B,
      channel: "action bridge",
      title: "Connect action bridge",
      summary: `hidden frame → ${bridgeUrl}`,
      payload: { url: bridgeUrl, caller: typeof location !== "undefined" ? location.origin : "this page" },
      status: "pending",
    });
    let client;
    try {
      client = this.createPartnerClient(url, this.partner.name);
      await client.connect();
    } catch (error) {
      const message = String(error?.message || error);
      this.log.add({
        direction: DIRECTIONS.A_TO_B,
        channel: "action bridge",
        title: "Connect action bridge",
        summary: `error ← ${message}`,
        payload: { url: bridgeUrl, error: message },
        status: "error",
        durationMs: Date.now() - startedAt,
      });
      try { client?.dispose?.(); } catch {}
      throw new Error(`Site B (${this.partner.name}) did not answer at ${url}. Start both sites with ./run-local.sh, or open the deployed partner site. (${message})`);
    }
    this.log.add({
      direction: DIRECTIONS.B_TO_A,
      channel: "action bridge",
      title: "Connect action bridge",
      summary: `${this.partner.name} bridge ready`,
      payload: { url: bridgeUrl, ready: true },
      status: "ok",
      durationMs: Date.now() - startedAt,
    });
    const catalogStartedAt = Date.now();
    this.log.add({
      direction: DIRECTIONS.A_TO_B,
      channel: "action bridge",
      title: "catalog",
      summary: "list the reads site B shares",
      payload: { type: "catalog" },
      status: "pending",
    });
    const catalog = await client.request("catalog");
    this._partnerCatalog = Array.isArray(catalog) ? catalog : [];
    this.log.add({
      direction: DIRECTIONS.B_TO_A,
      channel: "action bridge",
      title: "catalog",
      summary: `${this._partnerCatalog.length} shared ${this._partnerCatalog.length === 1 ? "read" : "reads"}: ${this._partnerCatalog.map((entry) => entry.name).join(", ")}`,
      payload: this._partnerCatalog,
      status: "ok",
      durationMs: Date.now() - catalogStartedAt,
    });
    this._partner = client;
    return client;
  }

  /**
   * Execute one read through site B's action bridge, logging the A→B request and the
   * B→A response as two entries.
   */
  async callBridge(name, args) {
    const client = await this.ensurePartner();
    const tool = `website_${name}`;
    const startedAt = Date.now();
    const requestId = `demo-${Date.now()}-${++this._requestSeq}`;
    this.log.add({
      direction: DIRECTIONS.A_TO_B,
      channel: "action bridge",
      title: tool,
      summary: `bridge request → ${summarize(args, 110)}`,
      payload: { action: name, arguments: args, requestId },
      status: "pending",
    });
    try {
      const value = await client.request("execute", { name, args, requestId, slyData: {} });
      const refused = value && value.ok === false;
      this.log.add({
        direction: DIRECTIONS.B_TO_A,
        channel: "action bridge",
        title: tool,
        summary: `${refused ? "refused" : "response"} ← ${summarize(value, 130)}`,
        payload: value ?? null,
        status: refused ? "refused" : "ok",
        durationMs: Date.now() - startedAt,
      });
      return value;
    } catch (error) {
      const message = String(error?.message || error);
      this.log.add({
        direction: DIRECTIONS.B_TO_A,
        channel: "action bridge",
        title: tool,
        summary: `error ← ${message}`,
        payload: { action: name, arguments: args, error: message },
        status: "error",
        durationMs: Date.now() - startedAt,
      });
      throw error;
    }
  }

  /** Step 1: put one German and one Korean piece in the cart. */
  async addPieces() {
    for (const piece of DEMO_CART) {
      const item = findItem(piece.id);
      if (!item) {
        throw new Error(`The catalog has no piece "${piece.id}".`);
      }
      const result = await this.callLocal("add_to_cart", { id: piece.id, quantity: piece.quantity });
      if (!result?.ok) {
        throw new Error(result?.reason || `add_to_cart refused ${piece.id}.`);
      }
      await this.sleep(this.stepDelayMs);
    }
    const cart = this.page.cart.describe();
    const data = { cart };
    this.onResult("add", data);
    return data;
  }

  /** Step 2: price the cart through site B's action bridge. */
  async quoteCart() {
    const cart = this.page.cart.describe();
    const items = quoteItemsFromCart(cart);
    const request = { lane: "kr_to_de", items };
    const quote = await this.callBridge("quote_landed_cost", request);
    if (!quote?.ok) {
      throw new Error(quote?.reason || "quote_landed_cost was refused.");
    }
    const data = { request, quote };
    this.onResult("quote", data);
    return data;
  }

  /** Step 3: quote one 65 g silk scarf at 149 and 151 EUR to show the boundary. */
  async compareBoundary() {
    const quotes = [];
    for (const valueEur of BOUNDARY_VALUES) {
      const args = {
        lane: "kr_to_de",
        items: [{ category: BOUNDARY_CATEGORY, valueEur, weightGrams: BOUNDARY_WEIGHT_GRAMS }],
      };
      const quote = await this.callBridge("quote_landed_cost", args);
      if (!quote?.ok) {
        throw new Error(quote?.reason || `quote_landed_cost was refused for ${valueEur} EUR.`);
      }
      quotes.push({ valueEur, quote });
      await this.sleep(this.stepDelayMs);
    }
    const summary = boundarySummary(quotes);
    const data = { quotes, summary };
    this.onResult("boundary", data);
    return data;
  }

  /** Step 4: read the cart version, confirm with the visitor, then place the demo order. */
  async placeDemoOrder() {
    const state = await this.callLocal("get_shop_state", {});
    const cart = state?.cart;
    if (!cart || !cart.itemCount) {
      throw new Error("The cart is empty; there is nothing to order.");
    }
    const args = {
      customerName: DEMO_BUYER.customerName,
      email: DEMO_BUYER.email,
      country: DEMO_BUYER.country,
      note: DEMO_BUYER.note,
      expectedVersion: cart.version,
    };
    await this.sleep(this.stepDelayMs);
    const confirmed = await this.confirmOrder(args, cart);
    if (!confirmed) {
      this.log.add({
        direction: DIRECTIONS.A_LOCAL,
        channel: "confirmation",
        title: "Demo order declined",
        summary: "The visitor declined the confirmation dialog; nothing was ordered.",
        payload: args,
        status: "declined",
      });
      const data = { declined: true };
      this.onResult("order", data);
      return data;
    }
    const result = await this.callLocal("place_demo_order", args);
    if (!result?.ok) {
      throw new Error(result?.reason || "place_demo_order was refused.");
    }
    const data = { order: result.order, next: result.next };
    this.onResult("order", data);
    return result;
  }
}

/**
 * Build the small keyless result cards in #demo-output.
 */
function mountOutputCards(doc, output) {
  const card = (kind, title) => {
    let node = output.querySelector(`.demo-card[data-kind="${kind}"]`);
    if (!node) {
      node = doc.createElement("article");
      node.className = "demo-card";
      node.dataset.kind = kind;
      const heading = doc.createElement("h3");
      heading.textContent = title;
      const body = doc.createElement("div");
      body.className = "demo-card-body";
      node.append(heading, body);
      output.append(node);
    }
    return node.querySelector(".demo-card-body");
  };
  const table = (rows) => {
    const element = doc.createElement("table");
    element.className = "demo-table";
    for (const [label, value] of rows) {
      const tr = doc.createElement("tr");
      const th = doc.createElement("th");
      th.textContent = label;
      const td = doc.createElement("td");
      td.textContent = value;
      tr.append(th, td);
      element.append(tr);
    }
    return element;
  };
  const callout = (text) => {
    const p = doc.createElement("p");
    p.className = "demo-callout";
    p.textContent = text;
    return p;
  };

  return (kind, data) => {
    output.hidden = false;
    if (kind === "add") {
      const body = card("add", "Step 1 · Cart");
      const cart = data.cart;
      body.replaceChildren(
        table(cart.lines.map((line) => [
          `${line.quantity} × ${line.name}`,
          `${EUR.format(line.lineTotalEur)} · ${line.weightGrams} g · ${line.category}`,
        ]).concat([["Cart total", `${EUR.format(cart.totalEur)} · ${cart.weightGrams} g · version ${cart.version}`]])),
      );
    } else if (kind === "quote") {
      const body = card("quote", "Step 2 · Landed cost from EuroDuty & Ship Agent (A→B)");
      const q = data.quote;
      body.replaceChildren(
        table([
          ["Goods", EUR.format(q.total.goodsEur)],
          [`EMS freight (${q.shipping.bandKg} kg band)`, `${EUR.format(q.total.shippingEur)} (${q.shipping.amountKrw.toLocaleString("de-DE")} KRW)`],
          ["Insurance", EUR.format(q.total.insuranceEur)],
          [q.duty.regimeLabel, EUR.format(q.total.customsDutyEur)],
          [`Union handling fee (${q.goods.categoryCount} × 2 €)`, EUR.format(q.total.unionHandlingEur)],
          [`Import VAT ${q.vat.ratePercent} %`, EUR.format(q.total.vatEur)],
          ["Landed total", `${EUR.format(q.total.landedTotalEur)} · ${q.total.landedTotalKrw.toLocaleString("de-DE")} KRW`],
        ]),
        callout("Indicative demo figures from the rules read 17 Dec 2026; duty rates are example rates, not a binding customs decision."),
      );
    } else if (kind === "boundary") {
      const body = card("boundary", "Step 3 · The 150 € customs boundary (one 65 g silk scarf, KR → DE)");
      const { rows, delta151vs149 } = data.summary;
      const max = Math.max(...rows.map((row) => row.landedTotalEur));
      const bars = doc.createElement("div");
      bars.className = "demo-bars";
      for (const row of rows) {
        const line = doc.createElement("div");
        line.className = "demo-bar-row";
        const label = doc.createElement("span");
        label.className = "demo-bar-label";
        label.textContent = `${row.valueEur} € goods`;
        const track = doc.createElement("span");
        track.className = "demo-bar-track";
        const fill = doc.createElement("span");
        fill.className = `demo-bar-fill ${row.regime === "flat" ? "flat" : "tariff"}`;
        fill.style.width = `${Math.round((row.landedTotalEur / max) * 100)}%`;
        track.append(fill);
        const value = doc.createElement("span");
        value.className = "demo-bar-value";
        value.textContent = `${EUR.format(row.landedTotalEur)} landed · duty ${EUR.format(row.customsDutyEur)}`;
        line.append(label, track, value);
        bars.append(line);
      }
      const link = doc.createElement("a");
      link.href = `${String(data.linkUrl || "").replace(/\/$/, "/")}#boundary-chart-section`;
      link.target = "_blank";
      link.rel = "noopener";
      link.textContent = "Open the full 149 / 151 € chart on EuroDuty & Ship Agent ↗";
      body.replaceChildren(
        bars,
        callout(`151 € costs ${EUR.format(delta151vs149)} more at the door than 149 € (${EUR.format(rows[1].landedTotalEur)} vs ${EUR.format(rows[0].landedTotalEur)}): the flat 3 € duty turns into duty by commodity code above 150 €.`),
        link,
      );
    } else if (kind === "order") {
      if (data.declined) {
        const body = card("order", "Step 4 · Demo order");
        body.replaceChildren(callout("You declined the confirmation dialog, so no order was placed and the cart is unchanged."));
      } else {
        const body = card("order", "Step 4 · Demo order placed");
        const order = data.order;
        body.replaceChildren(
          table([
            ["Order", order.number],
            ["Pieces", order.lines.map((line) => `${line.quantity} × ${line.name}`).join(", ")],
            ["Goods total", EUR.format(order.totalEur)],
            ["Send to", order.countryLabel],
            ["Name", order.customerName],
            ["Recorded", "in this tab only — no payment, no parcel, no email"],
          ]),
        );
      }
    }
  };
}

/**
 * Wire the demo panel on the page. Runs only in a browser.
 *
 * :return: {runner, setStatus} or null when the panel is absent.
 */
export function mountDemoMode({ doc = document, createRunner = null } = {}) {
  const root = doc.querySelector("#demo-mode");
  if (!root) {
    return null;
  }
  const runButton = root.querySelector("#demo-run");
  const status = root.querySelector("#demo-status");
  const stepsList = root.querySelector("#demo-steps");
  const output = root.querySelector("#demo-output");
  if (!runButton || !stepsList || !output) {
    return null;
  }

  stepsList.replaceChildren(...DEMO_STEPS.map((step) => {
    const li = doc.createElement("li");
    li.className = "demo-step";
    li.dataset.step = step.id;
    li.dataset.status = "pending";
    const mark = doc.createElement("span");
    mark.className = "demo-step-mark";
    mark.setAttribute("aria-hidden", "true");
    mark.textContent = "○";
    const text = doc.createElement("span");
    text.className = "demo-step-text";
    const title = doc.createElement("strong");
    title.textContent = step.title;
    const description = doc.createElement("span");
    description.className = "demo-step-desc";
    description.textContent = step.description;
    text.append(title, description);
    li.append(mark, text);
    return li;
  }));
  const stepNodes = new Map([...stepsList.children].map((li) => [li.dataset.step, li]));
  const stepIndex = new Map(DEMO_STEPS.map((step, index) => [step.id, index + 1]));
  const renderResults = mountOutputCards(doc, output);

  const setStatus = (text) => {
    if (status) {
      status.textContent = text;
    }
  };

  const setStep = ({ id, status: stepStatus, message }) => {
    const li = stepNodes.get(id);
    if (!li) {
      return;
    }
    li.dataset.status = stepStatus;
    const mark = li.querySelector(".demo-step-mark");
    if (mark) {
      mark.textContent = stepStatus === "done" ? "✓" : stepStatus === "running" ? "…" : stepStatus === "error" ? "✕" : "○";
    }
    if (stepStatus === "running") {
      setStatus(`Running step ${stepIndex.get(id)} of ${DEMO_STEPS.length}: ${DEMO_STEPS[stepIndex.get(id) - 1].title}…`);
    } else if (stepStatus === "error") {
      setStatus(`Step ${stepIndex.get(id)} stopped: ${message || "see the communication log."}`);
    }
  };

  const onResult = (kind, data) => {
    if (kind === "boundary") {
      renderResults(kind, { ...data, linkUrl: PARTNER_SITE.url });
    } else {
      renderResults(kind, data);
    }
  };
  const hooks = { onStep: setStep, onResult };
  const runner = createRunner
    ? createRunner(hooks)
    : new DemoRunner({ page: App.page, log: commLog, partner: PARTNER_SITE, ...hooks });

  const resetSteps = () => {
    for (const li of stepNodes.values()) {
      li.dataset.status = "pending";
      const mark = li.querySelector(".demo-step-mark");
      if (mark) {
        mark.textContent = "○";
      }
    }
  };

  runButton.addEventListener("click", async () => {
    if (runner.running) {
      return;
    }
    resetSteps();
    output.replaceChildren();
    output.hidden = true;
    runButton.disabled = true;
    runButton.textContent = "Running demo…";
    setStatus("Starting the keyless demo…");
    const result = await runner.run();
    runButton.disabled = false;
    runButton.textContent = "↻ Run demo again";
    if (result.ok) {
      setStatus(result.declined
        ? "Demo stopped at the confirmation dialog — nothing was ordered."
        : "Demo finished: all four steps ran without an API key. See the communication log below.");
    } else {
      setStatus(`Demo stopped: ${result.error}`);
    }
  });

  setStatus("Ready — press Run demo. No API key is needed.");
  return { runner, setStatus };
}

// Only in a browser, and only when the panel exists.
if (typeof document !== "undefined" && document.querySelector("#demo-mode")) {
  mountDemoMode();
}
