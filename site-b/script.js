// The EuroDuty & Ship Agent page object.
//
// This module keeps the page's state and the rules the page shows. site-actions.js
// wraps these methods, so the assistant and the page's own form always compute a
// quote the same way.
//
// The page must keep working when the assistant does not load, so nothing here
// depends on the runtime.

import { quote, round2, rulesSummary } from "./quote-engine.js";
import { TARIFF_CATEGORIES } from "./rules-data.js";
import { renderBoundaryChart } from "./boundary-chart.js";

const CURRENCY = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
const NUMBER = new Intl.NumberFormat("de-DE");

/** The page's query helpers, kept small so the module stays readable. */
function el(selector) {
  return document.querySelector(selector);
}

/**
 * The page: one instance at startup, exported as App.page.
 */
export class AppPage {
  constructor() {
    /** The last quote shown on the page, or null. */
    this.latestQuote = null;
    /** How many quotes this tab has shown, so the agent can tell a fresh one. */
    this.quoteCount = 0;
  }

  /**
   * Read the rules the page shows, plus today's date.
   *
   * :return: The rules summary with today's date.
   */
  getRules() {
    return { ...rulesSummary(), today: AppPage.today() };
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
   * The category keys the engine accepts, for the model's enum.
   *
   * :return: The keys.
   */
  static categoryIds() {
    return Object.keys(TARIFF_CATEGORIES);
  }

  /**
   * Everything an agent needs to answer about this page.
   *
   * :return: Plain JSON: rules, today, the form's current values and the last quote.
   */
  getState() {
    return {
      site: "EuroDuty & Ship Agent",
      rules: this.getRules(),
      form: this.readForm(),
      latestQuote: this.latestQuote,
      quoteCount: this.quoteCount,
      pageFacts: this.pageFacts(),
    };
  }

  /**
   * The facts that only the page's HTML holds, read from the page itself.
   *
   * @return: Labels and their values, including the partner site's link.
   */
  pageFacts() {
    const partner = el("#partner-link");
    return {
      partnerSite: partner ? { name: partner.textContent, url: partner.getAttribute("href") } : null,
      disclaimer: el("#disclaimer")?.textContent || "",
      service: el("#service-note")?.textContent || "",
    };
  }

  /**
   * Read the calculator form as plain values.
   *
   * :return: The form's values, or null when the page has no form.
   */
  readForm() {
    const form = el("#quote-form");
    if (!form) {
      return null;
    }
    return {
      lane: form.elements.lane?.value || "kr_to_de",
      category: form.elements.category?.value || "silk",
      valueEur: Number(form.elements.valueEur?.value || 0),
      weightGrams: Number(form.elements.weightGrams?.value || 0),
      insuranceValueEur: form.elements.insuranceValueEur?.value
        ? Number(form.elements.insuranceValueEur.value)
        : null,
    };
  }

  /**
   * Turn the form's values into a quote request.
   *
   * :param values: Optional values to use instead of the form's.
   * :return: A request for quote(), or null when the form is missing values.
   */
  requestFrom(values) {
    const form = values || this.readForm();
    if (!form) {
      return null;
    }
    return {
      lane: form.lane,
      items: [{ category: form.category, valueEur: form.valueEur, weightGrams: form.weightGrams }],
      insuranceValueEur: form.insuranceValueEur || undefined,
    };
  }

  /**
   * Compute a quote without changing the page. Used by the page's own form check
   * and by the read action.
   *
   * :param request: A quote request.
   * :return: The engine's quote or refusal.
   */
  computeQuote(request) {
    return quote(request);
  }

  /**
   * Compute a quote and show it in the result panel. This is the site's one write:
   * it replaces what the panel showed.
   *
   * :param request: A quote request with at least one item line.
   * :return: {ok: true, quote} with the quote shown, or a refusal that changed nothing.
   */
  showQuote(request) {
    const result = quote(request);
    if (!result.ok) {
      return result;
    }
    this.quoteCount += 1;
    this.latestQuote = { ...result, shownAt: AppPage.today().iso };
    this.renderQuote(this.latestQuote);
    return { ok: true, quote: this.latestQuote, quoteCount: this.quoteCount };
  }

  /**
   * Draw a quote in the result panel.
   *
   * :param result: A computed quote.
   */
  renderQuote(result) {
    const panel = el("#quote-result");
    if (!panel) {
      return;
    }
    const rows = [
      ["Goods value", CURRENCY.format(result.goods.valueEur)],
      [`Freight — ${result.laneName}`, CURRENCY.format(result.shipping.amountEur)],
    ];
    if (result.shipping.amountKrw) {
      rows.push(["Freight in won", `${NUMBER.format(result.shipping.amountKrw)} KRW`]);
    }
    if (result.insurance) {
      rows.push([
        result.insurance.included ? "Insurance (included)" : "Insurance",
        result.insurance.premiumEur ? CURRENCY.format(result.insurance.premiumEur) : "included",
      ]);
    }
    if (result.duty) {
      rows.push([result.duty.regimeLabel, CURRENCY.format(result.duty.customsDutyEur)]);
      rows.push([`Union handling fee (${result.goods.categoryCount} × 2 EUR)`, CURRENCY.format(result.duty.unionHandlingEur)]);
      rows.push([`Import VAT ${result.vat.ratePercent} %`, CURRENCY.format(result.vat.amountEur)]);
    }
    rows.push(["Landed total", CURRENCY.format(result.total.landedTotalEur)]);

    const table = document.createElement("table");
    table.className = "quote-table";
    for (const [label, value] of rows) {
      const tr = document.createElement("tr");
      const th = document.createElement("th");
      th.textContent = label;
      const td = document.createElement("td");
      td.textContent = value;
      tr.append(th, td);
      table.append(tr);
    }
    const total = document.createElement("p");
    total.className = "quote-total";
    total.textContent = `${CURRENCY.format(result.total.landedTotalEur)} landed · ${NUMBER.format(result.total.landedTotalKrw)} KRW`;
    const transit = document.createElement("p");
    transit.className = "quote-transit";
    transit.textContent = `Transit: ${result.shipping.transitDays}. Rules as of ${result.ruleVersion}.`;
    const notes = document.createElement("ul");
    notes.className = "quote-notes";
    for (const note of result.notes.slice(0, 3)) {
      const li = document.createElement("li");
      li.textContent = note;
      notes.append(li);
    }
    panel.replaceChildren(total, table, transit, notes);
    panel.hidden = false;
  }

  /**
   * Clear the panel's last message without touching focus or the form.
   */
  clearResult() {
    const panel = el("#quote-result");
    if (panel) {
      panel.hidden = true;
      panel.replaceChildren();
    }
  }

  /**
   * Start the page: fill the category list, show the price table, and wire the form.
   */
  mount() {
    const select = el("#category");
    if (select) {
      select.replaceChildren();
      for (const [key, value] of Object.entries(TARIFF_CATEGORIES)) {
        const option = document.createElement("option");
        option.value = key;
        option.textContent = `${key} — ${value.label}`;
        select.append(option);
      }
      // The page's example parcel is the silk scarf; start the form on its category.
      if (select.querySelector('option[value="silk"]')) {
        select.value = "silk";
      }
    }
    this.renderRules();
    renderBoundaryChart();
    const form = el("#quote-form");
    if (form) {
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        this.clearResult();
        const values = this.readForm();
        if (!form.reportValidity()) {
          return;
        }
        const result = this.showQuote(this.requestFrom(values));
        if (!result.ok) {
          const panel = el("#quote-result");
          if (panel) {
            panel.hidden = false;
            panel.textContent = result.reason;
          }
        }
      });
    }
  }

  /**
   * Draw the published price tables and the EU import rule on the page, from the data.
   */
  renderRules() {
    const target = el("#rules-body");
    if (!target) {
      return;
    }
    const rules = this.getRules();
    const blocks = [];
    for (const lane of rules.lanes) {
      const card = document.createElement("article");
      card.className = "rule-card";
      const title = document.createElement("h3");
      title.textContent = lane.name;
      card.append(title);
      const list = document.createElement("ul");
      for (const band of lane.bands) {
        const li = document.createElement("li");
        li.textContent = band.priceKrw
          ? `up to ${band.maxKg} kg — ${NUMBER.format(band.priceKrw)} KRW (≈ ${CURRENCY.format(band.priceEur)})`
          : `up to ${band.maxKg} kg — ${CURRENCY.format(band.priceEur)} online`;
        list.append(li);
      }
      card.append(list);
      const note = document.createElement("p");
      note.className = "rule-note";
      note.textContent = `Transit ${lane.transitDays}.`;
      card.append(note);
      blocks.push(card);
    }
    const eu = document.createElement("article");
    eu.className = "rule-card";
    const euTitle = document.createElement("h3");
    euTitle.textContent = "EU import charges (Germany), since 1 July 2026";
    const euList = document.createElement("ul");
    for (const line of [
      `Goods value up to ${rules.euImport.flatDutyMaxGoodsValueEur} EUR: ${rules.euImport.flatDutyEurPerCategory} EUR flat duty per category`,
      `Union handling fee: ${rules.euImport.unionHandlingEurPerCategory} EUR per category, whatever the value`,
      `Above ${rules.euImport.flatDutyMaxGoodsValueEur} EUR: duty by commodity code`,
      `Import VAT: ${rules.euImport.vatRatePercent} % on ${rules.euImport.vatBase}`,
    ]) {
      const li = document.createElement("li");
      li.textContent = line;
      euList.append(li);
    }
    eu.append(euTitle, euList);
    blocks.push(eu);
    target.replaceChildren(...blocks);
    const disclaimer = el("#disclaimer");
    if (disclaimer) {
      disclaimer.textContent = `${rules.disclaimer} Read on ${rules.ruleVersion}. Exchange rates: 1 EUR = ${rules.fx.eurToKrw} KRW (fixed demo rate).`;
    }
  }
}

// One page object at startup. site-actions.js and site.js import it by this name.
export class App {
  static page = new AppPage();
}

if (typeof document !== "undefined" && document.querySelector("#quote-form")) {
  App.page.mount();
}

// Expose round2 for the tests that check a total by hand.
export { round2 };
