import { z } from "zod";
import { blank, isoDate, optStr, reqStr } from "@/lib/validation";
import { GL_CATEGORIES } from "./categories";
import { parseRatio } from "./money";

/** Dollar amount as typed ("1,234.56", "$12") -> exact string for toCents. */
const dollars = (label: string, { allowNegative = false, required = true } = {}) =>
  z.preprocess(
    (v) => (typeof v === "string" ? v.replace(/[$,\s]/g, "") : v),
    required
      ? z
          .string({ required_error: `${label} is required` })
          .min(1, `${label} is required`)
          .regex(allowNegative ? /^-?\d+(\.\d{1,2})?$/ : /^\d+(\.\d{1,2})?$/, "Enter a dollar amount like 1234.56")
      : z.preprocess(blank, z.string().regex(/^\d+(\.\d{1,2})?$/, "Enter a dollar amount like 1234.56").optional()),
  );

const pct = (max = 100) =>
  z.preprocess(
    blank,
    z
      .string()
      .regex(/^\d+(\.\d{1,4})?$/, "Enter a percentage like 95 or 12.5")
      .refine((s) => {
        const r = parseRatio(s);
        return Number(r.num) / Number(r.den) <= max;
      }, `At most ${max}`)
      .optional(),
  );
const year = z.coerce.number({ invalid_type_error: "Enter a year" }).int().min(2000, "Enter a year").max(2100, "Enter a year");
const optYear = z.preprocess(blank, year.optional());
const checkbox = z.preprocess((v) => v === "on" || v === "true", z.boolean());

export const glCategory = z.enum(GL_CATEGORIES, { errorMap: () => ({ message: "Choose a category" }) });

export const newBudgetSchema = z.object({
  propertyId: reqStr("Property", 64),
  year,
  copy: z.enum(["prior", "blank", "property"]).default("prior"),
  increasePct: z.preprocess(blank, z.coerce.number().min(-50).max(100).default(0)),
});

export const budgetLineSchema = z.object({
  category: glCategory,
  description: z.preprocess(blank, z.string().trim().max(200).optional()),
  recoverable: z.boolean(),
  monthly: z.array(z.preprocess((v) => (v === "" || v == null ? "0" : String(v).replace(/[$,\s]/g, "")), z.string().regex(/^-?\d+(\.\d{1,2})?$/, "Enter dollar amounts"))).length(12),
});
export const budgetSaveSchema = z.object({
  notes: optStr(2000),
  lines: z.preprocess(
    (v) => {
      try {
        return JSON.parse(String(v));
      } catch {
        return null;
      }
    },
    z.array(budgetLineSchema).max(200),
  ),
});

export const copyBudgetSchema = z.object({ increasePct: z.preprocess(blank, z.coerce.number().min(-50).max(100).default(0)) });

export const expenseSchema = z.object({
  propertyId: reqStr("Property", 64),
  date: isoDate,
  category: glCategory,
  description: reqStr("Description", 300),
  amount: dollars("Amount", { allowNegative: true }),
  recoverable: checkbox,
  vendorId: z.preprocess(blank, z.string().max(64).optional()),
  invoiceNumber: optStr(60),
  workOrderId: z.preprocess(blank, z.string().max(64).optional()),
});

export const workOrderCostSchema = z.object({
  date: isoDate,
  category: glCategory,
  amount: dollars("Amount"),
  recoverable: checkbox,
  invoiceNumber: optStr(60),
});

export const paymentSchema = z.object({
  leaseId: reqStr("Tenant", 64),
  date: isoDate,
  amount: dollars("Amount").refine((s) => Number(s) > 0, "Enter an amount above zero"),
  method: z.preprocess(blank, z.enum(["ach", "check", "wire", "card"]).optional()),
  reference: optStr(80),
  notes: optStr(500),
});

export const postChargesSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/, "Choose a month"),
  propertyId: z.preprocess(blank, z.string().max(64).optional()),
});

export const newReconSchema = z.object({ propertyId: reqStr("Property", 64), year });

export const billReconSchema = z.object({ dueDate: isoDate });

export const STOP_TYPES = ["NONE", "BASE_YEAR", "EXPENSE_STOP"] as const;
export const RECON_CAP_TYPES = ["NONE", "CUMULATIVE", "NON_CUMULATIVE", "FIXED_AMOUNT"] as const;

export const recoveryTermsSchema = z
  .object({
    grossUpPct: pct(100),
    adminFeePct: pct(50),
    adminFeeOnTaxesInsurance: checkbox,
    stopType: z.enum(STOP_TYPES).default("NONE"),
    baseYear: optYear,
    baseYearAmount: dollars("Base-year expenses", { required: false }),
    expenseStopPsf: dollars("Expense stop", { required: false }),
    capType: z.enum(RECON_CAP_TYPES).default("NONE"),
    capPct: pct(100),
    capBaseYear: optYear,
    capBaseAmount: dollars("Cap base amount", { required: false }),
    priorYearControllable: dollars("Prior-year controllable", { required: false }),
    excludedCategories: z.array(glCategory).default([]),
    notes: optStr(2000),
  })
  .superRefine((v, ctx) => {
    const need = (path: string, ok: unknown, message: string) => {
      if (ok === undefined || ok === null) ctx.addIssue({ code: "custom", path: [path], message });
    };
    if (v.stopType === "BASE_YEAR") {
      need("baseYear", v.baseYear, "Enter the base year");
      need("baseYearAmount", v.baseYearAmount, "Enter the base-year recoverable expenses");
    }
    if (v.stopType === "EXPENSE_STOP") need("expenseStopPsf", v.expenseStopPsf, "Enter the stop per sq ft");
    if (v.capType === "CUMULATIVE") {
      need("capPct", v.capPct, "Enter the annual cap %");
      need("capBaseYear", v.capBaseYear, "Enter the cap base year");
      need("capBaseAmount", v.capBaseAmount, "Enter the tenant's base-year controllable CAM");
    }
    if (v.capType === "NON_CUMULATIVE") {
      need("capPct", v.capPct, "Enter the annual cap %");
      need("priorYearControllable", v.priorYearControllable, "Enter last year's controllable CAM charge");
    }
    if (v.capType === "FIXED_AMOUNT") need("capBaseAmount", v.capBaseAmount, "Enter the annual dollar cap");
  });
