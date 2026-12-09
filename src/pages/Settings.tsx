import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, CircleCheck, LogIn, LogOut, RefreshCw, TriangleAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme-toggle";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { DirectoriesResponse, Directory } from "@/lib/tasks";

const BOOTSTRAP = "organizations";

function Status({ d }: { d: Directory }) {
  if (d.error) return <Badge variant="destructive"><TriangleAlert data-icon="inline-start" />Problem</Badge>;
  if (d.signedIn) return <Badge variant="success"><CircleCheck data-icon="inline-start" />Connected</Badge>;
  return <Badge variant="outline">Needs sign-in</Badge>;
}

export function SettingsPage() {
  const [data, setData] = useState<DirectoriesResponse | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (refresh = false) => {
    setLoading(true);
    try { setData(await (await fetch(`/api/directories${refresh ? "?refresh=1" : ""}`)).json()); } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const signIn = async (id: string) => {
    const { url } = await (await fetch(`/api/auth/${id}`, { method: "POST" })).json();
    location.href = url;
  };
  const signOut = async (id: string) => {
    await fetch(`/api/auth/${encodeURIComponent(id)}`, { method: "DELETE" });
    load(true);
  };

  const dirs = data?.directories ?? [];
  const accounts = data?.accounts ?? [];

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-6 p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button size="sm" variant="outline" onClick={() => { location.hash = ""; }}><ArrowLeft data-icon="inline-start" />Dashboard</Button>
          <div>
            <h1 className="text-2xl font-semibold text-primary">Directories</h1>
            <p className="text-sm text-muted-foreground">Every directory your account belongs to, found automatically.</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Button size="sm" onClick={() => load(true)} disabled={loading}><RefreshCw data-icon="inline-start" />Refresh list</Button>
        </div>
      </header>

      {!data ? (
        <Skeleton className="h-48" />
      ) : accounts.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>Sign in to get started</EmptyTitle>
            <EmptyDescription>Sign in once with your Microsoft work account. Your other directories and their Azure DevOps organisations are found for you.</EmptyDescription>
          </EmptyHeader>
          <Button onClick={() => signIn(BOOTSTRAP)}><LogIn data-icon="inline-start" />Sign in with Microsoft</Button>
        </Empty>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Signed-in account</CardTitle>
              <CardDescription>One sign-in covers every directory below, unless a directory demands extra verification.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {accounts.map((a) => (
                <div key={a.id} className="flex items-center justify-between gap-2">
                  <span className="font-medium">{a.username}</span>
                  <Button size="sm" variant="outline" onClick={() => signOut(a.id)}><LogOut data-icon="inline-start" />Sign out</Button>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Directories</CardTitle>
              <CardDescription>{dirs.filter((d) => d.signedIn).length} of {dirs.length} connected</CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Directory</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Azure DevOps organisations</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {dirs.map((d) => (
                    <TableRow key={d.id}>
                      <TableCell>
                        <div className="font-medium">{d.name}</div>
                        <div className="text-xs text-muted-foreground">{d.domain || d.id}</div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col items-start gap-1">
                          <Status d={d} />
                          {d.error && <span className="max-w-xs text-xs text-muted-foreground">{d.error}</span>}
                        </div>
                      </TableCell>
                      <TableCell>
                        {!d.signedIn ? <span className="text-muted-foreground">—</span>
                          : d.orgs.length ? <div className="flex flex-wrap gap-1">{d.orgs.map((o) => <Badge key={o} variant="secondary">{o}</Badge>)}</div>
                          : <span className="text-muted-foreground">None found</span>}
                      </TableCell>
                      <TableCell className="text-right">
                        {!d.signedIn && <Button size="sm" onClick={() => signIn(d.id)}><LogIn data-icon="inline-start" />Sign in</Button>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {dirs.some((d) => !d.signedIn) && (
            <Alert>
              <TriangleAlert />
              <AlertTitle>Some directories need their own sign-in</AlertTitle>
              <AlertDescription>Those directories asked for extra verification, so sign in to each one once.</AlertDescription>
            </Alert>
          )}
        </>
      )}
    </main>
  );
}
