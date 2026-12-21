# TaxGlobal connector for AI assistants

**TaxGlobal's public connector lets an AI assistant find a verified tax professional, show TaxGlobal's prices and hand you a link to
start on TaxGlobal.** Ask your assistant "find me a CPA in Texas who handles rental properties" and it answers with TaxGlobal's
matches. You sign in and continue on TaxGlobal; the connector never asks for personal or tax information.

- **Address:** `https://mcp.taxglobal.com/mcp` (MCP, Streamable HTTP)
- **Access:** none needed. No account, sign-in, key or payment. Read-only.
- **Everything is general information, not tax advice.**

## Add it to your assistant

| Assistant | How |
|---|---|
| Claude | Settings, Connectors, Add custom connector, paste the address |
| ChatGPT | Settings, Connectors, turn on developer mode, add the address |
| Muse | Ask Muse in chat to add a custom connector with the address |
| Grok Bot | Tell your Bot: `Add this MCP server:` followed by the address |
| Cursor and Grok Build | Install the **taxglobal** plugin from this repository (`plugins/taxglobal`), or add the address as an MCP server |

## Tools

All four tools are read-only and take no sign-in. Each answer ends with "General information, not tax advice."

### `find_tax_pros`
Finds up to 3 verified tax professionals who fit what you need, with their public profile details and a link to view and book them on TaxGlobal.

| Input | Type | Notes |
|---|---|---|
| `need` (required) | text, up to 300 characters | What you need help with, for example "S-corp taxes and payroll" |
| `state` | two-letter US state | For example `TX` |
| `city` | text, up to 80 characters | |
| `language` | text, up to 40 characters | Accepted; not used to filter yet |
| `remote_ok` | true or false | Accepted; not used to filter yet |
| `for` | `individual` or `business` | |

Example: `{ "need": "rental property taxes", "state": "TX" }` returns, for each pro, fields such as `name`, `firm`, `credentials`,
`location`, `specialties`, `states_served`, `rating`, `profile_url`, plus a `see_more_url`. When you give a state, only pros who live
in or serve that state are returned, which can be fewer than 3. If nothing fits, the list is empty and the link goes to free matching.

### `get_tax_pro`
Gets one tax professional's public profile: credentials, specialties, states served, rating and a short bio, with a link to message,
call or book them through TaxGlobal.

| Input | Type | Notes |
|---|---|---|
| `pro_id` (required) | text | The `id` from `find_tax_pros`, for example `pro_1234` |

Example: `{ "pro_id": "pro_1234" }`. The answer includes a line "Message, call or book through TaxGlobal: ...". Phone numbers, email
addresses and street addresses are never returned; people reach pros only through TaxGlobal.

### `get_prices`
Returns TaxGlobal's prices, with no input: **Self-file** $29.99 (with up to 30 minutes of free live help), **Basic Filing** $99.99
(a vetted tax pro prepares and files a basic return, with a plain list of what it does not cover), and **Get matched**, which is
free (each professional sets their own fee).

### `start_on_taxglobal`
Returns a link to start on TaxGlobal. You sign in on TaxGlobal with your phone number and a texted code. The tool does not create an
account or charge anything.

| Input | Type | Notes |
|---|---|---|
| `goal` (required) | `self_file`, `basic_filing` or `get_matched` | |
| `pro_id` | text | Accepted; not used in the link yet |

Example: `{ "goal": "basic_filing" }` returns `https://www.taxglobal.com/get-started?option=wefile&src=...`.

## Example prompts

1. Find me a CPA in Texas who handles rental properties.
2. Tell me more about the first one.
3. How much does TaxGlobal charge to do my taxes?
4. I want a pro to file my simple return. How do I start?
5. I run an S-corp. Find me a CPA in California who can file my business return.

## Access requirements

None. No account, sign-in or payment is needed: the connector is public and read-only, with no personal or tax data. It covers
tax professionals in the US and TaxGlobal's prices. Rate limit of about 60 requests a minute per IP; over the limit, tools return a
short "try again in a minute" message. Results are general information, not tax advice. To act on a result, you continue on
TaxGlobal, signing in with your phone number and a texted code.

## Data and privacy

The connector asks for no personal or tax information and does not store what you type. Its logs keep only the tool name, response
time, result count, client name and, for searches, the state, for 30 days. It is hosted on AWS in the US.

- Privacy policy: https://www.taxglobal.com/privacy
- Terms of use: https://www.taxglobal.com/terms
- Support: support@taxglobal.com

## Repository

This repository holds the connector service (`src`), the Cursor and Grok Build plugin (`plugins/taxglobal`, listed in
`.cursor-plugin/marketplace.json`) and developer notes (`docs/DEVELOPMENT.md`). The plugin directory is licensed under MIT
(`plugins/taxglobal/LICENSE`).
