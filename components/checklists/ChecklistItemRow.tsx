"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import Link from "next/link";
import { saveItem } from "@/app/(dashboard)/checklists/actions";
import type { PhotoView } from "@/lib/photos/queries";
import PhotoGallery from "@/components/photos/PhotoGallery";
import PhotoUploader from "@/components/photos/PhotoUploader";
import { ITEM_TYPE_LABEL, numberOutOfRange, type ItemType } from "@/lib/checklists";
import { cn } from "@/lib/utils";

export type ItemView = {
  id: string;
  order: number;
  description: string;
  itemType: ItemType;
  requiresPhoto: boolean;
  status: string | null;
  textValue: string | null;
  numberValue: number | null;
  numberUnit: string | null;
  numberMin: number | null;
  numberMax: number | null;
  notes: string | null;
  workOrder: { id: string; title: string } | null;
  failed: boolean;
  complete: boolean;
  photoNeeded: boolean;
};

const input = "rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:bg-gray-100";

function Btn({ children, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending || rest.disabled} {...rest} className={cn("rounded-md px-3 py-1.5 text-xs font-semibold disabled:opacity-50", rest.className)}>
      {children}
    </button>
  );
}

export default function ChecklistItemRow({ item, photos, locked, n }: { item: ItemView; photos: PhotoView[]; locked: boolean; n: number }) {
  const [state, action] = useActionState(saveItem.bind(null, item.id), undefined);
  const range = [item.numberMin !== null ? `min ${item.numberMin}` : "", item.numberMax !== null ? `max ${item.numberMax}` : ""].filter(Boolean).join(", ");
  const unit = item.numberUnit ? ` ${item.numberUnit}` : "";
  const out = item.itemType === "NUMBER" && numberOutOfRange(item.numberValue, item.numberMin, item.numberMax);
  const pill = (v: string, label: string, on: string) => (
    <Btn
      name="status"
      value={v}
      disabled={locked}
      data-testid={`${v}-${n}`}
      className={cn("border", item.status === v ? `${on} border-transparent text-white` : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50")}
    >
      {label}
    </Btn>
  );

  return (
    <li
      className={cn("rounded-lg border bg-white p-4", item.failed ? "border-red-300 bg-red-50/40" : item.complete ? "border-green-200" : "border-gray-200")}
      data-testid={`item-${n}`}
      data-complete={item.complete ? "1" : "0"}
      data-failed={item.failed ? "1" : "0"}
    >
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <span className="mr-2 text-xs font-semibold text-gray-400">#{n}</span>
          <span className="font-medium text-gray-900">{item.description}</span>
          <div className="mt-1 flex flex-wrap gap-1.5 text-[11px] text-gray-500">
            <span className="rounded bg-gray-100 px-1.5 py-0.5">{ITEM_TYPE_LABEL[item.itemType]}</span>
            {(item.requiresPhoto || item.itemType === "PHOTO") && <span className={cn("rounded px-1.5 py-0.5", item.photoNeeded ? "bg-amber-100 text-amber-800" : "bg-gray-100")}>Photo required</span>}
            {range && <span className="rounded bg-gray-100 px-1.5 py-0.5">{range}{unit}</span>}
          </div>
        </div>
        <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", item.failed ? "bg-red-100 text-red-800" : item.complete ? "bg-green-100 text-green-800" : "bg-gray-100 text-gray-600")} data-testid={`state-${n}`}>
          {item.failed ? "Failed" : item.complete ? "Done" : item.photoNeeded && item.itemType !== "PHOTO" ? "Needs photo" : "Open"}
        </span>
      </div>

      <form key={`${item.status}|${item.textValue}|${item.numberValue}|${item.notes}`} action={action} className="space-y-2">
        {item.itemType === "PASS_FAIL" && (
          <div className="flex flex-wrap items-center gap-2">
            {pill("pass", "Pass", "bg-green-600")}
            {pill("fail", "Fail", "bg-red-600")}
            {pill("na", "N/A", "bg-gray-500")}
            {item.status && !locked && <Btn name="status" value="clear" className="text-gray-500 hover:underline">Clear</Btn>}
          </div>
        )}
        {item.itemType === "TEXT" && <input name="textValue" defaultValue={item.textValue ?? ""} disabled={locked} placeholder="Answer" className={cn(input, "w-full")} data-testid={`text-${n}`} />}
        {item.itemType === "NUMBER" && (
          <div className="flex items-center gap-2">
            <input name="numberValue" type="number" step="any" defaultValue={item.numberValue ?? ""} disabled={locked} placeholder="Reading" className={cn(input, "w-32", out && "border-red-400 bg-red-50")} data-testid={`number-${n}`} />
            {item.numberUnit && <span className="text-sm text-gray-600">{item.numberUnit}</span>}
            {out && <span className="text-xs font-medium text-red-700" data-testid={`range-${n}`}>Out of range{range ? ` (${range}${unit})` : ""}</span>}
          </div>
        )}
        <div className="flex items-start gap-2">
          <textarea name="notes" rows={1} defaultValue={item.notes ?? ""} disabled={locked} placeholder="Notes (optional)" className={cn(input, "min-w-0 flex-1")} data-testid={`notes-${n}`} />
          {!locked && (
            <Btn name="save" value="1" className="border border-gray-300 bg-white text-gray-700 hover:bg-gray-50" data-testid={`save-${n}`}>
              Save
            </Btn>
          )}
        </div>
        {state?.error && <p className="text-xs text-red-600">{state.error}</p>}
      </form>

      <div className="mt-3">
        {photos.length > 0 && <PhotoGallery photos={photos} testId={`photos-${n}`} />}
        {!locked && (
          <div className={photos.length ? "mt-2" : ""}>
            <PhotoUploader target={{ checklistItemId: item.id }} compact testId={`uploader-${n}`} />
          </div>
        )}
      </div>

      {(item.failed || item.workOrder) && (
        <div className="mt-3 flex items-center gap-3 border-t border-red-100 pt-3 text-sm">
          {item.workOrder ? (
            <span>
              Work order: <Link href={`/work-orders/${item.workOrder.id}`} className="font-medium text-blue-700 hover:underline" data-testid={`wo-link-${n}`}>{item.workOrder.title}</Link>
            </span>
          ) : (
            <Link href={`/work-orders/new?checklistItemId=${item.id}`} className="rounded-md bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700" data-testid={`spawn-${n}`}>
              Create work order
            </Link>
          )}
        </div>
      )}
    </li>
  );
}
