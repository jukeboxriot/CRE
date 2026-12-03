"use client";

import { useState } from "react";
import Link from "next/link";
import { Field, Form, SelectField, SubmitButton, TextAreaField, useFormField, type FormAction } from "@/components/form";
import { CHECKLIST_TYPES, CHECKLIST_TYPE_LABEL, ITEM_TYPES, ITEM_TYPE_LABEL, type ItemType } from "@/lib/checklists";
import { cn } from "@/lib/utils";

export type TemplateItemDraft = {
  description: string;
  itemType: ItemType;
  requiresPhoto: boolean;
  numberUnit: string;
  numberMin: string;
  numberMax: string;
};
export type TemplateDefaults = { name?: string; description?: string | null; type?: string; items?: TemplateItemDraft[] };

const blankItem = (): TemplateItemDraft => ({ description: "", itemType: "PASS_FAIL", requiresPhoto: false, numberUnit: "", numberMin: "", numberMax: "" });
const cell = "rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500";

function ItemsEditor({ initial }: { initial: TemplateItemDraft[] }) {
  const [items, setItems] = useState<TemplateItemDraft[]>(initial.length ? initial : [blankItem()]);
  const { error } = useFormField("items");
  const patch = (i: number, p: Partial<TemplateItemDraft>) => setItems((xs) => xs.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const move = (i: number, d: -1 | 1) =>
    setItems((xs) => {
      const j = i + d;
      if (j < 0 || j >= xs.length) return xs;
      const c = [...xs];
      [c[i], c[j]] = [c[j], c[i]];
      return c;
    });
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-gray-700">Items <span className="font-normal text-gray-400">({items.length}, in order)</span></h3>
      </div>
      <input type="hidden" name="items" value={JSON.stringify(items)} />
      <ol className="space-y-2" data-testid="template-items">
        {items.map((it, i) => (
          <li key={i} className="rounded-lg border border-gray-200 bg-white p-3" data-testid={`template-item-${i}`}>
            <div className="flex flex-wrap items-start gap-2">
              <span className="mt-2 w-6 text-xs font-semibold text-gray-400">{i + 1}.</span>
              <input value={it.description} onChange={(e) => patch(i, { description: e.target.value })} placeholder="What should be checked?" aria-label={`Item ${i + 1} text`} className={cn(cell, "min-w-64 flex-1")} />
              <select value={it.itemType} onChange={(e) => patch(i, { itemType: e.target.value as ItemType })} aria-label={`Item ${i + 1} type`} className={cell}>
                {ITEM_TYPES.map((t) => (
                  <option key={t} value={t}>{ITEM_TYPE_LABEL[t]}</option>
                ))}
              </select>
              <label className="mt-1.5 flex items-center gap-1.5 text-xs text-gray-600" title="The item can't be finished without at least one photo">
                <input type="checkbox" checked={it.itemType === "PHOTO" || it.requiresPhoto} disabled={it.itemType === "PHOTO"} onChange={(e) => patch(i, { requiresPhoto: e.target.checked })} />
                Photo required
              </label>
              <div className="ml-auto flex items-center gap-1">
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up" className="rounded px-2 py-1 text-gray-500 hover:bg-gray-100 disabled:opacity-30">↑</button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label="Move down" className="rounded px-2 py-1 text-gray-500 hover:bg-gray-100 disabled:opacity-30">↓</button>
                <button type="button" onClick={() => setItems((xs) => (xs.length > 1 ? xs.filter((_, k) => k !== i) : xs))} disabled={items.length === 1} aria-label="Remove item" className="rounded px-2 py-1 text-red-600 hover:bg-red-50 disabled:opacity-30">✕</button>
              </div>
            </div>
            {it.itemType === "NUMBER" && (
              <div className="ml-8 mt-2 flex flex-wrap items-center gap-2 text-xs text-gray-600">
                <input value={it.numberUnit} onChange={(e) => patch(i, { numberUnit: e.target.value })} placeholder="Unit (°F, %)" aria-label={`Item ${i + 1} unit`} className={cn(cell, "w-28")} />
                <input value={it.numberMin} onChange={(e) => patch(i, { numberMin: e.target.value })} type="number" step="any" placeholder="Min" aria-label={`Item ${i + 1} min`} className={cn(cell, "w-24")} />
                <input value={it.numberMax} onChange={(e) => patch(i, { numberMax: e.target.value })} type="number" step="any" placeholder="Max" aria-label={`Item ${i + 1} max`} className={cn(cell, "w-24")} />
                <span>Readings outside min–max count as failed.</span>
              </div>
            )}
          </li>
        ))}
      </ol>
      {error && <p className="mt-2 text-sm text-red-600" data-testid="items-error">{error}</p>}
      <button type="button" onClick={() => setItems((xs) => [...xs, blankItem()])} data-testid="add-item" className="mt-3 rounded-md border border-dashed border-gray-400 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50">
        + Add item
      </button>
    </div>
  );
}

export default function TemplateForm({ action, defaults = {}, cancelHref, submitLabel }: { action: FormAction; defaults?: TemplateDefaults; cancelHref: string; submitLabel: string }) {
  return (
    <Form action={action} className="max-w-4xl">
      <Field label="Template name" name="name" required defaultValue={defaults.name} placeholder="Monthly property inspection" />
      <SelectField label="Type" name="type" required placeholder="Choose a type…" defaultValue={defaults.type} options={CHECKLIST_TYPES.map((t) => ({ value: t, label: CHECKLIST_TYPE_LABEL[t] }))} />
      <TextAreaField label="Description" name="description" rows={2} mono={false} defaultValue={defaults.description} />
      <ItemsEditor initial={defaults.items ?? []} />
      <div className="flex items-center gap-4">
        <SubmitButton>{submitLabel}</SubmitButton>
        <Link href={cancelHref} className="text-sm text-gray-600 hover:text-gray-900">Cancel</Link>
      </div>
    </Form>
  );
}
