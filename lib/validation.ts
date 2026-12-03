import { z } from "zod";
import { parseCriticalDates } from "@/lib/critical-dates";

const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

const reqStr = (label: string, max = 200) =>
  z.string({ required_error: `${label} is required` }).trim().min(1, `${label} is required`).max(max);

const optStr = (max = 2000) => z.preprocess(blank, z.string().trim().max(max).optional());

const optNum = (min = 0, max = 1e9) =>
  z.preprocess(blank, z.coerce.number({ invalid_type_error: "Enter a number" }).min(min).max(max).optional());

const reqNum = (min = 0, max = 1e9) =>
  z.preprocess(blank, z.coerce.number({ invalid_type_error: "Enter a number" }).min(min).max(max));

const isoDate = z
  .string({ required_error: "Required" })
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .refine((s) => new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s, "Invalid date")
  .transform((s) => new Date(`${s}T00:00:00Z`));

export const PROPERTY_TYPES = ["retail", "restaurant", "mixed"] as const;
export const UNIT_TYPES = ["retail", "restaurant", "storage"] as const;
export const LEASE_TYPES = ["NNN", "MODIFIED_GROSS", "GROSS", "PERCENTAGE"] as const;

export const propertySchema = z
  .object({
    name: reqStr("Name"),
    address: reqStr("Address"),
    city: reqStr("City"),
    state: reqStr("State", 50),
    zip: reqStr("ZIP", 20),
    propertyType: z.enum(PROPERTY_TYPES, { errorMap: () => ({ message: "Choose a type" }) }),
    totalSqFt: optNum(1),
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

export const leaseSchema = z
  .object({
    tenantName: reqStr("Tenant"),
    leaseType: z.enum(LEASE_TYPES, { errorMap: () => ({ message: "Choose a lease type" }) }),
    startDate: isoDate,
    endDate: z.preprocess(blank, isoDate.optional()),
    baseRent: reqNum(0),
    camEstimate: optNum(0),
    taxEstimate: optNum(0),
    insuranceEst: optNum(0),
    percentageRent: z.preprocess((v) => v === "on" || v === "true", z.boolean()),
    criticalDates: z.preprocess(blank, z.string().max(5000).optional()),
    notes: optStr(5000),
  })
  .superRefine((v, ctx) => {
    if (v.endDate && v.endDate < v.startDate) {
      ctx.addIssue({ code: "custom", path: ["endDate"], message: "End date must be on or after the start date" });
    }
    if (v.criticalDates) {
      const r = parseCriticalDates(v.criticalDates);
      if (!r.ok) ctx.addIssue({ code: "custom", path: ["criticalDates"], message: r.error });
    }
  });

export type PropertyInput = z.infer<typeof propertySchema>;
export type UnitInput = z.infer<typeof unitSchema>;
export type LeaseInput = z.infer<typeof leaseSchema>;
