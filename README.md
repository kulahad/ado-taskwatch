# ado-taskwatch

A local dashboard and read-only MCP server for your Azure DevOps work, across **every organisation and Microsoft
Entra directory you belong to**. Sign in once; the rest is discovered for you.

> **Meant for localhost only.** This is a personal helper for your daily tasks, not a shared service. It has no login of
> its own and holds your Microsoft sign-in tokens, so run it on your own machine and never expose it to a network.
>
> **Preferred: run it as a Docker container** (`docker compose up -d --build`). It restarts automatically, so the
> dashboard and the MCP server at `localhost:3000` are always there when you or your agent need them. `npm run dev` is
> for working on the code.

## Screenshots

All screenshots use made-up organisations and people.

| Light | Dark |
|---|---|
| ![Dashboard, light theme](docs/screenshots/dashboard-light.png) | ![Dashboard, dark theme](docs/screenshots/dashboard-dark.png) |
| ![Directories page, light theme](docs/screenshots/directories-light.png) | ![Directories page, dark theme](docs/screenshots/directories-dark.png) |

## What you get

**Dashboard** (`http://localhost:3000`)
- Summary cards: open tasks, overdue, due soon, gone quiet
- All open tasks across every org, with filters, search and sorting
- Needs your attention: overdue, due soon, P1 and idle items, most urgent first
- Inbox cards: **mentions** you haven't answered, **PRs to review**, **failed builds**, and **items to chase**
  (created by you, assigned to someone else, quiet for 7+ days)
- Light, dark or system theme

**Directories page** (`#/settings`)
- Every directory your account belongs to, found automatically through Azure
- Sign-in status per directory, the Azure DevOps orgs found in each, and a sign-in button where needed

**MCP server** (`http://localhost:3000/mcp`), for agents that summarise your work. All tools are read-only.

| Tool | Returns |
|---|---|
| `list_my_tasks` | Open work items assigned to you (filter by `org`, `state`, `type`) |
| `get_attention_items` | Overdue items and items idle for N days (default 14) |
| `get_inbox` | Mentions, PRs to review, failed builds and items to chase |
| `get_task` | Full detail of one work item (`org` and `id`) |

## Requirements

- Node.js **22.18 or newer** (the server runs TypeScript directly, no build step)
- A Microsoft work account with access to Azure DevOps

No `.env` file and no app registration are needed.

## Run

```bash
npm install
npm run dev
```

Open http://localhost:3000, click **Directories**, and sign in with your Microsoft account. One sign-in covers every
directory unless a directory demands extra verification (for example a Conditional Access sign-in frequency rule). Those
show a **Sign in** button in the table.

Production build:

```bash
npm run build
npm start
```

Docker (recommended for daily use): `docker compose up -d --build`. The port is published on `127.0.0.1` only, the
container restarts unless you stop it, and your sign-in is kept in a Docker volume across restarts.

## Connect an agent

Point any MCP client at the Streamable HTTP endpoint `http://localhost:3000/mcp`. The app has to be running for the
tools to work. For OpenCode, add it under `mcp.servers` in `opencode.json`:

```json
{
  "mcp": {
    "servers": {
      "ado": { "type": "remote", "url": "http://localhost:3000/mcp" }
    }
  }
}
```

## Example: what an agent can do

With the server connected, you can ask things like:

| Ask | Tools the agent uses |
|---|---|
| "What should I deal with first today?" | `get_attention_items`, `get_inbox` |
| "Do I have mentions to answer or PRs to review?" | `get_inbox` |
| "Which of my tasks are overdue?" | `get_attention_items` |
| "Summarise my workload by org and sprint" | `list_my_tasks` |
| "Show my active bugs in the Fabrikam org" | `list_my_tasks` (`org`, `state`, `type`) |
| "Give me the details of Contoso #1042" | `get_task` |
| "Draft my stand-up update" | all of the above |

A walkthrough, with made-up data (long fields trimmed):

> **You:** What should I deal with first today?

The agent calls `get_attention_items` and `get_inbox`, with no arguments:

```jsonc
// get_attention_items -> tasks that are overdue or idle for 14+ days
{
  "tasks": [
    { "org": "contoso", "project": "Payments", "id": 1042, "title": "Fix duplicate invoice posting on retry",
      "type": "Bug", "state": "Active", "priority": 1, "due": "2026-12-06T00:00:00Z",
      "changed": "2026-12-08T09:12:00Z", "changedBy": "Jordan Lee", "overdue": true, "stale": false,
      "url": "https://dev.azure.com/contoso/Payments/_workitems/edit/1042" }
  ],
  "errors": [], "unsigned": []
}

// get_inbox -> things waiting on you
{
  "activity": [ { "org": "contoso", "id": 1042, "title": "Fix duplicate invoice posting on retry", "by": "Jordan Lee",
                  "snippet": "@Alex Morgan can you confirm the fix also covers the retry path?" } ],
  "prs":      [ { "org": "contoso", "repo": "payments-api", "title": "Add caching layer for exchange rates",
                  "author": "Priya Shah", "required": true } ],
  "builds":   [ { "org": "contoso", "pipeline": "payments-api CI", "branch": "main", "result": "failed" } ],
  "chasing":  [ { "org": "northwind", "id": 61, "title": "Confirm supplier file format", "assignee": "Sam Rivera" } ],
  "errors": [], "unsigned": []
}
```

> **Agent:** Three things need you, most urgent first:
> 1. **Contoso #1042** (P1 bug) is 3 days overdue, and Jordan is waiting for you to confirm the retry-path fix.
> 2. **PR "Add caching layer for exchange rates"** is waiting for your required review.
> 3. **`payments-api CI` is failing on `main`.** It may be related to #1042.
>
> Also worth a nudge: Sam hasn't updated Northwind #61 in over a month.

Every response includes `errors` (an organisation that failed to load) and `unsigned` (directories you haven't signed in
to), plus a `note` when either is set. An agent can tell you that something is missing instead of guessing.

**What it can't do:** the server is read-only, so an agent cannot update, comment on or close anything. It sees only the
latest mention of you in a thread, not the full discussion, and it does not read pull request diffs.

## Layout

```
server/   Express API, sign-in (auth.ts), Azure DevOps calls (ado.ts), MCP tools (index.ts)
shared/   types used by both the server and the UI
src/      React + TypeScript UI (pages/, components/ui = shadcn/ui, lib/)
test/     node:test unit tests
data/     saved sign-in tokens and the directory list (git-ignored, keep private)
```

Stack: Express, MSAL, the MCP SDK, Vite, React, Tailwind v4, shadcn/ui.

## Configuration

Everything has a default. These environment variables are optional:

| Variable | Default | Purpose |
|---|---|---|
| `CLIENT_ID` | Azure CLI's public app ID | Use your own app registration |
| `DATA_DIR` | `./data` | Where tokens are stored |
| `DEBUG_AUTH` | unset | Print sign-in errors while debugging |

The port (3000) and the sign-in redirect (`http://localhost:3000`) are fixed. If you change the port, update `REDIRECT`
in `server/auth.ts` too.

## Security

- The server listens locally and rejects any `Host` other than `localhost` / `127.0.0.1`.
- It has **no login of its own**. Anyone who can reach the port can read your work items, so keep it on localhost.
- `data/` holds refresh tokens, which act like a long-lived login. It is git-ignored and Docker-ignored. Never commit or
  share it.
- Sign-in uses the public Azure CLI client ID with the browser authorization-code flow (PKCE).

## Troubleshooting

- **Page won't load from Windows while the server runs in WSL:** use the VS Code forwarded port, or open
  `http://localhost:3000` in a normal browser, not an embedded preview.
- **`fetch failed` or timeouts in WSL:** the server already prefers IPv4. If it persists, check your network or VPN.
- **A directory shows "Needs sign-in":** click **Sign in** on its row. Some directories require their own verification.
- **A directory shows "None found" for organisations:** your account has no Azure DevOps access there.
- **Everything shows "Needs sign-in" after an update:** open **Directories** and sign in again.

## Tests

```bash
npm test
npx tsc --noEmit
```
