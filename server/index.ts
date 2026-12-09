import dns from "node:dns";
import express from "express";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { startSignIn, finishSignIn, signOut } from "./auth.ts";
import { directoryView, fetchAll, fetchInbox, getTask } from "./ado.ts";
import { attention } from "./tasks.ts";
import type { TasksResponse } from "../shared/types.ts";

// WSL often has broken IPv6 routes, which makes calls to Azure hang or fail; prefer IPv4
dns.setDefaultResultOrder("ipv4first");

const app = express();
// Express 4 does not catch rejected promises, which would crash the process on any upstream failure
const safe = (fn: (req: Request, res: Response, next: NextFunction) => unknown): RequestHandler => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
app.use(express.json());
// blocks DNS-rebinding: this server holds live ADO tokens
app.use((req, res, next) => /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || "") ? next() : res.sendStatus(403));

app.get("/api/tasks", safe(async (_, res) => res.json(await fetchAll())));
app.get("/api/inbox", safe(async (req, res) => res.json(await fetchInbox(req.query.fresh === "1"))));
app.get("/api/directories", safe(async (req, res) => res.json(await directoryView(req.query.refresh === "1"))));
app.delete("/api/auth/:id", safe(async (req, res) => { await signOut(req.params.id); res.sendStatus(204); }));
app.post("/api/auth/:id", safe(async (req, res) => {
  const url = await startSignIn(req.params.id);
  url ? res.json({ url }) : res.sendStatus(404);
}));
app.get("/", safe(async (req, res, next) => {
  if (!req.query.state) return next();
  await finishSignIn(req.query as { code?: string; state?: string; error_description?: string });
  res.redirect("/#/settings");
}));

const text = (o: unknown) => ({ content: [{ type: "text" as const, text: typeof o === "string" ? o : JSON.stringify(o, null, 1) }] });
type Envelope = { errors: unknown[]; unsigned: string[] };
const wrap = <T extends Envelope>(all: T) => ({
  ...all,
  note: [
    all.unsigned.length && `Not signed in to: ${all.unsigned.join(", ")}. Open http://localhost:3000 to sign in.`,
    all.errors.length && "Some orgs failed, see errors.",
  ].filter(Boolean).join(" ") || undefined,
});

function buildMcp() {
  const s = new McpServer({ name: "ado-taskwatch", version: "1.0.0" });
  const pick = (all: TasksResponse, org?: string): TasksResponse => ({ ...all, tasks: org ? all.tasks.filter((t) => t.org.toLowerCase() === org.toLowerCase()) : all.tasks });
  s.registerTool("list_my_tasks", {
    description: "List open Azure DevOps work items assigned to me across all signed-in orgs.",
    inputSchema: { org: z.string().optional(), state: z.string().optional(), type: z.string().optional() },
  }, async ({ org, state, type }) => {
    const all = pick(await fetchAll(), org);
    all.tasks = all.tasks.filter((t) => (!state || t.state === state) && (!type || t.type === type));
    return text(wrap(all));
  });
  s.registerTool("get_attention_items", {
    description: "My open work items that are overdue or have not changed in staleDays (default 14).",
    inputSchema: { staleDays: z.number().int().positive().optional(), org: z.string().optional() },
  }, async ({ staleDays, org }) => {
    const all = pick(await fetchAll(), org);
    all.tasks = attention(all.tasks, staleDays);
    return text(wrap(all));
  });
  s.registerTool("get_inbox", {
    description: "Things waiting on me: pull requests awaiting my review, failed builds on my recent runs, work items where someone @mentioned me and I haven't commented since, and items I created that are assigned to someone else and have been quiet for 7+ days (chasing).",
    inputSchema: { org: z.string().optional() },
  }, async ({ org }) => {
    const all = await fetchInbox();
    const keep = <T extends { org: string }>(xs: T[]) => (org ? xs.filter((x) => x.org.toLowerCase() === org.toLowerCase()) : xs);
    return text(wrap({ prs: keep(all.prs), builds: keep(all.builds), activity: keep(all.activity), chasing: keep(all.chasing), errors: all.errors, unsigned: all.unsigned }));
  });
  s.registerTool("get_task", {
    description: "Full detail of one work item. Ids are only unique per org, so org is required.",
    inputSchema: { org: z.string(), id: z.number().int() },
  }, async ({ org, id }) => text(await getTask(org, id)));
  return s;
}

app.post("/mcp", safe(async (req, res) => {
  const server = buildMcp();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on("close", () => { transport.close(); server.close(); });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
}));

if (process.env.NODE_ENV === "production") {
  app.use(express.static(fileURLToPath(new URL("../dist", import.meta.url))));
} else {
  const { createServer } = await import("vite");
  app.use((await createServer({ server: { middlewareMode: true } })).middlewares);
}

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error(err);
  if (!res.headersSent) res.status(502).json({ error: err.message });
});

app.listen(3000, () => console.log("http://localhost:3000  (MCP: /mcp)"));
