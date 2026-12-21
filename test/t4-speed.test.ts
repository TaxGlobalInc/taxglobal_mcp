// MCP-T4: speed. Default is a 5 second smoke run. The acceptance run is 10 requests a second for 5 minutes:
//   LOAD_SECONDS=300 LOAD_RPS=10 npx vitest run test/t4-speed.test.ts       (npm run test:load)
// Against a deployed staging server also set TARGET_URL, and set RATE_LIMIT_PER_IP=0 on that staging instance
// for the run, because one test machine is one IP and would hit the 60 per minute limit.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect, startMockBackend, startTarget, STATES, NEEDS, type MockBackend, type Target } from "./helpers.js";

let backend: MockBackend | undefined;
let target: Target | undefined;
let url = process.env.TARGET_URL ?? "";
beforeAll(async () => {
  if (url) return;
  backend = await startMockBackend();
  backend.latencyMs.value = 40;
  target = await startTarget(backend);
  url = target.url;
});
afterAll(async () => {
  await target?.close();
  await backend?.close();
});

const p95 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.max(0, Math.ceil(xs.length * 0.95) - 1)] ?? 0;

describe("MCP-T4", () => {
  it("p95 under 1 s for get_tax_pro, get_prices, get_tax_facts and under 2 s for find_tax_pros", async () => {
    const seconds = Number(process.env.LOAD_SECONDS ?? 5);
    const rps = Number(process.env.LOAD_RPS ?? 10);
    const c = await connect(url, "load-test");
    const times: Record<string, number[]> = { find_tax_pros: [], get_tax_pro: [], get_prices: [], get_tax_facts: [] };
    const pending: Promise<void>[] = [];
    const total = seconds * rps;
    const start = Date.now();
    for (let i = 0; i < total; i++) {
      const wait = start + (i * 1000) / rps - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      const which = i % 4;
      const [name, args] =
        which === 0
          ? ["find_tax_pros", { need: `${NEEDS[i % 5]} ${i}`, state: STATES[i % 10] }] // varied, so the cache does not hide the backend
          : which === 1
          ? ["get_tax_pro", { pro_id: `pro_tx${i}` }]
          : which === 2
          ? ["get_prices", {}]
          : ["get_tax_facts", { topic: `standard deduction ${i}`, tax_year: 2026 }];
      pending.push(
        (async () => {
          const t0 = performance.now();
          const r = await c.callTool({ name: name as string, arguments: args as Record<string, unknown> });
          times[name as string]!.push(performance.now() - t0);
          expect(r.isError).toBeFalsy();
        })(),
      );
    }
    await Promise.all(pending);
    const report = Object.fromEntries(Object.entries(times).map(([k, v]) => [k, { n: v.length, p95_ms: Math.round(p95(v)) }]));
    console.log("MCP-T4", JSON.stringify(report));
    expect(p95(times.find_tax_pros!)).toBeLessThan(2000);
    for (const k of ["get_tax_pro", "get_prices", "get_tax_facts"]) expect(p95(times[k]!)).toBeLessThan(1000);
  }, 700_000);
});
