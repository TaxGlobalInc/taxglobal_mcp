// Fixes from the 22 Dec review (SCRUM-656): domain verification files, ids in search results, get_tax_pro by number,
// city always with its state, a short bio in results, start_on_taxglobal wording, audit support, server instructions.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect, startMockBackend, startTarget, textOf, type MockBackend, type Target } from "./helpers.js";
import { toPublicPro } from "../src/allowlist.js";
import { loadPrices } from "../src/prices.js";

let backend: MockBackend;
let target: Target;
beforeAll(async () => {
  backend = await startMockBackend();
  target = await startTarget(backend);
});
afterAll(async () => {
  await target.close();
  await backend.close();
});

const base = () => target.url.replace(/\/mcp$/, "");

describe("domain verification files", () => {
  it("serves the OpenAI token as plain text only", async () => {
    const res = await fetch(`${base()}/.well-known/openai-apps-challenge`, { redirect: "manual" });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/^text\/plain/);
    expect(await res.text()).toBe("-YDVsa01Sofn4mMAiajcjS0hgzb-bD67DC7CjINAF4E");
  });

  it("serves the Muse line as plain text only, with or without .txt", async () => {
    const id = "a06266549dca4e5f252de5bc2b6ffa13c2aa22820ad5b96adb6fe0ae940f13bd";
    for (const path of [id, `${id}.txt`]) {
      const res = await fetch(`${base()}/.well-known/muse-challenge/${path}`, { redirect: "manual" });
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toMatch(/^text\/plain/);
      expect(await res.text()).toBe(`muse-challenge=${id}`);
    }
  });
});

describe("search results", () => {
  it("show each pro's id, city with state, and a short bio with no contact details", async () => {
    const c = await connect(target.url, "Claude", "Claude-User");
    const r = await c.callTool({ name: "find_tax_pros", arguments: { need: "rental property", state: "TX" } });
    const text = textOf(r);
    expect(text).toContain("(Austin, TX). ID: pro_tx1");
    expect(text).toContain("About: ");
    const pros = (r.structuredContent as { pros: Array<{ about?: string }> }).pros;
    expect(pros[0]!.about!.length).toBeLessThanOrEqual(240);
    expect(JSON.stringify(r)).not.toMatch(/555|@example\.com|123-45-6789|Congress Avenue/);
  });

  it("never shows a city without its state", () => {
    const pro = toPublicPro({ id: "pro_1", name: "A", city: "New York", statesServed: ["CA"] }, "https://t.com", "mcp_other")!;
    expect(pro.location).toBeUndefined();
    expect(toPublicPro({ id: "pro_1", name: "A", state: "CA" }, "https://t.com", "mcp_other")!.location).toBe("CA");
  });
});

describe("get_tax_pro", () => {
  it("accepts the number alone as well as pro_<number>", async () => {
    const c = await connect(target.url);
    for (const pro_id of ["12167", "pro_12167", " 12167 "]) {
      const r = await c.callTool({ name: "get_tax_pro", arguments: { pro_id } });
      expect((r.structuredContent as { id: string }).id).toBe("pro_12167");
    }
    expect(backend.calls.filter((x) => x.path.endsWith("/pro_12167")).length).toBeGreaterThan(0);
  });
});

describe("wording", () => {
  it("start_on_taxglobal has no prices and describes its goal input", async () => {
    const { tools } = await (await connect(target.url)).listTools();
    const start = tools.find((t) => t.name === "start_on_taxglobal")!;
    expect(start.description).not.toMatch(/\$|29\.99|99\.99/);
    const goal = (start.inputSchema as { properties: Record<string, { description?: string }> }).properties.goal;
    expect(goal!.description).toBe(
      "Which option the person chose: self_file, basic_filing or get_matched. Use get_matched if they aren't sure.",
    );
  });

  it("server instructions no longer offer tax limits and deadlines", async () => {
    const c = await connect(target.url);
    expect(c.getInstructions()).not.toMatch(/tax limits|deadlines/);
  });

  it("self-file says audit support, not audit protection", () => {
    const text = JSON.stringify(loadPrices());
    expect(text).toContain("3 years of audit support");
    expect(text).not.toContain("audit protection");
  });
});
