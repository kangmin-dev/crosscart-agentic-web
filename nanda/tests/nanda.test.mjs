// Tests for the NANDA Index registration package and the metadata check.
// Run from the workspace root with Node 22:
//   node --test "nanda/tests/*.test.mjs"
import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  buildArtifacts,
  checkProject,
  deployNanda,
  exampleVars,
  renderTemplate,
  validateAgentCard,
  validateAgentFacts,
  validateRegistration,
} from "../prepare_nanda.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

test("the project manifests, network files and NANDA templates pass the check with no problems", async () => {
  const problems = await checkProject(ROOT);
  assert.deepEqual(problems, []);
});

test("renderTemplate fills values and refuses a missing one", () => {
  assert.equal(renderTemplate("{{SITE_A_ORIGIN}}/x", { SITE_A_ORIGIN: "https://a.example" }), "https://a.example/x");
  assert.throws(() => renderTemplate("{{SITE_A_ORIGIN}}/{{CONTACT_EMAIL}}", { SITE_A_ORIGIN: "https://a.example" }), /CONTACT_EMAIL/);
});

test("the templates render to a valid A2A card, AgentFacts and registration for both sites", async () => {
  const { rendered, problems } = await buildArtifacts(ROOT, exampleVars());
  assert.deepEqual(problems, []);
  for (const name of [
    "site-a.agent-card.json",
    "site-a.agentfacts.json",
    "site-a.register.json",
    "site-b.agent-card.json",
    "site-b.agentfacts.json",
    "site-b.register.json",
  ]) {
    assert.ok(rendered[name], `missing ${name}`);
    assert.ok(!JSON.stringify(rendered[name]).includes("{{"), `${name} still has a placeholder`);
  }
  const cardA = rendered["site-a.agent-card.json"];
  assert.deepEqual(validateAgentCard(cardA), []);
  assert.equal(cardA.supportedInterfaces[0].url, "https://site-a.example/handok_craft");
  const cardB = rendered["site-b.agent-card.json"];
  assert.equal(cardB.supportedInterfaces[0].url, "https://site-b.example/euroduty_ship");
  const registrationA = rendered["site-a.register.json"];
  assert.equal(registrationA.hosting_path, "smb");
  assert.equal(registrationA.media_type, "application/a2a-agent-card+json");
  assert.equal(registrationA.registry_url, "https://site-a.example/.well-known/agent-card.json");
  assert.equal(registrationA.domain, "site-a.example");
  assert.equal(registrationA.entry_data.partnerNetworks[0], "https://site-b.example/euroduty_ship");
  assert.deepEqual(validateRegistration(registrationA), []);
  assert.deepEqual(validateAgentFacts(rendered["site-b.agentfacts.json"]), []);
});

test("the validators catch the NANDA card and registration rules", () => {
  const cardProblems = validateAgentCard({
    name: "x",
    description: "y",
    version: "1",
    supportedInterfaces: [{ protocolBinding: "HTTP+JSON", protocolVersion: "0.3", url: "ftp://x" }],
    capabilities: [],
    defaultInputModes: [],
    defaultOutputModes: ["text/plain"],
    skills: [{ id: "s", name: "n", description: "d", tags: [17] }],
  });
  assert.ok(cardProblems.some((p) => p.includes("url must be http(s)")));
  assert.ok(cardProblems.some((p) => p.includes("capabilities must be an object")));
  assert.ok(cardProblems.some((p) => p.includes("defaultInputModes")));
  assert.ok(cardProblems.some((p) => p.includes("tags must be an array")));

  const registrationProblems = validateRegistration({
    org_id: "Bad_ID",
    display_name: "X",
    hosting_path: "smb",
    contact_email: "nope",
    registry_url: "http://example.org/card.json",
  });
  assert.ok(registrationProblems.some((p) => p.includes("org_id")));
  assert.ok(registrationProblems.some((p) => p.includes("domain is required")));
  assert.ok(registrationProblems.some((p) => p.includes("registry_url must be an https URL")));
  assert.ok(registrationProblems.some((p) => p.includes("contact_email")));
});

test("deployNanda writes the six files into a clean tree and refuses http or the same host", async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), "nanda-test-"));
  try {
    await cp(path.join(ROOT, "nanda", "templates"), path.join(temp, "nanda", "templates"), { recursive: true });
    const result = await deployNanda({
      root: temp,
      originA: "https://kimgangmin568.github.io/handok/",
      originB: "https://euroduty-ship.netlify.app/",
      email: "contact@example.org",
    });
    assert.equal(result.files.length, 6);
    const cardA = JSON.parse(await readFile(path.join(temp, "site-a", ".well-known", "agent-card.json"), "utf8"));
    assert.equal(cardA.supportedInterfaces[0].url, "https://kimgangmin568.github.io/handok/handok_craft");
    const registrationB = JSON.parse(await readFile(path.join(temp, "nanda", "out", "registration.site-b.json"), "utf8"));
    assert.equal(registrationB.registry_url, "https://euroduty-ship.netlify.app/.well-known/agent-card.json");
    assert.equal(registrationB.domain, "euroduty-ship.netlify.app");
    assert.equal(registrationB.contact_email, "contact@example.org");

    await assert.rejects(
      () => deployNanda({ root: temp, originA: "http://a.example", originB: "https://b.example", email: "contact@example.org" }),
      /https/,
    );
    await assert.rejects(
      () => deployNanda({ root: temp, originA: "https://same.example/a", originB: "https://same.example/b", email: "contact@example.org" }),
      /different hosts/,
    );
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
