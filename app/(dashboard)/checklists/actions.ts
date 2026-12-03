"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import type { ZodTypeAny, z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, getOrganization } from "@/lib/org";
import { getStorage } from "@/lib/storage";
import { deletePhotosByWhere } from "@/lib/photos/service";
import { itemAnswerSchema, startChecklistSchema, templateSchema } from "@/lib/validation";
import { completionBlockers, isAnswered, type ItemState, type ItemType } from "@/lib/checklists";
import type { FormState } from "@/components/form";

function raw(fd: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (typeof v === "string" && !k.startsWith("$ACTION")) out[k] = v;
  return out;
}

function parse<S extends ZodTypeAny>(schema: S, fd: FormData): { data: z.infer<S> } | { state: FormState } {
  const values = raw(fd);
  const r = schema.safeParse(values);
  if (r.success) return { data: r.data };
  return { state: { error: "Please fix the highlighted fields.", fieldErrors: r.error.flatten().fieldErrors as Record<string, string[]>, values } };
}

const refresh = () => revalidatePath("/", "layout");
const num = (d: Prisma.Decimal | null) => (d === null ? null : Number(d));

// ------------------------------------------------------------ templates
async function ownedTemplate(id: string) {
  const org = await getOrganization();
  return prisma.checklistTemplate.findFirst({ where: { id, organizationId: org.id } });
}

function templateItemRows(items: z.infer<typeof templateSchema>["items"]) {
  return items.map((it, order) => ({
    order,
    description: it.description,
    itemType: it.itemType as ItemType,
    requiresPhoto: it.itemType === "PHOTO" ? true : it.requiresPhoto,
    numberUnit: it.itemType === "NUMBER" ? (it.numberUnit ?? null) : null,
    numberMin: it.itemType === "NUMBER" ? (it.numberMin ?? null) : null,
    numberMax: it.itemType === "NUMBER" ? (it.numberMax ?? null) : null,
  }));
}

export async function createTemplate(_prev: FormState, fd: FormData): Promise<FormState> {
  const p = parse(templateSchema, fd);
  if ("state" in p) return p.state;
  const org = await getOrganization();
  const { items, ...d } = p.data;
  const t = await prisma.checklistTemplate.create({
    data: { ...d, organizationId: org.id, items: { create: templateItemRows(items) } },
    select: { id: true },
  });
  refresh();
  redirect(`/checklists/templates?created=${t.id}`);
}

export async function updateTemplate(id: string, _prev: FormState, fd: FormData): Promise<FormState> {
  if (!(await ownedTemplate(id))) return { error: "Template not found." };
  const p = parse(templateSchema, fd);
  if ("state" in p) return p.state;
  const { items, ...d } = p.data;
  // Past runs keep their own copy of the items, so replacing the template's items is safe.
  await prisma.$transaction([
    prisma.checklistTemplate.update({ where: { id }, data: { ...d, description: d.description ?? null } }),
    prisma.checklistTemplateItem.deleteMany({ where: { templateId: id } }),
    prisma.checklistTemplateItem.createMany({ data: templateItemRows(items).map((r) => ({ ...r, templateId: id })) }),
  ]);
  refresh();
  redirect("/checklists/templates");
}

export async function deleteTemplate(id: string, _prev: FormState, _fd: FormData): Promise<FormState> {
  if (!(await ownedTemplate(id))) return { error: "Template not found." };
  await prisma.checklistTemplate.delete({ where: { id } }); // items cascade; runs keep their copy (templateId -> null)
  refresh();
  redirect("/checklists/templates");
}

export async function setTemplateActive(id: string, active: boolean, _prev: FormState, _fd: FormData): Promise<FormState> {
  if (!(await ownedTemplate(id))) return { error: "Template not found." };
  await prisma.checklistTemplate.update({ where: { id }, data: { active } });
  refresh();
  return undefined;
}

// ------------------------------------------------------------ runs
async function ownedChecklist(id: string) {
  const org = await getOrganization();
  return prisma.checklist.findFirst({ where: { id, organizationId: org.id } });
}

export async function startChecklist(_prev: FormState, fd: FormData): Promise<FormState> {
  const p = parse(startChecklistSchema, fd);
  if ("state" in p) return p.state;
  const d = p.data;
  const org = await getOrganization();
  const user = await getCurrentUser();
  const [template, property] = await Promise.all([
    prisma.checklistTemplate.findFirst({ where: { id: d.templateId, organizationId: org.id }, include: { items: { orderBy: { order: "asc" } } } }),
    prisma.property.findFirst({ where: { id: d.propertyId, organizationId: org.id }, select: { id: true, name: true } }),
  ]);
  const fieldErrors: Record<string, string[]> = {};
  if (!template) fieldErrors.templateId = ["Choose a template"];
  else if (!template.items.length) fieldErrors.templateId = ["That template has no items"];
  if (!property) fieldErrors.propertyId = ["Choose a property"];
  if (property && d.unitId && !(await prisma.unit.findFirst({ where: { id: d.unitId, propertyId: property.id }, select: { id: true } }))) {
    fieldErrors.unitId = ["That unit isn't part of the selected property"];
  }
  if (property && d.workOrderId && !(await prisma.workOrder.findFirst({ where: { id: d.workOrderId, organizationId: org.id, propertyId: property.id }, select: { id: true } }))) {
    fieldErrors.workOrderId = ["That work order isn't at the selected property"];
  }
  if (Object.keys(fieldErrors).length || !template || !property) return { error: "Please fix the highlighted fields.", fieldErrors, values: raw(fd) };

  const month = new Date().toLocaleString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
  const c = await prisma.checklist.create({
    data: {
      organizationId: org.id,
      templateId: template.id,
      propertyId: property.id,
      unitId: d.unitId ?? null,
      workOrderId: d.workOrderId ?? null,
      name: d.name ?? `${template.name} — ${property.name} — ${month}`,
      type: template.type,
      startedById: user.id,
      items: {
        create: template.items.map((i) => ({
          templateItemId: i.id,
          order: i.order,
          description: i.description,
          itemType: i.itemType,
          requiresPhoto: i.requiresPhoto,
          numberUnit: i.numberUnit,
          numberMin: i.numberMin,
          numberMax: i.numberMax,
        })),
      },
    },
    select: { id: true },
  });
  refresh();
  redirect(`/checklists/${c.id}`);
}

/** Save one item's answer / notes. The pass/fail/N-A buttons submit `status`; "Save" submits the text / number / notes. */
export async function saveItem(itemId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const org = await getOrganization();
  const item = await prisma.checklistItem.findFirst({
    where: { id: itemId, checklist: { organizationId: org.id } },
    include: { checklist: { select: { completedAt: true } }, _count: { select: { photos: true } } },
  });
  if (!item) return { error: "Item not found." };
  if (item.checklist.completedAt) return { error: "This checklist is completed. Reopen it to make changes." };

  const values = raw(fd);
  const r = itemAnswerSchema.safeParse(values);
  if (!r.success) return { error: r.error.issues[0]?.message ?? "Invalid answer", values };
  const a = r.data;

  const data: Prisma.ChecklistItemUpdateInput = { notes: a.notes ?? null };
  if ("status" in values) data.status = a.status === "clear" || a.status === undefined ? null : a.status;
  if (item.itemType === "TEXT") data.textValue = a.textValue ?? null;
  if (item.itemType === "NUMBER") data.numberValue = a.numberValue ?? null;

  const next: ItemState = {
    itemType: item.itemType,
    requiresPhoto: item.requiresPhoto,
    status: data.status === undefined ? item.status : (data.status as string | null),
    textValue: item.itemType === "TEXT" ? (a.textValue ?? null) : item.textValue,
    numberValue: item.itemType === "NUMBER" ? (a.numberValue ?? null) : num(item.numberValue),
    numberMin: num(item.numberMin),
    numberMax: num(item.numberMax),
    photoCount: item._count.photos,
  };
  data.answeredAt = isAnswered(next) ? (item.answeredAt ?? new Date()) : null;
  await prisma.checklistItem.update({ where: { id: itemId }, data });
  refresh();
  return undefined;
}

export async function completeChecklist(id: string, _prev: FormState, _fd: FormData): Promise<FormState> {
  const c = await ownedChecklist(id);
  if (!c) return { error: "Checklist not found." };
  if (c.completedAt) return undefined;
  const items = await prisma.checklistItem.findMany({ where: { checklistId: id }, orderBy: { order: "asc" }, include: { _count: { select: { photos: true } } } });
  const blockers = completionBlockers(
    items.map((i) => ({
      description: i.description,
      itemType: i.itemType,
      requiresPhoto: i.requiresPhoto,
      status: i.status,
      textValue: i.textValue,
      numberValue: num(i.numberValue),
      numberMin: num(i.numberMin),
      numberMax: num(i.numberMax),
      photoCount: i._count.photos,
    })),
  );
  if (blockers.length) {
    return { error: `Can't complete yet — ${blockers.length} item${blockers.length > 1 ? "s" : ""} need attention: ${blockers.slice(0, 4).join("; ")}${blockers.length > 4 ? "…" : ""}` };
  }
  const user = await getCurrentUser();
  await prisma.checklist.update({ where: { id }, data: { completedAt: new Date(), completedById: user.id } });
  refresh();
  return undefined;
}

export async function reopenChecklist(id: string, _prev: FormState, _fd: FormData): Promise<FormState> {
  if (!(await ownedChecklist(id))) return { error: "Checklist not found." };
  await prisma.checklist.update({ where: { id }, data: { completedAt: null, completedById: null } });
  refresh();
  return undefined;
}

export async function deleteChecklist(id: string, _prev: FormState, _fd: FormData): Promise<FormState> {
  if (!(await ownedChecklist(id))) return { error: "Checklist not found." };
  const itemIds = (await prisma.checklistItem.findMany({ where: { checklistId: id }, select: { id: true } })).map((i) => i.id);
  // Photos that were also attached to a spawned work order live on there; the rest are deleted with the checklist.
  await prisma.photo.updateMany({ where: { checklistItemId: { in: itemIds }, workOrderId: { not: null } }, data: { checklistItemId: null } });
  await deletePhotosByWhere({ db: prisma, storage: getStorage() }, { checklistItemId: { in: itemIds } });
  await prisma.checklist.delete({ where: { id } }); // items cascade
  refresh();
  redirect("/checklists");
}
