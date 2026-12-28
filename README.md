# CrossCart + EuroDuty & Ship Agent

Two open agentic websites for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/)
(deadline 11 January 2027), built on the
[Worldwide Agentic Web MVP specification 0.3](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md)
with the [`agentify-website` skill](https://github.com/cognizant-ai-labs/agentic-web/tree/main/skills/agentify-website).

- **Site A — `site-a/` — CrossCart (Korea–Germany Cross-Border Storefront).** A demo shop of eight pieces from small
  workshops in Korea and Germany: brass and steel, leather, silk. Nothing can break in
  transit. The assistant answers from the catalog, edits the cart and places a demo
  order.
- **Site B — `site-b/` — EuroDuty & Ship Agent.** Prices a small parcel between Korea and
  Germany: Korea Post EMS with its optional handling insurance, or DHL Paket
  International with the 500 EUR cover it includes, plus the EU import charges that apply
  since 1 July 2026. Site A's assistant calls it when a visitor asks what the parcel
  costs to the door.

Both sites are static: HTML, CSS, JavaScript and JSON. The agent network is data, the
runtime runs in the visitor's browser, and the visitor brings the LLM key.

## Live deployments

- **Site A — CrossCart (GitHub Pages):** <https://kangmin-dev.github.io/crosscart-agentic-web/>
- **Site B — EuroDuty & Ship Agent (Netlify):** <https://vermillion-sawine-952fb0.netlify.app/>
- **Source code:** <https://github.com/kangmin-dev/crosscart-agentic-web>

They live on two different HTTPS hosts, as the agent runtime requires: the visitor's LLM
key never reaches the partner site, and site A asks for consent before calling site B.
The two sites connect directly through the open Agentic Web standard — a USB-style socket
any independent shop, courier or customs site can plug into, not a custom one-off API
deal.

## Run it locally

Needs Node.js 22 or newer, and no other dependency.

```shell
# from this folder
./run-local.sh
```

Open <http://127.0.0.1:8080/> for the shop and <http://localhost:8081/> for the shipping
agent. Use the two different host names: on one host name the runtime's key cookie reaches
the other site. `run-local.sh` uses the vendored copy of the skill's `serve_site.mjs` in
`tools/`, which adds the CORS headers that the published JSON files need. This repository's
`site-a/` is configured with the hosted Netlify partner URL; for a fully offline two-site
run, point the partner URL in `site-a/catalog.js`, `site-a/agent-manifest.json`
(`allowed_peers`) and `site-a/handok_craft.hocon` to `http://localhost:8081` and rebuild
`handok_craft.network.json` with `build_network.mjs`.

In either page, open **⚙ AI model settings**, paste an Otari, OpenRouter or other
OpenAI-compatible key, and select **Save and start**. On a local host the runtime also
keeps saved setups in a cookie, so use a key with a low spending limit, delete the setup
afterwards and close the tab.

Try on site A:

- "Which pieces are safe to send as a gift, and what do they cost?"
- "I have 200 EUR for a gift that cannot break. Choose one piece and add it to my cart."
- "What would a parcel with the brass fountain pen and the silk scarf cost to Germany,
  including shipping, insurance and duty?"

The third one makes site A's assistant ask site B's assistant, which shows the visitor a
consent card first. Nothing is fetched from site B before the visitor answers.

## Demo mode — try it without an API key

Both pages have a **▶ Run demo** button in the panel at the top of `<main>`. No Otari or
OpenRouter key is needed: the demo calls the same `website_*` site action definitions the
assistant calls, and on site A it opens site B's real hidden-frame action bridge.

- **Site A** runs four steps: `website_add_to_cart` ×2 (a German pen and a Korean silk scarf),
  `website_quote_landed_cost` through the A→B action bridge, two boundary quotes for one
  65 g silk scarf (149 € vs 151 €), then `website_get_shop_state` + a confirmation dialog +
  `website_place_demo_order` (buyer `Mina Park`, `mina@example.com`).
- **Site B** runs `website_get_shipping_rules`, `website_quote_landed_cost` (165 € silk
  scarf), the two boundary quotes (149 € vs 151 €), and `website_show_quote`, which draws
  the quote in the page's result panel.

Every call lands in the **communication log** panel below the assistant (`#comm-log-section`):
local timestamp, direction badge (`A→B` request / `B→A` reply / `A local` / `B local`),
channel, one-line summary and an expandable **JSON** payload. In a normal keyed chat the
same panel follows the runtime `TraceBus` (`mapTraceEvent` in `comm-log.js`). When site A
calls site B's bridge while site B is open in another tab, site B's own log receives the
same A→B / B→A pair over `BroadcastChannel`.

Site B also shows the **149 € vs 151 €** boundary chart
(`site-b/boundary-chart.js`, `#boundary-chart-section`): a self-contained SVG stacked bar
chart plus exact-figure table, computed live by `quote-engine.js` for one 65 g silk scarf
(two bars):

| Goods | Regime | Duty | Handling | Shipping + insurance | VAT 19 % | Landed |
| --- | --- | --- | --- | --- | --- | --- |
| 149 € | flat 3 €/category | 3.00 € | 2.00 € | 28.39 € | 34.27 € | **216.66 €** |
| 151 € | duty by commodity code | 10.42 € | 2.00 € | 28.39 € | 36.06 € | **227.87 €** |

151 € of goods costs 11.21 € more at the door than 149 € (+2.00 goods, +7.42 duty, +1.79 VAT).

## NANDA Index registration package

`nanda/` holds the pre-deployment check and deploy-time generator for the
[NANDA Index](https://nandaindex.org/): `prepare_nanda.mjs --check` validates both
manifests, both `.network.json` files and six templates (A2A Agent Card, AgentFacts v1,
`POST /api/v1/orgs` payload per site). After deployment, `prepare_nanda.mjs --origin-a …
--origin-b … --email …` writes `.well-known/agent-card.json` and `.well-known/agentfacts.json`
into each site and the registration payloads into `nanda/out/` (gitignored). The exact
registration steps and the DNS TXT domain-proof caveat are in `nanda/README.md`.

## Verify

The `build_network.mjs` and `check_partner.mjs` checks come from the official
[agentic-web](https://github.com/cognizant-ai-labs/agentic-web) repository. Clone it
beside this folder once: `git clone https://github.com/cognizant-ai-labs/agentic-web ../upstream`.

```shell
node ../upstream/skills/agentify-website/scripts/build_network.mjs site-a/handok_craft.hocon --manifest site-a/agent-manifest.json --check
node ../upstream/skills/agentify-website/scripts/build_network.mjs site-b/euroduty_ship.hocon --manifest site-b/agent-manifest.json --check
node --test "site-a/tests/*.test.mjs" "site-b/tests/*.test.mjs"   # 42 tests
node --test "nanda/tests/*.test.mjs"                              # 5 tests
node nanda/prepare_nanda.mjs --check
node ../upstream/skills/agentify-website/scripts/check_partner.mjs https://vermillion-sawine-952fb0.netlify.app/euroduty_ship --origin https://kangmin-dev.github.io
```

## What is in each site

```text
site-a/  index.html  styles.css  script.js  catalog.js  cart-model.js  site-actions.js
         site.js  comm-log.js  demo-mode.js  handok_craft.hocon  handok_craft.network.json
         agent-manifest.json  links.json  bridge/  runtime/  img/  tests/
site-b/  index.html  styles.css  script.js  rules-data.js  quote-engine.js  boundary-chart.js
         site-actions.js  site.js  comm-log.js  demo-mode.js  euroduty_ship.hocon
         euroduty_ship.network.json  agent-manifest.json  links.json  bridge/  runtime/  tests/
nanda/   README.md  prepare_nanda.mjs  templates/  tests/
tools/   serve_site.mjs (vendored from the agentify-website skill for run-local.sh)
run-local.sh  LICENSE
```

`.network.json`, `agent-mcp.json`, `.well-known/` and `bridge/action-bridge.html` are
written by the build: change the `.hocon` or the manifest and build again. `runtime/` is
the skill's runtime, copied unchanged.

Site actions, each a `website_<name>` tool:

| Site | Action | Effect |
| --- | --- | --- |
| A | `get_shop_state` | read: catalog, cart with its version, shop facts, today |
| A | `add_to_cart` | write: add a piece, keeping the rest |
| A | `set_cart_quantities` | write: set exact quantities, 0 removes |
| A | `place_demo_order` | irreversible: one demo order, confirmed in the browser |
| B | `get_shipping_rules` | read: freight bands, insurance, EU import rules, today |
| B | `quote_landed_cost` | read: one quote, no page change |
| B | `show_quote` | write: draw the quote in the page's result panel |

## The rules behind the quotes

Read on 17 December 2026, and shown on site B's page:

- The EU's 150 EUR duty exemption ended on **1 July 2026** (Council Regulation (EU)
  2026/382). Up to 150 EUR of goods, a **3 EUR flat duty per goods category** applies;
  above it, duty by commodity code.
- Since **1 November 2026** an **Union handling fee of 2 EUR per goods category** applies
  whatever the value is.
- German import VAT is **19 %** on goods + freight + duty + handling fee.
- Korea Post EMS, goods rate, Korea → Germany, with the transport surcharge included;
  optional handling insurance from 65.34 SDR.
- DHL Paket International, Germany → Korea: 500 EUR of cover and tracking included;
  higher cover in 1,000 EUR steps.

Sources are listed in `site-b/rules-data.js` and on the page's footer. Duty rates are
**indicative demo rates**: a real shop looks its commodity code up in the EU customs
tariff (EZT/TARIC). Every quote says so.

## What the sites do not do

No sign-in, payment, invoice, order tracking, engraving or delivery promise; no parcel is
booked, no label printed, no customs declaration filed. Site A's order is a demo recorded
in the tab. Site B does not compute Korean import charges on the Germany → Korea lane; it
says what applies instead.

## Licence

Apache License 2.0 (see [`LICENSE`](LICENSE)), the same licence as the reference
repository. The runtime in `runtime/` carries its own `LICENSE.txt`.
