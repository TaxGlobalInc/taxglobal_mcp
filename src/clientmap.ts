import type { Src } from "./constants.js";

const MAX_NAME = 64;

/** Keeps a client name short and printable so it is safe to log and use as a rate-limit key. */
export function cleanClientName(raw: string | undefined | null): string {
  const s = String(raw ?? "")
    .replace(/[^\w .\-/@+]/g, "")
    .trim()
    .slice(0, MAX_NAME);
  return s || "unknown";
}

// First guess at the mapping. Confirm with the names logged during testing (client_seen events), then adjust here.
// Cursor is deliberately not mapped to Grok: people also use Cursor itself.
const RULES: Array<[RegExp, Src]> = [
  [/chatgpt|openai/i, "mcp_chatgpt"],
  [/claude|anthropic/i, "mcp_claude"],
  [/\bmuse\b|meta/i, "mcp_muse"],
  [/grok|\bxai\b/i, "mcp_grok"],
  [/instinct/i, "mcp_instinct"],
];

export function srcForClient(clientName: string): Src {
  for (const [re, src] of RULES) if (re.test(clientName)) return src;
  return "mcp_other";
}
