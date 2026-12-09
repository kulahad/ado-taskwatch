import { PublicClientApplication, CryptoProvider } from "@azure/msal-node";
import type { AccountInfo, ICachePlugin } from "@azure/msal-node";
import fs from "node:fs/promises";

// Public Azure CLI client id: no app registration needed. Swap via CLIENT_ID if a tenant blocks it.
const CLIENT_ID = process.env.CLIENT_ID || "04b07795-8ddb-461a-bbee-02f9e1bf7b46";
const ADO = ["499b84ac-1321-427f-aa17-267ca6975798/.default"];
const ARM = ["https://management.azure.com/.default"];
const DATA = process.env.DATA_DIR || "./data";
const CACHE = `${DATA}/msal-cache.json`;
const DIRS = `${DATA}/directories.json`;
// Azure CLI's client id allows http://localhost redirects (any port, root path only), so the callback lives at "/".
const REDIRECT = "http://localhost:3000";
const BOOTSTRAP = "organizations";

// Token caches. CACHE is the shared one (home sign-in, which mints tokens for every directory). MSAL keys a refresh token
// only by account, so a directory that needs its own interactive sign-in (e.g. Conditional Access) gets its own file;
// otherwise it would overwrite the shared refresh token. Writes are serialised so parallel refreshes can't clobber each other.
const dirFile = (id: string) => `${DATA}/dir-${id}.json`;
let queue: Promise<void> = Promise.resolve();
const releases = new WeakMap<object, () => void>();
const pluginFor = (file: string): ICachePlugin => ({
  beforeCacheAccess: async (c) => {
    const prev = queue;
    queue = new Promise<void>((r) => releases.set(c, r));
    await prev;
    try { c.tokenCache.deserialize(await fs.readFile(file, "utf8")); } catch {}
  },
  afterCacheAccess: async (c) => {
    try {
      if (c.cacheHasChanged) {
        await fs.mkdir(DATA, { recursive: true });
        await fs.writeFile(file, c.tokenCache.serialize());
      }
    } finally { releases.get(c)?.(); }
  },
});

const pcas = new Map<string, PublicClientApplication>();
const pcaFor = (authority: string, file = CACHE): PublicClientApplication => {
  const key = `${authority}|${file}`;
  if (!pcas.has(key)) {
    pcas.set(key, new PublicClientApplication({
      auth: { clientId: CLIENT_ID, authority: `https://login.microsoftonline.com/${authority}` },
      cache: { cachePlugin: pluginFor(file) },
    }));
  }
  return pcas.get(key)!;
};

// one-time: the old per-directory cache files all hold the same account. The one for its home directory can mint
// tokens for every other directory, so it becomes the shared cache (old files are left in place).
try { await fs.access(CACHE); } catch {
  for (const f of await fs.readdir(DATA).catch(() => [])) {
    if (!/^msal-[0-9a-f-]{36}\.json$/.test(f)) continue;
    const raw = await fs.readFile(`${DATA}/${f}`, "utf8");
    if (f === `msal-${(Object.values(JSON.parse(raw).Account ?? {})[0] as { realm?: string } | undefined)?.realm}.json`) { await fs.writeFile(CACHE, raw); break; }
  }
}

const accounts = (file = CACHE): Promise<AccountInfo[]> => pcaFor(BOOTSTRAP, file).getTokenCache().getAllAccounts();

// One account (home directory) can mint a token for every directory it is a member or guest of.
// MSAL's cache lookup ignores the requested directory and would hand back the home directory's token, so every mint
// is forced; the result is kept in memory until shortly before it expires.
type Minted = { token?: string; exp?: number; pending?: Promise<string | null> };
const minted = new Map<string, Minted>();
async function silent(directoryId: string, account: AccountInfo, scopes: string[], file = CACHE): Promise<string | null> {
  const key = `${directoryId}|${file}|${account.homeAccountId}|${scopes[0]}`;
  const hit = minted.get(key);
  if (hit?.token && hit.exp! - Date.now() > 5 * 60 * 1000) return hit.token;
  if (hit?.pending) return hit.pending;
  const pending = (async () => {
    try {
      const pca = pcaFor(directoryId, file);
      const acct = (await pca.getTokenCache().getAllAccounts()).find((a) => a.homeAccountId === account.homeAccountId);
      const r = await pca.acquireTokenSilent({ account: acct!, scopes, forceRefresh: true });
      minted.set(key, { token: r.accessToken, exp: r.expiresOn!.getTime() });
      return r.accessToken;
    } catch (e) {
      minted.delete(key);
      if (process.env.DEBUG_AUTH) console.error("silent", directoryId.slice(0, 8), (e as { errorCode?: string }).errorCode, (e as { errorMessage?: string }).errorMessage?.slice(0, 200));
      return null;
    }
  })();
  minted.set(key, { pending });
  return pending;
}

// a directory counts as signed in when some saved account can get a token for it without interaction
export async function tokenFor(directoryId: string): Promise<{ token: string; username: string } | null> {
  for (const file of [dirFile(directoryId), CACHE]) {
    for (const account of await accounts(file)) {
      const token = await silent(directoryId, account, ADO, file);
      if (token) return { token, username: account.username };
    }
  }
  return null;
}

export const getToken = async (id: string): Promise<string | null> => (await tokenFor(id))?.token ?? null;

export async function savedAccounts(): Promise<{ id: string; username: string; tenantId: string }[]> {
  const byId = new Map((await accounts()).map((a) => [a.homeAccountId, { id: a.homeAccountId, username: a.username, tenantId: a.tenantId }]));
  return [...byId.values()];
}

type DirInfo = { id: string; name: string; domain: string };
let dirs: DirInfo[] | null = null;
const readDirs = async (): Promise<DirInfo[]> => JSON.parse(await fs.readFile(DIRS, "utf8").catch(() => "[]"));

// every directory the user belongs to (what the portal's "Switch directory" shows), via Azure Resource Manager
export async function directories(refresh = false): Promise<DirInfo[]> {
  dirs ??= await readDirs();
  if (refresh || !dirs.length) {
    for (const a of await accounts()) {
      const token = await silent(a.tenantId, a, ARM);
      if (!token) continue;
      const r = await fetch("https://management.azure.com/tenants?api-version=2022-12-01", { headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
      if (!r?.ok) continue;
      dirs = ((await r.json()) as { value: { tenantId: string; displayName?: string; defaultDomain?: string }[] }).value.map((t) => ({ id: t.tenantId, name: t.displayName || t.defaultDomain || t.tenantId, domain: t.defaultDomain || "" }));
      await fs.mkdir(DATA, { recursive: true });
      await fs.writeFile(DIRS, JSON.stringify(dirs));
      break;
    }
  }
  const known = new Set(dirs!.map((d) => d.id));
  const extra = (await savedAccounts()).filter((a) => !known.has(a.tenantId)).map((a) => ({ id: a.tenantId, name: a.tenantId, domain: "" }));
  return [...dirs!, ...extra];
}

const fileFor = (id: string) => (id === BOOTSTRAP ? CACHE : dirFile(id));
const flows = new Map<string, { error: string }>(); // directory id -> sign-in problem
const pending = new Map<string, { id: string; verifier: string }>(); // oauth state -> who started it
const crypto = new CryptoProvider();
export const flowError = (id: string) => flows.get(id)?.error;

export async function startSignIn(id: string): Promise<string | null> {
  if (id !== BOOTSTRAP && !(await directories()).some((d) => d.id === id)) return null;
  const { verifier, challenge } = await crypto.generatePkceCodes();
  const state = crypto.createNewGuid();
  pending.set(state, { id, verifier });
  flows.delete(id);
  return pcaFor(id, fileFor(id)).getAuthCodeUrl({
    scopes: ADO, redirectUri: REDIRECT, state, prompt: "select_account",
    codeChallenge: challenge, codeChallengeMethod: "S256",
  });
}

export async function finishSignIn({ code, state, error_description }: { code?: string; state?: string; error_description?: string }) {
  const p = state ? pending.get(state) : undefined;
  if (!p) return;
  pending.delete(state!);
  if (!code) return void flows.set(p.id, { error: error_description || "Sign-in failed" });
  try {
    await pcaFor(p.id, fileFor(p.id)).acquireTokenByCode({ code, scopes: ADO, redirectUri: REDIRECT, codeVerifier: p.verifier });
    await directories(true);
  } catch (e) { flows.set(p.id, { error: (e as Error).message }); }
}

export async function signOut(homeAccountId: string) {
  minted.clear();
  for (const a of (await accounts()).filter((x) => x.homeAccountId === homeAccountId)) await pcaFor(a.tenantId).getTokenCache().removeAccount(a);
  for (const f of await fs.readdir(DATA).catch(() => [])) if (f.startsWith("dir-")) await fs.rm(`${DATA}/${f}`);
}
