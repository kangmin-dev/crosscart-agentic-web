// Tests for the quote engine, with every figure worked out by hand from the published
// tables in rules-data.js. Run from this folder with Node 22:
//   node --test "site-b/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";

import { emsInsurance, quote, round2 } from "../quote-engine.js";

const penLine = (valueEur) => [{ category: "pen", valueEur, weightGrams: 42 }];

test("a 189 EUR pen to Germany pays duty by commodity code, not the flat duty", () => {
  const result = quote({ lane: "kr_to_de", items: penLine(189) });
  assert.equal(result.ok, true);
  assert.equal(result.duty.regime, "tariff");
  // 189 EUR goods, 0.5 kg EMS band 43,500 KRW at 1,650 KRW/EUR, insurance for 189 EUR
  // (155.15 SDR: one 65.34 SDR step plus one more), duty at the demo 3.7 %, handling 1 × 2 EUR.
  assert.equal(result.shipping.amountEur, 26.36);
  assert.equal(result.insurance.premiumKrw, 3900);
  assert.equal(result.insurance.premiumEur, 2.36);
  assert.equal(result.duty.customsDutyEur, 6.99);
  assert.equal(result.duty.unionHandlingEur, 2);
  // VAT base 189 + 26.36 + 6.99 + 2 = 224.35, at 19 % = 42.63.
  assert.equal(result.vat.baseEur, 224.35);
  assert.equal(result.vat.amountEur, 42.63);
  assert.equal(result.total.landedTotalEur, 269.34);
});

test("below 150 EUR the flat 3 EUR duty per category applies and the total falls", () => {
  const low = quote({ lane: "kr_to_de", items: penLine(149) });
  const high = quote({ lane: "kr_to_de", items: penLine(151) });
  assert.equal(low.duty.regime, "flat");
  assert.equal(low.duty.customsDutyEur, 3);
  assert.equal(low.duty.unionHandlingEur, 2);
  assert.equal(low.total.landedTotalEur, 216.66);
  assert.equal(high.duty.regime, "tariff");
  assert.equal(high.total.landedTotalEur, 222.12);
  assert.ok(low.total.landedTotalEur < high.total.landedTotalEur);
});

test("two categories pay the flat duty and the handling fee twice each", () => {
  const items = [
    { category: "pen", valueEur: 100, weightGrams: 42 },
    { category: "silk", valueEur: 49, weightGrams: 65 },
  ];
  const result = quote({ lane: "kr_to_de", items });
  assert.equal(result.goods.categoryCount, 2);
  assert.equal(result.duty.customsDutyEur, 6);
  assert.equal(result.duty.unionHandlingEur, 4);
  // One parcel, so the freight band depends on the total weight: 107 g stays in 0.5 kg.
  assert.equal(result.shipping.amountEur, 26.36);
});

test("one category with the same value pays one flat duty and one handling fee", () => {
  const items = [
    { category: "pen", valueEur: 100, weightGrams: 42 },
    { category: "pen", valueEur: 49, weightGrams: 6 },
  ];
  const result = quote({ lane: "kr_to_de", items });
  assert.equal(result.goods.categoryCount, 1);
  assert.equal(result.duty.customsDutyEur, 3);
  assert.equal(result.duty.unionHandlingEur, 2);
});

test("heavy parcels move to the next EMS band", () => {
  const result = quote({ lane: "kr_to_de", items: [{ category: "grooming", valueEur: 249, weightGrams: 4200 }] });
  // 4.2 kg bills the 4.5 kg band: 83,500 KRW = 50.61 EUR.
  assert.equal(result.shipping.bandKg, 4.5);
  assert.equal(result.shipping.amountKrw, 83500);
  assert.equal(result.shipping.amountEur, 50.61);
  assert.equal(result.total.landedTotalEur, 386.81);
});

test("DHL to Korea includes 500 EUR of cover and adds a higher cover step", () => {
  const included = quote({
    lane: "de_to_kr",
    items: [
      { category: "pen", valueEur: 189, weightGrams: 42 },
      { category: "silk", valueEur: 165, weightGrams: 65 },
    ],
  });
  assert.equal(included.shipping.amountEur, 45.99);
  assert.equal(included.insurance.premiumEur, 0);
  assert.equal(included.insurance.included, true);
  assert.equal(included.total.landedTotalEur, 399.99);
  assert.equal(included.koreanImport.included, false);

  const higher = quote({ lane: "de_to_kr", items: penLine(1200) });
  assert.equal(higher.insurance.premiumEur, 28);
  assert.equal(higher.insurance.insuredValueEur, 2000);
  assert.equal(higher.total.landedTotalEur, 1273.99);
});

test("a request outside the published tables is refused without a quote", () => {
  assert.equal(quote({ lane: "mars", items: penLine(100) }).ok, false);
  assert.equal(quote({ lane: "kr_to_de", items: [] }).ok, false);
  assert.equal(quote({ lane: "kr_to_de", items: [{ category: "glass", valueEur: 100, weightGrams: 100 }] }).ok, false);
  const tooHeavy = quote({ lane: "de_to_kr", items: [{ category: "pen", valueEur: 100, weightGrams: 12000 }] });
  assert.equal(tooHeavy.ok, false);
  assert.match(tooHeavy.reason, /10 kg/);
});

test("the EMS insurance premium follows the SDR steps and stops at the cap", () => {
  // 75 EUR is 61.57 SDR, inside the first 65.34 SDR step: the flat fee, no extra step.
  assert.equal(emsInsurance(75).premiumKrw, 2800);
  assert.equal(emsInsurance(75).steps, 0);
  // 400 EUR is 328.36 SDR: five steps of 65.34 above the first, so 2,800 + 5 × 550.
  assert.equal(emsInsurance(400).premiumKrw, 5550);
  assert.equal(emsInsurance(400).steps, 5);
  const capped = emsInsurance(20000);
  assert.equal(capped.capped, true);
  assert.equal(capped.premiumKrw, 2800 + Math.ceil((4000 - 65.34) / 65.34) * 550);
});

test("round2 keeps money at whole cents", () => {
  assert.equal(round2(26.363636), 26.36);
  assert.equal(round2(42.6265), 42.63);
});
