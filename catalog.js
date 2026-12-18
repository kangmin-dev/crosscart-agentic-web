// The demo catalog of HanDok Craft & Care.
//
// Eight representative pieces from small workshops in Korea and Germany. Everything
// is metal, leather or silk: nothing here can break in transit, which is the point of
// the shop. Prices are demo prices for the challenge, not offers for sale.
//
// The category of each piece is the tariff category the shipping agent site
// (EuroDuty & Ship Agent) prices, so the two sites speak the same language.

/** Where the shipping partner lives (the hosted Netlify deployment). */
export const PARTNER_SITE = {
  name: "EuroDuty & Ship Agent",
  url: "https://vermillion-sawine-952fb0.netlify.app/",
  networkUrl: "https://vermillion-sawine-952fb0.netlify.app/euroduty_ship",
};

/**
 * The products, in the order the page shows them.
 *
 * Each one names the workshop, the country it ships from, its material class, its
 * demo price, its packed weight and the tariff category it falls under.
 */
export const CATALOG = [
  {
    id: "pen-brass",
    name: "Nocturne Brass Fountain Pen",
    maker: "Werkstatt Bergmann",
    origin: "DE",
    originCity: "Nuremberg",
    material: "Solid brass, steel nib",
    breakProof: true,
    priceEur: 189,
    weightGrams: 42,
    category: "pen",
    blurb: "A patina-brass barrel turned by hand, with a smooth steel nib. Weight sits low in the hand.",
    care: "Wipe with a dry cloth; the brass darkens with use.",
    img: "img/pen-brass.svg",
  },
  {
    id: "nib-gold",
    name: "Heidelberg 14K Gold Nib",
    maker: "Federwerk Heidelberg",
    origin: "DE",
    originCity: "Heidelberg",
    material: "14K gold, rhodium tip",
    breakProof: true,
    priceEur: 168,
    weightGrams: 6,
    category: "pen",
    blurb: "A size-M gold nib for standard pen housings, tested on paper before it ships.",
    care: "Store in its box; keep ink off the breather hole.",
    img: "img/nib-gold.svg",
  },
  {
    id: "strap-leather",
    name: "Han-gyeol Hand-stitched Strap",
    maker: "Han-gyeol Leather",
    origin: "KR",
    originCity: "Seoul",
    material: "Vegetable-tanned leather, brass buckle",
    breakProof: true,
    priceEur: 145,
    weightGrams: 18,
    category: "leather",
    blurb: "20 mm strap, saddle-stitched by hand, edge-painted twice. Fits most dress watches.",
    care: "Keep it dry; the leather darkens where it bends.",
    img: "img/strap-leather.svg",
  },
  {
    id: "grooming-solingen",
    name: "Solingen Steel Grooming Set",
    maker: "Stahlwerk Ried",
    origin: "DE",
    originCity: "Solingen",
    material: "Forged stainless steel, oak tray",
    breakProof: true,
    priceEur: 249,
    weightGrams: 320,
    category: "grooming",
    blurb: "Three forged pieces — razor, scissors, nail file — in an oiled oak tray.",
    care: "Dry after use; oil the hinge once a year.",
    img: "img/grooming-solingen.svg",
  },
  {
    id: "najeon-tray",
    name: "Najeon Chilgi Pen Tray",
    maker: "Naju Lacquer Studio",
    origin: "KR",
    originCity: "Naju",
    material: "Brass base, ottchil lacquer, mother-of-pearl",
    breakProof: true,
    priceEur: 215,
    weightGrams: 180,
    category: "decor_metal",
    blurb: "A brass tray inlaid with mother-of-pearl, finished with eight coats of ottchil lacquer.",
    care: "Wipe with a soft cloth; avoid direct sun.",
    img: "img/najeon-tray.svg",
  },
  {
    id: "silk-scarf",
    name: "Sangsang Silk Scarf 90",
    maker: "Sangsang Silk",
    origin: "KR",
    originCity: "Jinju",
    material: "100 % mulberry silk, hand-rolled hem",
    breakProof: true,
    priceEur: 165,
    weightGrams: 65,
    category: "silk",
    blurb: "90 × 90 cm twill scarf, printed in six colours and hemmed by hand.",
    care: "Dry clean, or wash cool by hand.",
    img: "img/silk-scarf.svg",
  },
  {
    id: "yugi-dish",
    name: "Bangjja Yugi Small Dish",
    maker: "Anseong Yugi Workshop",
    origin: "KR",
    originCity: "Anseong",
    material: "Forged brass alloy (bangjja)",
    breakProof: true,
    priceEur: 158,
    weightGrams: 210,
    category: "brass",
    blurb: "Hammered by hand over an anvil, for keys, rings or a single ink pot.",
    care: "Rinse and dry; polish with a brass cloth.",
    img: "img/yugi-dish.svg",
  },
  {
    id: "silver-bookmark",
    name: "Sterling Silver Bookmark",
    maker: "Silberschmiede Kern",
    origin: "DE",
    originCity: "Schwäbisch Gmünd",
    material: "925 sterling silver, hammered",
    breakProof: true,
    priceEur: 175,
    weightGrams: 15,
    category: "silver",
    blurb: "Flat-hammered silver with a folded clip, thin enough to close a book on.",
    care: "Polish occasionally; store dry.",
    img: "img/silver-bookmark.svg",
  },
];

/**
 * The facts the page shows and the agent may quote, in one place so the page, the
 * read action and the shared bridge cannot drift apart.
 */
export const SHOP_FACTS = {
  brand: "HanDok Craft & Care",
  tagline: "Small workshops in Korea and Germany, pieces that arrive whole.",
  dispatch: "Dispatched on Mondays and Thursdays. Cut-off is 12:00 CET on a dispatch day.",
  packaging: "Double-boxed, with the piece wrapped in felt. No glass, no ceramic, no wood in the catalog.",
  giftWrap: "Gift wrap and a handwritten card are free; say so in the order note.",
  insurance: "Every parcel travels insured: Korea Post EMS with handling insurance, or DHL Paket International with 500 EUR cover included.",
  payment: "The demo takes no payment. On a real shop, card payment would be handled by a payment provider.",
  returns: "Unused pieces can be returned within 30 days; the return postage is the buyer's.",
  cannotDo: [
    "no account, sign-in or saved addresses",
    "no payment and no invoices",
    "no order tracking",
    "no custom engraving",
    "no delivery date promises",
    "no glass, ceramic or wood pieces",
  ],
  partner: PARTNER_SITE,
  disclaimer:
    "Demo shop for the Open Agentic Web Challenge. Pieces, workshops and prices are illustrative; no order is fulfilled and no money is taken.",
};

/**
 * The catalog id of each piece, for the model's enum.
 *
 * :return: The ids.
 */
export function catalogIds() {
  return CATALOG.map((item) => item.id);
}

/**
 * One piece by id.
 *
 * :param id: The catalog id.
 * :return: The piece, or undefined.
 */
export function findItem(id) {
  return CATALOG.find((item) => item.id === id);
}
