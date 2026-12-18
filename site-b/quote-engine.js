// The quote engine: plain functions, no page and no DOM, so the page, the site's
// actions and the shared bridge all compute a quote the same way, and Node can
// test it.
//
// Two lanes are modelled:
//   kr_to_de  Korea Post EMS from Korea to Germany, with EU import charges.
//   de_to_kr  DHL Paket International from Germany to Korea, with its insurance.
//
// Nothing here decides a customs case. The numbers follow the published tables in
// rules-data.js and every answer carries the note that says so.

import {
  DHL_DE_TO_KR,
  EMS_KR_TO_DE,
  EU_IMPORT,
  FX,
  KR_IMPORT,
  READ_ON_2026_12_17,
  TARIFF_CATEGORIES,
} from "./rules-data.js";

/** Round to whole cents, so a quote never shows a fraction of a cent. */
export function round2(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Find the price of the first weight band that covers this weight.
 *
 * :param bands: Pairs of [maxWeightKg, price].
 * :param kg: The billed weight.
 * :return: The price, or null when the weight is over the last band.
 */
export function bandPrice(bands, kg) {
  for (const [maxKg, price] of bands) {
    if (kg <= maxKg + 1e-9) {
      return { maxKg, price };
    }
  }
  return null;
}

/**
 * Work out the weight the carrier bills: the higher of actual and volumetric.
 *
 * :param weightGrams: Actual packed weight.
 * :param dimsCm: Optional {length, width, height} of the parcel.
 * :param divisor: The carrier's volumetric divisor (6000 for Korea Post).
 * :return: {billedGrams, volumetricGrams}.
 */
export function billedWeight(weightGrams, dimsCm, divisor) {
  let volumetricGrams = 0;
  if (dimsCm) {
    const volume = Number(dimsCm.length) * Number(dimsCm.width) * Number(dimsCm.height);
    if (Number.isFinite(volume) && volume > 0) {
      volumetricGrams = Math.ceil((volume / divisor) * 1000);
    }
  }
  return { billedGrams: Math.max(weightGrams, volumetricGrams), volumetricGrams };
}

/**
 * Korea Post's insurance fee for a goods value, in won.
 *
 * The first 65.34 SDR of insured value costs a flat fee, and each further
 * 65.34 SDR step adds a fixed amount, up to 4,000 SDR.
 *
 * :param insuredValueEur: The value the sender insures.
 * :return: {premiumKrw, steps, insuredSdr, capped}.
 */
export function emsInsurance(insuredValueEur) {
  const insuredKrw = insuredValueEur * FX.eurToKrw;
  let insuredSdr = insuredKrw / FX.sdrToKrw;
  const capped = insuredSdr > EMS_KR_TO_DE.insurance.maxSdr;
  if (capped) {
    insuredSdr = EMS_KR_TO_DE.insurance.maxSdr;
  }
  const { firstStepSdr, firstStepFeeKrw, eachFurtherStepFeeKrw } = EMS_KR_TO_DE.insurance;
  let steps = 0;
  if (insuredSdr > firstStepSdr) {
    steps = Math.ceil((insuredSdr - firstStepSdr) / firstStepSdr);
  }
  return {
    premiumKrw: firstStepFeeKrw + steps * eachFurtherStepFeeKrw,
    steps,
    insuredSdr: Math.round(insuredSdr * 100) / 100,
    insuredEur: capped ? round2((EMS_KR_TO_DE.insurance.maxSdr * FX.sdrToKrw) / FX.eurToKrw) : insuredValueEur,
    capped,
  };
}

/**
 * Group the lines by tariff category, because customs counts one position per category.
 *
 * :param items: Lines, each {category, valueEur, weightGrams}.
 * :return: A map of category key to {valueEur, weightGrams}.
 */
export function byCategory(items) {
  const groups = new Map();
  for (const item of items) {
    const group = groups.get(item.category) || { valueEur: 0, weightGrams: 0 };
    group.valueEur = round2(group.valueEur + item.valueEur);
    group.weightGrams += item.weightGrams;
    groups.set(item.category, group);
  }
  return groups;
}

/**
 * Check a quote request and return the reason it cannot be quoted, if any.
 *
 * :param request: The quote request.
 * :return: null when the request is usable, else {reason, field}.
 */
export function checkRequest(request) {
  const lane = request?.lane;
  if (lane !== "kr_to_de" && lane !== "de_to_kr") {
    return { reason: "Choose lane kr_to_de (Korea Post EMS to Germany) or de_to_kr (DHL to Korea).", field: "lane" };
  }
  const items = request?.items;
  if (!Array.isArray(items) || items.length === 0) {
    return { reason: "Give at least one item line: category, valueEur and weightGrams.", field: "items" };
  }
  if (items.length > 8) {
    return { reason: "Up to eight item lines fit in one quote.", field: "items" };
  }
  for (const [index, item] of items.entries()) {
    if (!Object.hasOwn(TARIFF_CATEGORIES, item.category)) {
      return { reason: `Unknown category "${item.category}" on item ${index + 1}.`, field: `items[${index}].category` };
    }
    const value = Number(item.valueEur);
    if (!Number.isFinite(value) || value <= 0 || value > 5000) {
      return { reason: `Item ${index + 1} needs a goods value between 0 and 5000 EUR.`, field: `items[${index}].valueEur` };
    }
    const weight = Number(item.weightGrams);
    if (!Number.isFinite(weight) || weight <= 0 || weight > 30000) {
      return { reason: `Item ${index + 1} needs a packed weight between 1 and 30000 grams.`, field: `items[${index}].weightGrams` };
    }
  }
  const goodsValue = items.reduce((sum, item) => sum + Number(item.valueEur), 0);
  if (goodsValue > 5000) {
    return { reason: "This demo quotes consignments of up to 5000 EUR of goods.", field: "items" };
  }
  return null;
}

/**
 * Compute a landed-cost quote for one of the two lanes.
 *
 * :param request: {lane, items: [{category, valueEur, weightGrams}], dimsCm?, insuranceValueEur?}
 * :return: The quote, or {ok: false, reason, field} when the request is refused.
 */
export function quote(request) {
  const refusal = checkRequest(request);
  if (refusal) {
    return { ok: false, ...refusal };
  }
  return request.lane === "kr_to_de" ? quoteKoreaToGermany(request) : quoteGermanyToKorea(request);
}

/**
 * Korea → Germany: EMS freight, its insurance, and the EU import charges.
 *
 * :param request: A checked request.
 * :return: The quote.
 */
export function quoteKoreaToGermany(request) {
  const items = request.items.map((item) => ({
    category: item.category,
    valueEur: round2(Number(item.valueEur)),
    weightGrams: Math.round(Number(item.weightGrams)),
  }));
  const goodsValueEur = round2(items.reduce((sum, item) => sum + item.valueEur, 0));
  const actualGrams = items.reduce((sum, item) => sum + item.weightGrams, 0);
  const { billedGrams, volumetricGrams } = billedWeight(actualGrams, request.dimsCm, EMS_KR_TO_DE.volumetricDivisor);
  const billedKg = billedGrams / 1000;
  const band = bandPrice(EMS_KR_TO_DE.bands, billedKg);
  if (!band) {
    return {
      ok: false,
      reason: `EMS accepts up to ${EMS_KR_TO_DE.maxWeightKg} kg. This parcel bills ${round2(billedKg)} kg.`,
      field: "items",
    };
  }
  const shippingKrw = band.price;
  const shippingEur = round2(shippingKrw / FX.eurToKrw);

  const insuranceValueEur = request.insuranceValueEur ? round2(Number(request.insuranceValueEur)) : goodsValueEur;
  const insurance = emsInsurance(insuranceValueEur);
  const insuranceEur = round2(insurance.premiumKrw / FX.eurToKrw);

  const groups = byCategory(items);
  const categoryCount = groups.size;
  const overThreshold = goodsValueEur > EU_IMPORT.flatDutyMaxGoodsValueEur;
  let dutyEur = 0;
  const categoryLines = [];
  for (const [key, group] of groups) {
    const category = TARIFF_CATEGORIES[key];
    const tariffDuty = round2(group.valueEur * category.demoRate);
    if (overThreshold) {
      dutyEur = round2(dutyEur + tariffDuty);
    }
    categoryLines.push({
      category: key,
      label: category.label,
      valueEur: group.valueEur,
      demoRatePercent: round2(category.demoRate * 100),
      tariffDutyEur: tariffDuty,
    });
  }
  const flatDutyEur = overThreshold ? 0 : round2(EU_IMPORT.flatDutyEurPerCategory * categoryCount);
  const handlingEur = round2(EU_IMPORT.unionHandlingEurPerCategory * categoryCount);
  const customsEur = overThreshold ? dutyEur : flatDutyEur;
  const vatBaseEur = round2(goodsValueEur + shippingEur + customsEur + handlingEur);
  const vatEur = round2(vatBaseEur * EU_IMPORT.vatRate);
  const landedTotalEur = round2(goodsValueEur + shippingEur + insuranceEur + customsEur + handlingEur + vatEur);

  return {
    ok: true,
    ruleVersion: READ_ON_2026_12_17,
    lane: "kr_to_de",
    laneName: EMS_KR_TO_DE.name,
    goods: {
      valueEur: goodsValueEur,
      categoryCount,
      categories: categoryLines,
      weightGrams: actualGrams,
    },
    shipping: {
      amountEur: shippingEur,
      amountKrw: shippingKrw,
      bandKg: band.maxKg,
      billedGrams,
      volumetricGrams,
      transitDays: EMS_KR_TO_DE.transitDays,
    },
    insurance: {
      carrier: "Korea Post EMS 취급보험 (optional insurance)",
      premiumEur: insuranceEur,
      premiumKrw: insurance.premiumKrw,
      insuredValueEur: insurance.insuredEur,
      insuredSdr: insurance.insuredSdr,
      steps: insurance.steps,
      capped: insurance.capped,
      note: "The sender must ask for this insurance at the counter. Without it, EMS pays a limited SDR amount for loss or damage.",
    },
    duty: {
      regime: overThreshold ? "tariff" : "flat",
      regimeLabel: overThreshold
        ? "Customs duty by commodity code (goods value above 150 EUR)"
        : "Flat duty of 3 EUR per category (goods value up to 150 EUR)",
      customsDutyEur: customsEur,
      unionHandlingEur: handlingEur,
      lines: categoryLines,
    },
    vat: {
      ratePercent: round2(EU_IMPORT.vatRate * 100),
      baseEur: vatBaseEur,
      amountEur: vatEur,
    },
    total: {
      goodsEur: goodsValueEur,
      shippingEur,
      insuranceEur,
      customsDutyEur: customsEur,
      unionHandlingEur: handlingEur,
      vatEur,
      landedTotalEur,
      landedTotalKrw: Math.round(landedTotalEur * FX.eurToKrw),
    },
    notes: [
      `EU rules as published on ${READ_ON_2026_12_17}: the 150 EUR duty exemption ended on 1 July 2026; a flat 3 EUR duty per category applies up to 150 EUR, and a 2 EUR Union handling fee per category since 1 November 2026.`,
      `Exchange rates are fixed demo rates: 1 EUR = ${FX.eurToKrw} KRW, 1 SDR = ${FX.sdrToKrw} KRW (${FX.asOf}).`,
      "Duty rates are indicative demo rates, not a binding tariff. A real shop looks its commodity code up in the EU customs tariff (EZT/TARIC).",
      EU_IMPORT.note,
      EMS_KR_TO_DE.note,
    ],
    sources: [...EU_IMPORT.sourceUrls, EMS_KR_TO_DE.sourceUrl, EMS_KR_TO_DE.insurance.sourceUrl],
  };
}

/**
 * Germany → Korea: DHL freight and the insurance it includes.
 *
 * :param request: A checked request.
 * :return: The quote.
 */
export function quoteGermanyToKorea(request) {
  const items = request.items.map((item) => ({
    category: item.category,
    valueEur: round2(Number(item.valueEur)),
    weightGrams: Math.round(Number(item.weightGrams)),
  }));
  const goodsValueEur = round2(items.reduce((sum, item) => sum + item.valueEur, 0));
  const actualGrams = items.reduce((sum, item) => sum + item.weightGrams, 0);
  const billedKg = actualGrams / 1000;
  const band = bandPrice(DHL_DE_TO_KR.bands, billedKg);
  if (!band) {
    return {
      ok: false,
      reason: `This demo quotes DHL Paket International up to 10 kg. This parcel weighs ${round2(billedKg)} kg.`,
      field: "items",
    };
  }
  const insuranceValueEur = request.insuranceValueEur ? round2(Number(request.insuranceValueEur)) : goodsValueEur;
  const extra = insuranceValueEur > DHL_DE_TO_KR.includedInsuranceEur
    ? DHL_DE_TO_KR.higherInsurance.find(([coverEur]) => coverEur >= insuranceValueEur)
    : null;
  if (insuranceValueEur > DHL_DE_TO_KR.includedInsuranceEur && !extra) {
    return {
      ok: false,
      reason: "DHL's higher insurance covers up to 5000 EUR. Ask DHL for a larger consignment.",
      field: "insuranceValueEur",
    };
  }
  const insuranceEur = extra ? extra[1] : 0;
  const shippingEur = band.price;
  const landedTotalEur = round2(goodsValueEur + shippingEur + insuranceEur);

  return {
    ok: true,
    ruleVersion: READ_ON_2026_12_17,
    lane: "de_to_kr",
    laneName: DHL_DE_TO_KR.name,
    goods: { valueEur: goodsValueEur, categoryCount: byCategory(items).size, categories: [], weightGrams: actualGrams },
    shipping: {
      amountEur: shippingEur,
      branchPriceEur: round2(shippingEur + DHL_DE_TO_KR.branchSurchargeEur),
      bandKg: band.maxKg,
      billedGrams: actualGrams,
      transitDays: DHL_DE_TO_KR.transitDays,
    },
    insurance: {
      carrier: "DHL Paket International",
      premiumEur: insuranceEur,
      insuredValueEur: extra ? extra[0] : Math.min(insuranceValueEur, DHL_DE_TO_KR.includedInsuranceEur),
      included: !extra,
      note: extra
        ? `Höherversicherung covers ${extra[0]} EUR; the basic 500 EUR cover is included in the freight price.`
        : "Loss and damage cover of 500 EUR is included in the freight price.",
    },
    duty: null,
    vat: null,
    total: {
      goodsEur: goodsValueEur,
      shippingEur,
      insuranceEur,
      customsDutyEur: 0,
      unionHandlingEur: 0,
      vatEur: 0,
      landedTotalEur,
      landedTotalKrw: Math.round(landedTotalEur * FX.eurToKrw),
    },
    koreanImport: {
      included: false,
      listClearanceUsd: KR_IMPORT.listClearanceUsd,
      note: KR_IMPORT.note,
    },
    notes: [
      "Korean import charges are not part of this total; the page says what to expect instead of guessing.",
      DHL_DE_TO_KR.note,
      `Exchange rates are fixed demo rates: 1 EUR = ${FX.eurToKrw} KRW (${FX.asOf}).`,
    ],
    sources: [DHL_DE_TO_KR.sourceUrl],
  };
}

/**
 * The published rules, as data, for the read action and the page's rules panel.
 *
 * :return: Plain JSON with the tables and the dates they were read.
 */
export function rulesSummary() {
  return {
    ruleVersion: READ_ON_2026_12_17,
    lanes: [
      {
        lane: "kr_to_de",
        name: EMS_KR_TO_DE.name,
        bands: EMS_KR_TO_DE.bands.map(([maxKg, priceKrw]) => ({ maxKg, priceKrw, priceEur: round2(priceKrw / FX.eurToKrw) })),
        maxWeightKg: EMS_KR_TO_DE.maxWeightKg,
        transitDays: EMS_KR_TO_DE.transitDays,
        insurance: {
          firstStepSdr: EMS_KR_TO_DE.insurance.firstStepSdr,
          firstStepFeeKrw: EMS_KR_TO_DE.insurance.firstStepFeeKrw,
          eachFurtherStepFeeKrw: EMS_KR_TO_DE.insurance.eachFurtherStepFeeKrw,
          maxSdr: EMS_KR_TO_DE.insurance.maxSdr,
        },
      },
      {
        lane: "de_to_kr",
        name: DHL_DE_TO_KR.name,
        bands: DHL_DE_TO_KR.bands.map(([maxKg, priceEur]) => ({ maxKg, priceEur })),
        includedInsuranceEur: DHL_DE_TO_KR.includedInsuranceEur,
        higherInsurance: DHL_DE_TO_KR.higherInsurance.map(([coverEur, priceEur]) => ({ coverEur, priceEur })),
        transitDays: DHL_DE_TO_KR.transitDays,
      },
    ],
    euImport: {
      flatDutyEurPerCategory: EU_IMPORT.flatDutyEurPerCategory,
      flatDutyMaxGoodsValueEur: EU_IMPORT.flatDutyMaxGoodsValueEur,
      unionHandlingEurPerCategory: EU_IMPORT.unionHandlingEurPerCategory,
      vatRatePercent: round2(EU_IMPORT.vatRate * 100),
      vatBase: "goods value + shipping + duty + handling fee",
      note: EU_IMPORT.note,
      sourceUrls: EU_IMPORT.sourceUrls,
    },
    categories: Object.entries(TARIFF_CATEGORIES).map(([key, value]) => ({
      category: key,
      label: value.label,
      demoRatePercent: round2(value.demoRate * 100),
    })),
    fx: FX,
    koreanImport: KR_IMPORT,
    disclaimer: "Indicative demo figures. Not a binding customs decision and not a shipping contract.",
  };
}
