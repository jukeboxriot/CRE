import { z } from "zod";
import { parseCriticalDates } from "@/lib/critical-dates";

export const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

export const reqStr = (label: string, max = 200) =>
  z.string({ required_error: `${label} is required` }).trim().min(1, `${label} is required`).max(max);

export const optStr = (max = 2000) => z.preprocess(blank, z.string().trim().max(max).optional());

export const optNum = (min = 0, max = 1e9) =>
  z.preprocess(blank, z.coerce.number({ invalid_type_error: "Enter a number" }).min(min).max(max).optional());

export const reqNum = (min = 0, max = 1e9) =>
  z.preprocess(blank, z.coerce.number({ invalid_type_error: "Enter a number" }).min(min).max(max));

export const isoDate = z
  .string({ required_error: "Required" })
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .refine((s) => new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s, "Invalid date")
  .transform((s) => new Date(`${s}T00:00:00Z`));

export const PROPERTY_TYPES = ["retail", "restaurant", "mixed"] as const;
export const UNIT_TYPES = ["retail", "restaurant", "storage"] as const;
export const LEASE_TYPES = ["NNN", "MODIFIED_GROSS", "GROSS", "PERCENTAGE"] as const;
export const CHARGE_METHODS = ["PRO_RATA", "FIXED", "NOT_CHARGED"] as const;
export const CAP_TYPES = ["NONE", "ANNUAL_AMOUNT", "ANNUAL_INCREASE"] as const;

export const propertySchema = z
  .object({
    name: reqStr("Name"),
    address: reqStr("Address"),
    city: reqStr("City"),
    state: reqStr("State", 50),
    zip: reqStr("ZIP", 20),
    propertyType: z.enum(PROPERTY_TYPES, { errorMap: () => ({ message: "Choose a type" }) }),
    totalSqFt: optNum(1),
    glaOverride: optNum(1),
    budgetCam: optNum(0),
    budgetInsurance: optNum(0),
    budgetTaxes: optNum(0),
    budgetRepairs: optNum(0),
    lat: optNum(-90, 90),
    lng: optNum(-180, 180),
  })
  .superRefine((v, ctx) => {
    if ((v.lat === undefined) !== (v.lng === undefined)) {
      ctx.addIssue({
        code: "custom",
        path: [v.lat === undefined ? "lat" : "lng"],
        message: "Enter both latitude and longitude, or neither",
      });
    }
  });

export const unitSchema = z.object({
  unitNumber: reqStr("Suite number", 50),
  name: optStr(200),
  sqFt: optNum(1),
  unitType: z.preprocess(blank, z.enum(UNIT_TYPES).optional()),
});

const method = z.preprocess(blank, z.enum(CHARGE_METHODS).default("PRO_RATA"));

export const leaseSchema = z
  .object({
    tenantName: reqStr("Tenant"),
    leaseType: z.enum(LEASE_TYPES, { errorMap: () => ({ message: "Choose a lease type" }) }),
    startDate: isoDate,
    endDate: z.preprocess(blank, isoDate.optional()),
    baseRent: reqNum(0),
    proRataOverridePct: optNum(0, 100),
    camMethod: method,
    camFixedMonthly: optNum(0),
    insuranceMethod: method,
    insuranceFixedMonthly: optNum(0),
    taxMethod: method,
    taxFixedMonthly: optNum(0),
    repairMethod: method,
    repairFixedMonthly: optNum(0),
    camCapType: z.preprocess(blank, z.enum(CAP_TYPES).default("NONE")),
    camCapAmount: optNum(0),
    camCapIncreasePct: optNum(0, 1000),
    camCapBaseYear: z.preprocess(blank, z.coerce.number({ invalid_type_error: "Enter a year" }).int().min(1990).max(2100).optional()),
    repairCapAnnual: optNum(0),
    percentageRent: z.preprocess((v) => v === "on" || v === "true", z.boolean()),
    criticalDates: z.preprocess(blank, z.string().max(5000).optional()),
    notes: optStr(5000),
  })
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (v.endDate && v.endDate < v.startDate) issue("endDate", "End date must be on or after the start date");
    if (v.criticalDates) {
      const r = parseCriticalDates(v.criticalDates);
      if (!r.ok) issue("criticalDates", r.error);
    }
    if (v.camMethod === "FIXED" && v.camFixedMonthly === undefined) issue("camFixedMonthly", "Enter the fixed monthly CAM amount");
    if (v.insuranceMethod === "FIXED" && v.insuranceFixedMonthly === undefined) issue("insuranceFixedMonthly", "Enter the fixed monthly insurance amount");
    if (v.taxMethod === "FIXED" && v.taxFixedMonthly === undefined) issue("taxFixedMonthly", "Enter the fixed monthly tax amount");
    if (v.repairMethod === "FIXED" && v.repairFixedMonthly === undefined) issue("repairFixedMonthly", "Enter the fixed monthly repairs amount");
    if (v.camCapType === "ANNUAL_AMOUNT" && v.camCapAmount === undefined) issue("camCapAmount", "Enter the annual CAM cap");
    if (v.camCapType === "ANNUAL_INCREASE") {
      if (v.camCapAmount === undefined) issue("camCapAmount", "Enter the base-year annual CAM");
      if (v.camCapIncreasePct === undefined) issue("camCapIncreasePct", "Enter the allowed annual increase %");
      if (v.camCapBaseYear === undefined) issue("camCapBaseYear", "Enter the base year");
    }
  });

export type PropertyInput = z.infer<typeof propertySchema>;
export type UnitInput = z.infer<typeof unitSchema>;
export type LeaseInput = z.infer<typeof leaseSchema>;

// ------------------------------------------------------------ work orders & vendors
export const WO_STATUSES = ["DRAFT", "OPEN", "BID_REQUESTED", "PENDING_VENDOR", "IN_PROGRESS", "COMPLETED", "CANCELLED"] as const;
export const WO_PRIORITIES = ["LOW", "MEDIUM", "HIGH", "EMERGENCY"] as const;

export const workOrderSchema = z
  .object({
    propertyId: reqStr("Property"),
    unitId: optStr(100),
    title: reqStr("Title"),
    description: optStr(5000),
    category: optStr(100),
    status: z.preprocess(blank, z.enum(WO_STATUSES).default("OPEN")),
    priority: z.preprocess(blank, z.enum(WO_PRIORITIES).default("MEDIUM")),
    vendorId: optStr(100),
    assignedToId: optStr(100),
    nteAmount: optNum(0),
    dueDate: z.preprocess(blank, isoDate.optional()),
    scheduledDate: z.preprocess(blank, isoDate.optional()),
    vendorResponseDeadline: z.preprocess(blank, isoDate.optional()),
    locationDescription: optStr(300),
    lat: optNum(-90, 90),
    lng: optNum(-180, 180),
  })
  .superRefine((v, ctx) => {
    if ((v.lat === undefined) !== (v.lng === undefined)) {
      ctx.addIssue({
        code: "custom",
        path: [v.lat === undefined ? "lat" : "lng"],
        message: "Enter both latitude and longitude, or neither",
      });
    }
  });

export const bidSchema = z.object({
  vendorId: reqStr("Vendor", 100),
  amount: optNum(0),
  notes: optStr(2000),
});

export const noteSchema = z.object({ message: reqStr("Note", 2000) });

export const vendorSchema = z.object({
  name: reqStr("Name"),
  trades: z.preprocess(
    (v) =>
      typeof v === "string"
        ? v.split(",").map((t) => t.trim()).filter(Boolean)
        : [],
    z.array(z.string().max(60)).max(20),
  ),
  contactName: optStr(200),
  email: z.preprocess(blank, z.string().trim().email("Enter a valid email").max(200).optional()),
  phone: optStr(50),
  coiExpiry: z.preprocess(blank, isoDate.optional()),
});

export type WorkOrderInput = z.infer<typeof workOrderSchema>;
