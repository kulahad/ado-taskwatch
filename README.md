# ado-taskwatch

A local dashboard and read-only MCP server for your Azure DevOps work, across **every organisation and Microsoft
Entra directory you belong to**. Sign in once; the rest is discovered for you.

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

Docker: `docker compose up --build` (the port is published on `127.0.0.1` only).

## Connect an agent

Point any MCP client at the Streamable HTTP endpoint. For OpenCode, add this to your config:

```json
{ "mcp": { "ado": { "type": "remote", "url": "http://localhost:3000/mcp" } } }
```

The app has to be running for the tools to work.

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
