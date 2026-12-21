// Structured JSON logs to stdout (CloudWatch via the awslogs driver).
// The record type has exactly the allowed fields, so nothing the person typed can be added by accident.
export interface ToolLog {
  tool: string;
  latency_ms: number;
  result_count: number;
  client_name: string;
  status: "ok" | "rate_limited" | "disabled" | "not_found" | "error" | "invalid";
  state?: string;
  goal?: string;
}

export type Sink = (line: string) => void;

export class Logger {
  private readonly seenClients = new Set<string>();
  constructor(private readonly sink: Sink = (l) => console.log(l)) {}

  tool(entry: ToolLog): void {
    const record: ToolLog & { ts: string; event: "tool_call" } = {
      event: "tool_call",
      ts: new Date().toISOString(),
      tool: entry.tool,
      latency_ms: entry.latency_ms,
      result_count: entry.result_count,
      client_name: entry.client_name,
      status: entry.status,
      ...(entry.state && /^[A-Z]{2}$/.test(entry.state) ? { state: entry.state } : {}),
      ...(entry.goal && /^(self_file|basic_filing|get_matched)$/.test(entry.goal) ? { goal: entry.goal } : {}),
    };
    this.sink(JSON.stringify(record));
  }

  /** Logs each distinct client name once (name only), so the src mapping can be checked. */
  clientSeen(clientName: string, src: string): void {
    if (this.seenClients.has(clientName)) return;
    this.seenClients.add(clientName);
    this.sink(JSON.stringify({ event: "client_seen", ts: new Date().toISOString(), client_name: clientName, src }));
  }

  error(message: string, detail?: { code?: string }): void {
    this.sink(JSON.stringify({ event: "error", ts: new Date().toISOString(), message, ...(detail?.code ? { code: detail.code } : {}) }));
  }

  distinctClients(): string[] {
    return [...this.seenClients];
  }
}
