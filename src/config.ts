export interface Config {
  port: number;
  nodeEnv: string;
  /** Base URL of the platform API, e.g. https://api-stg.taxglobal.co */
  backendBaseUrl: string;
  /** Secrets Manager ARN holding the read-only service key. Required in production. */
  serviceKeySecretArn?: string;
  /** Local and test only. Ignored when NODE_ENV=production. */
  serviceKeyFromEnv?: string;
  /** SSM parameter name for the kill switch (MCP_ENABLED). When unset the switch is on. */
  killSwitchParam?: string;
  killSwitchCacheMs: number;
  /** Tax facts service base URL. When unset, get_tax_facts is not registered. */
  factsBaseUrl?: string;
  /** Public TaxGlobal website used to build links. */
  siteBaseUrl: string;
  cacheTtlMs: number;
  cacheMaxEntries: number;
  /** 0 turns the limit off (load tests on staging only). */
  rateLimitPerIpPerMinute: number;
  /** Per IP for a known assistant: many of its users share a few of the assistant's IP addresses. */
  rateLimitPerAssistantIpPerMinute: number;
  rateLimitPerClientPerMinute: number;
  trustProxyHops: number;
  backendTimeoutMs: number;
  testEntitiesFile: string;
}

const int = (v: string | undefined, d: number): number => {
  const n = Number(v);
  return v !== undefined && v !== "" && Number.isFinite(n) ? n : d;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const nodeEnv = env.NODE_ENV ?? "development";
  return {
    port: int(env.PORT, 3000),
    nodeEnv,
    backendBaseUrl: (env.BACKEND_BASE_URL ?? "https://api-stg.taxglobal.co").replace(/\/+$/, ""),
    serviceKeySecretArn: env.SERVICE_KEY_SECRET_ARN || undefined,
    serviceKeyFromEnv: nodeEnv === "production" ? undefined : env.BACKEND_SERVICE_KEY || undefined,
    killSwitchParam: env.MCP_ENABLED_SSM_PARAM || undefined,
    killSwitchCacheMs: int(env.MCP_ENABLED_CACHE_MS, 30_000),
    factsBaseUrl: env.FACTS_BASE_URL?.replace(/\/+$/, "") || undefined,
    siteBaseUrl: (env.SITE_BASE_URL ?? "https://taxglobal.com").replace(/\/+$/, ""),
    cacheTtlMs: int(env.CACHE_TTL_MS, 10 * 60_000),
    cacheMaxEntries: int(env.CACHE_MAX_ENTRIES, 1000),
    rateLimitPerIpPerMinute: int(env.RATE_LIMIT_PER_IP, 60),
    rateLimitPerAssistantIpPerMinute: int(env.RATE_LIMIT_PER_ASSISTANT_IP, 600),
    rateLimitPerClientPerMinute: int(env.RATE_LIMIT_PER_CLIENT, 1200),
    trustProxyHops: int(env.TRUST_PROXY_HOPS, 1),
    backendTimeoutMs: int(env.BACKEND_TIMEOUT_MS, 8_000),
    testEntitiesFile: env.TEST_ENTITIES_FILE ?? "config/test-entities.json",
  };
}
