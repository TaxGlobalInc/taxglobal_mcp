import { GetParameterCommand, SSMClient } from "@aws-sdk/client-ssm";

export interface KillSwitch {
  isEnabled(): Promise<boolean>;
}

/** Always on. Used when no SSM parameter is configured (local runs and tests). */
export class StaticSwitch implements KillSwitch {
  constructor(public enabled = true) {}
  async isEnabled(): Promise<boolean> {
    return this.enabled;
  }
}

/** MCP_ENABLED in SSM Parameter Store, cached (30 s by default). On a read failure the last known value is kept. */
export class SsmKillSwitch implements KillSwitch {
  private value = true;
  private fetchedAt = 0;
  private inflight?: Promise<void>;
  constructor(
    private readonly parameterName: string,
    private readonly cacheMs: number,
    private readonly client: Pick<SSMClient, "send"> = new SSMClient({}),
    private readonly now: () => number = Date.now,
    private readonly onError: (msg: string) => void = () => {},
  ) {}

  async isEnabled(): Promise<boolean> {
    if (this.now() - this.fetchedAt >= this.cacheMs) {
      this.inflight ??= this.refresh().finally(() => {
        this.inflight = undefined;
      });
      await this.inflight;
    }
    return this.value;
  }

  private async refresh(): Promise<void> {
    try {
      const out = await this.client.send(new GetParameterCommand({ Name: this.parameterName }));
      const raw = String(out.Parameter?.Value ?? "").trim().toLowerCase();
      this.value = !["false", "0", "off", "no"].includes(raw);
    } catch {
      this.onError("kill switch read failed; keeping last value");
    }
    this.fetchedAt = this.now();
  }
}
