/** What the Deploy to Cloudflare button, the releases and people's copies read. */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { parse } from "../../scripts/merge-wrangler.mjs";
import { AWAY, STILL_AWAY } from "../../src/data/gate.ts";
import { BACK, EARLIEST, HERE, HOST, SOURCE, USUAL } from "../../src/data/volton.ts";
import { RATES } from "../../src/vat.ts";
import { LIMITS } from "../../src/worker/vault.ts";
import { WORDS } from "../../src/worker/words.ts";

const read = (path: string) => readFileSync(path, "utf8");
const NAME = "fi-electricity-price-mcp-app";
const wrangler = parse(read("wrangler.jsonc"));
const pkg = JSON.parse(read("package.json"));

describe("the Deploy to Cloudflare button", () => {
  test("asks for OWNER_PIN only, prefills nothing, and says what each field is", () => {
    const asked = read(".dev.vars.example").split("\n").filter((l) => /^\s*[A-Z_]+\s*=/.test(l));
    expect(asked).toEqual(["OWNER_PIN="]);
    expect(Object.keys(pkg.cloudflare.bindings).sort()).toEqual(["OAUTH_KV", "OWNER_PIN"]);
    expect(pkg.cloudflare.bindings.OWNER_PIN.description).toContain(`at least ${LIMITS.leastPin} characters`);
    expect(LIMITS.leastPin).toBeLessThanOrEqual(6);
    expect(wrangler.vars).toBeUndefined();
  });

  // Never change these: a copy would lose its assistants, or not deploy any more
  test("makes the storage under the names that copies have", () => {
    expect(wrangler.name).toBe("fi-electricity-price");
    expect(wrangler.kv_namespaces).toEqual([{ binding: "OAUTH_KV" }]);
    expect(wrangler.durable_objects.bindings).toEqual([{ name: "PRICES", class_name: "Prices" }]);
    expect(wrangler.migrations).toEqual([{ tag: "v1", new_sqlite_classes: ["Prices"] }]);
  });

  test("sends requests to the source from Finland", () => {
    expect(wrangler.placement).toEqual({ mode: "targeted", region: "gcp:europe-north1" });
  });

  test("gives an address, and keeps no logs", () => {
    expect(wrangler.workers_dev).toBe(true);
    expect(wrangler.observability).toEqual({ enabled: false, logs: { enabled: false, invocation_logs: false } });
    expect(wrangler.upload_source_maps).toBe(false);
  });

  test("runs no build of its own: Cloudflare runs a script named build before each deploy", () => {
    expect(pkg.scripts.build).toBeUndefined();
    expect(pkg.scripts.deploy).toMatch(/^node scripts\/update-bootstrap\.mjs && wrangler deploy /);
  });
});

describe("releases", () => {
  const config = JSON.parse(read("release-please-config.json"));

  test("are tagged as the update workflow looks for them", () => {
    expect(pkg.name).toBe(NAME);
    expect(config["release-type"]).toBe("node");
    expect(Object.keys(config.packages)).toEqual(["."]);
    expect(config["include-component-in-tag"]).not.toBe(false);
    expect(read(`docs/update-${NAME}.yml`)).toContain(`refs/tags/${NAME}-v$1`);
    expect(JSON.parse(read(".release-please-manifest.json"))).toEqual({ ".": pkg.version });
  });

  // People's copies have no .github/ of this repository
  test.skipIf(!existsSync(".github/workflows/release-please.yml"))("are made only here, and not published to npm", () => {
    const workflow = read(".github/workflows/release-please.yml");
    expect(workflow).toContain(`if: github.repository == 'chenhunghan/${NAME}'`);
    expect(workflow).not.toContain("npm publish");
    expect(pkg.private).toBe(true);
  });
});

describe("README.md", () => {
  const text = read("README.md");
  const links = [...text.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]!);
  const before = text.slice(0, text.indexOf("deploy.workers.cloudflare.com"));

  test("says before how to get it that it's unofficial, and what the prices are and aren't", () => {
    for (const said of ["**Unofficial.**", "Epävirallinen", "cents per kWh with VAT", "**It isn't your whole bill.**", "margin, transfer and electricity tax", "**With a fixed price, waiting saves nothing.**", "billed by the hour, others by the quarter", "shown without VAT", "never that there are none"]) expect(before).toContain(said);
    // Somebody who has never heard of these reads this part
    expect(before.slice(before.indexOf("\n"), before.indexOf("## Two ways"))).not.toMatch(/\b(MCP|OAuth|API|endpoint|Worker|JSON|repository|deploy|MWh)\b/);
  });

  test("says in Finnish too what the prices are, and how to get it", () => {
    const finnish = text.slice(text.indexOf("## Suomeksi"), text.indexOf("## Who learns what"));
    for (const said of ["arvonlisävero", "marginaali", "Miinushinta näytetään ilman arvonlisäveroa", "kello 14", `vähintään ${LIMITS.leastPin} merkkiä`, `**${WORDS.fi.settings}**`, `**${WORDS.fi.updates}**`]) expect(finnish).toContain(said);
  });

  test("and the other texts have the newest VAT and the source's words", () => {
    const { percent } = RATES.at(-1)!;
    expect(text).toContain(`${percent} %`);
    expect(text).toContain(`${percent.toLocaleString("fi")} prosentin`);
    expect(read("docs/sources.md")).toContain(`${percent.toLocaleString("fi")} prosentin verokantaa`);
    expect(text).toContain("[Volton Technology OÜ](https://public-data.volton.energy)");
    expect(SOURCE).toMatch(/^Source: Volton Technology OÜ \(https:\/\/public-data\.volton\.energy\), CC BY 4\.0, based on Elering \/ Baltic Transparency Dashboard \/ ENTSO-E public data\. VAT and averages were added here\.$/);
  });

  test("has the button for this repository, and links only to what's there", () => {
    expect(links).toContain(`https://deploy.workers.cloudflare.com/?url=https://github.com/chenhunghan/${NAME}`);
    const headings = [...text.matchAll(/^#+ (.+)$/gm)].map((m) => `#${m[1]!.toLowerCase().replace(/[^\p{L}\d -]/gu, "").replaceAll(" ", "-")}`);
    for (const link of links.filter((l) => !l.startsWith("https://"))) expect(link.startsWith("#") ? headings.includes(link) : existsSync(link.split("#")[0]!), link).toBe(true);
  });

  test("gives the names and numbers as they are", () => {
    for (const name of [WORDS.en.settings, WORDS.en.updates]) expect(text).toContain(`**${name}**`);
    expect(text).toMatch(new RegExp(`OWNER_PIN\\*\\*.*${LIMITS.leastPin} `));
    // Until the name on npm is ours, anyone could take it
    expect(text).not.toMatch(/npx (-y )?fi-electricity-price/);
  });
});

test("the texts' hours and limits are those that hold", () => {
  const security = read("SECURITY.md");
  expect(security).toContain(`one from ${EARLIEST} on`);
  expect(security).toContain(`never asks more than ${HOST.most} times an hour`);
  expect(security).toContain(`left alone for ${AWAY / 60_000} minutes, and for ${STILL_AWAY / 60_000} when it fails again within an hour`);
  expect(security).toContain(`The prices of the last ${BACK} days`);
  expect(read("docs/sources.md")).toContain(`looked for from ${EARLIEST} on`);
  for (const file of ["README.md", "docs/sources.md"]) for (const said of [`at about ${USUAL}`, `by about ${HERE}`]) expect(read(file)).toContain(said);
  expect(read("README.md")).toContain(`noin kello ${HERE.replace(":", ".")}`);
});

test("server.json is this program, in this version, and short enough for the registry", () => {
  const server = JSON.parse(read("server.json"));
  expect(server.name).toBe(`io.github.chenhunghan/${NAME}`);
  expect(server.version).toBe(pkg.version);
  expect(server.description.length).toBeLessThanOrEqual(100);
  expect(JSON.parse(read("release-please-config.json")).packages["."]["extra-files"]).toEqual([{ type: "json", path: "server.json", jsonpath: "$.version" }]);
});
