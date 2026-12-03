"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { PhotoView } from "@/lib/photos/queries";
import { linkExistingPhotos, linkExistingPhotosToHvac } from "@/app/(dashboard)/photos/actions";
import { cn } from "@/lib/utils";

const groupOf = (p: PhotoView) => (p.label.startsWith("Checklist:") ? "Checklist photos" : p.label.startsWith("Suite") ? p.label : "Property photos");

/**
 * "Add from existing photos": pick photos already stored under this property, its units or its checklists and link
 * them to the work order. Nothing is uploaded or copied; the photos keep their original owner.
 */
export default function ExistingPhotoPicker({ workOrderId, hvacUnitId, photos }: { workOrderId?: string; hvacUnitId?: string; photos: PhotoView[] }) {
  const hvac = !!hvacUnitId;
  const what = hvac ? "unit" : "work order";
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [stage, setStage] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const groups = useMemo(() => {
    const m = new Map<string, PhotoView[]>();
    for (const p of photos) m.set(groupOf(p), [...(m.get(groupOf(p)) ?? []), p]);
    return [...m.entries()].sort(([a], [b]) => (a === "Property photos" ? -1 : b === "Property photos" ? 1 : a.localeCompare(b)));
  }, [photos]);

  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const submit = () =>
    start(async () => {
      const r = hvacUnitId ? await linkExistingPhotosToHvac(hvacUnitId, [...picked]) : await linkExistingPhotos(workOrderId!, [...picked], stage || null);
      if (!r.ok) return setMsg({ ok: false, text: r.error });
      setMsg({ ok: true, text: r.message });
      setPicked(new Set());
      router.refresh();
    });

  return (
    <div className="mt-4" data-testid="existing-picker">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} data-testid="picker-toggle" className="rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-800 hover:bg-gray-50">
        {open ? "Hide existing photos" : "Add from existing photos"} <span className="text-gray-400">({photos.length})</span>
      </button>
      {msg && !open && <span className={cn("ml-3 text-sm", msg.ok ? "text-green-700" : "text-red-600")} data-testid="picker-msg">{msg.text}</span>}
      {open && (
        <div className="mt-3 rounded-lg border border-gray-200 bg-gray-50 p-3">
          <p className="mb-3 text-xs text-gray-600">
            Photos stored under this property, its suites and its checklists. Linking shows them here <strong>without copying or moving them</strong>: they stay where they are, and
            deleting this {what} never deletes them.
          </p>
          {photos.length === 0 ? (
            <p className="text-sm text-gray-500" data-testid="picker-empty">No other photos on this property yet (or they are all linked already).</p>
          ) : (
            <div className="space-y-4">
              {groups.map(([title, items]) => (
                <div key={title}>
                  <h4 className="mb-1.5 text-xs font-semibold uppercase text-gray-500">{title} <span className="font-normal normal-case text-gray-400">({items.length})</span></h4>
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
                    {items.map((p) => (
                      <label key={p.id} data-testid="picker-item" data-photo-id={p.id} className={cn("relative block cursor-pointer overflow-hidden rounded-md bg-white ring-2", picked.has(p.id) ? "ring-blue-600" : "ring-transparent hover:ring-gray-300")}>
                        <input type="checkbox" className="absolute left-1.5 top-1.5 z-10 h-4 w-4" checked={picked.has(p.id)} onChange={() => toggle(p.id)} aria-label={`Select ${p.caption ?? "photo"}`} />
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={`/api/photos/${p.id}/thumb`} alt={p.caption ?? "Photo"} loading="lazy" className="aspect-[4/3] w-full object-cover" />
                        <span className="block truncate px-1.5 py-1 text-[11px] text-gray-700" title={p.caption ?? ""}>{p.caption ?? "No caption"}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {!hvac && <label className="flex items-center gap-2 text-sm text-gray-700">
              Phase
              <select value={stage} onChange={(e) => setStage(e.target.value)} aria-label="Phase for linked photos" data-testid="picker-stage" className="rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm">
                <option value="">None</option>
                <option value="BEFORE">Before</option>
                <option value="DURING">During</option>
                <option value="AFTER">After</option>
              </select>
            </label>}
            <button type="button" onClick={submit} disabled={pending || picked.size === 0} data-testid="picker-submit" className="rounded-md bg-gray-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-gray-700 disabled:opacity-40">
              {pending ? "Linking…" : `Link ${picked.size || ""} photo${picked.size === 1 ? "" : "s"} to ${what}`.replace("  ", " ")}
            </button>
            {msg && <span className={cn("text-sm", msg.ok ? "text-green-700" : "text-red-600")} data-testid="picker-msg">{msg.text}</span>}
          </div>
        </div>
      )}
    </div>
  );
}
