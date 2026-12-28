// demo-mode.js — the keyless one-click demo on EuroDuty & Ship Agent.
//
// No API key is needed: the demo calls this site's own website_* action definitions
// in order and writes every request and response to the live communication log.
//   1. website_get_shipping_rules   (read the published tables)
//   2. website_quote_landed_cost    (one 165 € silk scarf, Korea → Germany, EMS)
//   3. website_quote_landed_cost ×2 (149 / 151 € boundary, same silk scarf)
//   4. website_show_quote           (draw the quote in the page's result panel)
//
// The runner takes its dependencies as arguments, so Node tests can run it directly.

import { App } from "./script.js";
import { registerActions as registerSiteActions } from "./site-actions.js";
import { commLog, DIRECTIONS, summarize } from "./comm-log.js";
import { BOUNDARY_CATEGORY, BOUNDARY_VALUES, BOUNDARY_WEIGHT_GRAMS, boundaryDelta } from "./boundary-chart.js";

const EUR = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });

export const DEMO_STEPS = Object.freeze([
  {
    id: "rules",
    title: "Read the published rules",
    description: "website_get_shipping_rules: freight bands, insurance, EU import rules and today's date.",
  },
  {
    id: "quote",
    title: "Quote one 165 € silk scarf to Germany",
    description: "website_quote_landed_cost: EMS freight, insurance, duty by commodity code, handling fee and VAT.",
  },
  {
    id: "boundary",
    title: "Compare 149 € / 151 €",
    description: "website_quote_landed_cost ×2 shows how the 150 € boundary changes the duty regime.",
  },
  {
    id: "show",
    title: "Draw the quote on the page",
    description: "website_show_quote replaces the page's result panel with the 165 € quote.",
  },
]);

/** The example parcel the quote steps use: the same silk scarf the shop sells. */
export const DEMO_REQUEST = Object.freeze({
  lane: "kr_to_de",
  items: Object.freeze([{ category: BOUNDARY_CATEGORY, valueEur: 165, weightGrams: BOUNDARY_WEIGHT_GRAMS }]),
});

/**
 * Register the site's action definitions in a lookup, as the runtime does.
 */
export function localActionDefinitions() {
  const definitions = new Map();
  registerSiteActions({ register: (definition) => definitions.set(definition.name, definition) });
  return definitions;
}

export class DemoRunner {
  constructor({
    page = App.page,
    log = commLog,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    stepDelayMs = 400,
    onStep = () => {},
    onResult = () => {},
    definitions = localActionDefinitions(),
  } = {}) {
    this.page = page;
    this.log = log;
    this.sleep = sleep;
    this.stepDelayMs = stepDelayMs;
    this.onStep = onStep;
    this.onResult = onResult;
    this.definitions = definitions;
    this.running = false;
  }

  async run() {
    if (this.running) {
      return { ok: false, error: "The demo is already running." };
    }
    this.running = true;
    this.log.add({
      direction: DIRECTIONS.B_LOCAL,
      channel: "demo",
      title: "Demo mode started",
      summary: "No API key: the scripted scenario calls this site's own website_* actions.",
      payload: { steps: DEMO_STEPS.map((step) => step.id) },
      status: "pending",
    });
    try {
      await this.stepped("rules", () => this.readRules());
      await this.stepped("quote", () => this.quoteScarf());
      await this.stepped("boundary", () => this.compareBoundary());
      await this.stepped("show", () => this.showQuote());
      this.log.add({
        direction: DIRECTIONS.B_LOCAL,
        channel: "demo",
        title: "Demo mode finished",
        summary: "All four steps completed without an API key.",
        payload: { steps: DEMO_STEPS.map((step) => step.id) },
        status: "ok",
      });
      return { ok: true };
    } catch (error) {
      const message = String(error?.message || error);
      this.log.add({
        direction: DIRECTIONS.B_LOCAL,
        channel: "demo",
        title: "Demo mode stopped",
        summary: `error ← ${message}`,
        payload: { error: message },
        status: "error",
      });
      return { ok: false, error: message };
    } finally {
      this.running = false;
    }
  }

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

  async callLocal(name, args) {
    const definition = this.definitions.get(name);
    if (!definition) {
      throw new Error(`No site action named ${name}.`);
    }
    const tool = `website_${name}`;
    const startedAt = Date.now();
    this.log.add({
      direction: DIRECTIONS.B_LOCAL,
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
        direction: DIRECTIONS.B_LOCAL,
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
        direction: DIRECTIONS.B_LOCAL,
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

  async readRules() {
    const state = await this.callLocal("get_shipping_rules", {});
    const data = { bands: state.rules.lanes[0].bands.length, vatRatePercent: state.rules.euImport.vatRatePercent, ruleVersion: state.rules.ruleVersion };
    this.onResult("rules", data);
    return data;
  }

  async quoteScarf() {
    const result = await this.callLocal("quote_landed_cost", DEMO_REQUEST);
    if (!result?.ok) {
      throw new Error(result?.reason || "quote_landed_cost was refused.");
    }
    const data = { request: DEMO_REQUEST, quote: result };
    this.onResult("quote", data);
    return data;
  }

  async compareBoundary() {
    const quotes = [];
    for (const valueEur of BOUNDARY_VALUES) {
      const args = { lane: "kr_to_de", items: [{ category: BOUNDARY_CATEGORY, valueEur, weightGrams: BOUNDARY_WEIGHT_GRAMS }] };
      const quote = await this.callLocal("quote_landed_cost", args);
      if (!quote?.ok) {
        throw new Error(quote?.reason || `quote_landed_cost was refused for ${valueEur} EUR.`);
      }
      quotes.push({ valueEur, quote });
      await this.sleep(this.stepDelayMs);
    }
    const rows = quotes.map(({ valueEur, quote }) => ({
      goodsValueEur: valueEur,
      regime: quote.duty.regime,
      customsDutyEur: quote.total.customsDutyEur,
      vatEur: quote.total.vatEur,
      landedTotalEur: quote.total.landedTotalEur,
    }));
    const data = { quotes, rows, delta: boundaryDelta(rows) };
    this.onResult("boundary", data);
    return data;
  }

  async showQuote() {
    const result = await this.callLocal("show_quote", DEMO_REQUEST);
    if (!result?.ok) {
      throw new Error(result?.reason || "show_quote was refused.");
    }
    const data = { quote: result.quote, quoteCount: result.quoteCount };
    this.onResult("show", data);
    return data;
  }
}

function mountOutputCards(doc, output) {
  const cards = new Map();
  const card = (kind, title) => {
    let entry = cards.get(kind);
    if (!entry) {
      const node = doc.createElement("article");
      node.className = "demo-card";
      node.dataset.kind = kind;
      const heading = doc.createElement("h3");
      heading.textContent = title;
      const body = doc.createElement("div");
      body.className = "demo-card-body";
      node.append(heading, body);
      output.append(node);
      entry = { node, body };
      cards.set(kind, entry);
    }
    return entry.body;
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
    if (kind === "rules") {
      card("rules", "Step 1 · Published rules").replaceChildren(
        table([
          ["Rule date", data.ruleVersion],
          ["EMS freight bands", `${data.bands} bands`],
          ["Import VAT", `${data.vatRatePercent} %`],
        ]),
      );
    } else if (kind === "quote") {
      const q = data.quote;
      card("quote", "Step 2 · 165 € silk scarf, Korea → Germany").replaceChildren(
        table([
          ["Goods", EUR.format(q.total.goodsEur)],
          ["EMS freight", EUR.format(q.total.shippingEur)],
          ["Insurance", EUR.format(q.total.insuranceEur)],
          [q.duty.regimeLabel, EUR.format(q.total.customsDutyEur)],
          ["Union handling fee", EUR.format(q.total.unionHandlingEur)],
          [`Import VAT ${q.vat.ratePercent} %`, EUR.format(q.total.vatEur)],
          ["Landed total", EUR.format(q.total.landedTotalEur)],
        ]),
      );
    } else if (kind === "boundary") {
      const body = card("boundary", "Step 3 · 149 / 151 € boundary");
      const rows = data.rows;
      const max = Math.max(...rows.map((row) => row.landedTotalEur));
      const bars = doc.createElement("div");
      bars.className = "demo-bars";
      for (const row of rows) {
        const line = doc.createElement("div");
        line.className = "demo-bar-row";
        const label = doc.createElement("span");
        label.className = "demo-bar-label";
        label.textContent = `${row.goodsValueEur} € goods`;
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
      body.replaceChildren(
        bars,
        callout(`151 € costs ${EUR.format(data.delta.deltaEur)} more at the door than 149 € (${EUR.format(rows[1].landedTotalEur)} vs ${EUR.format(rows[0].landedTotalEur)}).`),
      );
    } else if (kind === "show") {
      card("show", "Step 4 · Quote drawn on the page").replaceChildren(
        callout(`The result panel above now shows the 165 € quote (quote #${data.quoteCount}). The same numbers appear in the chart below.`),
      );
    }
  };
}

/**
 * Wire the demo panel on the page. Runs only in a browser.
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
  const hooks = { onStep: setStep, onResult: renderResults };
  const runner = createRunner
    ? createRunner(hooks)
    : new DemoRunner({ page: App.page, log: commLog, ...hooks });

  runButton.addEventListener("click", async () => {
    if (runner.running) {
      return;
    }
    for (const li of stepNodes.values()) {
      li.dataset.status = "pending";
      const mark = li.querySelector(".demo-step-mark");
      if (mark) {
        mark.textContent = "○";
      }
    }
    output.replaceChildren();
    output.hidden = true;
    runButton.disabled = true;
    runButton.textContent = "Running demo…";
    setStatus("Starting the keyless demo…");
    const result = await runner.run();
    runButton.disabled = false;
    runButton.textContent = "↻ Run demo again";
    setStatus(result.ok
      ? "Demo finished: all four steps ran without an API key. See the communication log below."
      : `Demo stopped: ${result.error}`);
  });

  setStatus("Ready — press Run demo. No API key is needed.");
  return { runner, setStatus };
}

if (typeof document !== "undefined" && document.querySelector("#demo-mode")) {
  mountDemoMode();
}
