// MCP-T2: protocol. Tool names, descriptions, input schemas and annotations. (MCP Inspector: see README.)
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DESCRIPTIONS, TITLES } from "../src/tools/index.js";
import { SERVER_ICON_URL, SERVER_INSTRUCTIONS } from "../src/constants.js";
import { connect, startMockBackend, startTarget, type MockBackend, type Target } from "./helpers.js";

let backend: MockBackend;
let target: Target;
let noFacts: Target;
beforeAll(async () => {
  backend = await startMockBackend();
  target = await startTarget(backend);
  noFacts = await startTarget(backend, { facts: false });
});
afterAll(async () => {
  await target.close();
  await noFacts.close();
  await backend.close();
});

const ANN = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

describe("MCP-T2", () => {
  it("server info and instructions are as in Part 2", async () => {
    const c = await connect(target.url);
    expect(c.getServerVersion()).toMatchObject({ name: "taxglobal", title: "TaxGlobal", version: "1.0.0" });
    expect(c.getInstructions()).toBe(SERVER_INSTRUCTIONS);
  });

  it("lists the five tools with exact descriptions and the same annotations", async () => {
    const { tools } = await (await connect(target.url)).listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      ["find_tax_pros", "get_prices", "get_tax_facts", "get_tax_pro", "start_on_taxglobal"],
    );
    for (const t of tools) {
      expect(t.annotations).toMatchObject({ ...ANN, title: TITLES[t.name as keyof typeof TITLES] });
      expect(t.title).toBe(TITLES[t.name as keyof typeof TITLES]);
      expect(t.description).toBe(DESCRIPTIONS[t.name as keyof typeof DESCRIPTIONS]);
    }
  });

  it("input schemas match Part 2", async () => {
    const { tools } = await (await connect(target.url)).listTools();
    const by = Object.fromEntries(tools.map((t) => [t.name, t.inputSchema as Record<string, any>]));

    const find = by.find_tax_pros!;
    expect(find.required).toEqual(["need"]);
    expect(find.additionalProperties).toBe(false);
    expect(find.properties.need).toMatchObject({ type: "string", maxLength: 300 });
    expect(find.properties.state).toMatchObject({ type: "string", pattern: "^[A-Z]{2}$" });
    expect(find.properties.city).toMatchObject({ maxLength: 80 });
    // language and remote_ok were removed (21 Dec): the platform has no data for them
    expect(Object.keys(find.properties).sort()).toEqual(["city", "for", "need", "state"]);
    expect(find.properties.for.enum).toEqual(["individual", "business"]);

    expect(by.get_tax_pro!.required).toEqual(["pro_id"]);
    expect(by.get_tax_pro!.additionalProperties).toBe(false);

    const facts = by.get_tax_facts!;
    expect(facts.required).toEqual(["topic"]);
    expect(facts.properties.topic.maxLength).toBe(120);
    expect(facts.properties.tax_year).toMatchObject({ type: "integer", minimum: 2024, maximum: 2027 });
    expect(facts.properties.filing_status.enum).toEqual(["single", "married_joint", "married_separate", "head_of_household"]);

    const start = by.start_on_taxglobal!;
    expect(start.required).toEqual(["goal"]);
    expect(start.properties.goal.enum).toEqual(["self_file", "basic_filing", "get_matched"]);
    expect(Object.keys(start.properties)).toEqual(["goal"]);
    expect(start.additionalProperties).toBe(false);

    expect(Object.keys(by.get_prices!.properties ?? {})).toEqual([]);
  });

  it("leaves get_tax_facts out when the facts service is not configured", async () => {
    const { tools } = await (await connect(noFacts.url)).listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["find_tax_pros", "get_prices", "get_tax_pro", "start_on_taxglobal"]);
  });

  it("rejects bad input (state pattern) at the protocol level", async () => {
    const c = await connect(target.url);
    const r = await c.callTool({ name: "find_tax_pros", arguments: { need: "x", state: "texas" } }).catch((e) => e);
    expect(r instanceof Error || (r as { isError?: boolean }).isError).toBeTruthy();
  });

  it("advertises its icon and serves it, with a favicon", async () => {
    const c = await connect(target.url);
    const icon = c.getServerVersion()?.icons?.[0];
    expect(icon).toEqual({ src: SERVER_ICON_URL, mimeType: "image/png", sizes: ["512x512"] });

    const base = target.url.replace("/mcp", "");
    const png = await fetch(`${base}${new URL(SERVER_ICON_URL).pathname}`);
    expect(png.status).toBe(200);
    expect(png.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await png.arrayBuffer()).subarray(1, 4).toString()).toBe("PNG");

    const ico = await fetch(`${base}/favicon.ico`);
    expect(ico.status).toBe(200);
    expect(ico.headers.get("content-type")).toBe("image/x-icon");
  });

  it("health check and no GET stream", async () => {
    const base = target.url.replace("/mcp", "");
    expect((await fetch(`${base}/health`)).status).toBe(200);
    expect((await fetch(target.url)).status).toBe(405);
  });
});
