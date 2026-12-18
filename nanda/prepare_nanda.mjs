#!/usr/bin/env node
// prepare_nanda.mjs — check the NANDA Index metadata and write it after deployment.
//
// Usage:
//   node nanda/prepare_nanda.mjs --check
//   node nanda/prepare_nanda.mjs --origin-a https://<site-a> --origin-b https://<site-b> --email <contact email>
//
// --check validates both agent-manifest.json files, both .network.json files and the
// NANDA templates against the Open Agentic Web MVP 0.3 fields and the NANDA Index
// requirements (SMB hosting path: an A2A Agent Card that passes the index's card
// validation, AgentFacts metadata, and an org registration payload).
//
// The deploy command fills the templates with the real origins and writes:
//   site-a/.well-known/agent-card.json   site-a/.well-known/agentfacts.json
//   site-b/.well-known/agent-card.json   site-b/.well-known/agentfacts.json
//   nanda/out/registration.site-a.json   nanda/out/registration.site-b.json
//
// No network request is made. Registration itself (POST /api/v1/orgs and the DNS TXT
// domain proof) is left to the user after deployment; see nanda/README.md.

import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");

/** The placeholders the templates use. */
export const PLACEHOLDERS = Object.freeze([
  "SITE_A_ORIGIN",
  "SITE_B_ORIGIN",
  "SITE_A_DOMAIN",
  "SITE_B_DOMAIN",
  "CONTACT_EMAIL",
]);

/** Hosting paths accepted by POST /api/v1/orgs (NANDA Index OpenAPI). */
const HOSTING_PATHS = ["registry", "dns-svcb", "smb", "personal"];
/** Media types accepted by POST /api/v1/orgs. */
const MEDIA_TYPES = [
  "application/ai-catalog+json",
  "application/ai-registry+json",
  "application/vnd.ans-registry+json",
  "application/a2a-agent-card+json",
  "application/mcp-server-card+json",
  "application/agentskill+zip",
];
/** Bindings that must carry an HTTP(S) URL in an A2A Agent Card. */
const CORE_BINDINGS = ["JSONRPC", "GRPC", "HTTP+JSON"];

/** Replace {{NAME}} placeholders; throw when one is left without a value. */
export function renderTemplate(text, vars) {
  const missing = [];
  const rendered = text.replace(/\{\{([A-Z0-9_]+)\}\}/g, (match, name) => {
    if (Object.hasOwn(vars, name) && vars[name] !== undefined && vars[name] !== null && String(vars[name]) !== "") {
      return String(vars[name]);
    }
    missing.push(name);
    return match;
  });
  if (missing.length) {
    throw new Error(`Missing template values: ${[...new Set(missing)].join(", ")}`);
  }
  return rendered;
}

/** True for an absolute URL with no embedded credentials. */
function absoluteUrl(value) {
  if (typeof value !== "string" || !value.trim()) {
    return null;
  }
  try {
    const url = new URL(value);
    if (url.username || url.password) {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}

/** Validate an A2A Agent Card with the checks NANDA's index runs on registration. */
export function validateAgentCard(card) {
  const problems = [];
  if (card === null || typeof card !== "object" || Array.isArray(card)) {
    return ["agent card must be a JSON object"];
  }
  for (const field of ["name", "description", "version"]) {
    if (typeof card[field] !== "string" || !card[field].trim()) {
      problems.push(`agent card: ${field} must be a non-empty string`);
    }
  }
  if (card.supportedInterfaces !== undefined) {
    if (!Array.isArray(card.supportedInterfaces) || card.supportedInterfaces.length === 0) {
      problems.push("agent card: supportedInterfaces must be a non-empty array when present");
    } else {
      card.supportedInterfaces.forEach((entry, index) => {
        if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
          problems.push(`agent card: supportedInterfaces[${index}] must be an object`);
          return;
        }
        if (typeof entry.protocolBinding !== "string" || !entry.protocolBinding.trim()) {
          problems.push(`agent card: supportedInterfaces[${index}].protocolBinding must be a non-empty string`);
        }
        if (typeof entry.protocolVersion !== "string" || !entry.protocolVersion.trim()) {
          problems.push(`agent card: supportedInterfaces[${index}].protocolVersion must be a non-empty string`);
        }
        const url = absoluteUrl(entry.url);
        if (!url) {
          problems.push(`agent card: supportedInterfaces[${index}].url must be an absolute URL without credentials`);
        } else if (CORE_BINDINGS.includes(entry.protocolBinding) && !["http:", "https:"].includes(url.protocol)) {
          problems.push(`agent card: supportedInterfaces[${index}].url must be http(s) for ${entry.protocolBinding}`);
        }
      });
    }
  } else if (!absoluteUrl(card.url)) {
    problems.push("agent card: without supportedInterfaces a legacy absolute http(s) url is required");
  }
  if (card.capabilities === null || typeof card.capabilities !== "object" || Array.isArray(card.capabilities)) {
    problems.push("agent card: capabilities must be an object");
  }
  for (const field of ["defaultInputModes", "defaultOutputModes"]) {
    if (!Array.isArray(card[field]) || card[field].length === 0 || card[field].some((mode) => typeof mode !== "string" || !mode.trim())) {
      problems.push(`agent card: ${field} must be a non-empty array of non-empty strings`);
    }
  }
  if (!Array.isArray(card.skills)) {
    problems.push("agent card: skills must be an array");
  } else {
    card.skills.forEach((skill, index) => {
      if (skill === null || typeof skill !== "object" || Array.isArray(skill)) {
        problems.push(`agent card: skills[${index}] must be an object`);
        return;
      }
      for (const field of ["id", "name", "description"]) {
        if (typeof skill[field] !== "string" || !skill[field].trim()) {
          problems.push(`agent card: skills[${index}].${field} must be a non-empty string`);
        }
      }
      if (!Array.isArray(skill.tags) || skill.tags.some((tag) => typeof tag !== "string" || !tag.trim())) {
        problems.push(`agent card: skills[${index}].tags must be an array of non-empty strings`);
      }
    });
  }
  return problems;
}

/** Validate AgentFacts (agentfacts.org schema v1, required fields and nesting). */
export function validateAgentFacts(facts) {
  const problems = [];
  if (facts === null || typeof facts !== "object" || Array.isArray(facts)) {
    return ["agent facts must be a JSON object"];
  }
  for (const field of ["id", "agent_name", "label", "description", "version"]) {
    if (typeof facts[field] !== "string" || !facts[field].trim()) {
      problems.push(`agent facts: ${field} must be a non-empty string`);
    }
  }
  if (facts.provider === null || typeof facts.provider !== "object" || typeof facts.provider.name !== "string" || !facts.provider.name.trim() || !absoluteUrl(facts.provider.url)) {
    problems.push("agent facts: provider needs name and url");
  }
  const staticEndpoints = facts.endpoints?.static;
  if (!Array.isArray(staticEndpoints) || staticEndpoints.length === 0 || staticEndpoints.some((url) => !absoluteUrl(url))) {
    problems.push("agent facts: endpoints.static must list at least one absolute URI");
  }
  if (!Array.isArray(facts.capabilities?.modalities)) {
    problems.push("agent facts: capabilities.modalities must be an array");
  }
  if (!Array.isArray(facts.capabilities?.authentication?.methods)) {
    problems.push("agent facts: capabilities.authentication.methods must be an array");
  }
  if (!Array.isArray(facts.skills) || facts.skills.length === 0) {
    problems.push("agent facts: skills must be a non-empty array");
  } else {
    facts.skills.forEach((skill, index) => {
      for (const field of ["id", "description"]) {
        if (typeof skill?.[field] !== "string" || !skill[field].trim()) {
          problems.push(`agent facts: skills[${index}].${field} must be a non-empty string`);
        }
      }
      for (const field of ["inputModes", "outputModes"]) {
        if (!Array.isArray(skill?.[field])) {
          problems.push(`agent facts: skills[${index}].${field} must be an array`);
        }
      }
    });
  }
  return problems;
}

/** Validate the org registration payload against POST /api/v1/orgs. */
export function validateRegistration(payload) {
  const problems = [];
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) {
    return ["registration payload must be a JSON object"];
  }
  for (const field of ["org_id", "display_name", "contact_email", "registry_url"]) {
    if (typeof payload[field] !== "string" || !payload[field].trim()) {
      problems.push(`registration: ${field} is required`);
    }
  }
  if (typeof payload.org_id === "string" && !/^[a-z0-9][a-z0-9-]*[a-z0-9]$/.test(payload.org_id)) {
    problems.push("registration: org_id must match ^[a-z0-9][a-z0-9-]*[a-z0-9]$ (2-64 chars)");
  }
  if (typeof payload.org_id === "string" && (payload.org_id.length < 2 || payload.org_id.length > 64)) {
    problems.push("registration: org_id must be 2-64 characters");
  }
  if (payload.hosting_path !== undefined && !HOSTING_PATHS.includes(payload.hosting_path)) {
    problems.push(`registration: hosting_path must be one of ${HOSTING_PATHS.join(", ")}`);
  }
  const hostingPath = payload.hosting_path || "registry";
  if (hostingPath !== "personal" && (typeof payload.domain !== "string" || !payload.domain.trim())) {
    problems.push(`registration: domain is required for hosting_path "${hostingPath}"`);
  }
  if (hostingPath === "personal" && payload.domain) {
    problems.push("registration: personal hosting_path must not send a domain");
  }
  if (typeof payload.domain === "string" && /^https?:\/\//i.test(payload.domain)) {
    problems.push("registration: domain must be a bare hostname, not a URL");
  }
  const registryUrl = absoluteUrl(payload.registry_url);
  if (!registryUrl || registryUrl.protocol !== "https:") {
    problems.push("registration: registry_url must be an https URL");
  }
  if (typeof payload.contact_email === "string" && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(payload.contact_email)) {
    problems.push("registration: contact_email must be an email address");
  }
  if (payload.media_type !== undefined && !MEDIA_TYPES.includes(payload.media_type)) {
    problems.push("registration: media_type is not one of the accepted types");
  }
  if (payload.ttl_seconds !== undefined && (!Number.isInteger(payload.ttl_seconds) || payload.ttl_seconds < 3600 || payload.ttl_seconds > 604800)) {
    problems.push("registration: ttl_seconds must be an integer from 3600 to 604800");
  }
  if (payload.description !== undefined && (typeof payload.description !== "string" || payload.description.length > 1000)) {
    problems.push("registration: description must be at most 1000 characters");
  }
  if (payload.tags !== undefined) {
    if (!Array.isArray(payload.tags) || payload.tags.length > 20 || payload.tags.some((tag) => typeof tag !== "string" || tag.length > 64)) {
      problems.push("registration: tags must be at most 20 strings of at most 64 characters");
    }
  }
  if (payload.version !== undefined && (typeof payload.version !== "string" || payload.version.length > 64)) {
    problems.push("registration: version must be a string of at most 64 characters");
  }
  if (payload.publisher !== undefined && (typeof payload.publisher?.displayName !== "string" || !payload.publisher.displayName.trim())) {
    problems.push("registration: publisher.displayName must be a non-empty string");
  }
  return problems;
}

/** Read a JSON file. */
async function readJson(file) {
  return JSON.parse(await readFile(file, "utf8"));
}

/** Check the manifest and network of one site against the Open Agentic Web fields. */
export async function validateSite(root, siteName) {
  const problems = [];
  const siteDir = path.join(root, siteName);
  const manifest = await readJson(path.join(siteDir, "agent-manifest.json"));
  if (typeof manifest.brand !== "string" || !manifest.brand.trim()) {
    problems.push(`${siteName}: manifest has no brand`);
  }
  for (const field of ["version", "description", "publisher", "tags"]) {
    if (manifest[field] === undefined) {
      problems.push(`${siteName}: manifest has no "${field}" (NANDA entry metadata comes from it)`);
    }
  }
  if (!Array.isArray(manifest.networks) || manifest.networks.length === 0) {
    problems.push(`${siteName}: manifest.networks is empty`);
  }
  const network = manifest.networks?.[0];
  if (!network || !network.name || !network.front_man || !network.hocon) {
    problems.push(`${siteName}: manifest.networks[0] needs name, front_man and hocon (§3.3)`);
  } else {
    const networkFile = path.join(siteDir, network.hocon.replace(/^\.\//, ""));
    let resolved;
    try {
      resolved = await readJson(networkFile);
    } catch (error) {
      problems.push(`${siteName}: cannot read ${network.hocon}: ${error.message}`);
    }
    if (resolved) {
      if (!Array.isArray(resolved.metadata?.sample_queries) || resolved.metadata.sample_queries.length === 0) {
        problems.push(`${siteName}: network metadata.sample_queries is empty`);
      }
      if (typeof resolved.metadata?.description !== "string" || !resolved.metadata.description.trim()) {
        problems.push(`${siteName}: network metadata.description is empty`);
      }
      const agents = Array.isArray(resolved.tools) ? resolved.tools : [];
      if (!agents.some((agent) => agent.name === network.front_man)) {
        problems.push(`${siteName}: front_man "${network.front_man}" is not an agent in ${network.hocon}`);
      }
    }
  }
  if (!manifest.llm_router?.byok_router) {
    problems.push(`${siteName}: manifest.llm_router.byok_router is missing`);
  }
  if (!manifest.peer_policy || !Array.isArray(manifest.allowed_peers)) {
    problems.push(`${siteName}: manifest needs peer_policy and allowed_peers`);
  }
  if (manifest.deployment?.mode !== "static") {
    problems.push(`${siteName}: manifest.deployment.mode must be "static"`);
  }
  if (!manifest.actions?.agentTools?.length || !manifest.actions?.bridge) {
    problems.push(`${siteName}: manifest.actions needs agentTools and a bridge`);
  }
  const nanda = manifest.nanda;
  if (!nanda || nanda.agent_card !== "./.well-known/agent-card.json" || nanda.agent_facts !== "./.well-known/agentfacts.json") {
    problems.push(`${siteName}: manifest.nanda should name ./.well-known/agent-card.json and ./.well-known/agentfacts.json`);
  }
  const headers = await readFile(path.join(siteDir, "_headers"), "utf8").catch(() => "");
  for (const asset of ["/.well-known/agent-card.json", "/.well-known/agentfacts.json"]) {
    const block = headers.split(/\n(?=\/)/).find((part) => part.trim().startsWith(asset));
    if (!block || !/Access-Control-Allow-Origin:\s*\*/.test(block)) {
      problems.push(`${siteName}: _headers should allow CORS (*) for ${asset}`);
    }
  }
  return { problems, manifest, siteDir };
}

/** The example values used by --check to validate the templates without a deployment. */
export function exampleVars() {
  return {
    SITE_A_ORIGIN: "https://site-a.example",
    SITE_B_ORIGIN: "https://site-b.example",
    SITE_A_DOMAIN: "site-a.example",
    SITE_B_DOMAIN: "site-b.example",
    CONTACT_EMAIL: "contact@example.org",
  };
}

/** Render and validate every template with one set of values. */
export async function buildArtifacts(root, vars) {
  const templatesDir = path.join(root, "nanda", "templates");
  const names = [
    "site-a.agent-card.json",
    "site-a.agentfacts.json",
    "site-a.register.json",
    "site-b.agent-card.json",
    "site-b.agentfacts.json",
    "site-b.register.json",
  ];
  const rendered = {};
  const problems = [];
  for (const name of names) {
    const text = await readFile(path.join(templatesDir, name), "utf8");
    let output;
    try {
      output = JSON.parse(renderTemplate(text, vars));
    } catch (error) {
      problems.push(`nanda/templates/${name}: ${error.message}`);
      continue;
    }
    rendered[name] = output;
    const issues = name.includes("agent-card")
      ? validateAgentCard(output)
      : name.includes("agentfacts")
        ? validateAgentFacts(output)
        : validateRegistration(output);
    for (const issue of issues) {
      problems.push(`nanda/templates/${name}: ${issue}`);
    }
  }
  // Cross-template consistency: the card, facts and registration all name the same network.
  for (const side of ["a", "b"]) {
    const card = rendered[`site-${side}.agent-card.json`];
    const facts = rendered[`site-${side}.agentfacts.json`];
    const registration = rendered[`site-${side}.register.json`];
    if (!card || !facts || !registration) {
      continue;
    }
    const origin = side === "a" ? vars.SITE_A_ORIGIN : vars.SITE_B_ORIGIN;
    const extension = card.extensions?.find((entry) => entry.uri?.includes("cognizant-ai-labs/agentic-web"));
    if (!extension || extension.params?.frontMan !== registration.entry_data?.frontMan) {
      problems.push(`site-${side}: card extension frontMan differs from the registration entry_data.frontMan`);
    }
    if (!card.supportedInterfaces?.some((entry) => entry.url === registration.extensions?.["org.cognizant.agentic-web"]?.networkUrl)) {
      problems.push(`site-${side}: card interface URL differs from the registered network URL`);
    }
    if (facts.endpoints?.static?.some((url) => !url.startsWith(`${origin}/`))) {
      problems.push(`site-${side}: agent facts endpoint is outside ${origin}`);
    }
    if (facts.openAgenticWeb?.networkUrl !== registration.extensions?.["org.cognizant.agentic-web"]?.networkUrl) {
      problems.push(`site-${side}: agent facts networkUrl differs from the registration`);
    }
  }
  return { rendered, problems };
}

/** Validate everything that can be checked before a deployment exists. */
export async function checkProject(root = ROOT) {
  const problems = [];
  const siteA = await validateSite(root, "site-a");
  const siteB = await validateSite(root, "site-b");
  problems.push(...siteA.problems, ...siteB.problems);
  const { problems: templateProblems } = await buildArtifacts(root, exampleVars());
  problems.push(...templateProblems);
  // The manifests' sample data must match the network metadata.
  for (const [siteName, site] of [["site-a", siteA], ["site-b", siteB]]) {
    const entry = site.manifest.networks?.[0];
    if (entry) {
      const resolved = await readJson(path.join(site.siteDir, entry.hocon.replace(/^\.\//, ""))).catch(() => null);
      if (resolved && JSON.stringify(entry.sample_queries || []) !== JSON.stringify(resolved.metadata?.sample_queries || [])) {
        problems.push(`${siteName}: manifest sample_queries differs from the network metadata`);
      }
    }
  }
  return problems;
}

/** Parse a deploy origin and return its normalized form and hostname. */
function parseOrigin(value, label) {
  const url = absoluteUrl(value);
  if (!url || !["http:", "https:"].includes(url.protocol)) {
    throw new Error(`${label} must be an absolute http(s) URL`);
  }
  if (url.protocol !== "https:") {
    throw new Error(`${label} must use https (NANDA refuses http)`);
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error(`${label} must be a plain origin/base URL with no credentials, query or fragment`);
  }
  const normalized = value.replace(/\/+$/, "");
  return { origin: normalized, domain: url.hostname };
}

/** Write the rendered NANDA files for a deployed pair of sites. */
export async function deployNanda({ root = ROOT, originA, originB, email }) {
  if (typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    throw new Error("--email must be an email address (the NANDA contact_email and email verification)");
  }
  const a = parseOrigin(originA, "--origin-a");
  const b = parseOrigin(originB, "--origin-b");
  if (a.domain === b.domain) {
    throw new Error("Sites A and B must be on different hosts (different origins): the consent card is skipped on the same origin.");
  }
  const vars = {
    SITE_A_ORIGIN: a.origin,
    SITE_A_DOMAIN: a.domain,
    SITE_B_ORIGIN: b.origin,
    SITE_B_DOMAIN: b.domain,
    CONTACT_EMAIL: email,
  };
  const { rendered, problems } = await buildArtifacts(root, vars);
  if (problems.length) {
    throw new Error(`NANDA metadata check failed:\n- ${problems.join("\n- ")}`);
  }
  const writes = [
    [path.join(root, "site-a", ".well-known", "agent-card.json"), rendered["site-a.agent-card.json"]],
    [path.join(root, "site-a", ".well-known", "agentfacts.json"), rendered["site-a.agentfacts.json"]],
    [path.join(root, "site-b", ".well-known", "agent-card.json"), rendered["site-b.agent-card.json"]],
    [path.join(root, "site-b", ".well-known", "agentfacts.json"), rendered["site-b.agentfacts.json"]],
    [path.join(root, "nanda", "out", "registration.site-a.json"), rendered["site-a.register.json"]],
    [path.join(root, "nanda", "out", "registration.site-b.json"), rendered["site-b.register.json"]],
  ];
  for (const [file, data] of writes) {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  }
  return { vars, files: writes.map(([file]) => file), rendered };
}

async function main(argv) {
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log("Usage:\n  node nanda/prepare_nanda.mjs --check\n  node nanda/prepare_nanda.mjs --origin-a https://<site-a> --origin-b https://<site-b> --email <contact email>");
    return 0;
  }
  if (argv.includes("--check") || argv.length === 0) {
    const problems = await checkProject(ROOT);
    if (problems.length) {
      console.error(`NANDA metadata check FAILED (${problems.length}):`);
      for (const problem of problems) {
        console.error(`- ${problem}`);
      }
      return 1;
    }
    console.log("NANDA metadata check OK: both manifests, both .network.json files and all six templates match the Open Agentic Web MVP 0.3 fields and the NANDA Index requirements.");
    console.log("No .well-known/agent-card.json is written yet: run with --origin-a, --origin-b and --email after deployment.");
    return 0;
  }
  const get = (name) => {
    const index = argv.indexOf(name);
    return index >= 0 ? argv[index + 1] : undefined;
  };
  const originA = get("--origin-a");
  const originB = get("--origin-b");
  const email = get("--email");
  if (!originA || !originB || !email) {
    console.error("Give --origin-a, --origin-b and --email (or --check). See --help.");
    return 2;
  }
  try {
    const result = await deployNanda({ root: ROOT, originA, originB, email });
    console.log("Wrote the NANDA Index files:");
    for (const file of result.files) {
      console.log(`- ${path.relative(ROOT, file)}`);
    }
    console.log("\nNext: deploy both sites, confirm the URLs below answer 200, then register (see nanda/README.md):");
    console.log(`- ${result.vars.SITE_A_ORIGIN}/.well-known/agent-card.json`);
    console.log(`- ${result.vars.SITE_B_ORIGIN}/.well-known/agent-card.json`);
    console.log(`- POST https://api.nandaindex.org/api/v1/orgs  (body: nanda/out/registration.site-a.json)`);
    console.log(`- POST https://api.nandaindex.org/api/v1/orgs  (body: nanda/out/registration.site-b.json)`);
    return 0;
  } catch (error) {
    console.error(`prepare_nanda: ${error.message}`);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
