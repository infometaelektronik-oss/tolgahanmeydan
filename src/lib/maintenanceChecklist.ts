import fs from "node:fs";
import path from "node:path";

export type FixTaskStatus = "pending" | "in_progress" | "completed" | "blocked_pending_user" | "awaiting_user_approval";

export interface FixTaskItem {
  id: string;
  title: string;
  status: FixTaskStatus;
  files: string[];
  notes: string;
}

export interface MaintenanceChecklist {
  project: string;
  rulesDoc: string;
  lastUpdated: string;
  tasks: FixTaskItem[];
}

const CHECKLIST_PATH = path.resolve(process.cwd(), "data/fix_checklist.json");

export function getMaintenanceChecklist(): MaintenanceChecklist {
  const raw = fs.readFileSync(CHECKLIST_PATH, "utf8");
  return JSON.parse(raw) as MaintenanceChecklist;
}

export function updateMaintenanceTaskStatus(
  taskId: string,
  status: FixTaskStatus,
  notes?: string,
): MaintenanceChecklist {
  const checklist = getMaintenanceChecklist();
  const target = checklist.tasks.find((t) => t.id === taskId);
  if (target) {
    target.status = status;
    if (notes !== undefined) target.notes = notes;
  }
  checklist.lastUpdated = new Date().toISOString();
  fs.writeFileSync(CHECKLIST_PATH, JSON.stringify(checklist, null, 2) + "\n", "utf8");
  return checklist;
}

export function getNextPendingFixTasks(): FixTaskItem[] {
  const checklist = getMaintenanceChecklist();
  return checklist.tasks.filter((t) => t.status === "pending" || t.status === "in_progress");
}
