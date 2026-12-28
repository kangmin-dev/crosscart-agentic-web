// boundary-chart.js — the 149 € / 151 € comparison of the EU customs boundary,
// quoted for the same silk scarf the demo shop sells.
//
// Every figure comes from quote() in quote-engine.js, so the chart can never drift
// from the quotes the assistant and the calculator give. The SVG is built here as
// plain text: no chart library, no CDN, no network.

import { quote } from "./quote-engine.js";

/** The two goods values the chart compares (one silk-scarf tariff category). */
export const BOUNDARY_VALUES = Object.freeze([149, 151]);

/** The tariff category the scarf belongs to (HS 6214, silk scarves and shawls). */
export const BOUNDARY_CATEGORY = "silk";

/** The packed weight the silk scarf is quoted at. */
export const BOUNDARY_WEIGHT_GRAMS = 65;

/** Fill colours for the five stacked segments. */
export const CHART_COLORS = Object.freeze({
  goods: "#1b2a41",
  shippingInsurance: "#5b7a99",
  customsDuty: "#b03a2e",
  unionHandling: "#e0a526",
  vat: "#7d5ba6",
});

/** The stacked segments, bottom to top, matching the brief's comparison lines. */
export const CHART_SEGMENTS = Object.freeze([
  { key: "goodsEur", label: "Goods", color: CHART_COLORS.goods },
  { key: "shippingInsuranceEur", label: "Shipping & insurance", color: CHART_COLORS.shippingInsurance },
  { key: "customsDutyEur", label: "Customs duty", color: CHART_COLORS.customsDuty },
  { key: "unionHandlingEur", label: "Handling fee", color: CHART_COLORS.unionHandling },
  { key: "vatEur", label: "Import VAT", color: CHART_COLORS.vat },
]);

/** Format a number as whole euros and cents. */
export function money(value) {
  return Number(value).toFixed(2);
}

/**
 * Quote the silk scarf at 149 and 151 EUR through the real quote engine.
 *
 * :return: Two rows with the engine's own figures for every component.
 */
export function boundaryComparison() {
  return BOUNDARY_VALUES.map((goodsValueEur) => {
    const result = quote({
      lane: "kr_to_de",
      items: [{ category: BOUNDARY_CATEGORY, valueEur: goodsValueEur, weightGrams: BOUNDARY_WEIGHT_GRAMS }],
    });
    if (!result.ok) {
      throw new Error(`The quote engine refused the ${goodsValueEur} EUR boundary example: ${result.reason}`);
    }
    const shippingInsuranceEur = Math.round((result.total.shippingEur + result.total.insuranceEur + Number.EPSILON) * 100) / 100;
    return {
      goodsValueEur,
      regime: result.duty.regime,
      regimeShort: result.duty.regime === "flat"
        ? "≤ 150 €: flat 3 € duty"
        : "> 150 €: duty by commodity code",
      goodsEur: result.total.goodsEur,
      shippingEur: result.total.shippingEur,
      insuranceEur: result.total.insuranceEur,
      shippingInsuranceEur,
      customsDutyEur: result.total.customsDutyEur,
      unionHandlingEur: result.total.unionHandlingEur,
      vatEur: result.total.vatEur,
      vatBaseEur: result.vat.baseEur,
      landedTotalEur: result.total.landedTotalEur,
      landedTotalKrw: result.total.landedTotalKrw,
      demoRatePercent: result.duty.lines[0]?.demoRatePercent ?? null,
    };
  });
}

/**
 * The difference between 151 EUR and 149 EUR of goods at the door, and where it comes from.
 *
 * :param rows: The comparison rows in ascending goods value.
 * :return: {deltaEur, goodsDeltaEur, dutyDeltaEur, vatDeltaEur}.
 */
export function boundaryDelta(rows) {
  const low = rows.find((row) => row.goodsValueEur === 149) || rows[0];
  const mid = rows.find((row) => row.goodsValueEur === 151) || rows[1];
  const round2 = (value) => Math.round((value + Number.EPSILON) * 100) / 100;
  return {
    deltaEur: round2(mid.landedTotalEur - low.landedTotalEur),
    goodsDeltaEur: round2(mid.goodsEur - low.goodsEur),
    dutyDeltaEur: round2(mid.customsDutyEur - low.customsDutyEur),
    vatDeltaEur: round2(mid.vatEur - low.vatEur),
  };
}

/** Escape the five XML characters for SVG text. */
function xml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

/**
 * Build the stacked bar chart as a standalone SVG string.
 *
 * :param rows: Rows from boundaryComparison().
 * :return: The SVG markup.
 */
export function boundaryChartSvg(rows = boundaryComparison()) {
  const width = 780;
  const height = 408;
  const left = 64;
  const right = 24;
  const top = 66;
  const bottom = 326;
  const plotHeight = bottom - top;
  const plotWidth = width - left - right;
  const maxValue = Math.max(50, Math.ceil(Math.max(...rows.map((row) => row.landedTotalEur)) / 50) * 50);
  const y = (value) => bottom - (value / maxValue) * plotHeight;
  const delta = rows.length >= 2 ? boundaryDelta(rows) : { deltaEur: 0, goodsDeltaEur: 0, dutyDeltaEur: 0, vatDeltaEur: 0 };
  const barWidth = 112;
  const slot = plotWidth / rows.length;

  const parts = [];
  parts.push(`<svg class="boundary-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="boundary-chart-title boundary-chart-desc">`);
  parts.push(`<title id="boundary-chart-title">EU customs boundary: 149 and 151 EUR of goods arriving in Germany</title>`);
  parts.push(`<desc id="boundary-chart-desc">Stacked bars compare goods, shipping and insurance, customs duty, the Union handling fee and import VAT for one 65 gram silk scarf sent by Korea Post EMS. ${rows.map((row) => `${row.goodsValueEur} EUR of goods costs ${money(row.landedTotalEur)} EUR landed`).join("; ")}.</desc>`);

  // Annotation: what the 2 EUR step across the boundary does.
  if (rows.length >= 2) {
    const low = rows[0];
    const mid = rows[1];
    const text = `${mid.goodsValueEur} € vs ${low.goodsValueEur} € goods → +${money(delta.deltaEur)} € at the door: duty ${money(low.customsDutyEur)} € flat becomes ${money(mid.customsDutyEur)} € by commodity code`;
    parts.push(`<text x="${left}" y="24" font-size="12.5" font-weight="700" fill="#8a5a00">${xml(text)}</text>`);
  }

  // Grid lines and the EUR axis.
  parts.push(`<text x="${left - 8}" y="${top - 10}" font-size="11" fill="#5d6a7e" text-anchor="end">EUR</text>`);
  for (let tick = 0; tick <= maxValue; tick += 50) {
    const tickY = y(tick);
    parts.push(`<line x1="${left}" y1="${tickY.toFixed(1)}" x2="${width - right}" y2="${tickY.toFixed(1)}" stroke="${tick === 0 ? "#8d97a6" : "#e7dfd0"}" stroke-width="${tick === 0 ? 1.2 : 1}"${tick === 0 ? "" : ' stroke-dasharray="3 4"'}/>`);
    parts.push(`<text x="${left - 8}" y="${(tickY + 3.5).toFixed(1)}" font-size="11" fill="#5d6a7e" text-anchor="end">${tick}</text>`);
  }

  rows.forEach((row, index) => {
    const center = left + slot * (index + 0.5);
    const barLeft = center - barWidth / 2;
    let cursor = 0;
    for (const segment of CHART_SEGMENTS) {
      const value = Number(row[segment.key]) || 0;
      if (value <= 0) {
        continue;
      }
      const segBottom = y(cursor);
      const segTop = y(cursor + value);
      const segHeight = Math.max(1, segBottom - segTop);
      parts.push(`<rect x="${(barLeft).toFixed(1)}" y="${segTop.toFixed(1)}" width="${barWidth}" height="${segHeight.toFixed(1)}" fill="${segment.color}" rx="2"><title>${xml(`${row.goodsValueEur} € goods · ${segment.label}: ${money(value)} €`)}</title></rect>`);
      cursor += value;
    }
    const topY = y(row.landedTotalEur);
    // Labels get a paper-coloured outline so the grid never cuts through them.
    const labelStyle = `paint-order="stroke" stroke="#fffdf8" stroke-width="4" stroke-linejoin="round"`;
    parts.push(`<text x="${center.toFixed(1)}" y="${(topY - 24).toFixed(1)}" font-size="16" font-weight="700" fill="#16213a" text-anchor="middle" ${labelStyle}>${money(row.landedTotalEur)} €</text>`);
    parts.push(`<text x="${center.toFixed(1)}" y="${(topY - 8).toFixed(1)}" font-size="11" fill="${row.regime === "flat" ? "#23643a" : "#8e2f24"}" text-anchor="middle" ${labelStyle}>${xml(row.regimeShort)}</text>`);
    parts.push(`<text x="${center.toFixed(1)}" y="${bottom + 22}" font-size="13" font-weight="700" fill="#16213a" text-anchor="middle">${row.goodsValueEur} € goods</text>`);
    parts.push(`<text x="${center.toFixed(1)}" y="${bottom + 38}" font-size="11" fill="#5d6a7e" text-anchor="middle">duty ${money(row.customsDutyEur)} € · VAT ${money(row.vatEur)} €</text>`);
  });

  // Legend.
  let lx = left;
  const legendY = 392;
  for (const segment of CHART_SEGMENTS) {
    parts.push(`<rect x="${lx}" y="${legendY - 10}" width="12" height="12" rx="2" fill="${segment.color}"/>`);
    parts.push(`<text x="${lx + 17}" y="${legendY}" font-size="11.5" fill="#3d4a63">${xml(segment.label)}</text>`);
    lx += 17 + segment.label.length * 6.35 + 20;
  }
  parts.push("</svg>");
  return parts.join("\n");
}

/**
 * Build the exact-figures table that sits under the chart.
 *
 * :param doc: The document.
 * :param rows: Rows from boundaryComparison().
 * :return: The <table> element.
 */
export function boundaryTable(doc, rows = boundaryComparison()) {
  const table = doc.createElement("table");
  table.className = "boundary-table";
  const thead = doc.createElement("thead");
  const headRow = doc.createElement("tr");
  const firstHead = doc.createElement("th");
  firstHead.scope = "col";
  firstHead.textContent = "Line (one 65 g silk scarf, Korea → Germany, EMS)";
  headRow.append(firstHead);
  for (const row of rows) {
    const th = doc.createElement("th");
    th.scope = "col";
    th.textContent = `${row.goodsValueEur} € goods`;
    headRow.append(th);
  }
  thead.append(headRow);
  const tbody = doc.createElement("tbody");
  const lines = [
    ["Goods value", (row) => `${money(row.goodsEur)} €`],
    ["EMS freight (0.5 kg band)", (row) => `${money(row.shippingEur)} €`],
    ["EMS handling insurance", (row) => `${money(row.insuranceEur)} €`],
    ["Customs duty", (row) => `${money(row.customsDutyEur)} € ${row.regime === "flat" ? "(flat 3 €)" : "(by commodity code)"}`],
    ["Union handling fee", (row) => `${money(row.unionHandlingEur)} € (1 × 2 €)`],
    ["Import VAT 19 %", (row) => `${money(row.vatEur)} €`],
    ["Landed total", (row) => `${money(row.landedTotalEur)} €`],
  ];
  for (const [label, read] of lines) {
    const tr = doc.createElement("tr");
    if (label === "Landed total") {
      tr.className = "boundary-total";
    }
    const th = doc.createElement("th");
    th.scope = "row";
    th.textContent = label;
    tr.append(th);
    for (const row of rows) {
      const td = doc.createElement("td");
      td.textContent = read(row);
      tr.append(td);
    }
    tbody.append(tr);
  }
  table.append(thead, tbody);
  return table;
}

/**
 * Draw the chart, the exact table and the explanation into #boundary-chart.
 *
 * :return: The comparison rows, or null when the element is absent.
 */
export function renderBoundaryChart({ doc = document, root = doc.querySelector("#boundary-chart") } = {}) {
  if (!root) {
    return null;
  }
  const rows = boundaryComparison();
  const delta = boundaryDelta(rows);
  root.innerHTML = boundaryChartSvg(rows);

  const table = boundaryTable(doc, rows);
  const callout = doc.createElement("p");
  callout.className = "boundary-callout";
  callout.textContent = `Above 150 € of goods the flat 3 € duty per category is replaced by duty by commodity code: ${rows[1].goodsValueEur} € of goods costs ${money(delta.deltaEur)} € more at the door than ${rows[0].goodsValueEur} € (${money(rows[1].landedTotalEur)} € vs ${money(rows[0].landedTotalEur)} €) — ${money(delta.goodsDeltaEur)} € more goods, ${money(delta.dutyDeltaEur)} € more duty and ${money(delta.vatDeltaEur)} € more VAT.`;
  const note = doc.createElement("p");
  note.className = "boundary-note";
  note.textContent = "Every figure is computed live by quote-engine.js from the published rules read on 17 December 2026: flat 3 € duty per category up to 150 €, duty by commodity code above, 2 € Union handling fee per category since 1 November 2026, 19 % import VAT. Duty rates are indicative demo rates, not a binding customs decision.";
  root.append(table, callout, note);
  return rows;
}
