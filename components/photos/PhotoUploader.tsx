"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";

type Target = { propertyId?: string; unitId?: string; workOrderId?: string; checklistItemId?: string; hvacUnitId?: string };
type Row = { key: number; name: string; state: "uploading" | "done" | "error"; message?: string };

const STAGES = [
  { value: "", label: "No stage" },
  { value: "BEFORE", label: "Before" },
  { value: "DURING", label: "During" },
  { value: "AFTER", label: "After" },
];

/** Drag & drop, file picker and phone-camera capture. Uploads one image per request, two at a time. */
export default function PhotoUploader({
  target,
  units,
  showStage,
  defaultStage = "",
  compact,
  testId = "photo-uploader",
  tagOptions,
}: {
  target: Target;
  units?: { id: string; label: string }[];
  showStage?: boolean;
  defaultStage?: string;
  compact?: boolean;
  testId?: string;
  /** Offer a tag picker applied to every file in this upload (e.g. "data plate"). */
  tagOptions?: { value: string; label: string }[];
}) {
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>([]);
  const [over, setOver] = useState(false);
  const [stage, setStage] = useState(defaultStage);
  const [unitId, setUnitId] = useState("");
  const [tag, setTag] = useState("");
  const seq = useRef(0);
  const pick = useRef<HTMLInputElement>(null);
  const cam = useRef<HTMLInputElement>(null);

  async function upload(files: File[]) {
    const images = files.filter((f) => f.type.startsWith("image/") || /\.(heic|heif|jpe?g|png|webp|gif|avif|tiff?)$/i.test(f.name));
    const skipped = files.length - images.length;
    const fresh: Row[] = images.map((f) => ({ key: ++seq.current, name: f.name, state: "uploading" }));
    if (skipped) fresh.push({ key: ++seq.current, name: `${skipped} non-image file${skipped > 1 ? "s" : ""}`, state: "error", message: "Only images can be uploaded" });
    setRows((r) => [...fresh, ...r].slice(0, 30));
    const set = (key: number, patch: Partial<Row>) => setRows((r) => r.map((x) => (x.key === key ? { ...x, ...patch } : x)));
    const queue = images.map((f, i) => ({ f, key: fresh[i].key }));
    const worker = async () => {
      for (let job = queue.shift(); job; job = queue.shift()) {
        const fd = new FormData();
        fd.set("file", job.f);
        const t = { ...target, ...(unitId && !target.workOrderId && !target.checklistItemId && !target.hvacUnitId ? { unitId } : {}) };
        for (const [k, v] of Object.entries(t)) if (v) fd.set(k, v);
        if (stage) fd.set("stage", stage);
        if (tag) fd.set("tags", tag);
        try {
          const res = await fetch("/api/photos", { method: "POST", body: fd });
          const body = await res.json().catch(() => ({}));
          if (res.ok) set(job.key, { state: "done" });
          else set(job.key, { state: "error", message: body.error ?? `Upload failed (${res.status})` });
        } catch {
          set(job.key, { state: "error", message: "Network error" });
        }
      }
    };
    await Promise.all([worker(), worker()]);
    router.refresh();
  }

  return (
    <div data-testid={testId}>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void upload([...e.dataTransfer.files]);
        }}
        className={cn(
          "rounded-lg border-2 border-dashed text-center text-sm transition-colors",
          compact ? "px-3 py-3" : "px-4 py-6",
          over ? "border-blue-500 bg-blue-50" : "border-gray-300 bg-gray-50",
        )}
        data-testid="dropzone"
      >
        <p className="text-gray-600">{compact ? "Drop photos here, or" : "Drag & drop photos here, or"}</p>
        <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
          <button type="button" onClick={() => pick.current?.click()} className="rounded-md bg-gray-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-gray-700">
            Choose photos
          </button>
          <button type="button" onClick={() => cam.current?.click()} className="rounded-md border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-800 hover:bg-gray-100">
            Take photo
          </button>
          {showStage && (
            <select value={stage} onChange={(e) => setStage(e.target.value)} aria-label="Photo stage" className="rounded-md border border-gray-300 bg-white px-2 py-1.5 text-xs">
              {STAGES.map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
          )}
          {tagOptions && (
            <select value={tag} onChange={(e) => setTag(e.target.value)} aria-label="Photo tag" data-testid="photo-tag-select" className="rounded-md border border-gray-300 bg-white px-2 py-1.5 text-xs">
              <option value="">No tag</option>
              {tagOptions.map((t) => (
                <option key={t.value} value={t.value}>{t.label}</option>
              ))}
            </select>
          )}
          {units && units.length > 0 && (
            <select value={unitId} onChange={(e) => setUnitId(e.target.value)} aria-label="Attach to" className="rounded-md border border-gray-300 bg-white px-2 py-1.5 text-xs">
              <option value="">Whole property</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>{u.label}</option>
              ))}
            </select>
          )}
        </div>
        {/* multiple files from the library / desktop */}
        <input ref={pick} type="file" accept="image/*" multiple hidden data-testid="photo-input" onChange={(e) => { void upload([...(e.target.files ?? [])]); e.target.value = ""; }} />
        {/* phone camera */}
        <input ref={cam} type="file" accept="image/*" capture="environment" hidden data-testid="photo-capture" onChange={(e) => { void upload([...(e.target.files ?? [])]); e.target.value = ""; }} />
      </div>
      {rows.length > 0 && (
        <ul className="mt-2 space-y-1 text-xs" data-testid="upload-status">
          {rows.map((r) => (
            <li key={r.key} className="flex items-center gap-2" data-state={r.state}>
              <span className={cn("inline-block h-2 w-2 rounded-full", r.state === "done" ? "bg-green-500" : r.state === "error" ? "bg-red-500" : "animate-pulse bg-blue-500")} />
              <span className="truncate text-gray-700">{r.name}</span>
              <span className={cn(r.state === "error" ? "text-red-600" : "text-gray-500")}>{r.state === "uploading" ? "uploading…" : r.state === "done" ? "uploaded" : r.message}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
