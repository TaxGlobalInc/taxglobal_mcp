import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import express from "express";
import { HttpBackend } from "../src/backend.js";
import { TtlCache } from "../src/cache.js";
import { loadConfig, type Config } from "../src/config.js";
import { StaticSwitch, type KillSwitch } from "../src/killswitch.js";
import { Logger } from "../src/logger.js";
import { loadPrices } from "../src/prices.js";
import { RateLimiter } from "../src/ratelimit.js";
import { createApp } from "../src/server.js";
import { TestEntityFilter } from "../src/testEntities.js";

export const TEST_KEY = "test-key";
export const STATES = ["TX", "CA", "NY", "FL", "WA", "IL", "GA", "AZ", "CO", "NC"];
export const NEEDS = ["rental property", "S-corp taxes and payroll", "small business", "back taxes", "an IRS letter"];

// Deliberately dirty backend: it returns phone numbers, emails, street addresses, SSN-like text, client data,
// test entities and duplicates, so the tests prove the connector strips them.
export const TEST_ENTITY_IDS = ["pro_test1", "pro_test2", "pro_test3", "pro_ann"];

function dirtyPro(state: string, i: number, extra: Record<string, unknown> = {}) {
  return {
    id: `pro_${state.toLowerCase()}${i}`,
    name: `Alex Morgan ${state}${i}, CPA`,
    firm: `Morgan ${state}${i} Tax & Advisory`,
    credentials: ["CPA"],
    city: "Austin",
    state,
    remote: true,
    specialties: ["Rental property", "Small business"],
    languages: ["English", "Spanish"],
    verified: true,
    rating: 4.87,
    reviewCount: 37,
    profilePath: `/profile/user/${state.toLowerCase()}${i}`,
    about: `Call me on (512) 555-0187 or 512-555-0188, email alex${i}@example.com, visit 1200 Congress Avenue, Austin. SSN 123-45-6789 never needed. ${"I help landlords and owners. ".repeat(40)}`,
    statesServed: [state, "OK"],
    industries: ["Real estate"],
    startingPrice: 250,
    // fields that must never come through
    phone: "+1 512 555 0187",
    email: `alex${i}@example.com`,
    addressLineOne: "1200 Congress Avenue",
    addressLineTwo: "Suite 400",
    zipCode: "78701",
    secondaryEmail: "private@example.com",
    streamId: "stream-secret",
    calendlyUsername: "alex-private",
    clients: [{ name: "Jane Client", ssn: "987-65-4321" }],
    ...extra,
  };
}

export interface MockBackend {
  url: string;
  close(): Promise<void>;
  calls: Array<{ path: string; body?: unknown }>;
  failNext: { value: number };
  latencyMs: { value: number };
}

export async function startMockBackend(withFacts = true): Promise<MockBackend> {
  const app = express();
  app.use(express.json());
  const calls: MockBackend["calls"] = [];
  const failNext = { value: 0 };
  const latencyMs = { value: 0 };

  app.use(async (req, res, next) => {
    if (req.header("x-api-key") !== TEST_KEY) return void res.status(401).json({ error: "bad key" });
    calls.push({ path: req.path, body: req.body });
    if (latencyMs.value) await new Promise((r) => setTimeout(r, latencyMs.value));
    if (failNext.value > 0) {
      failNext.value -= 1;
      return void res.status(503).json({ error: "down" });
    }
    next();
  });

  app.post("/v2/connector/providers/match", (req, res) => {
    const state = String(req.body.state ?? "TX");
    res.json({
      items: [
        dirtyPro(state, 1),
        dirtyPro(state, 99, { id: "pro_test1", name: "Zendes Corporation", firm: "Zendes Corporation" }),
        dirtyPro(state, 98, { id: "pro_test2", name: "Zendes Corporation", firm: "Zendes Corporation" }),
        dirtyPro(state, 97, { id: "pro_ann", name: "Ann's Entity", firm: "Ann's Entity" }),
        dirtyPro(state, 2),
        dirtyPro(state, 2, { id: `pro_${state.toLowerCase()}2b` }), // duplicate of the one above (same name and firm)
        dirtyPro(state, 3),
        dirtyPro(state, 4),
      ],
    });
  });

  app.get("/v2/connector/providers/:id", (req, res) => {
    const id = req.params.id;
    if (id === "pro_missing") return void res.status(404).json({});
    if (id === "pro_test3") return void res.json(dirtyPro("TX", 5, { id, name: "Zendes Corporation" }));
    res.json(dirtyPro("TX", 1, { id }));
  });

  if (withFacts) {
    app.get("/facts", (req, res) => {
      if (req.query.topic === "unknown topic") return void res.json({ found: false });
      res.json({
        found: true,
        topic: req.query.topic,
        tax_year: Number(req.query.tax_year ?? 2026),
        rule_version: "rules-2026-11",
        value: 32200,
        filing_status: req.query.filing_status ?? null,
      });
    });
  }

  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { url, calls, failNext, latencyMs, close: () => new Promise((r) => server.close(() => r())) };
}

export interface Target {
  url: string;
  logs: string[];
  killSwitch: StaticSwitch;
  logger: Logger;
  close(): Promise<void>;
}

export async function startTarget(
  backend: MockBackend,
  opts: { facts?: boolean; env?: Record<string, string>; killSwitch?: KillSwitch } = {},
): Promise<Target> {
  const env: Record<string, string> = {
    BACKEND_BASE_URL: backend.url,
    BACKEND_SERVICE_KEY: TEST_KEY,
    RATE_LIMIT_PER_IP: "0",
    RATE_LIMIT_PER_ASSISTANT_IP: "0",
    RATE_LIMIT_PER_CLIENT: "0",
    ...(opts.facts === false ? {} : { FACTS_BASE_URL: backend.url }),
    ...opts.env,
  };
  const config: Config = loadConfig(env as NodeJS.ProcessEnv);
  const logs: string[] = [];
  const logger = new Logger((l) => logs.push(l));
  const killSwitch = new StaticSwitch(true);
  const app = createApp({
    config,
    backend: new HttpBackend(config, async () => config.serviceKeyFromEnv),
    prices: loadPrices(),
    killSwitch: opts.killSwitch ?? killSwitch,
    ipLimiter: new RateLimiter(config.rateLimitPerIpPerMinute),
    assistantIpLimiter: new RateLimiter(config.rateLimitPerAssistantIpPerMinute),
    clientLimiter: new RateLimiter(config.rateLimitPerClientPerMinute),
    cache: new TtlCache(config.cacheTtlMs, config.cacheMaxEntries),
    testEntities: TestEntityFilter.fromFile("config/test-entities.json"),
    logger,
  });
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
  return { url, logs, killSwitch, logger, close: () => new Promise((r) => server.close(() => r())) };
}

/** An MCP client. `userAgent` stands in for what a real assistant sends, because the server is stateless. */
export async function connect(url: string, clientName = "test-client", userAgent?: string): Promise<Client> {
  const client = new Client({ name: clientName, version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(url), {
    requestInit: userAgent ? { headers: { "user-agent": userAgent } } : undefined,
  });
  await client.connect(transport);
  return client;
}

export function textOf(result: unknown): string {
  const c = ((result as { content?: unknown }).content as Array<{ type: string; text?: string }>) ?? [];
  return c.map((x) => x.text ?? "").join("\n");
}
