// Tests for the 149 / 151 / 189 EUR boundary chart: every figure must come from
// quote-engine.js unchanged, and the SVG must be self-contained.
// Run from the workspace root with Node 22:
//   node --test "site-a/tests/*.test.mjs" "site-b/tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";

import { quote } from "../quote-engine.js";
import {
  BOUNDARY_VALUES,
  CHART_SEGMENTS,
  boundaryChartSvg,
  boundaryComparison,
  boundaryDelta,
  money,
} from "../boundary-chart.js";

test("the three comparison rows equal quote-engine.js for 149, 151 and 189 EUR", () => {
  const rows = boundaryComparison();
  assert.deepEqual(BOUNDARY_VALUES, [149, 151, 189]);
  assert.equal(rows.length, 3);
  for (const row of rows) {
    const engine = quote({
      lane: "kr_to_de",
      items: [{ category: "pen", valueEur: row.goodsValueEur, weightGrams: 42 }],
    });
    assert.equal(engine.ok, true);
    assert.equal(row.goodsEur, engine.total.goodsEur);
    assert.equal(row.shippingEur, engine.total.shippingEur);
    assert.equal(row.insuranceEur, engine.total.insuranceEur);
    assert.equal(row.shippingInsuranceEur, Math.round((engine.total.shippingEur + engine.total.insuranceEur) * 100) / 100);
    assert.equal(row.customsDutyEur, engine.total.customsDutyEur);
    assert.equal(row.unionHandlingEur, engine.total.unionHandlingEur);
    assert.equal(row.vatEur, engine.total.vatEur);
    assert.equal(row.vatBaseEur, engine.vat.baseEur);
    assert.equal(row.landedTotalEur, engine.total.landedTotalEur);
    assert.equal(row.landedTotalKrw, engine.total.landedTotalKrw);
    assert.equal(row.regime, engine.duty.regime);
    assert.equal(row.demoRatePercent, engine.duty.lines[0].demoRatePercent);
    // The five stacked segments add up to the landed total.
    const sum = Math.round((
      row.goodsEur + row.shippingInsuranceEur + row.customsDutyEur + row.unionHandlingEur + row.vatEur
      + Number.EPSILON) * 100) / 100;
    assert.equal(sum, row.landedTotalEur);
  }
});

test("the boundary figures are the known test values", () => {
  const rows = boundaryComparison();
  assert.deepEqual(rows.map((row) => row.regime), ["flat", "tariff", "tariff"]);
  assert.deepEqual(rows.map((row) => row.customsDutyEur), [3, 5.59, 6.99]);
  assert.deepEqual(rows.map((row) => row.unionHandlingEur), [2, 2, 2]);
  assert.deepEqual(rows.map((row) => row.shippingInsuranceEur), [28.39, 28.39, 28.72]);
  assert.deepEqual(rows.map((row) => row.vatEur), [34.27, 35.14, 42.63]);
  assert.deepEqual(rows.map((row) => row.landedTotalEur), [216.66, 222.12, 269.34]);
});

test("the 151 vs 149 EUR difference is 5.46 EUR: 2 goods + 2.59 duty + 0.87 VAT", () => {
  const delta = boundaryDelta(boundaryComparison());
  assert.equal(delta.deltaEur, 5.46);
  assert.equal(delta.goodsDeltaEur, 2);
  assert.equal(delta.dutyDeltaEur, 2.59);
  assert.equal(delta.vatDeltaEur, 0.87);
  assert.equal(Math.round((delta.goodsDeltaEur + delta.dutyDeltaEur + delta.vatDeltaEur) * 100) / 100, delta.deltaEur);
  assert.equal(money(216.66), "216.66");
});

test("the SVG shows all three totals, every component and the delta with no external dependency", () => {
  const rows = boundaryComparison();
  const svg = boundaryChartSvg(rows);
  assert.match(svg, /^<svg class="boundary-svg"/);
  assert.match(svg, /role="img"/);
  assert.match(svg, /<title id="boundary-chart-title">/);
  assert.match(svg, /<desc id="boundary-chart-desc">/);
  assert.match(svg, /<\/svg>$/);

  // Totals and goods values.
  for (const total of ["216.66", "222.12", "269.34"]) {
    assert.ok(svg.includes(`${total} €`), `missing total ${total}`);
  }
  for (const value of ["149 € goods", "151 € goods", "189 € goods"]) {
    assert.ok(svg.includes(value), `missing ${value}`);
  }
  // Duty regime labels: flat below the line, commodity code above it.
  assert.ok(svg.includes("≤ 150 €: flat 3 € duty"));
  assert.ok(svg.includes("&gt; 150 €: duty by commodity code"));
  assert.ok(svg.includes("+5.46 € at the door"));

  // All five segments are drawn and named in the legend.
  for (const segment of CHART_SEGMENTS) {
    const escaped = segment.label.replaceAll("&", "&amp;");
    assert.ok(svg.includes(escaped), `missing legend label ${segment.label}`);
    assert.ok(svg.includes(`fill="${segment.color}"`), `missing colour ${segment.color}`);
  }
  // Each bar has one rect per segment, and each rect carries a tooltip title.
  const rects = svg.match(/<rect [^>]*>/g) || [];
  // 3 bars × 5 segments + 5 legend swatches.
  assert.equal(rects.length, 3 * CHART_SEGMENTS.length + CHART_SEGMENTS.length);
  assert.equal((svg.match(/<title>/g) || []).length, 3 * CHART_SEGMENTS.length);

  // Self-contained: only the SVG namespace is an http URL; no script, image or link.
  const httpMatches = svg.match(/https?:\/\/[^\s"'<]+/g) || [];
  assert.deepEqual(httpMatches, ["http://www.w3.org/2000/svg"]);
  assert.ok(!svg.includes("<script"));
  assert.ok(!svg.includes("<image"));
  assert.ok(!svg.includes("xlink:href"));
  assert.ok(!svg.includes("href="));
});

test("the chart is rebuilt from live engine figures, not hard-coded totals", () => {
  const rows = boundaryComparison();
  // Shifting every row by the same amount changes the SVG by exactly that amount.
  const shifted = rows.map((row) => ({ ...row, landedTotalEur: row.landedTotalEur + 10 }));
  const svg = boundaryChartSvg(shifted);
  assert.ok(svg.includes(`${money(rows[0].landedTotalEur + 10)} €`));
  assert.ok(!svg.includes(`${money(rows[0].landedTotalEur)} €`));
});
