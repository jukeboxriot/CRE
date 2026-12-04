import { STATUS_LABEL, type WoPriority, type WoStatus } from "@/lib/work-orders";

/** Short human reference for a work order in texts: "WO-1A2B3C". */
export const woRef = (id: string) => `WO-${id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;

/** Dates are stored as UTC midnight (see lib/format), so render the calendar day in UTC. */
const day = (d: Date) => d.toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });

export const APP_NAME = "CRE Platform";
export const OPT_OUT_FOOTER = "Reply STOP to opt out.";

export type WoForText = {
  id: string;
  title: string;
  status: WoStatus;
  priority: WoPriority;
  description?: string | null;
  scheduledDate?: Date | null;
  dueDate?: Date | null;
  locationDescription?: string | null;
  property: { name: string; address: string; city: string; state: string };
  unit?: { unitNumber: string; name?: string | null } | null;
};

const where = (wo: WoForText) =>
  `${wo.property.name}${wo.unit ? `, Suite ${wo.unit.unitNumber}` : ""} (${wo.property.address}, ${wo.property.city})`;

/** Optional deep link; only when SMS_LINK_BASE_URL is set (the app has no vendor login yet, so off by default). */
export const woLink = (id: string, base?: string | null) => (base ? ` ${base.replace(/\/$/, "")}/work-orders/${id}` : "");

export function vendorAssignedText(wo: WoForText, linkBase?: string | null): string {
  const bits = [
    `${APP_NAME}: You've been assigned ${woRef(wo.id)} "${wo.title}" at ${where(wo)}.`,
    `Priority: ${wo.priority[0] + wo.priority.slice(1).toLowerCase()}.`,
    wo.scheduledDate ? `Scheduled ${day(wo.scheduledDate)}.` : "",
    wo.dueDate ? `Due ${day(wo.dueDate)}.` : "",
    wo.locationDescription ? `Location: ${wo.locationDescription}.` : "",
    "Reply to this text to message the property manager.",
  ];
  return bits.filter(Boolean).join(" ") + woLink(wo.id, linkBase);
}

export function vendorUpdateText(wo: WoForText, changes: string[], linkBase?: string | null): string {
  return `${APP_NAME}: Update on ${woRef(wo.id)} "${wo.title}" at ${wo.property.name}${wo.unit ? `, Suite ${wo.unit.unitNumber}` : ""}: ${changes.join("; ")}.${woLink(wo.id, linkBase)}`;
}

export function vendorUnassignedText(wo: WoForText): string {
  return `${APP_NAME}: ${woRef(wo.id)} "${wo.title}" at ${wo.property.name} has been reassigned. No further action is needed from you.`;
}

const TENANT_STATUS_COPY: Partial<Record<WoStatus, string>> = {
  OPEN: "is open and in our queue",
  BID_REQUESTED: "is with vendors for pricing",
  PENDING_VENDOR: "has been assigned to a vendor",
  IN_PROGRESS: "is in progress",
  COMPLETED: "is complete",
  CANCELLED: "has been cancelled",
};

export function tenantStatusText(wo: WoForText, created = false): string {
  const what = created ? "has been opened" : (TENANT_STATUS_COPY[wo.status] ?? `is now ${STATUS_LABEL[wo.status]}`);
  const sched = wo.scheduledDate && !["COMPLETED", "CANCELLED"].includes(wo.status) ? ` Scheduled ${day(wo.scheduledDate)}.` : "";
  const tail = wo.status === "COMPLETED" ? " Reply if anything still isn't right." : " Reply here with any questions.";
  return `${APP_NAME}: Your maintenance request ${woRef(wo.id)} "${wo.title}" at ${wo.property.name}${wo.unit ? `, Suite ${wo.unit.unitNumber}` : ""} ${what}.${sched}${tail}`;
}

export function requestAckText(wo: { id: string; title: string }, firstName?: string | null): string {
  return `${APP_NAME}: Thanks${firstName ? `, ${firstName}` : ""}. We logged your request as ${woRef(wo.id)} "${wo.title}" and will text updates here. Start a text with NEW to report a different issue.`;
}

export const HELP_TEXT = `${APP_NAME} maintenance texts. Text your issue to open a request, or reply to a work order text. Msg & data rates may apply. ${OPT_OUT_FOOTER}`;
export const STOP_TEXT = `${APP_NAME}: You're unsubscribed and won't get more texts. Reply START to resubscribe.`;
export const START_TEXT = `${APP_NAME}: You're resubscribed to maintenance texts. ${OPT_OUT_FOOTER}`;

/** A one-line work order title from a texted-in request: first sentence/line, max 80 chars. */
export function titleFromRequest(body: string): string {
  const clean = body.replace(/\s+/g, " ").trim();
  if (!clean) return "Texted-in maintenance request";
  const first = clean.split(/(?<=[.!?])\s|\n/)[0].replace(/[.!?]+$/, "").trim() || clean;
  const t = first.length > 80 ? `${first.slice(0, 77).replace(/\s+\S*$/, "")}…` : first;
  return t.charAt(0).toUpperCase() + t.slice(1);
}

const CATEGORY_RULES: [string, RegExp][] = [
  ["Kitchen Exhaust / Hood", /\b(hood|exhaust fan|grease duct|make[- ]?up air|ansul)\b/i],
  ["Refrigeration", /\b(walk[- ]?in|cooler|freezer|fridge|refrigerat\w*|ice machine)\b/i],
  ["HVAC", /\b(hvac|a\/?c|air ?condition\w*|ac unit|rtu|heat(er|ing)?|furnace|thermostat|no cool\w*|not cooling|too (hot|cold))\b/i],
  ["Plumbing", /\b(leak\w*|toilet|sink|drain|clog\w*|water heater|pipe|grease trap|faucet|flood\w*|sewer)\b/i],
  ["Electrical", /\b(power|outlet|breaker|electric\w*|lights?|spark\w*|wiring)\b/i],
  ["Roofing", /\b(roof|ceiling stain|ceiling leak)\b/i],
  ["Glass / Storefront", /\b(glass|window|storefront|door (closer|lock)|broken door)\b/i],
  ["Paving / Parking Lot", /\b(parking|pothole|asphalt|curb)\b/i],
  ["Landscaping", /\b(landscap\w*|irrigation|sprinkler|tree|shrub)\b/i],
  ["Fire Safety", /\b(fire alarm|sprinkler head|extinguisher|smoke detector)\b/i],
];

export function guessCategory(body: string): string | undefined {
  return CATEGORY_RULES.find(([, re]) => re.test(body))?.[0];
}

export function guessPriority(body: string): WoPriority {
  if (/\b(fire|smoke|gas (leak|smell)|smell(s)? (of )?gas|sparks?|sparking|flood\w*|sewage|no power|electrical fire|emergency)\b/i.test(body)) return "EMERGENCY";
  if (/\b(urgent|asap|leak\w*|not cooling|no (heat|ac|a\/c|water)|walk[- ]?in.*(warm|down)|freezer.*(warm|down)|closed|can'?t open)\b/i.test(body)) return "HIGH";
  return "MEDIUM";
}

export type VendorSnapshot = {
  status: WoStatus;
  vendorId: string | null;
  scheduledDate: Date | null;
  dueDate: Date | null;
  priority: WoPriority;
  title: string;
  description: string | null;
  locationDescription: string | null;
};

const sameDay = (a: Date | null, b: Date | null) => (a?.getTime() ?? null) === (b?.getTime() ?? null);

/** What changed on a work order that the assigned vendor should hear about (status, schedule, scope). */
export function vendorChanges(before: VendorSnapshot, after: VendorSnapshot): string[] {
  const out: string[] = [];
  if (before.status !== after.status) out.push(`status is now ${STATUS_LABEL[after.status]}`);
  if (!sameDay(before.scheduledDate, after.scheduledDate))
    out.push(after.scheduledDate ? `scheduled ${day(after.scheduledDate)}` : "schedule cleared");
  if (!sameDay(before.dueDate, after.dueDate)) out.push(after.dueDate ? `due ${day(after.dueDate)}` : "due date cleared");
  if (before.priority !== after.priority) out.push(`priority ${after.priority[0] + after.priority.slice(1).toLowerCase()}`);
  if (before.title !== after.title || (before.description ?? "") !== (after.description ?? "")) out.push("scope/description updated");
  if ((before.locationDescription ?? "") !== (after.locationDescription ?? "") && after.locationDescription) out.push(`location: ${after.locationDescription}`);
  return out;
}

/** Message times are shown in the portfolio's time zone. */
export const SMS_TIME_ZONE = "America/Toronto";
export const fmtMessageTime = (d: Date) =>
  `${d.toLocaleString("en-US", { timeZone: SMS_TIME_ZONE, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} ET`;
