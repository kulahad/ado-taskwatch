// Shapes shared by the server (JSON it returns) and the UI (JSON it reads).

export type Task = {
  org: string; project: string; id: number; title: string; type: string; state: string;
  priority: number | null; iteration: string; due: string | null; changed: string; changedBy: string | null; changedByMe: boolean; url: string;
};
export type OrgError = { org: string; error: string };

export type Directory = { id: string; name: string; domain: string; signedIn: boolean; account: string | null; error: string | null; orgs: string[]; noAdo: boolean };
export type SavedAccount = { id: string; username: string };
export type DirectoriesResponse = { directories: Directory[]; accounts: SavedAccount[] };
export type TasksResponse = { tasks: Task[]; errors: OrgError[]; unsigned: string[] };

export type Pr = { org: string; project: string; repo: string; id: number; title: string; author: string; created: string; required: boolean; url: string };
export type Build = { org: string; project: string; id: number; number: string; pipeline: string; branch: string; result: "failed" | "partiallySucceeded"; finished: string; url: string };
export type Activity = { org: string; project: string; id: number; title: string; type: string; state: string; by: string; when: string; snippet: string; url: string };
export type Chase = { org: string; project: string; id: number; title: string; type: string; state: string; assignee: string; changed: string; due: string | null; url: string };
export type InboxResponse = { prs: Pr[]; builds: Build[]; activity: Activity[]; chasing: Chase[]; errors: OrgError[]; unsigned: string[] };
