import { startOfTodayUtc } from "@/lib/calc";

export type WoStatus = "DRAFT" | "OPEN" | "BID_REQUESTED" | "PENDING_VENDOR" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
export type WoPriority = "LOW" | "MEDIUM" | "HIGH" | "EMERGENCY";

export const STATUS_LABEL: Record<WoStatus, string> = {
  DRAFT: "Draft",
  OPEN: "Open",
  BID_REQUESTED: "Bids requested",
  PENDING_VENDOR: "Pending vendor",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

export const PRIORITY_LABEL: Record<WoPriority, string> = { LOW: "Low", MEDIUM: "Medium", HIGH: "High", EMERGENCY: "Emergency" };

/** Pin / badge colours by priority (also used by the map legend). */
export const PRIORITY_COLOR: Record<WoPriority, string> = {
  LOW: "#3b82f6",
  MEDIUM: "#eab308",
  HIGH: "#f97316",
  EMERGENCY: "#dc2626",
};

export const STATUS_ORDER: WoStatus[] = ["DRAFT", "OPEN", "BID_REQUESTED", "PENDING_VENDOR", "IN_PROGRESS", "COMPLETED", "CANCELLED"];
export const CLOSED_STATUSES: WoStatus[] = ["COMPLETED", "CANCELLED"];
/** "Open" = anything not completed or cancelled (drafts included). */
export const OPEN_STATUSES: WoStatus[] = ["DRAFT", "OPEN", "BID_REQUESTED", "PENDING_VENDOR", "IN_PROGRESS"];

export const isOpenStatus = (s: WoStatus) => !CLOSED_STATUSES.includes(s);

/** Workflow: which statuses a work order can move to from each status. */
export const TRANSITIONS: Record<WoStatus, WoStatus[]> = {
  DRAFT: ["OPEN", "CANCELLED"],
  OPEN: ["BID_REQUESTED", "PENDING_VENDOR", "IN_PROGRESS", "CANCELLED"],
  BID_REQUESTED: ["PENDING_VENDOR", "OPEN", "CANCELLED"],
  PENDING_VENDOR: ["IN_PROGRESS", "BID_REQUESTED", "OPEN", "CANCELLED"],
  IN_PROGRESS: ["COMPLETED", "PENDING_VENDOR", "CANCELLED"],
  COMPLETED: ["IN_PROGRESS"], // reopen
  CANCELLED: ["OPEN"], // reopen
};

export const CATEGORIES = [
  "HVAC",
  "Refrigeration",
  "Plumbing",
  "Electrical",
  "Kitchen Exhaust / Hood",
  "Roofing",
  "Landscaping",
  "Paving / Parking Lot",
  "Glass / Storefront",
  "Fire Safety",
  "General",
];

export function isOverdue(wo: { dueDate: Date | null; status: WoStatus }, now = new Date()) {
  return !!wo.dueDate && isOpenStatus(wo.status) && wo.dueDate < startOfTodayUtc(now);
}

export function daysOverdue(due: Date, now = new Date()) {
  return Math.max(0, Math.round((startOfTodayUtc(now).getTime() - due.getTime()) / 86_400_000));
}

export const PRIORITY_RANK: Record<WoPriority, number> = { LOW: 0, MEDIUM: 1, HIGH: 2, EMERGENCY: 3 };

/** Whether a Mapbox token is really configured (the .env.example placeholder doesn't count). */
export function mapboxTokenConfigured(token: string | undefined) {
  return !!token && !/your/i.test(token) && token.startsWith("pk.");
}

/** Sort: overdue first, then priority (high→low), then deadline (soonest, none last). */
export function sortByUrgency<T extends { dueDate: Date | null; status: WoStatus; priority: WoPriority }>(list: T[]): T[] {
  return [...list].sort((a, b) => {
    const oa = isOverdue(a) ? 1 : 0;
    const ob = isOverdue(b) ? 1 : 0;
    if (oa !== ob) return ob - oa;
    if (PRIORITY_RANK[a.priority] !== PRIORITY_RANK[b.priority]) return PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority];
    return (a.dueDate?.getTime() ?? Infinity) - (b.dueDate?.getTime() ?? Infinity);
  });
}
