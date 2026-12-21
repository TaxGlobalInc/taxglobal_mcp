// MCP-T3: 50 automated searches (10 states x 5 needs). No phone, email, street address, SSN pattern or test/duplicate id.
// Set TARGET_URL (and optionally TARGET_UA) to run the same checks against a deployed staging server.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect, NEEDS, startMockBackend, startTarget, STATES, TEST_ENTITY_IDS, type MockBackend, type Target } from "./helpers.js";

let backend: MockBackend | undefined;
let target: Target | undefined;
let url = process.env.TARGET_URL ?? "";
beforeAll(async () => {
  if (url) return;
  backend = await startMockBackend();
  target = await startTarget(backend);
  url = target.url;
});
afterAll(async () => {
  await target?.close();
  await backend?.close();
});

const PHONE = /(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/;
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const SSN = /\b\d{3}-\d{2}-\d{4}\b/;
const STREET = /\b\d{1,6}\s+(?:[A-Za-z0-9.'-]+\s+){0,4}(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Drive|Dr|Lane|Ln|Court|Ct|Way|Suite|Ste)\b/i;
const BANNED_NAMES = /zendes|ann'?s entity/i;

describe("MCP-T3", () => {
  it("50 searches leak nothing and never return a test or duplicate entity", async () => {
    const c = await connect(url, "privacy-test");
    let searches = 0;
    for (const state of STATES) {
      for (const need of NEEDS) {
        const r = await c.callTool({ name: "find_tax_pros", arguments: { need, state } });
        searches += 1;
        const json = JSON.stringify(r);
        for (const re of [PHONE, EMAIL, SSN, STREET, BANNED_NAMES]) expect(json, `${state}/${need}: ${re}`).not.toMatch(re);
        for (const id of TEST_ENTITY_IDS) expect(json).not.toContain(`"${id}"`);
        const pros = (r.structuredContent as { pros: Array<{ id: string; name: string; firm?: string }> }).pros;
        expect(pros.length).toBeLessThanOrEqual(3);
        expect(new Set(pros.map((p) => `${p.name}|${p.firm}`)).size).toBe(pros.length);
        // profile of each pro, too
        for (const p of pros.slice(0, 1)) {
          const d = await c.callTool({ name: "get_tax_pro", arguments: { pro_id: p.id } });
          for (const re of [PHONE, EMAIL, SSN, STREET]) expect(JSON.stringify(d)).not.toMatch(re);
        }
      }
    }
    expect(searches).toBe(50);
  });
});
