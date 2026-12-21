// The Cursor / Grok Build plugin and the public README (the documentation page for Muse and Claude).
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DESCRIPTIONS } from "../src/tools/index.js";

const json = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]));

describe("Cursor / Grok Build plugin", () => {
  const market = json(".cursor-plugin/marketplace.json");
  const entry = market.plugins[0];
  const dir = entry.source as string;
  const manifest = json(join(dir, ".cursor-plugin/plugin.json"));
  const mcp = json(join(dir, "mcp.json"));

  it("marketplace manifest lists the plugin with a relative path that exists", () => {
    expect(market.name).toMatch(/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/);
    expect(market.owner.name).toBe("TaxGlobal");
    expect(market.plugins.length).toBe(1);
    expect(entry.source).not.toMatch(/(^\/|\.\.)/);
    expect(existsSync(join(dir, ".cursor-plugin/plugin.json"))).toBe(true);
  });

  it("plugin manifest has the required and recommended fields", () => {
    expect(manifest.name).toMatch(/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/);
    expect(manifest.name).toBe(entry.name);
    expect(manifest.description).toBe("Find a verified tax pro, see TaxGlobal's prices and get started on TaxGlobal.");
    expect(manifest.author.name).toBe("TaxGlobal");
    expect(manifest.license).toBe("MIT");
    expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(existsSync(join(dir, manifest.logo))).toBe(true);
    expect(manifest.logo).not.toMatch(/(^\/|\.\.)/);
    expect(readFileSync(join(dir, "LICENSE"), "utf8")).toMatch(/^MIT License/);
  });

  it("mcp.json has one server, the production address, and no headers, tokens or placeholders", () => {
    expect(Object.keys(mcp.mcpServers)).toEqual(["taxglobal"]);
    expect(mcp.mcpServers.taxglobal).toEqual({ url: "https://mcp.taxglobal.com/mcp" });
    expect(readFileSync(join(dir, "mcp.json"), "utf8")).not.toMatch(/\$\{|headers|token|key|secret/i);
  });

  it("the plugin directory holds only the manifest, address, README, licence and logo (no code, no secrets)", () => {
    const files = walk(dir).map((f) => f.slice(dir.length + 1)).sort();
    expect(files).toEqual([".cursor-plugin/plugin.json", "LICENSE", "README.md", "assets/logo.svg", "mcp.json"]);
    expect(readFileSync(join(dir, "assets/logo.svg"), "utf8")).not.toMatch(/<script|onload=/i);
  });
});

describe("public README (documentation page)", () => {
  const readme = readFileSync("README.md", "utf8");

  it("covers what Muse and Claude ask for", () => {
    expect(readme).toContain("https://mcp.taxglobal.com/mcp");
    for (const tool of Object.keys(DESCRIPTIONS).filter((t) => t !== "get_tax_facts")) expect(readme).toContain(`\`${tool}\``);
    expect(readme).toContain("## Example prompts");
    expect(readme.match(/^\d\. /gm)?.length).toBe(5);
    expect(readme).toContain("## Access requirements");
    expect(readme).toContain("https://www.taxglobal.com/privacy");
    expect(readme).toContain("https://www.taxglobal.com/terms");
    expect(readme).toContain("support@taxglobal.com");
    expect(readme).toContain("General information, not tax advice");
  });

  it("does not describe a tool that is not live, and makes no Intuit claim", () => {
    expect(readme).not.toContain("get_tax_facts");
    expect(readme).not.toMatch(/intuit|quickbooks|turbotax/i);
  });

  it("does not leak internal details", () => {
    expect(readme).not.toMatch(/\b\d{12}\b|arn:aws|sg-[0-9a-f]{6}|subnet-|vpc-|SCRUM-/);
  });
});
