import { readFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import express, { type Express, type Request } from "express";
import { cleanClientName, srcForClient } from "./clientmap.js";
import {
  MUSE_CHALLENGE,
  MUSE_CHALLENGE_ID,
  OPENAI_APPS_CHALLENGE,
  SERVER_ICON_URL,
  SERVER_INSTRUCTIONS,
  SERVER_NAME,
  SERVER_TITLE,
  SERVER_VERSION,
} from "./constants.js";
import { registerTools, type Deps, type RequestContext } from "./tools/index.js";

// Read once at startup. The path is the same from src/ (dev, tests) and dist/ (production).
const asset = (name: string) => readFileSync(new URL(`../assets/${name}`, import.meta.url));
const ICON_PNG = asset("icon.png");
const FAVICON_ICO = asset("favicon.ico");

export function buildMcpServer(deps: Deps, ctx: RequestContext): McpServer {
  const server = new McpServer(
    {
      name: SERVER_NAME,
      title: SERVER_TITLE,
      version: SERVER_VERSION,
      icons: [{ src: SERVER_ICON_URL, mimeType: "image/png", sizes: ["512x512"] }],
    },
    { instructions: SERVER_INSTRUCTIONS },
  );
  registerTools(server, deps, ctx);
  return server;
}

// Stateless: no session ids, so a tools/call does not repeat the clientInfo sent on initialize.
// The client name is therefore taken, in order, from clientInfo (initialize), then the User-Agent header.
function clientNameOf(req: Request): string {
  const body = req.body as { method?: string; params?: { clientInfo?: { name?: unknown } } } | undefined;
  const fromInit = body?.method === "initialize" ? body.params?.clientInfo?.name : undefined;
  if (typeof fromInit === "string" && fromInit) return cleanClientName(fromInit);
  const hinted = req.header("x-mcp-client");
  if (hinted) return cleanClientName(hinted);
  return cleanClientName(req.header("user-agent"));
}

export function createApp(deps: Deps): Express {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", deps.config.trustProxyHops);
  app.use(express.json({ limit: "64kb" }));

  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  const image = (type: string, body: Buffer) => (_req: Request, res: express.Response) => {
    res.status(200).type(type).set("Cache-Control", "public, max-age=86400").send(body);
  };
  app.get("/icon.png", image("image/png", ICON_PNG));
  app.get("/favicon.ico", image("image/x-icon", FAVICON_ICO));

  // Domain verification files: the value only, as plain text, HTTP 200, no redirect
  const plain = (value: string) => (_req: Request, res: express.Response) => {
    res.status(200).type("text/plain; charset=utf-8").set("Cache-Control", "no-store").send(value);
  };
  app.get("/.well-known/openai-apps-challenge", plain(OPENAI_APPS_CHALLENGE));
  app.get(
    [`/.well-known/muse-challenge/${MUSE_CHALLENGE_ID}`, `/.well-known/muse-challenge/${MUSE_CHALLENGE_ID}.txt`],
    plain(MUSE_CHALLENGE),
  );

  app.post("/mcp", async (req, res) => {
    const clientName = clientNameOf(req);
    const src = srcForClient(clientName);
    deps.logger.clientSeen(clientName, src);
    const server = buildMcpServer(deps, { ip: req.ip ?? "unknown", clientName, src });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch {
      deps.logger.error("mcp request failed");
      if (!res.headersSent) {
        res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal error" }, id: null });
      }
    }
  });

  // Stateless server: no GET stream and no session to delete.
  const notAllowed = (_req: Request, res: express.Response) => {
    res.status(405).json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id: null });
  };
  app.get("/mcp", notAllowed);
  app.delete("/mcp", notAllowed);

  return app;
}
