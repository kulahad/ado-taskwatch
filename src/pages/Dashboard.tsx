import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowUpDown, AtSign, CalendarClock, Clock, ExternalLink, GitPullRequest, ListTodo, UserRoundSearch, Settings, MessageSquare, RefreshCw, TriangleAlert, Wrench } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme-toggle";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { ago, attention, daysSince, SOON_DAYS, STALE_DAYS, type InboxResponse, type DirectoriesResponse, type Task, type TasksResponse } from "@/lib/tasks";

const getJson = async <T,>(url: string): Promise<T> => (await fetch(url)).json();
const uniq = (xs: string[]) => [...new Set(xs)].sort();
const NO_PROFILE = "VSS011031";
const ATTENTION_PREVIEW = 8;
const INBOX_PREVIEW = 5;

const COLS: { key: keyof Task; label: string }[] = [
  { key: "org", label: "Org" }, { key: "project", label: "Project" }, { key: "title", label: "Title" },
  { key: "type", label: "Type" }, { key: "state", label: "State" }, { key: "priority", label: "Pri" },
  { key: "due", label: "Due" }, { key: "changed", label: "Changed" },
];

const TONES = {
  primary: { card: "border-t-4 border-t-primary", icon: "bg-primary/10 text-primary", value: "" },
  destructive: { card: "border-t-4 border-t-destructive", icon: "bg-destructive/10 text-destructive", value: "text-destructive" },
  warning: { card: "border-t-4 border-t-warning", icon: "bg-warning/20 text-warning-foreground", value: "" },
  muted: { card: "border-t-4 border-t-chart-5", icon: "bg-chart-5/10 text-chart-5", value: "" },
};

const STATE_VARIANT: Record<string, "default" | "success" | "outline"> = { Active: "default", Resolved: "success", Release: "success", Done: "success" };

function Stat({ title, value, hint, icon: Icon, tone }: { title: string; value: number; hint: string; icon: typeof ListTodo; tone: keyof typeof TONES }) {
  const c = TONES[tone];
  return (
    <Card className={c.card}>
      <CardHeader>
        <CardDescription className="flex items-center justify-between">{title}<span className={cn("flex size-8 items-center justify-center rounded-lg", c.icon)}><Icon className="size-4" /></span></CardDescription>
        <CardTitle className={cn("text-3xl tabular-nums", value > 0 && c.value)}>{value}</CardTitle>
      </CardHeader>
      <CardContent className="text-xs text-muted-foreground">{hint}</CardContent>
    </Card>
  );
}

function InboxCard({ title, description, count, icon: Icon, empty, children }: { title: string; description: string; count?: number; icon: typeof ListTodo; empty: string; children: React.ReactNode[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? children : children.slice(0, INBOX_PREVIEW);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Icon className="size-4 text-primary" />{title}{count === undefined ? null : <Badge variant={count ? "default" : "secondary"}>{count}</Badge>}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {count === undefined ? <Skeleton className="h-24" /> : children.length === 0 ? <p className="text-sm text-muted-foreground">{empty}</p> : shown.map((c, i) => (
          <div key={i} className="flex flex-col gap-3">{i > 0 && <Separator />}{c}</div>
        ))}
        {children.length > INBOX_PREVIEW && (
          <Button variant="ghost" size="sm" className="self-start" onClick={() => setAll((v) => !v)}>{all ? "Show fewer" : `Show all ${children.length}`}</Button>
        )}
      </CardContent>
    </Card>
  );
}

function Row({ href, title, meta, badges, extra }: { href: string; title: string; meta: string; badges?: React.ReactNode; extra?: string }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-start justify-between gap-2">
        <a href={href} target="_blank" rel="noopener" className="font-medium hover:underline">{title}</a>
        <div className="flex shrink-0 gap-1">{badges}</div>
      </div>
      <span className="text-xs text-muted-foreground">{meta}</span>
      {extra && <p className="line-clamp-2 text-xs text-muted-foreground">{extra}</p>}
    </div>
  );
}

function FilterSelect({ value, onChange, all, options }: { value: string; onChange: (v: string) => void; all: string; options: string[] }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="w-44"><SelectValue placeholder={all} /></SelectTrigger>
      <SelectContent>
        <SelectGroup>
          <SelectItem value="all">{all}</SelectItem>
          {options.map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

export function Dashboard() {
  const [data, setData] = useState<TasksResponse | null>(null);
  const [inbox, setInbox] = useState<InboxResponse | null>(null);
  const [dirs, setDirs] = useState<DirectoriesResponse | null>(null);
  const [org, setOrg] = useState("all");
  const [state, setState] = useState("all");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: keyof Task; dir: 1 | -1 }>({ key: "changed", dir: -1 });
  const [showAll, setShowAll] = useState(false);
  const [loading, setLoading] = useState(false);
  const [stamp, setStamp] = useState("");

  const refresh = useCallback(async (fresh = false) => {
    setLoading(true);
    try {
      const [t, d, i] = await Promise.all([
        getJson<DirectoriesResponse>("/api/directories"), getJson<TasksResponse>("/api/tasks"), getJson<InboxResponse>(`/api/inbox${fresh ? "?fresh=1" : ""}`),
      ]);
      setDirs(t);
      setData(d);
      setInbox(i);
      setStamp(new Date().toLocaleTimeString());
    } finally { setLoading(false); }
  }, []);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 5 * 60 * 1000);
    return () => clearInterval(t);
  }, [refresh]);

  const signedIn = dirs?.directories.filter((d) => d.signedIn).length ?? 0;

  const tasks = data?.tasks ?? [];
  const flagged = useMemo(
    () => tasks.map((t) => ({ t, ...attention(t) })).filter((x) => x.reasons.length).sort((a, b) => b.score - a.score),
    [tasks],
  );
  const overdue = flagged.filter((x) => x.reasons.some((r) => r.variant === "destructive")).length;
  const soon = flagged.filter((x) => x.reasons.some((r) => r.label.startsWith("Due"))).length;
  const stale = flagged.filter((x) => x.reasons.some((r) => r.label.startsWith("Idle"))).length;

  const rows = useMemo(() => {
    const needle = q.toLowerCase();
    return tasks
      .filter((t) => (org === "all" || t.org === org) && (state === "all" || t.state === state) && t.title.toLowerCase().includes(needle))
      .sort((a, b) => ((a[sort.key] ?? "") > (b[sort.key] ?? "") ? 1 : -1) * sort.dir);
  }, [tasks, org, state, q, sort]);

  const byOrg = Object.entries(tasks.reduce<Record<string, number>>((m, t) => ({ ...m, [t.org]: (m[t.org] || 0) + 1 }), {}));
  const allErrors = [...(data?.errors ?? []), ...(inbox?.errors ?? [])];
  const realErrors = allErrors.filter((e) => !e.error.includes(NO_PROFILE));
  const noProfile = [...new Set(allErrors.filter((e) => e.error.includes(NO_PROFILE)).map((e) => e.org.replace(/^\(|\)$/g, "")))];
  const shown = showAll ? flagged : flagged.slice(0, ATTENTION_PREVIEW);

  return (
    <main className="mx-auto flex max-w-7xl flex-col gap-6 p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-primary">My Azure DevOps tasks</h1>
          <p className="text-sm text-muted-foreground">{stamp ? `Updated ${stamp}` : "Loading…"}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ThemeToggle />
          <Button size="sm" variant="outline" onClick={() => { location.hash = "/settings"; }}>
            <Settings data-icon="inline-start" />Directories{dirs ? ` ${signedIn}/${dirs.directories.length}` : ""}
          </Button>
          <Button size="sm" onClick={() => refresh(true)} disabled={loading}><RefreshCw data-icon="inline-start" />Refresh</Button>
        </div>
      </header>

      {dirs && signedIn === 0 && (
        <Alert>
          <Settings />
          <AlertTitle>Sign in to get started</AlertTitle>
          <AlertDescription>Open Directories and sign in with your Microsoft account. The rest are found automatically.</AlertDescription>
        </Alert>
      )}

      {realErrors.length > 0 && (
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertTitle>Some organisations failed to load</AlertTitle>
          <AlertDescription>
            <ul className="flex flex-col gap-1">{realErrors.map((e) => <li key={e.org}>{e.org}: {e.error}</li>)}</ul>
          </AlertDescription>
        </Alert>
      )}

      {!data ? (
        <div className="grid gap-4 md:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-32" />)}</div>
      ) : (
        <>
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat title="Open tasks" value={tasks.length} hint={byOrg.map(([o, n]) => `${o} ${n}`).join(" · ") || "Nothing assigned"} icon={ListTodo} tone="primary" />
            <Stat title="Overdue" value={overdue} hint="Past their due date" icon={TriangleAlert} tone="destructive" />
            <Stat title="Due soon" value={soon} hint={`Within ${SOON_DAYS} days`} icon={CalendarClock} tone="warning" />
            <Stat title="Gone quiet" value={stale} hint={`No update in ${STALE_DAYS}+ days`} icon={Clock} tone="muted" />
          </section>

          <section className="grid gap-4 md:grid-cols-2">
            <InboxCard title="Mentions" description="Work items whose latest comment mentions you, or where a mention from the last 3 days is still unanswered." count={inbox?.activity.length} icon={MessageSquare} empty="No unanswered mentions.">
              {(inbox?.activity ?? []).map((x) => (
                <Row key={`${x.org}/${x.id}`} href={x.url} title={x.title}
                  meta={`${x.by} · ${ago(x.when)} · ${x.org} · #${x.id}`} extra={x.snippet}
                  badges={<Badge><AtSign data-icon="inline-start" />Mentioned you</Badge>} />
              ))}
            </InboxCard>
            <InboxCard title="PRs to review" description="Active pull requests waiting for your vote." count={inbox?.prs.length} icon={GitPullRequest} empty="No pull requests waiting.">
              {(inbox?.prs ?? []).map((x) => (
                <Row key={`${x.org}/${x.id}`} href={x.url} title={x.title}
                  meta={`${x.author} · ${x.repo} · ${x.org} · opened ${ago(x.created)}`}
                  badges={<>{x.required && <Badge variant="outline">Required</Badge>}{daysSince(x.created) >= 3 && <Badge variant="warning">{daysSince(x.created)}d old</Badge>}</>} />
              ))}
            </InboxCard>
            <InboxCard title="Failed builds" description="Your runs in the last 7 days whose latest result on that branch failed." count={inbox?.builds.length} icon={Wrench} empty="No failing builds.">
              {(inbox?.builds ?? []).map((x) => (
                <Row key={`${x.org}/${x.id}`} href={x.url} title={`${x.pipeline} · ${x.branch}`}
                  meta={`${x.number} · ${x.project} · ${x.org} · ${ago(x.finished)}`}
                  badges={<Badge variant={x.result === "failed" ? "destructive" : "warning"}>{x.result === "failed" ? "Failed" : "Partial"}</Badge>} />
              ))}
            </InboxCard>
            <InboxCard title="Chasing" description="Items you created, now assigned to someone else, with no update for 7+ days." count={inbox?.chasing.length} icon={UserRoundSearch} empty="Nothing to chase.">
              {(inbox?.chasing ?? []).map((x) => (
                <Row key={`${x.org}/${x.id}`} href={x.url} title={x.title}
                  meta={`${x.assignee} · ${x.state} · ${x.org} · #${x.id}`}
                  badges={<>{x.due && Date.parse(x.due) < Date.now() && <Badge variant="destructive">Overdue</Badge>}<Badge variant={daysSince(x.changed) >= 30 ? "warning" : "secondary"}>Quiet {daysSince(x.changed)}d</Badge></>} />
              ))}
            </InboxCard>
          </section>

          <Card>
            <CardHeader>
              <CardTitle>All open tasks</CardTitle>
              <CardDescription>{rows.length} of {tasks.length} shown</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="flex flex-wrap gap-2">
                <FilterSelect value={org} onChange={setOrg} all="All orgs" options={uniq(tasks.map((t) => t.org))} />
                <FilterSelect value={state} onChange={setState} all="All states" options={uniq(tasks.map((t) => t.state))} />
                <Input className="w-64" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title…" />
              </div>
              {rows.length === 0 ? (
                <Empty><EmptyHeader><EmptyTitle>No tasks match</EmptyTitle><EmptyDescription>Try clearing a filter.</EmptyDescription></EmptyHeader></Empty>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      {COLS.map((c) => (
                        <TableHead key={c.key}>
                          <Button variant="ghost" size="sm" onClick={() => setSort((s) => ({ key: c.key, dir: s.key === c.key ? (-s.dir as 1 | -1) : 1 }))}>
                            {c.label}<ArrowUpDown data-icon="inline-end" />
                          </Button>
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((t) => (
                      <TableRow key={`${t.org}/${t.id}`}>
                        <TableCell>{t.org}</TableCell>
                        <TableCell>{t.project}</TableCell>
                        <TableCell className="max-w-md">
                          <div className="flex items-center gap-2">
                            <a href={t.url} target="_blank" rel="noopener" className="inline-flex min-w-0 items-center gap-1 hover:underline">
                              <span className="truncate">{t.title}</span><ExternalLink className="size-3 shrink-0 text-muted-foreground" />
                            </a>
                            {!t.changedByMe && t.changedBy && daysSince(t.changed) <= 7 && <Badge variant="secondary" className="shrink-0">Updated by {t.changedBy}</Badge>}
                          </div>
                        </TableCell>
                        <TableCell>{t.type}</TableCell>
                        <TableCell><Badge variant={STATE_VARIANT[t.state] ?? "outline"}>{t.state}</Badge></TableCell>
                        <TableCell>{t.priority}</TableCell>
                        <TableCell>{t.due && (Date.parse(t.due) < Date.now() ? <Badge variant="destructive">{t.due.slice(0, 10)}</Badge> : t.due.slice(0, 10))}</TableCell>
                        <TableCell className="text-muted-foreground">{daysSince(t.changed)}d ago</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Needs your attention</CardTitle>
              <CardDescription>Overdue, due soon, P1, or idle for {STALE_DAYS}+ days. Most urgent first.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {flagged.length === 0 ? (
                <Empty><EmptyHeader><EmptyTitle>Nothing needs attention</EmptyTitle><EmptyDescription>No overdue, urgent or stale tasks.</EmptyDescription></EmptyHeader></Empty>
              ) : shown.map(({ t, reasons }, i) => (
                <div key={`${t.org}/${t.id}`} className="flex flex-col gap-3">
                  {i > 0 && <Separator />}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-col gap-1">
                      <a href={t.url} target="_blank" rel="noopener" className="truncate font-medium hover:underline">{t.title}</a>
                      <span className="text-xs text-muted-foreground">{t.org} · {t.project} · {t.type} #{t.id} · {t.state}</span>
                    </div>
                    <div className="flex gap-1">{reasons.map((r) => <Badge key={r.label} variant={r.variant}>{r.label}</Badge>)}</div>
                  </div>
                </div>
              ))}
              {flagged.length > ATTENTION_PREVIEW && (
                <Button variant="ghost" size="sm" className="self-start" onClick={() => setShowAll((v) => !v)}>
                  {showAll ? "Show fewer" : `Show all ${flagged.length}`}
                </Button>
              )}
            </CardContent>
          </Card>

          {noProfile.length > 0 && (
            <p className="text-xs text-muted-foreground">No Azure DevOps profile in: {noProfile.join(", ")}.</p>
          )}
        </>
      )}
    </main>
  );
}
