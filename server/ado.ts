import { getToken, tokenFor, directories, savedAccounts, flowError } from "./auth.ts";
import { FIELDS, mapItem, snippet } from "./tasks.ts";
import type { WorkItem } from "./tasks.ts";
import type { Activity, Build, Chase, DirectoriesResponse, Directory, InboxResponse, OrgError, Pr, Task, TasksResponse } from "../shared/types.ts";

const DAY = 864e5;
const orgTenant = new Map<string, string>();

type Me = { id: string; name: string };
type Person = { id: string; displayName: string };
type Pull = {
  pullRequestId: number; title: string; isDraft: boolean; creationDate: string; createdBy: Person;
  repository: { name: string; project: { name: string } };
  reviewers: { id: string; vote: number; isRequired?: boolean }[];
};
type RawBuild = {
  id: number; buildNumber: string; result: string; finishTime: string; sourceBranch: string;
  project: { id: string; name: string }; definition: { id: number; name: string }; _links: { web: { href: string } };
};
type Comment = { text?: string; createdDate: string; createdBy: Person };

async function api<T>(token: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = (r.headers.get("content-type") || "").includes("json");
  if (!r.ok || !json) {
    const msg = json ? ((await r.json()) as { message?: string }).message : "";
    throw new Error(`HTTP ${r.status} ${new URL(url).pathname}${msg ? `: ${msg}` : ""}`);
  }
  return (await r.json()) as T;
}

// runs fn over items with limited concurrency; one failed item yields null instead of failing the batch
async function pool<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<(R | null)[]> {
  const out: (R | null)[] = [];
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]).catch(() => null); }
  }));
  return out;
}

const orgMemo = new Map<string, { at: number; orgs: string[] }>();

// org discovery is two calls per directory and rarely changes, so keep it for 5 minutes
async function tenantOrgs(id: string, token: string): Promise<string[]> {
  const hit = orgMemo.get(id);
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.orgs;
  const orgs = await discoverOrgs(token);
  orgMemo.set(id, { at: Date.now(), orgs });
  return orgs;
}

async function discoverOrgs(token: string): Promise<string[]> {
  const me = await api<{ id: string }>(token, "https://app.vssps.visualstudio.com/_apis/profile/profiles/me?api-version=7.1");
  const accts = await api<{ value: { accountName: string }[] }>(token, `https://app.vssps.visualstudio.com/_apis/accounts?memberId=${me.id}&api-version=7.1`);
  return accts.value.map((a) => a.accountName);
}

async function whoAmI(token: string, org: string): Promise<Me> {
  const { authenticatedUser: u } = await api<{ authenticatedUser: { id: string; providerDisplayName: string } }>(token, `https://dev.azure.com/${org}/_apis/connectionData?api-version=7.1-preview`);
  return { id: u.id, name: u.providerDisplayName };
}

const wiql = async (token: string, org: string, query: string, top = 40): Promise<number[]> =>
  (await api<{ workItems: { id: number }[] }>(token, `https://dev.azure.com/${org}/_apis/wit/wiql?$top=${top}&api-version=7.1`, { query })).workItems.map((w) => w.id);

async function batch(token: string, org: string, ids: number[], fields: string[]): Promise<WorkItem[]> {
  const out: WorkItem[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { value } = await api<{ value: WorkItem[] }>(token, `https://dev.azure.com/${org}/_apis/wit/workitemsbatch?api-version=7.1`, { ids: ids.slice(i, i + 200), fields });
    out.push(...value);
  }
  return out;
}

// runs perOrg on every org of every signed-in directory; the first directory that succeeds for an org wins
async function collect<T>(perOrg: (token: string, org: string) => Promise<T>) {
  const done = new Map<string, T>();
  const failed = new Map<string, string>();
  const dirs = await directories();
  const unsigned: string[] = [];
  await Promise.all(dirs.map(async (d) => {
    const token = await getToken(d.id);
    if (!token) return void unsigned.push(d.name);
    let orgs: string[];
    try { orgs = await tenantOrgs(d.id, token); } catch (e) { return void failed.set(`(${d.name})`, (e as Error).message); }
    await Promise.all(orgs.map(async (org) => {
      try {
        const r = await perOrg(token, org);
        if (!done.has(org)) { done.set(org, r); orgTenant.set(org, d.id); }
      } catch (e) { failed.set(org, `${d.name}: ${(e as Error).message}`); }
    }));
  }));
  const errors: OrgError[] = [...failed].filter(([org]) => !done.has(org)).map(([org, error]) => ({ org, error }));
  return { done, unsigned, errors };
}

async function orgTasks(token: string, org: string): Promise<Task[]> {
  const me = await whoAmI(token, org);
  const q = "SELECT [System.Id] FROM WorkItems WHERE [System.AssignedTo] = @Me AND [System.State] NOT IN ('Closed','Done','Removed','Completed','Resolved','Cut') ORDER BY [System.ChangedDate] DESC";
  const { workItems } = await api<{ workItems: { id: number }[] }>(token, `https://dev.azure.com/${org}/_apis/wit/wiql?api-version=7.1`, { query: q });
  return (await batch(token, org, workItems.map((w) => w.id), FIELDS)).map((w) => mapItem(org, w, me.id));
}

export async function fetchAll(): Promise<TasksResponse> {
  const { done, errors, unsigned } = await collect(orgTasks);
  return { tasks: [...done.values()].flat(), errors, unsigned };
}

async function orgPrs(token: string, org: string, me: Me): Promise<Pr[]> {
  const { value } = await api<{ value: Pull[] }>(token, `https://dev.azure.com/${org}/_apis/git/pullrequests?searchCriteria.reviewerId=${me.id}&searchCriteria.status=active&$top=100&api-version=7.1`);
  return value
    .filter((p) => !p.isDraft && p.createdBy.id !== me.id)
    .flatMap((p) => {
      const mine = p.reviewers.find((r) => r.id === me.id);
      return mine && mine.vote === 0 ? [{ p, mine }] : [];
    })
    .map(({ p, mine }) => ({
      org,
      project: p.repository.project.name,
      repo: p.repository.name,
      id: p.pullRequestId,
      title: p.title,
      author: p.createdBy.displayName,
      created: p.creationDate,
      required: !!mine.isRequired,
      url: `https://dev.azure.com/${org}/${encodeURIComponent(p.repository.project.name)}/_git/${encodeURIComponent(p.repository.name)}/pullrequest/${p.pullRequestId}`,
    }));
}

async function orgBuilds(token: string, org: string, me: Me): Promise<Build[]> {
  const { value: projects } = await api<{ value: { name: string }[] }>(token, `https://dev.azure.com/${org}/_apis/projects?api-version=7.1`);
  const min = new Date(Date.now() - 7 * DAY).toISOString();
  const lists = await pool(projects, 5, async (p) => {
    const { value } = await api<{ value: RawBuild[] }>(token, `https://dev.azure.com/${org}/${encodeURIComponent(p.name)}/_apis/build/builds?requestedFor=${me.id}&statusFilter=completed&queryOrder=finishTimeDescending&$top=50&minTime=${min}&api-version=7.1`);
    return value;
  });
  // newest completed build per pipeline+branch decides; an older failure that a later run fixed is not shown
  const latest = new Map<string, RawBuild>();
  for (const b of lists.flat().filter((x): x is RawBuild => !!x)) {
    const k = `${b.project.id}/${b.definition.id}/${b.sourceBranch}`;
    const cur = latest.get(k);
    if (!cur || Date.parse(b.finishTime) > Date.parse(cur.finishTime)) latest.set(k, b);
  }
  return [...latest.values()]
    .filter((b) => b.result === "failed" || b.result === "partiallySucceeded")
    .map((b) => ({
      org,
      project: b.project.name,
      id: b.id,
      number: b.buildNumber,
      pipeline: b.definition.name,
      branch: b.sourceBranch.replace("refs/heads/", ""),
      result: b.result as Build["result"],
      finished: b.finishTime,
      url: b._links.web.href,
    }));
}

async function orgActivity(token: string, org: string, me: Me): Promise<Activity[]> {
  const recent = "[System.ChangedDate] >= @Today - 14";
  const first = me.name.includes("@") ? null : me.name.split(" ")[0].replace(/'/g, "");
  const none = (): number[] => [];
  const [assigned, created, named] = await Promise.all([
    wiql(token, org, `SELECT [System.Id] FROM WorkItems WHERE ${recent} AND [System.AssignedTo] EVER @Me ORDER BY [System.ChangedDate] DESC`).catch(none),
    wiql(token, org, `SELECT [System.Id] FROM WorkItems WHERE ${recent} AND [System.CreatedBy] = @Me ORDER BY [System.ChangedDate] DESC`).catch(none),
    first ? wiql(token, org, `SELECT [System.Id] FROM WorkItems WHERE ${recent} AND [System.History] CONTAINS WORDS '${first}' ORDER BY [System.ChangedDate] DESC`).catch(none) : none(),
  ]);
  const ids = [...new Set([...assigned, ...created, ...named])];
  if (!ids.length) return [];
  const items = await batch(token, org, ids, ["System.Title", "System.State", "System.TeamProject", "System.WorkItemType"]);
  const cutoff = Date.now() - 14 * DAY;
  const myId = me.id.toLowerCase();

  const rows = await pool(items, 8, async (w): Promise<Activity | null> => {
    const f = w.fields;
    const project = f["System.TeamProject"];
    const { comments } = await api<{ comments: Comment[] }>(token, `https://dev.azure.com/${org}/${encodeURIComponent(project)}/_apis/wit/workItems/${w.id}/comments?$top=10&order=desc&api-version=7.1-preview.4`);
    const lastMine = comments.find((c) => c.createdBy.id === me.id);
    const byOthers = (c: Comment) => c.createdBy.id !== me.id && Date.parse(c.createdDate) >= cutoff;
    const mentionsMe = (c: Comment) => !!c.text?.toLowerCase().includes(myId);
    // the last comment mentions me, or an unanswered mention is still fresh (someone chatting after it must not bury it)
    const last = comments[0];
    const fresh = Date.now() - 3 * DAY;
    const mention = last && byOthers(last) && mentionsMe(last)
      ? last
      : comments.find((c) => byOthers(c) && mentionsMe(c) && Date.parse(c.createdDate) >= fresh && (!lastMine || Date.parse(c.createdDate) > Date.parse(lastMine.createdDate)));
    if (!mention) return null;
    return {
      org, project, id: w.id,
      title: f["System.Title"], type: f["System.WorkItemType"], state: f["System.State"],
      by: mention.createdBy.displayName, when: mention.createdDate, snippet: snippet(mention.text),
      url: `https://dev.azure.com/${org}/${encodeURIComponent(project)}/_workitems/edit/${w.id}`,
    };
  });
  return rows.filter((x): x is Activity => !!x);
}

const CHASE_QUIET_DAYS = 7;

async function orgChasing(token: string, org: string): Promise<Chase[]> {
  const ids = await wiql(token, org, `SELECT [System.Id] FROM WorkItems WHERE [System.CreatedBy] = @Me AND [System.AssignedTo] <> @Me AND [System.AssignedTo] <> '' AND [System.State] NOT IN ('Closed','Done','Removed','Completed','Resolved','Cut') AND [System.ChangedDate] < @Today - ${CHASE_QUIET_DAYS} ORDER BY [System.ChangedDate] ASC`, 60);
  if (!ids.length) return [];
  const items = await batch(token, org, ids, ["System.Title", "System.State", "System.TeamProject", "System.WorkItemType", "System.AssignedTo", "System.ChangedDate", "Microsoft.VSTS.Scheduling.DueDate"]);
  return items.map((w) => {
    const f = w.fields;
    return {
      org, project: f["System.TeamProject"], id: w.id,
      title: f["System.Title"], type: f["System.WorkItemType"], state: f["System.State"],
      assignee: f["System.AssignedTo"]?.displayName ?? "Unknown",
      changed: f["System.ChangedDate"], due: f["Microsoft.VSTS.Scheduling.DueDate"] || null,
      url: `https://dev.azure.com/${org}/${encodeURIComponent(f["System.TeamProject"])}/_workitems/edit/${w.id}`,
    };
  });
}

type OrgInbox = { prs: Pr[]; builds: Build[]; activity: Activity[]; chasing: Chase[]; errors: OrgError[] };

async function orgInbox(token: string, org: string): Promise<OrgInbox> {
  const me = await whoAmI(token, org);
  const out: OrgInbox = { prs: [], builds: [], activity: [], chasing: [], errors: [] };
  const run = async <K extends "prs" | "builds" | "activity" | "chasing">(k: K, fn: () => Promise<OrgInbox[K]>) => {
    try { out[k] = await fn(); } catch (e) { out.errors.push({ org, error: `${k}: ${(e as Error).message}` }); }
  };
  await Promise.all([
    run("prs", () => orgPrs(token, org, me)),
    run("builds", () => orgBuilds(token, org, me)),
    run("activity", () => orgActivity(token, org, me)),
    run("chasing", () => orgChasing(token, org)),
  ]);
  return out;
}

let inbox: { at: number; value: InboxResponse | null } = { at: 0, value: null };
export async function fetchInbox(fresh = false): Promise<InboxResponse> {
  if (!fresh && inbox.value && Date.now() - inbox.at < 2 * 60 * 1000) return inbox.value;
  const { done, errors, unsigned } = await collect(orgInbox);
  const all = [...done.values()];
  const value: InboxResponse = {
    prs: all.flatMap((o) => o.prs).sort((a, b) => Date.parse(a.created) - Date.parse(b.created)),
    builds: all.flatMap((o) => o.builds).sort((a, b) => Date.parse(b.finished) - Date.parse(a.finished)),
    activity: all.flatMap((o) => o.activity).sort((a, b) => Date.parse(b.when) - Date.parse(a.when)),
    chasing: all.flatMap((o) => o.chasing).sort((a, b) => Date.parse(a.changed) - Date.parse(b.changed)),
    errors: [...errors, ...all.flatMap((o) => o.errors)],
    unsigned,
  };
  inbox = { at: Date.now(), value };
  return value;
}

export async function getTask(org: string, id: number) {
  if (!orgTenant.has(org)) await fetchAll();
  const dir = orgTenant.get(org);
  const token = dir ? await getToken(dir) : null;
  if (!token) throw new Error(`No signed-in directory can access org "${org}"`);
  const w = await api<WorkItem>(token, `https://dev.azure.com/${org}/_apis/wit/workitems/${Number(id)}?$expand=relations&api-version=7.1`);
  return { ...mapItem(org, w), description: snippet(w.fields["System.Description"], 4000), relations: (w.relations || []).map((r) => ({ rel: r.rel, url: r.url })) };
}

// the settings page: every directory, whether it is signed in, and the Azure DevOps orgs found there
export async function directoryView(refresh = false): Promise<DirectoriesResponse> {
  const list = await directories(refresh);
  const rows = await Promise.all(list.map(async (d): Promise<Directory> => {
    const t = await tokenFor(d.id);
    const base: Directory = { ...d, signedIn: !!t, account: t?.username ?? null, error: flowError(d.id) ?? null, orgs: [], noAdo: false };
    if (!t) return base;
    try { return { ...base, orgs: await tenantOrgs(d.id, t.token) }; } catch (e) {
      const none = /VSS011031|404/.test((e as Error).message);
      return { ...base, noAdo: none, error: none ? null : (e as Error).message };
    }
  }));
  return { directories: rows, accounts: (await savedAccounts()).map(({ id, username }) => ({ id, username })) };
}
