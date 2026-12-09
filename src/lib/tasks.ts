import type { Task } from "../../shared/types.ts";

export type { Activity, Build, Chase, DirectoriesResponse, Directory, InboxResponse, Pr, SavedAccount, Task, TasksResponse } from "../../shared/types.ts";

export const STALE_DAYS = 14;
export const SOON_DAYS = 7;
const DAY = 864e5;

export const daysSince = (iso: string, now = Date.now()) => Math.floor((now - Date.parse(iso)) / DAY);

export type Reason = { label: string; variant: "destructive" | "warning" | "default" | "secondary" | "outline" };

export function attention(t: Task, now = Date.now()): { score: number; reasons: Reason[] } {
  const reasons: Reason[] = [];
  let score = 0;
  if (t.due) {
    const left = Math.ceil((Date.parse(t.due) - now) / DAY);
    if (left < 0) { reasons.push({ label: `Overdue ${-left}d`, variant: "destructive" }); score += 100 - left; }
    else if (left <= SOON_DAYS) { reasons.push({ label: left === 0 ? "Due today" : `Due in ${left}d`, variant: "warning" }); score += 60 - left; }
  }
  if (t.priority === 1) { reasons.push({ label: "P1", variant: "default" }); score += 40; }
  const idle = daysSince(t.changed, now);
  if (idle > STALE_DAYS) { reasons.push({ label: `Idle ${idle}d`, variant: "secondary" }); score += 20 + Math.min(idle, 60) / 10; }
  return { score, reasons };
}

export function ago(iso: string, now = Date.now()) {
  const h = Math.floor((now - Date.parse(iso)) / 36e5);
  return h < 1 ? "just now" : h < 24 ? `${h}h ago` : `${Math.floor(h / 24)}d ago`;
}
