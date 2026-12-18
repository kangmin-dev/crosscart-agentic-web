// The read this shop shares with the agent sites that call its network, through its
// action bridge. A partner's assistant calls it in a hidden frame on this shop's origin,
// which has no page.
//
// It returns the catalog and the shop's published facts only: never a cart, an order or
// anything about a visitor. Those belong to one person and stay on the shop's own page.
import { CATALOG, SHOP_FACTS } from "../catalog.js";
import { announceCommEntry, summarize } from "../comm-log.js";

/**
 * Shares the catalog and the shop's facts with the sites that call this network.
 */
class BridgeActions {
  /**
   * Every site on the web: this read returns only what the shop's public page shows.
   */
  static EVERY_SITE = ["*"];

  /**
   * Register the shared read.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(BridgeActions.catalogAction());
  }

  /**
   * Describe the shared read of the catalog and the shop's facts.
   *
   * :return: The action definition.
   */
  static catalogAction() {
    return {
      // The page's own action has the same name and input, so the network's instructions
      // fit both. This one has no cart: a cart belongs to the visitor on the shop's page.
      name: "get_shop_state",
      description: "Read the catalog (id, name, workshop, country, material, whether the piece can break, price in euro, packed weight, tariff category) and the shop's facts (dispatch, packaging, gift wrap, insurance, returns, the partner's link). Changes nothing. A cart or an order belongs to one visitor and is not part of this shared read.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: BridgeActions.readCatalog,
    };
  }

  /**
   * Return the catalog and the shop's facts.
   *
   * :return: Plain JSON from the shop's own data.
   */
  static readCatalog(args, context = {}) {
    const caller = context.callerOrigin || "a caller site";
    announceCommEntry({
      direction: "A→B",
      channel: "action bridge",
      title: "website_get_shop_state",
      summary: `bridge request from ${caller}`,
      payload: { callerOrigin: context.callerOrigin ?? null, arguments: args ?? {} },
      status: "pending",
    });
    const now = new Date();
    const result = {
      site: SHOP_FACTS.brand,
      today: {
        iso: now.toISOString().slice(0, 10),
        weekday: now.toLocaleDateString("en-GB", { weekday: "long" }),
      },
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
      facts: {
        dispatch: SHOP_FACTS.dispatch,
        packaging: SHOP_FACTS.packaging,
        giftWrap: SHOP_FACTS.giftWrap,
        insurance: SHOP_FACTS.insurance,
        payment: SHOP_FACTS.payment,
        returns: SHOP_FACTS.returns,
        cannotDo: SHOP_FACTS.cannotDo,
        partnerSite: { name: SHOP_FACTS.partner.name, url: SHOP_FACTS.partner.url },
        disclaimer: SHOP_FACTS.disclaimer,
      },
      cart: null,
      cartNote: "This shop's cart belongs to the visitor on the shop's own page, so a calling site's assistant sees no cart.",
    };
    announceCommEntry({
      direction: "B→A",
      channel: "action bridge",
      title: "website_get_shop_state",
      summary: `response → ${caller}: ${summarize(result, 120)}`,
      payload: { callerOrigin: context.callerOrigin ?? null, result },
      status: "ok",
    });
    return result;
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = BridgeActions.registerActions;
