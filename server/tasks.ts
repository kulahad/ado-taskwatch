import type { Task } from "../shared/types.ts";

export const FIELDS = [
  "System.Id", "System.Title", "System.WorkItemType", "System.State", "System.TeamProject",
  "Microsoft.VSTS.Common.Priority", "System.IterationPath", "System.ChangedDate", "System.ChangedBy",
  "Microsoft.VSTS.Scheduling.DueDate", "Microsoft.VSTS.Scheduling.TargetDate",
];

export type Identity = { displayName?: string; id?: string };
// Azure DevOps work item as returned by the batch and single-item endpoints. Only the fields we request are present.
export type WorkItem = {
  id: number;
  fields: {
    "System.Title": string; "System.WorkItemType": string; "System.State": string; "System.TeamProject": string;
    "System.IterationPath": string; "System.ChangedDate": string;
    "Microsoft.VSTS.Common.Priority"?: number; "System.ChangedBy"?: Identity; "System.AssignedTo"?: Identity;
    "Microsoft.VSTS.Scheduling.DueDate"?: string; "Microsoft.VSTS.Scheduling.TargetDate"?: string; "System.Description"?: string;
  };
  relations?: { rel: string; url: string }[];
};

export function mapItem(org: string, w: WorkItem, meId?: string): Task {
  const f = w.fields;
  const by = f["System.ChangedBy"];
  return {
    org,
    project: f["System.TeamProject"],
    id: w.id,
    title: f["System.Title"],
    type: f["System.WorkItemType"],
    state: f["System.State"],
    priority: f["Microsoft.VSTS.Common.Priority"] ?? null,
    iteration: f["System.IterationPath"],
    due: f["Microsoft.VSTS.Scheduling.DueDate"] || f["Microsoft.VSTS.Scheduling.TargetDate"] || null,
    changed: f["System.ChangedDate"],
    changedBy: by?.displayName ?? null,
    changedByMe: !!meId && by?.id === meId,
    url: `https://dev.azure.com/${org}/${encodeURIComponent(f["System.TeamProject"])}/_workitems/edit/${w.id}`,
  };
}

export function attention(tasks: Task[], staleDays = 14, now = Date.now()) {
  const day = 864e5;
  return tasks
    .map((t) => ({
      ...t,
      overdue: !!t.due && Date.parse(t.due) < now,
      stale: now - Date.parse(t.changed) > staleDays * day,
    }))
    .filter((t) => t.overdue || t.stale);
}

const ENTITIES: Record<string, string> = { "&nbsp;": " ", "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };

export function snippet(text: unknown, max = 160): string {
  const t = String(text ?? "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/@<[0-9a-f-]{36}>/gi, "@someone")
    .replace(/<br\s*\/?>|<\/(div|p)>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&(nbsp|amp|lt|gt|quot|#39);/g, (m) => ENTITIES[m])
    .replace(/\s+/g, " ")
    .trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}
