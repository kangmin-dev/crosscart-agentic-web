// The reads this site shares with the agent sites that call its network, through its
// action bridge. The build names this file in bridge/agent-manifest.json. A partner's
// assistant calls these in a hidden frame on this site's origin, which has no page.
//
// Both reads are computed from the published rules alone: they return no page state and
// nothing about a visitor, so any site may use them (EVERY_SITE).
import { quote, rulesSummary } from "../quote-engine.js";
import { announceCommEntry, summarize } from "../comm-log.js";

/**
 * Shares this site's quotes and rules with the partner sites that call its network.
 */
class BridgeActions {
  /**
   * Every site on the web. Both reads return only what this site's public page shows:
   * published tables and a calculation from the values the caller sends.
   */
  static EVERY_SITE = ["*"];

  /**
   * Register the shared reads.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(BridgeActions.rulesAction());
    actions.register(BridgeActions.quoteAction());
  }

  /**
   * Describe the shared read of the published rules.
   *
   * :return: The action definition.
   */
  static rulesAction() {
    return {
      // The page's own action has the same name and input, so the network's instructions
      // fit both.
      name: "get_shipping_rules",
      description: "Read the published freight bands and prices, the EU import rules with their dates, the tariff categories with their indicative rates, the exchange rates and today's date. Changes nothing. Call it before answering about a price band, an insurance limit or how duty is worked out.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: BridgeActions.readRules,
    };
  }

  /**
   * Return the rules, with today's date; the bridge frame has no page, so no page state.
   *
   * :return: The rules summary.
   */
  static readRules(args, context = {}) {
    const caller = context.callerOrigin || "a caller site";
    announceCommEntry({
      direction: "A→B",
      channel: "action bridge",
      title: "website_get_shipping_rules",
      summary: `bridge request from ${caller}`,
      payload: { callerOrigin: context.callerOrigin ?? null, arguments: args ?? {} },
      status: "pending",
    });
    try {
      const now = new Date();
      const result = {
        ...rulesSummary(),
        today: {
          iso: now.toISOString().slice(0, 10),
          weekday: now.toLocaleDateString("en-GB", { weekday: "long" }),
        },
      };
      announceCommEntry({
        direction: "B→A",
        channel: "action bridge",
        title: "website_get_shipping_rules",
        summary: `response → ${caller}: ${summarize(result, 120)}`,
        payload: { callerOrigin: context.callerOrigin ?? null, result },
        status: "ok",
      });
      return result;
    } catch (error) {
      const message = String(error?.message || error);
      announceCommEntry({
        direction: "B→A",
        channel: "action bridge",
        title: "website_get_shipping_rules",
        summary: `error → ${caller}: ${message}`,
        payload: { callerOrigin: context.callerOrigin ?? null, error: message },
        status: "error",
      });
      throw error;
    }
  }

  /**
   * Describe the shared read that computes a quote.
   *
   * :return: The action definition.
   */
  static quoteAction() {
    return {
      name: "quote_landed_cost",
      description: "Work out freight, insurance, customs duty, the Union handling fee, import VAT and the landed total for one consignment, from the values sent. Takes one line per tariff category. Changes nothing. Call it whenever a visitor asks what shipping or the total to the door would cost.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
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
            items: {
              type: "object",
              additionalProperties: false,
              required: ["category", "valueEur", "weightGrams"],
              properties: {
                category: {
                  type: "string",
                  enum: Object.keys(rulesSummary().categories.reduce((all, entry) => ({ ...all, [entry.category]: true }), {})),
                  description: "Tariff category of this line.",
                },
                valueEur: { type: "number", minimum: 0.01, maximum: 5000, description: "Goods value of this line in euro." },
                weightGrams: { type: "integer", minimum: 1, maximum: 30000, description: "Packed weight of this line in grams." },
              },
            },
          },
          insuranceValueEur: {
            type: "number",
            minimum: 0.01,
            maximum: 5000,
            description: "Value to insure when it differs from the goods value.",
          },
        },
      },
      execute: BridgeActions.quoteParcel,
    };
  }

  /**
   * Compute a quote with the same engine the page uses.
   *
   * :param args: The validated request.
   * :return: The quote, or the engine's refusal.
   */
  static quoteParcel(args, context = {}) {
    const caller = context.callerOrigin || "a caller site";
    announceCommEntry({
      direction: "A→B",
      channel: "action bridge",
      title: "website_quote_landed_cost",
      summary: `bridge request from ${caller} → ${summarize(args, 110)}`,
      payload: { callerOrigin: context.callerOrigin ?? null, arguments: args ?? {} },
      status: "pending",
    });
    try {
      const result = quote(args);
      const refused = result && result.ok === false;
      announceCommEntry({
        direction: "B→A",
        channel: "action bridge",
        title: "website_quote_landed_cost",
        summary: `${refused ? "refused" : "response"} → ${caller}: ${summarize(result, 120)}`,
        payload: { callerOrigin: context.callerOrigin ?? null, result },
        status: refused ? "refused" : "ok",
      });
      return result;
    } catch (error) {
      const message = String(error?.message || error);
      announceCommEntry({
        direction: "B→A",
        channel: "action bridge",
        title: "website_quote_landed_cost",
        summary: `error → ${caller}: ${message}`,
        payload: { callerOrigin: context.callerOrigin ?? null, error: message },
        status: "error",
      });
      throw error;
    }
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = BridgeActions.registerActions;
