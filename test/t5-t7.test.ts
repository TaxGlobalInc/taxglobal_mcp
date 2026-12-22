// MCP-T5 limits, MCP-T6 links, MCP-T7 kill switch.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect, startMockBackend, startTarget, textOf, type MockBackend } from "./helpers.js";

let backend: MockBackend;
beforeAll(async () => {
  backend = await startMockBackend();
});
afterAll(async () => {
  await backend.close();
});

const BUSY = "TaxGlobal is busy right now. Please try again in a minute.";
const OFF = "TaxGlobal's connector is temporarily unavailable. You can still use taxglobal.com.";

describe("MCP-T5 limits", () => {
  it("over the per-IP limit returns the friendly text, not an error", async () => {
    const t = await startTarget(backend, { env: { RATE_LIMIT_PER_IP: "5" } });
    const c = await connect(t.url, "limit-test");
    const texts: string[] = [];
    for (let i = 0; i < 8; i++) {
      const r = await c.callTool({ name: "get_prices", arguments: {} });
      expect(r.isError).toBeFalsy();
      texts.push(textOf(r));
    }
    expect(texts.slice(0, 5).every((x) => x !== BUSY)).toBe(true);
    expect(texts.slice(5)).toEqual([BUSY, BUSY, BUSY]);
    await t.close();
  });

  it("a known assistant gets its own, higher per-IP limit (its users share IPs)", async () => {
    const t = await startTarget(backend, { env: { RATE_LIMIT_PER_IP: "2", RATE_LIMIT_PER_ASSISTANT_IP: "6" } });
    const claude = await connect(t.url, "claude-ai", "Claude-User");
    const out: string[] = [];
    for (let i = 0; i < 8; i++) out.push(textOf(await claude.callTool({ name: "get_prices", arguments: {} })));
    expect(out.slice(0, 6).every((x) => x !== BUSY)).toBe(true);
    expect(out.slice(6)).toEqual([BUSY, BUSY]);
    // an unknown client from the same IP still has the normal limit
    const other = await connect(t.url, "limit-test");
    const o: string[] = [];
    for (let i = 0; i < 3; i++) o.push(textOf(await other.callTool({ name: "get_prices", arguments: {} })));
    expect(o).toEqual([expect.not.stringContaining("busy"), expect.not.stringContaining("busy"), BUSY]);
    await t.close();
  });

  it("a ceiling per client name applies across IPs", async () => {
    const t = await startTarget(backend, { env: { RATE_LIMIT_PER_CLIENT: "3" } });
    const c = await connect(t.url, "same-client", "SameClient/1.0");
    const out: string[] = [];
    for (let i = 0; i < 5; i++) out.push(textOf(await c.callTool({ name: "get_prices", arguments: {} })));
    expect(out.filter((x) => x === BUSY).length).toBe(2);
    await t.close();
  });
});

describe("MCP-T6 links", () => {
  const cases: Array<[string, string, string]> = [
    ["ChatGPT", "openai-mcp/1.0", "mcp_chatgpt"],
    ["Claude", "Claude-User", "mcp_claude"],
    ["Muse", "Muse-Connector/1.0", "mcp_muse"],
    ["grok-bot", "GrokBot/1.0", "mcp_grok"],
    ["Instinct", "instinct-agent", "mcp_instinct"],
    ["something-else", "curl/8", "mcp_other"],
  ];

  it("each goal gives the right lane link, and src comes from the client", async () => {
    const t = await startTarget(backend);
    for (const [name, ua, src] of cases) {
      const c = await connect(t.url, name, ua);
      const self = (await c.callTool({ name: "start_on_taxglobal", arguments: { goal: "self_file" } })).structuredContent as { url: string };
      expect(self.url).toBe(`https://taxglobal.com/file?intent=selffile&src=${src}`);
      const basic = (await c.callTool({ name: "start_on_taxglobal", arguments: { goal: "basic_filing" } })).structuredContent as { url: string };
      expect(basic.url).toBe(`https://taxglobal.com/get-started?option=wefile&src=${src}`);
      const matched = (await c.callTool({ name: "start_on_taxglobal", arguments: { goal: "get_matched" } })).structuredContent as { url: string };
      expect(matched.url).toBe(`https://taxglobal.com/get-started?option=match&src=${src}`);
    }
    // pro_id is no longer an input (21 Dec). A client that still sends it never gets anything from it into the link.
    const c = await connect(t.url, "Claude", "Claude-User");
    const m = await c.callTool({ name: "start_on_taxglobal", arguments: { goal: "get_matched", pro_id: "x&evil=1" } });
    expect(JSON.stringify(m)).not.toContain("evil");
    await t.close();
  });

  it("logs each distinct client name once, name only", async () => {
    const t = await startTarget(backend);
    const a = await connect(t.url, "Claude", "Claude-User");
    await a.callTool({ name: "get_prices", arguments: {} });
    await a.callTool({ name: "get_prices", arguments: {} });
    const seen = t.logs.map((l) => JSON.parse(l)).filter((r) => r.event === "client_seen");
    expect(seen.map((r) => r.client_name).filter((n) => n === "Claude-User").length).toBe(1);
    expect(seen.every((r) => Object.keys(r).sort().join() === "client_name,event,src,ts")).toBe(true);
    await t.close();
  });
});

describe("MCP-T7 kill switch", () => {
  it("every tool returns the unavailable text when MCP_ENABLED is off, and recovers", async () => {
    const t = await startTarget(backend);
    const c = await connect(t.url, "kill-test");
    const calls: Array<[string, Record<string, unknown>]> = [
      ["find_tax_pros", { need: "x" }],
      ["get_tax_pro", { pro_id: "pro_tx1" }],
      ["get_prices", {}],
      ["get_tax_facts", { topic: "standard deduction" }],
      ["start_on_taxglobal", { goal: "self_file" }],
    ];
    t.killSwitch.enabled = false;
    for (const [name, args] of calls) {
      const r = await c.callTool({ name, arguments: args });
      expect(r.isError).toBeFalsy();
      expect(textOf(r)).toBe(OFF);
    }
    const before = backend.calls.length;
    await c.callTool({ name: "find_tax_pros", arguments: { need: "x" } });
    expect(backend.calls.length).toBe(before); // nothing reaches the platform while off
    t.killSwitch.enabled = true;
    expect(textOf(await c.callTool({ name: "get_prices", arguments: {} }))).not.toBe(OFF);
    await t.close();
  });
});
