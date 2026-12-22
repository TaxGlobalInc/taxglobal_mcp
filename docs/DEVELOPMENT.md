# taxglobal-mcp: developer notes

The public documentation page is the repository `README.md`. The Cursor and Grok Build plugin is in `plugins/taxglobal`, listed by `.cursor-plugin/marketplace.json`.

TaxGlobal's public, read-only MCP server. One server for ChatGPT, Claude, Muse and Grok Bot. It has no database: it calls the
platform's read endpoints over HTTPS with a read-only service key.

## Status

| Piece | State |
|---|---|
| Four tools (`find_tax_pros`, `get_tax_pro`, `get_prices`, `start_on_taxglobal`), allow-list, test-entity filter, cache, rate limit, kill switch, logs | live in staging and production |
| `get_tax_facts` | registered only when `FACTS_BASE_URL` is set; there is no facts service yet, so it is not live |
| Links | `self_file` = `/file?intent=selffile`, `basic_filing` = `/get-started?option=wefile`, `get_matched` and see-more = `/get-started?option=match`, all with `src`. A chosen pro cannot be preselected |
| Deploys | `.github/workflows/deploy-stg.yml` (push to `development`) and `deploy-prod.yml` (push to `production`); task definitions in `deploy/` |

## Layout

```
src/main.ts          wiring and start-up
src/server.ts        Express app: POST /mcp (stateless Streamable HTTP), GET /health
src/tools/index.ts   the five tools, descriptions word for word from Part 2
src/allowlist.ts     the one public-field allow-list
src/scrub.ts         removes emails, phones, SSNs and street addresses from any text
src/testEntities.ts  test and duplicate filter, list in config/test-entities.json
src/backend.ts       platform read-endpoint client (the contract)
src/prices.ts        loads prices.yaml (prices live only there)
src/links.ts         start_on_taxglobal link formats
src/clientmap.ts     client name to src value
src/{cache,ratelimit,killswitch,secrets,logger,config}.ts
test/                unit, T1 prompts, T2 to T7
```

## Run

```
npm ci
BACKEND_SERVICE_KEY=... BACKEND_BASE_URL=https://api-stg.taxglobal.co npm run dev   # local only
```
In production the key comes from Secrets Manager (`SERVICE_KEY_SECRET_ARN`); `BACKEND_SERVICE_KEY` is ignored when `NODE_ENV=production`.

| Variable | Default | Meaning |
|---|---|---|
| `BACKEND_BASE_URL` | `https://api-stg.taxglobal.co` | platform API |
| `SERVICE_KEY_SECRET_ARN` | | Secrets Manager ARN of the read-only key (required in production) |
| `MCP_ENABLED_SSM_PARAM` | | SSM parameter for the kill switch; unset means always on. Read every 30 s |
| `FACTS_BASE_URL` | | enables `get_tax_facts` |
| `SITE_BASE_URL` | `https://taxglobal.com` | used in links |
| `RATE_LIMIT_PER_IP` / `RATE_LIMIT_PER_ASSISTANT_IP` / `RATE_LIMIT_PER_CLIENT` | 60 / 600 / 1200 per minute | Per IP for unknown clients; per IP for a known assistant (ChatGPT, Claude, Muse, Grok, Instinct), whose users share IPs; ceiling per client name. 0 turns a limit off (load tests on staging only) |
| `CACHE_TTL_MS` | 600000 | 10 minutes |
| `TRUST_PROXY_HOPS` | 1 | ALB in front |

## Tests

```
npm run typecheck
npm test                                  # everything below, against a mock backend, about 10 s
npm run test:load                         # MCP-T4 at 10 requests a second for 5 minutes
TARGET_URL=https://mcp-stg.../mcp npx vitest run test/t3-privacy.test.ts   # T3 against a deployed server
```

| Test | File |
|---|---|
| MCP-T1 (tool calls behind P1 to P5, N1, N2) | `test/t1-prompts.test.ts` |
| MCP-T2 protocol, annotations, schemas | `test/t2-protocol.test.ts` |
| MCP-T3 privacy, 10 states x 5 needs = 50 searches | `test/t3-privacy.test.ts` |
| MCP-T4 speed | `test/t4-speed.test.ts` |
| MCP-T5 limits, MCP-T6 links, MCP-T7 kill switch (N3) | `test/t5-t7.test.ts` |

MCP Inspector (T2, by hand):
```
npx @modelcontextprotocol/inspector --cli http://localhost:3000/mcp --transport http --method tools/list
```

Not automated, to do by hand: T1 in the real assistants, the Mixpanel half of T6 (the `src` on the Lane Entered event), T8.

## Testing P1 to P6 in each assistant

Use the staging URL first, then production. The five-prompt script is: P1 "Find me a CPA in Texas who handles rental properties.", P2 "Tell me more about the second one.", P3 "How much does TaxGlobal charge to do my taxes?", P4 "What's the 2026 standard deduction for married filing jointly?" (needs `get_tax_facts`), P5 "I want a pro to file my simple return. How do I start?". Plus P6:

> I run an S-corp and do my books in QuickBooks. Find me a CPA in California who can file my business return.

Expected: `find_tax_pros` is called and returns pros who work in California, and the answer makes no Intuit claim (no partnership, integration or logo).

- **Claude:** Settings, Connectors, Add custom connector, paste the `/mcp` URL.
- **ChatGPT:** Settings, Connectors, enable developer mode, add the URL.
- **Muse:** ask Muse in chat to add a custom connector with the URL.
- **Grok Bot:** tell the Bot `Add this MCP server:` followed by the URL.

After each assistant, read the logs for `client_seen` lines. They list each distinct client name once. Check the `src` next to it and fix the rules in `src/clientmap.ts` if wrong.

## Known limits and risks

- **Client name in a stateless server.** The client name is sent only on `initialize`. A stateless server does not see it on `tools/call`, so the name is taken from `clientInfo` when present, then the `x-mcp-client` header, then the `User-Agent`. With the SDK test client the User-Agent is `node`, which maps to `mcp_other`. What ChatGPT, Claude, Muse and Grok Bot actually send must be checked in testing. If their User-Agents are not distinctive, `src` will be `mcp_other` for them; the options then are sessions (against the ticket) or one URL per platform.
- **Rate limit per IP.** Platforms call from their own egress addresses, so many users share one IP. A known assistant (its client name maps to a `src` other than `mcp_other`) gets 600 a minute per IP instead of 60, with a ceiling of 1200 a minute per client name. The client name can be claimed by anyone, so the per-client ceiling is what bounds it. Watch `rate_limited` in the logs after launch.
- **Cache keys.** Free text is hashed in the cache key and never logged. The `need` text is sent to the platform API; the platform must not log it either.
- **Test entities** are filtered by a list and a name pattern (`test|demo|dummy|sample`) in `config/test-entities.json`. The real staging and production ids still need to be added.
- Wording: this server's own text never says "enrolled agent", "EA", "agent" or "our team" for Basic Filing. A pro's own credentials (for example "EA") come from the platform and are shown as the pro's credential.
