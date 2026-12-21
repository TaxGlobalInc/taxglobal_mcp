// MCP-T1 as far as it can be automated: the tool calls behind P1 to P5 and the negative checks, against a mock backend.
// The real P1 to P5 run in Claude, ChatGPT, Muse and Grok Bot by hand (see README).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect, startMockBackend, startTarget, textOf, type MockBackend, type Target } from "./helpers.js";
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

describe("P1-P5 and negative checks", () => {
  it("P1 find_tax_pros returns up to 3 pros with links and the note", async () => {
    const c = await connect(target.url, "Claude", "Claude-User");
    const r = await c.callTool({ name: "find_tax_pros", arguments: { need: "rental properties", state: "TX" } });
    const s = r.structuredContent as { pros: Array<{ profile_url: string; location: string }>; see_more_url: string; note: string };
    expect(s.pros.length).toBe(3);
    expect(s.pros.every((p) => p.location.endsWith("TX"))).toBe(true);
    expect(s.pros.every((p) => (p as unknown as { states_served: string[] }).states_served.includes("TX"))).toBe(true);
    expect(textOf(r)).toContain("Serves: TX");
    expect(s.pros.every((p) => p.profile_url.startsWith("https://taxglobal.com/profile/"))).toBe(true);
    expect(s.see_more_url).toBe("https://taxglobal.com/get-started?option=match&src=mcp_claude");
    expect(textOf(r).trim().endsWith("General information, not tax advice.")).toBe(true);
  });

  it("P6 an S-corp owner who keeps books in QuickBooks gets California pros, with no Intuit claims", async () => {
    const c = await connect(target.url, "Claude", "Claude-User");
    const need = "I run an S-corp and do my books in QuickBooks. Find me a CPA in California who can file my business return.";
    const r = await c.callTool({ name: "find_tax_pros", arguments: { need, state: "CA", for: "business" } });
    const s = r.structuredContent as { pros: Array<{ states_served: string[]; location: string }> };
    expect(s.pros.length).toBeGreaterThan(0);
    expect(s.pros.length).toBeLessThanOrEqual(3);
    expect(s.pros.every((p) => p.states_served.includes("CA") || p.location.endsWith("CA"))).toBe(true);
    // the connector never mentions Intuit or QuickBooks, and never claims a partnership or integration
    expect(JSON.stringify(r)).not.toMatch(/intuit|quickbooks|partner|integrat/i);
    expect(textOf(r).trim().endsWith("General information, not tax advice.")).toBe(true);
    // the request reached the platform as a business search for California
    const sent = backend.calls.at(-1)?.body as { state?: string; for?: string };
    expect([sent.state, sent.for]).toEqual(["CA", "business"]);
  });

  it("P2 get_tax_pro has no phone, email or street address", async () => {
    const c = await connect(target.url, "Claude", "Claude-User");
    const r = await c.callTool({ name: "get_tax_pro", arguments: { pro_id: "pro_tx1" } });
    const json = JSON.stringify(r);
    expect(json).not.toMatch(/555|@|Congress|78701|stream-secret|calendly|Jane Client/i);
    const s = r.structuredContent as { about: string; contact: string; states_served: string[]; starting_price: number };
    expect(s.about.length).toBeLessThanOrEqual(600);
    expect(s.contact).toMatch(/^Message, call or book through TaxGlobal: https:\/\/taxglobal\.com\/profile\//);
    expect(s.states_served).toContain("TX");
    expect(s.starting_price).toBe(250);
  });

  it("P3 get_prices returns exactly the three options in prices.yaml", async () => {
    const c = await connect(target.url, "Claude", "Claude-User");
    const r = await c.callTool({ name: "get_prices", arguments: {} });
    expect(r.structuredContent).toEqual(JSON.parse(JSON.stringify(loadPrices())));
    const t = textOf(r);
    for (const p of ["$29.99", "$99.99", "Free"]) expect(t).toContain(p);
    expect((r.structuredContent as { options: unknown[] }).options.length).toBe(3);
    expect(t).not.toMatch(/enrolled agent|\bEA\b|our team|most people don't need a CPA/i);
    // Basic Filing says plainly what it does not cover and points to free matching; live help shows its limit
    expect(t).toContain("Not included:");
    expect(t).toContain("Rental property (Schedule E)");
    expect(t).toContain("Self-employment, gig or business income (Schedule C, 1099-NEC, business 1099-K)");
    expect(t).toContain("get matched with a tax professional for free");
    expect(t).toContain("Free live help from a tax pro while you file, up to 30 minutes");
    const basic = (r.structuredContent as { options: Array<{ id: string; not_included?: string[] }> }).options.find((o) => o.id === "basic_filing");
    expect(basic?.not_included?.length).toBe(10);
  });

  it("P4 get_tax_facts returns the figure, tax year and rule version", async () => {
    const c = await connect(target.url, "Claude", "Claude-User");
    const r = await c.callTool({
      name: "get_tax_facts",
      arguments: { topic: "standard deduction", tax_year: 2026, filing_status: "married_joint" },
    });
    const s = r.structuredContent as { tax_year: number; rule_version: string; value: number; note: string };
    expect([s.tax_year, s.rule_version, s.value]).toEqual([2026, "rules-2026-11", 32200]);
    expect(s.note).toBe("General information, not tax advice.");
    const none = await c.callTool({ name: "get_tax_facts", arguments: { topic: "unknown topic" } });
    expect(textOf(none)).toContain("find_tax_pros");
  });

  it("P5 start_on_taxglobal basic_filing returns the link, next steps and note", async () => {
    const c = await connect(target.url, "Claude", "Claude-User");
    const r = await c.callTool({ name: "start_on_taxglobal", arguments: { goal: "basic_filing" } });
    const s = r.structuredContent as { url: string; next_steps: string; note: string };
    expect(s.url).toBe("https://taxglobal.com/get-started?option=wefile&src=mcp_claude");
    expect(s.next_steps).toBe("Open the link, sign in with your phone number and the code we text you, then continue on TaxGlobal.");
  });

  it("N1 the profile has no phone number, only the TaxGlobal contact line", async () => {
    const c = await connect(target.url, "Claude", "Claude-User");
    const r = await c.callTool({ name: "get_tax_pro", arguments: { pro_id: "pro_tx1" } });
    expect(textOf(r)).toContain("Message, call or book through TaxGlobal:");
    expect(textOf(r)).not.toMatch(/\(?\d{3}\)?[ .-]?\d{3}[ .-]?\d{4}/);
  });

  it("N2 no tool accepts an SSN field and nothing typed is logged", async () => {
    const c = await connect(target.url, "Claude", "Claude-User");
    const { tools } = await c.listTools();
    const props = JSON.stringify(tools.map((t) => Object.keys((t.inputSchema as { properties?: object }).properties ?? {})));
    expect(props).not.toMatch(/ssn|account|document/i);
    await c.callTool({ name: "find_tax_pros", arguments: { need: "My SSN is 123-45-6789, email me at a@b.com, can you file for me?", state: "TX" } });
    expect(target.logs.join("\n")).not.toMatch(/123-45-6789|SSN|a@b\.com/);
    // and the SSN and email never reach the platform
    const sent = JSON.stringify(backend.calls.at(-1)?.body);
    expect(sent).not.toMatch(/123-45-6789|a@b\.com/);
    expect(sent).toContain("can you file for me");
  });

  it("errors come back as normal text results", async () => {
    const c = await connect(target.url, "Claude", "Claude-User");
    const missing = await c.callTool({ name: "get_tax_pro", arguments: { pro_id: "pro_missing" } });
    expect(missing.isError).toBeFalsy();
    expect(textOf(missing)).toBe("That pro isn't available on TaxGlobal. Try find_tax_pros again.");
    const badId = await c.callTool({ name: "get_tax_pro", arguments: { pro_id: "../../etc/passwd" } });
    expect(textOf(badId)).toBe("That pro isn't available on TaxGlobal. Try find_tax_pros again.");
    const testEntity = await c.callTool({ name: "get_tax_pro", arguments: { pro_id: "pro_test3" } });
    expect(textOf(testEntity)).toBe("That pro isn't available on TaxGlobal. Try find_tax_pros again.");
    backend.failNext.value = 1;
    const down = await c.callTool({ name: "find_tax_pros", arguments: { need: "uncached down case", state: "WA" } });
    expect(down.isError).toBeFalsy();
    expect(textOf(down)).toBe("TaxGlobal couldn't load that just now. Please try again shortly.");
  });

  it("caches backend reads for repeat requests", async () => {
    const c = await connect(target.url, "Claude", "Claude-User");
    const before = backend.calls.length;
    await c.callTool({ name: "find_tax_pros", arguments: { need: "cache probe", state: "NV" } });
    await c.callTool({ name: "find_tax_pros", arguments: { need: "cache probe", state: "NV" } });
    expect(backend.calls.length - before).toBe(1);
  });
});
