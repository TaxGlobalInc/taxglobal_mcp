import { GetSecretValueCommand, SecretsManagerClient } from "@aws-sdk/client-secrets-manager";
import type { Config } from "./config.js";

export type KeyProvider = () => Promise<string | undefined>;

/**
 * The read-only service key. In production it is read from Secrets Manager by ARN (never from env).
 * The secret may be a plain string or JSON with an "api_key" field. Cached for 5 minutes.
 */
export function makeKeyProvider(config: Config, client: Pick<SecretsManagerClient, "send"> = new SecretsManagerClient({})): KeyProvider {
  if (config.serviceKeyFromEnv) {
    const k = config.serviceKeyFromEnv;
    return async () => k;
  }
  const arn = config.serviceKeySecretArn;
  if (!arn) return async () => undefined;
  let cached: { value: string; at: number } | undefined;
  return async () => {
    if (cached && Date.now() - cached.at < 5 * 60_000) return cached.value;
    const out = await client.send(new GetSecretValueCommand({ SecretId: arn }));
    const raw = (out.SecretString ?? "").trim();
    let value = raw;
    if (raw.startsWith("{")) {
      try {
        value = String((JSON.parse(raw) as { api_key?: string }).api_key ?? "");
      } catch {
        value = "";
      }
    }
    if (!value) throw new Error("service key secret is empty");
    cached = { value, at: Date.now() };
    return value;
  };
}
