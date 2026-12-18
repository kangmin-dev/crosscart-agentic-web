// Reference data for the EuroDuty & Ship Agent demo site.
//
// Every value here is quoted from the source named next to it and was read on
// 2026-12-17. Rates marked "demo" are indicative example rates for the challenge:
// a real shop must read them from the EU customs tariff (EZT/TARIC) for its own
// goods. Nothing here is a binding customs decision, and the page says so.

/** The day these figures were read. Shown on the page and returned by the read action. */
export const READ_ON_2026_12_17 = "2026-12-17";

/**
 * Exchange rates used to convert between won, euro and SDR.
 *
 * Korea Post quotes its insurance fee in SDR, and the EMS price list is in won,
 * so both need a rate. A real site would fetch them from its bank or the IMF;
 * this demo keeps one fixed set and shows the date.
 */
export const FX = {
  asOf: "2026-12-17",
  eurToKrw: 1650,
  sdrToKrw: 2010,
  note: "Fixed demo rates for the challenge. A real shop reads the daily rate and the quarterly SDR rate.",
};

/**
 * European Union import charges for a commercial consignment from outside the EU.
 *
 * Source: zoll.de "Wegfall der 150-Euro-Zollfreigrenze" and the European
 * Commission's EU Customs Reform pages, read 2026-12-17.
 */
export const EU_IMPORT = {
  // Since 1 July 2026 the duty-free relief on consignments up to 150 EUR is gone
  // (Council Regulation (EU) 2026/382). A flat duty applies instead.
  flatDutyEurPerCategory: 3,
  flatDutyMaxGoodsValueEur: 150,
  // Since 1 November 2026, an Union handling fee applies whatever the value is.
  unionHandlingEurPerCategory: 2,
  // German import VAT on goods + shipping + duty + handling fee.
  vatRate: 0.19,
  vatRateLabel: "19 % Einfuhrumsatzsteuer (Deutschland)",
  sourceUrls: [
    "https://www.zoll.de/DE/Fachthemen/Zoelle/Wegfall-der-150-Euro-Zollfreigrenze/wegfall-der-150-euro-zollfreigrenze.html",
    "https://taxation-customs.ec.europa.eu/customs/eu-customs-reform_en",
  ],
  note: "Assumes an online purchase (distance sale) without IOSS: the buyer pays the import charges at delivery. Gifts and private sales follow other rules.",
};

/**
 * Tariff categories the demo catalog uses.
 *
 * demoRate is an indicative example duty rate, not a binding tariff. A real shop
 * looks its product's commodity code up in the EU customs tariff (EZT/TARIC).
 */
export const TARIFF_CATEGORIES = {
  pen: { label: "Fountain pens and parts (HS 9608)", demoRate: 0.037 },
  leather: { label: "Leather watch straps and small leather goods (HS 4205/9113)", demoRate: 0.06 },
  grooming: { label: "Manicure and shaving sets (HS 8214)", demoRate: 0.085 },
  decor_metal: { label: "Ornaments of base metal with lacquer (HS 8306)", demoRate: 0.027 },
  silk: { label: "Silk scarves and shawls (HS 6214)", demoRate: 0.069 },
  brass: { label: "Articles of copper alloy (HS 7419)", demoRate: 0.03 },
  silver: { label: "Articles of silver (HS 7114)", demoRate: 0.035 },
};

/**
 * Korea Post EMS from Korea to Germany, goods (non-document) rate.
 *
 * Source: Korea Post EMS price list, 2026 tariffs, goods rates with the additional
 * transport surcharge already included, as published November 2026. Bands not
 * listed (above 7.5 kg) use the published 10, 15, 20 and 30 kg prices only.
 */
export const EMS_KR_TO_DE = {
  name: "Korea Post EMS (Korea → Germany)",
  bands: [
    [0.5, 43500], [0.75, 47000], [1, 50000], [1.25, 53000], [1.5, 55000],
    [1.75, 57500], [2, 60500], [2.5, 64500], [3, 69000], [3.5, 74000],
    [4, 79000], [4.5, 83500], [5, 88500], [5.5, 94000], [6, 100500],
    [6.5, 107000], [7, 114000], [7.5, 120500], [10, 150500], [15, 214500],
    [20, 278500], [30, 406000],
  ],
  maxWeightKg: 30,
  maxLengthCm: 150,
  maxLengthPlusGirthCm: 300,
  volumetricDivisor: 6000,
  // Insurance the Korean post office offers when the sender asks for it.
  insurance: {
    firstStepSdr: 65.34,
    firstStepFeeKrw: 2800,
    eachFurtherStepFeeKrw: 550,
    maxSdr: 4000,
    sourceUrl: "https://ems.epost.go.kr/front.Delivery03.postal",
  },
  transitDays: "4–6 working days (published)",
  sourceUrl: "https://ems.epost.go.kr/front.EmsDeliveryDelivery02.postal",
  note: "Goods rate. The published price already includes the additional transport surcharge since July 2026. The fee at the counter can differ.",
};

/**
 * DHL Paket International from Germany to Korea, online price.
 *
 * Source: dhl.de country page for the Republic of Korea, read 2026-12-17.
 * Korea is zone 7 in DHL's zone list.
 */
export const DHL_DE_TO_KR = {
  name: "DHL Paket International (Germany → Korea)",
  bands: [[2, 45.99], [5, 61.99], [10, 100.99]],
  branchSurchargeEur: 3,
  includedInsuranceEur: 500,
  higherInsurance: [[1000, 14], [2000, 28], [3000, 42], [4000, 56], [5000, 70]],
  maxLengthCm: 105,
  maxLengthPlusGirthCm: 200,
  transitDays: "6–13 working days (published)",
  sourceUrl: "https://www.dhl.de/de/privatkunden/pakete-versenden/weltweit-versenden/land/korea-republik.html",
  note: "Online price, insured up to 500 EUR with tracking. A higher insured value is a separate service. Prices change on 1 January 2027.",
};

/**
 * What the Korea side charges on an import from Germany.
 *
 * The demo does not compute Korean duty: it depends on the goods code and on
 * whether the parcel goes through the simplified list clearance. The site says
 * so instead of inventing a number.
 */
export const KR_IMPORT = {
  listClearanceUsd: 150,
  vatRate: 0.1,
  note: "Korean import charges are not part of this quote. Up to 150 USD of goods value a private parcel usually clears through the simplified list procedure with 10 % VAT; above it, duty depends on the goods code.",
};
