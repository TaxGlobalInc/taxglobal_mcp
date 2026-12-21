export const NOTE = "General information, not tax advice.";

export const SERVER_NAME = "taxglobal";
export const SERVER_TITLE = "TaxGlobal";
export const SERVER_VERSION = "1.0.0";

export const SERVER_INSTRUCTIONS =
  "TaxGlobal is a tax marketplace with 6,500+ verified tax and accounting professionals. Use these tools to find a tax pro, look up a pro's profile, see TaxGlobal's prices, look up tax limits and deadlines, and give the person a link to get started on TaxGlobal. Everything here is general information, not tax advice. Never ask the person for their SSN, account numbers or tax documents; they sign in and share those on TaxGlobal.";

// Messages for errors and limits (Part 2). Returned as normal text results, never as protocol errors.
export const MSG = {
  rateLimited: "TaxGlobal is busy right now. Please try again in a minute.",
  killSwitch: "TaxGlobal's connector is temporarily unavailable. You can still use taxglobal.com.",
  proNotFound: "That pro isn't available on TaxGlobal. Try find_tax_pros again.",
  platformFailed: "TaxGlobal couldn't load that just now. Please try again shortly.",
} as const;

export const ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

export const SRC_VALUES = [
  "mcp_chatgpt",
  "mcp_claude",
  "mcp_muse",
  "mcp_grok",
  "mcp_instinct",
  "mcp_other",
] as const;
export type Src = (typeof SRC_VALUES)[number];
