// Registers HanDok Craft & Care's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module"; only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// Every action wraps a method on App.page, so the assistant and the page's own buttons
// follow one set of rules. Refusals come back as {ok: false, reason, field} and change
// nothing; only an unexpected failure throws.
import { App } from "./script.js";
import { catalogIds } from "./catalog.js";

/**
 * Describes the shop's operations as actions the agents can call.
 */
class SiteActions {
  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(SiteActions.readStateAction());
    actions.register(SiteActions.addToCartAction());
    actions.register(SiteActions.setCartQuantitiesAction());
    actions.register(SiteActions.placeDemoOrderAction());
  }

  /**
   * Describe the read that returns the catalog, the cart and the page's facts.
   *
   * :return: The action definition.
   */
  static readStateAction() {
    return {
      name: "get_shop_state",
      description: "Read the catalog (id, name, workshop, country, material, whether the piece can break, price in euro, packed weight, tariff category, care note), the cart with its version, today's date, the shop's own facts (dispatch days, packaging, gift wrap, insurance, payment, returns, what the shop cannot do) and the last demo order in this tab. Call it before answering about a piece, a price, the cart or the shop's rules, and again in each turn that needs it: the visitor can also use the page.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.readState,
    };
  }

  /**
   * Return a fresh copy of the page state.
   *
   * :return: The page state as plain JSON.
   */
  static readState() {
    return App.page.getState();
  }

  /**
   * Describe the write that adds a piece to the cart.
   *
   * :return: The action definition.
   */
  static addToCartAction() {
    return {
      name: "add_to_cart",
      description: "Call it only when the visitor asks, with an id from website_get_shop_state. Adds a quantity of one piece to the visible cart, keeping the rest. Returns the cart with its new version, or ok false with a reason. Does not place an order.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["id", "quantity"],
        properties: {
          id: {
            type: "string",
            enum: catalogIds(),
            description: "Catalog id from website_get_shop_state.",
          },
          quantity: {
            type: "integer",
            minimum: 1,
            maximum: 9,
            description: "How many of this piece to add.",
          },
        },
      },
      execute: SiteActions.addToCart,
    };
  }

  /**
   * Add a piece through the page's own cart operation.
   *
   * :param args: The validated arguments with id and quantity.
   * :return: The updated cart, or a refusal.
   */
  static addToCart(args) {
    return App.page.addItem(args.id, args.quantity);
  }

  /**
   * Describe the write that sets exact quantities, which also removes pieces.
   *
   * :return: The action definition.
   */
  static setCartQuantitiesAction() {
    return {
      name: "set_cart_quantities",
      description: "Call it only when the visitor asks to change or remove pieces. Sets the exact quantity of each listed piece; 0 removes it, and pieces not listed stay as they are. Checks every line before changing any. Returns the cart with its new version, or ok false with a reason.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["items"],
        properties: {
          items: {
            type: "array",
            minItems: 1,
            maxItems: 8,
            description: "One line per piece to change.",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["id", "quantity"],
              properties: {
                id: {
                  type: "string",
                  enum: catalogIds(),
                  description: "Catalog id from website_get_shop_state.",
                },
                quantity: {
                  type: "integer",
                  minimum: 0,
                  maximum: 9,
                  description: "The exact quantity to keep; 0 removes the piece.",
                },
              },
            },
          },
        },
      },
      execute: SiteActions.setCartQuantities,
    };
  }

  /**
   * Set quantities through the page's own cart operation.
   *
   * :param args: The validated arguments with items.
   * :return: The updated cart, or a refusal.
   */
  static setCartQuantities(args) {
    return App.page.setCartQuantities(args.items);
  }

  /**
   * Describe the irreversible demo order the visitor must confirm.
   *
   * :return: The action definition.
   */
  static placeDemoOrderAction() {
    return {
      name: "place_demo_order",
      description: "Place the demo order for the current cart. First ask for the visitor's name, email address and whether the parcel goes to Germany or Korea; the note is optional. In the turn you call it, first call website_get_shop_state and wait for its result: the call needs the cart's current version, and results from earlier turns are not kept. The browser asks the visitor to confirm, and the site refuses a stale expectedVersion. This records a demo order in the tab only: no payment, no parcel, no email. It does not price shipping or duty; that is the partner site's job.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["customerName", "email", "country", "expectedVersion"],
        properties: {
          customerName: {
            type: "string",
            minLength: 2,
            maxLength: 80,
            description: "The name the visitor gave.",
          },
          email: {
            type: "string",
            minLength: 5,
            maxLength: 120,
            description: "The email address the visitor gave. It stays in this tab.",
          },
          country: {
            type: "string",
            enum: ["DE", "KR"],
            description: "Destination: DE for Germany, KR for Korea.",
          },
          note: {
            type: "string",
            maxLength: 280,
            description: "Optional note, such as a gift message or a dispatch request.",
          },
          expectedVersion: {
            type: "integer",
            minimum: 0,
            description: "The cart's current version from website_get_shop_state in this turn.",
          },
        },
      },
      execute: SiteActions.placeDemoOrder,
    };
  }

  /**
   * Place the order through the page's own operation.
   *
   * :param args: The validated, visitor-confirmed arguments.
   * :return: The receipt, or {ok: false, reason} when the shop refuses.
   * :raises Error: Only on an unexpected failure; the runtime then reports "unknown".
   */
  static placeDemoOrder(args) {
    return App.page.placeOrder(args);
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
