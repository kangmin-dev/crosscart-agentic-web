// Registers the EuroDuty & Ship Agent's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module"; only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// Each action wraps a method on App.page, so a quote the assistant gives and a
// quote the page shows come from the same rules.
import { App } from "./script.js";
import { AppPage } from "./script.js";

/** The item line schema both quote actions share, built from the real category list. */
const ITEM_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["category", "valueEur", "weightGrams"],
  properties: {
    category: {
      type: "string",
      enum: AppPage.categoryIds(),
      description: "Tariff category of this line, as listed by website_get_shipping_rules.",
    },
    valueEur: {
      type: "number",
      minimum: 0.01,
      maximum: 5000,
      description: "Goods value of this line in euro, as the shop priced it.",
    },
    weightGrams: {
      type: "integer",
      minimum: 1,
      maximum: 30000,
      description: "Packed weight of this line in grams.",
    },
  },
};

/**
 * Describes the calculator's operations as actions the agents can call.
 */
class SiteActions {
  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(SiteActions.rulesAction());
    actions.register(SiteActions.quoteAction());
    actions.register(SiteActions.showQuoteAction());
  }

  /**
   * Describe the read that returns the published rules.
   *
   * :return: The action definition.
   */
  static rulesAction() {
    return {
      name: "get_shipping_rules",
      description: "Read the published freight bands and prices, the EU import rules with their dates, the tariff categories with their indicative rates, the exchange rates, today's date and the last quote shown on this page. Call it before answering about a price band, an insurance limit or how duty is worked out, and again in each turn that needs it.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: SiteActions.readRules,
    };
  }

  /**
   * Return the page's rules and current state.
   *
   * :return: Plain JSON.
   */
  static readRules() {
    return App.page.getState();
  }

  /**
   * Describe the read that computes a landed-cost quote.
   *
   * :return: The action definition.
   */
  static quoteAction() {
    return {
      name: "quote_landed_cost",
      description: "Work out freight, insurance, customs duty, the Union handling fee, import VAT and the landed total for one consignment, without changing the page. Takes one line per different tariff category: the goods value and packed weight of each. Call it whenever the visitor asks what shipping or the total to the door would cost. It returns a refusal with a reason when a weight or an amount is outside the published tables.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["lane", "items"],
        properties: {
          lane: {
            type: "string",
            enum: ["kr_to_de", "de_to_kr"],
            description: "kr_to_de is Korea Post EMS to Germany with EU import charges; de_to_kr is DHL Paket International to Korea.",
          },
          items: {
            type: "array",
            minItems: 1,
            maxItems: 8,
            description: "One line per tariff category in the parcel.",
            items: ITEM_SCHEMA,
          },
          insuranceValueEur: {
            type: "number",
            minimum: 0.01,
            maximum: 5000,
            description: "Value to insure when it differs from the goods value. Leave it out to insure the goods value.",
          },
        },
      },
      execute: SiteActions.quote,
    };
  }

  /**
   * Compute a quote through the engine the page also uses.
   *
   * :param args: The validated request.
   * :return: The quote, or the engine's refusal.
   */
  static quote(args) {
    return App.page.computeQuote(args);
  }

  /**
   * Describe the write that shows a quote on the page.
   *
   * :return: The action definition.
   */
  static showQuoteAction() {
    return {
      name: "show_quote",
      description: "Call it only when the visitor asks to see a quote on the page. Computes the same quote as website_quote_landed_cost and replaces the page's result panel with it. Returns the quote it showed, or ok false with a reason and no change.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["lane", "items"],
        properties: {
          lane: {
            type: "string",
            enum: ["kr_to_de", "de_to_kr"],
            description: "kr_to_de is Korea Post EMS to Germany; de_to_kr is DHL Paket International to Korea.",
          },
          items: {
            type: "array",
            minItems: 1,
            maxItems: 8,
            description: "One line per tariff category in the parcel.",
            items: ITEM_SCHEMA,
          },
          insuranceValueEur: {
            type: "number",
            minimum: 0.01,
            maximum: 5000,
            description: "Value to insure when it differs from the goods value.",
          },
        },
      },
      execute: SiteActions.showQuote,
    };
  }

  /**
   * Show a quote through the page's own operation.
   *
   * :param args: The validated request.
   * :return: {ok: true, quote} or a refusal.
   */
  static showQuote(args) {
    return App.page.showQuote(args);
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
