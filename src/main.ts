import { HttpBackend } from "./backend.js";
import { TtlCache } from "./cache.js";
import { loadConfig } from "./config.js";
import { SsmKillSwitch, StaticSwitch, type KillSwitch } from "./killswitch.js";
import { Logger } from "./logger.js";
import { loadPrices } from "./prices.js";
import { RateLimiter } from "./ratelimit.js";
import { makeKeyProvider } from "./secrets.js";
import { createApp } from "./server.js";
import { TestEntityFilter } from "./testEntities.js";

const config = loadConfig();
if (config.nodeEnv === "production" && !config.serviceKeySecretArn) {
  throw new Error("SERVICE_KEY_SECRET_ARN is required in production");
}

const logger = new Logger();
const killSwitch: KillSwitch = config.killSwitchParam
  ? new SsmKillSwitch(config.killSwitchParam, config.killSwitchCacheMs, undefined, Date.now, (m) => logger.error(m))
  : new StaticSwitch(true);

const app = createApp({
  config,
  backend: new HttpBackend(config, makeKeyProvider(config)),
  prices: loadPrices(),
  killSwitch,
  ipLimiter: new RateLimiter(config.rateLimitPerIpPerMinute),
  assistantIpLimiter: new RateLimiter(config.rateLimitPerAssistantIpPerMinute),
  clientLimiter: new RateLimiter(config.rateLimitPerClientPerMinute),
  cache: new TtlCache(config.cacheTtlMs, config.cacheMaxEntries),
  testEntities: TestEntityFilter.fromFile(config.testEntitiesFile),
  logger,
});

app.listen(config.port, () => {
  console.log(JSON.stringify({ event: "started", port: config.port, facts: Boolean(config.factsBaseUrl) }));
});
