import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { toPublicPro, toPublicProDetail, type PublicPro } from "../allowlist.js";
import { BackendError, type Backend } from "../backend.js";
import { TtlCache } from "../cache.js";
import { ANNOTATIONS, MSG, NOTE, type Src } from "../constants.js";
import type { Config } from "../config.js";
import type { KillSwitch } from "../killswitch.js";
import { seeMoreLink, startLink } from "../links.js";
import type { Logger, ToolLog } from "../logger.js";
import { pricesText, type Prices } from "../prices.js";
import { scrubText } from "../scrub.js";
import type { RateLimiter } from "../ratelimit.js";
import type { TestEntityFilter } from "../testEntities.js";

export interface Deps {
  config: Config;
  backend: Backend;
  prices: Prices;
  killSwitch: KillSwitch;
  ipLimiter: RateLimiter;
  /** Per-IP limit for calls from a known assistant (ChatGPT, Claude, Muse, Grok, Instinct), whose users share IPs. */
  assistantIpLimiter: RateLimiter;
  clientLimiter: RateLimiter;
  cache: TtlCache<unknown>;
  testEntities: TestEntityFilter;
  logger: Logger;
}

export interface RequestContext {
  ip: string;
  clientName: string;
  src: Src;
}

// Descriptions and titles are word for word from the product owner (SCRUM-656, 21 Dec update for the Claude directory;
// 22 Dec: start_on_taxglobal and its goal input reworded after OpenAI's scan).
// Do not reword them, or rename a tool, without the product owner's approval: a change during review means a new review.
export const DESCRIPTIONS = {
  find_tax_pros:
    "Find up to 3 verified tax professionals on TaxGlobal who fit what the person needs: their state or city and the kind of help (for example rental property, S-corp, small business, back taxes, an IRS letter). Returns each pro's public profile details and a link to get matched with them on TaxGlobal. Use this when someone asks for a CPA, accountant or tax preparer.",
  get_tax_pro:
    "Get the public profile of one tax professional on TaxGlobal: credentials, specialties, states served, rating and a short bio, with a link to get matched with them through TaxGlobal. Use this after find_tax_pros when the person wants to know more about a pro.",
  get_prices:
    "Get TaxGlobal's prices for doing your taxes: self-file with up to 30 minutes of free live help, Basic Filing done by a vetted tax pro for simple returns, or getting matched with a tax professional for free. Use this when someone asks what TaxGlobal costs or how it compares.",
  get_tax_facts:
    "Look up US federal tax figures and dates for a tax year, such as the standard deduction, tax brackets, retirement and HSA contribution limits, and filing deadlines. Each answer shows the tax year it applies to. Use this for factual questions about tax limits and dates, not for advice about someone's own situation.",
  start_on_taxglobal:
    "Get a link for the person to start on TaxGlobal with one of three options: self_file (they prepare and file their own return online), basic_filing (a vetted tax pro prepares and files a simple return for them) or get_matched (they are matched with a tax professional). Use this when someone wants to get started on TaxGlobal or asks for the link. The person signs in on TaxGlobal with their phone number and a texted code. This tool only returns a link; it doesn't create an account or charge anything.",
} as const;

export const TITLES = {
  find_tax_pros: "Find tax pros",
  get_tax_pro: "Get tax pro profile",
  get_prices: "Get TaxGlobal prices",
  get_tax_facts: "Get tax facts",
  start_on_taxglobal: "Start on TaxGlobal",
} as const;

type ToolName = keyof typeof TITLES;
// The title goes in annotations.title (what the Claude directory checks) and in the tool's own title field.
const meta = (name: ToolName) => ({
  title: TITLES[name],
  description: DESCRIPTIONS[name],
  annotations: { ...ANNOTATIONS, title: TITLES[name] },
});

const textResult = (text: string, structured?: Record<string, unknown>): CallToolResult => ({
  content: [{ type: "text", text }],
  ...(structured ? { structuredContent: structured } : {}),
});

const withNote = (text: string): string => `${text}\n${NOTE}`;

interface Outcome {
  result: CallToolResult;
  count: number;
  status?: ToolLog["status"];
}

export function registerTools(server: McpServer, d: Deps, ctx: RequestContext): void {
  const { config, backend } = d;

  // Kill switch, rate limits, errors as text, and the log line: the same for every tool.
  const run = async (
    tool: string,
    meta: { state?: string; goal?: string },
    fn: () => Promise<Outcome>,
  ): Promise<CallToolResult> => {
    const started = performance.now();
    const log = (status: ToolLog["status"], count: number) =>
      d.logger.tool({
        tool,
        latency_ms: Math.round(performance.now() - started),
        result_count: count,
        client_name: ctx.clientName,
        status,
        ...meta,
      });
    try {
      if (!(await d.killSwitch.isEnabled())) {
        log("disabled", 0);
        return textResult(MSG.killSwitch);
      }
      const ipLimiter = ctx.src === "mcp_other" ? d.ipLimiter : d.assistantIpLimiter;
      if (!ipLimiter.allow(ctx.ip) || !d.clientLimiter.allow(ctx.clientName)) {
        log("rate_limited", 0);
        return textResult(MSG.rateLimited);
      }
      const out = await fn();
      log(out.status ?? "ok", out.count);
      return out.result;
    } catch (e) {
      d.logger.error("tool failed", { code: e instanceof BackendError ? String(e.status ?? "backend") : "internal" });
      log("error", 0);
      return textResult(MSG.platformFailed);
    }
  };

  const cached = async <T>(key: string, load: () => Promise<T>): Promise<T> => {
    const hit = d.cache.get(key) as T | undefined;
    if (hit !== undefined) return hit;
    const value = await load();
    d.cache.set(key, value);
    return value;
  };

  // ---- find_tax_pros
  server.registerTool(
    "find_tax_pros",
    {
      ...meta("find_tax_pros"),
      inputSchema: {
        need: z.string().max(300).describe("What the person needs help with, in their words, e.g. 'S-corp taxes and payroll'."),
        state: z.string().regex(/^[A-Z]{2}$/).describe("Two-letter US state, if known.").optional(),
        city: z.string().max(80).optional(),
        for: z.enum(["individual", "business"]).optional(),
      },
    },
    async (args) =>
      run("find_tax_pros", { state: args.state }, async () => {
        const key = `find:${ctx.src}:${TtlCache.key(args)}`;
        const seeMore = seeMoreLink(config.siteBaseUrl, ctx.src);
        const pros = await cached<PublicPro[]>(key, async () => {
          // People paste personal details into chats. SSNs, emails, phone numbers and street addresses are removed from
          // the free text before it leaves the connector (the platform passes the need to its search model).
          const raw = await backend.matchPros({
            ...args,
            need: scrubText(args.need) || "tax help",
            ...(args.city ? { city: scrubText(args.city) } : {}),
          });
          return d.testEntities
            .clean(raw as Array<{ id?: unknown; name?: unknown; firm?: unknown }>)
            .map((p) => toPublicPro(p, config.siteBaseUrl, ctx.src))
            .filter((p): p is PublicPro => !!p)
            .slice(0, 3);
        });
        const structured = { pros, see_more_url: seeMore, note: NOTE };
        const text = pros.length
          ? withNote(
              [
                `Found ${pros.length} tax pro${pros.length === 1 ? "" : "s"} on TaxGlobal:`,
                ...pros.map(
                  (p, i) =>
                    `${i + 1}. ${p.name}${p.firm ? `, ${p.firm}` : ""}${p.location ? ` (${p.location})` : ""}. ID: ${p.id}` +
                    `${p.states_served?.length ? `. Serves: ${p.states_served.join(", ")}` : ""}` +
                    `${p.specialties?.length ? `. Specialties: ${p.specialties.join(", ")}` : ""}` +
                    `${p.rating ? `. Rating ${p.rating}${p.review_count ? ` (${p.review_count} reviews)` : ""}` : ""}` +
                    `${p.about ? `. About: ${p.about}` : ""}` +
                    `${p.profile_url ? `. ${p.profile_url}` : ""}`,
                ),
                `See more on TaxGlobal: ${seeMore}`,
              ].join("\n"),
            )
          : withNote(`No matching tax pros found right now. See more on TaxGlobal: ${seeMore}`);
        return { result: textResult(text, structured), count: pros.length };
      }),
  );

  // ---- get_tax_pro
  server.registerTool(
    "get_tax_pro",
    {
      ...meta("get_tax_pro"),
      inputSchema: { pro_id: z.string().max(200) },
    },
    async ({ pro_id }) =>
      run("get_tax_pro", {}, async () => {
        // The number alone ("12167") is accepted as well as the id shown in find_tax_pros ("pro_12167")
        pro_id = pro_id.trim();
        if (/^\d{1,12}$/.test(pro_id)) pro_id = `pro_${pro_id}`;
        if (!/^[A-Za-z0-9_-]{1,64}$/.test(pro_id)) {
          return { result: textResult(MSG.proNotFound), count: 0, status: "not_found" };
        }
        const key = `pro:${ctx.src}:${pro_id}`;
        const pro = await cached<PublicPro | null>(key, async () => {
          const raw = await backend.getPro(pro_id);
          if (raw === null) return null;
          if (d.testEntities.isTest(raw as { id?: unknown; name?: unknown; firm?: unknown })) return null;
          return toPublicProDetail(raw, config.siteBaseUrl, ctx.src) ?? null;
        });
        if (!pro) return { result: textResult(MSG.proNotFound), count: 0, status: "not_found" };
        const contact = `Message, call or book through TaxGlobal: ${pro.profile_url ?? config.siteBaseUrl}`;
        const structured = { ...pro, contact, note: NOTE };
        const text = withNote(
          [
            `${pro.name}${pro.firm ? `, ${pro.firm}` : ""}${pro.location ? ` (${pro.location})` : ""}`,
            pro.credentials?.length ? `Credentials: ${pro.credentials.join(", ")}` : "",
            pro.specialties?.length ? `Specialties: ${pro.specialties.join(", ")}` : "",
            pro.states_served?.length ? `States served: ${pro.states_served.join(", ")}` : "",
            pro.languages?.length ? `Languages: ${pro.languages.join(", ")}` : "",
            pro.rating ? `Rating: ${pro.rating}${pro.review_count ? ` (${pro.review_count} reviews)` : ""}` : "",
            pro.starting_price ? `Starting price: $${pro.starting_price}` : "",
            pro.about ? `About: ${pro.about}` : "",
            contact,
          ]
            .filter(Boolean)
            .join("\n"),
        );
        return { result: textResult(text, structured), count: 1 };
      }),
  );

  // ---- get_prices
  server.registerTool(
    "get_prices",
    meta("get_prices"),
    async () =>
      run("get_prices", {}, async () => ({
        result: textResult(pricesText(d.prices), d.prices as unknown as Record<string, unknown>),
        count: d.prices.options.length,
      })),
  );

  // ---- get_tax_facts (only when the facts service is configured)
  if (backend.getFacts) {
    const getFacts = backend.getFacts.bind(backend);
    server.registerTool(
      "get_tax_facts",
      {
        ...meta("get_tax_facts"),
        inputSchema: {
          topic: z.string().max(120).describe("e.g. 'standard deduction', '401(k) limit', 'filing deadline'."),
          tax_year: z.number().int().min(2024).max(2027).optional(),
          filing_status: z.enum(["single", "married_joint", "married_separate", "head_of_household"]).optional(),
        },
      },
      async (args) =>
        run("get_tax_facts", {}, async () => {
          const key = `facts:${TtlCache.key(args)}`;
          const res = await cached(key, () => getFacts(args));
          if (!res.found) {
            return {
              result: textResult(
                withNote(
                  "TaxGlobal doesn't have that figure or date yet. A tax pro can help: use find_tax_pros to find one on TaxGlobal.",
                ),
                { found: false, note: NOTE },
              ),
              count: 0,
            };
          }
          const data: Record<string, unknown> = { ...res.data, note: NOTE };
          delete data.found;
          const body = JSON.stringify(data).slice(0, 4000);
          return {
            result: textResult(
              withNote(`Tax year ${String(data.tax_year ?? "unknown")}, rule version ${String(data.rule_version ?? "unknown")}: ${body}`),
              data,
            ),
            count: 1,
          };
        }),
    );
  }

  // ---- start_on_taxglobal
  server.registerTool(
    "start_on_taxglobal",
    {
      ...meta("start_on_taxglobal"),
      inputSchema: {
        goal: z
          .enum(["self_file", "basic_filing", "get_matched"])
          .describe("Which option the person chose: self_file, basic_filing or get_matched. Use get_matched if they aren't sure."),
      },
    },
    async ({ goal }) =>
      run("start_on_taxglobal", { goal }, async () => {
        const url = startLink(config.siteBaseUrl, goal, ctx.src);
        const next_steps =
          "Open the link, sign in with your phone number and the code we text you, then continue on TaxGlobal.";
        return { result: textResult(withNote(`${next_steps}\n${url}`), { url, next_steps, note: NOTE }), count: 1 };
      }),
  );
}
