// Client for the platform's read endpoints. HTTPS only, read-only service key,
// no database connection of any kind.
import type { Config } from "./config.js";
import type { KeyProvider } from "./secrets.js";

export class BackendError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

export interface MatchInput {
  need: string;
  state?: string;
  city?: string;
  language?: string;
  remote_ok?: boolean;
  for?: "individual" | "business";
}

export interface FactsInput {
  topic: string;
  tax_year?: number;
  filing_status?: string;
}

export type FactsResult = { found: false } | { found: true; data: Record<string, unknown> };

export interface Backend {
  matchPros(input: MatchInput): Promise<unknown[]>;
  /** null when the pro does not exist (HTTP 404). */
  getPro(id: string): Promise<unknown | null>;
  getFacts?(input: FactsInput): Promise<FactsResult>;
}

export class HttpBackend implements Backend {
  constructor(
    private readonly config: Config,
    private readonly keyProvider: KeyProvider,
    private readonly fetchFn: typeof fetch = fetch,
  ) {
    if (config.factsBaseUrl) this.getFacts = (i) => this.facts(i);
  }

  getFacts?: (input: FactsInput) => Promise<FactsResult>;

  private async call(url: string, init: RequestInit = {}): Promise<Response> {
    const key = await this.keyProvider();
    if (!key) throw new BackendError("no service key configured");
    try {
      return await this.fetchFn(url, {
        ...init,
        headers: {
          accept: "application/json",
          "user-agent": "taxglobal-mcp/1.0",
          "x-api-key": key,
          ...(init.body ? { "content-type": "application/json" } : {}),
        },
        signal: AbortSignal.timeout(this.config.backendTimeoutMs),
      });
    } catch (e) {
      throw new BackendError(`request failed: ${(e as Error).name}`);
    }
  }

  async matchPros(input: MatchInput): Promise<unknown[]> {
    const res = await this.call(`${this.config.backendBaseUrl}/v2/connector/providers/match`, {
      method: "POST",
      body: JSON.stringify({
        need: input.need,
        state: input.state,
        city: input.city,
        language: input.language,
        remoteOk: input.remote_ok ?? true,
        for: input.for,
      }),
    });
    if (!res.ok) throw new BackendError(`match failed`, res.status);
    const body = (await res.json()) as { items?: unknown[] };
    return Array.isArray(body.items) ? body.items : [];
  }

  async getPro(id: string): Promise<unknown | null> {
    const res = await this.call(`${this.config.backendBaseUrl}/v2/connector/providers/${encodeURIComponent(id)}`);
    if (res.status === 404) return null;
    if (!res.ok) throw new BackendError(`profile failed`, res.status);
    return await res.json();
  }

  private async facts(input: FactsInput): Promise<FactsResult> {
    const q = new URLSearchParams({ topic: input.topic });
    if (input.tax_year !== undefined) q.set("tax_year", String(input.tax_year));
    if (input.filing_status) q.set("filing_status", input.filing_status);
    const res = await this.call(`${this.config.factsBaseUrl}/facts?${q.toString()}`);
    if (res.status === 404) return { found: false };
    if (!res.ok) throw new BackendError(`facts failed`, res.status);
    const data = (await res.json()) as Record<string, unknown>;
    if (!data || typeof data !== "object" || data.found === false) return { found: false };
    return { found: true, data };
  }
}
