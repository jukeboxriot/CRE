"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { PhotoView } from "@/lib/photos/queries";
import { deletePhoto, removeHvacPhoto, removeWorkOrderPhoto, updateHvacPhoto, updatePhoto, updateWorkOrderPhoto } from "@/app/(dashboard)/photos/actions";
import { cn } from "@/lib/utils";

const STAGE_LABEL = { BEFORE: "Before", DURING: "During", AFTER: "After" } as const;
const STAGE_TONE = { BEFORE: "bg-amber-500", DURING: "bg-blue-500", AFTER: "bg-green-600" } as const;
const fmtTaken = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "UTC", year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " UTC";

export default function PhotoGallery({
  photos,
  groupByStage,
  emptyText = "No photos yet.",
  testId = "photo-grid",
}: {
  photos: PhotoView[];
  groupByStage?: boolean;
  emptyText?: string;
  testId?: string;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const groups = useMemo(() => {
    if (!groupByStage) return [{ key: "all", title: "", items: photos }];
    const by = (s: PhotoView["stage"]) => photos.filter((p) => p.stage === s);
    return [
      { key: "BEFORE", title: "Before", items: by("BEFORE") },
      { key: "DURING", title: "During", items: by("DURING") },
      { key: "AFTER", title: "After", items: by("AFTER") },
      { key: "none", title: "Other photos", items: by(null) },
    ].filter((g) => g.items.length);
  }, [photos, groupByStage]);
  const ordered = useMemo(() => groups.flatMap((g) => g.items), [groups]);

  if (!photos.length) return <p className="text-sm text-gray-500" data-testid={`${testId}-empty`}>{emptyText}</p>;
  return (
    <>
      <div className="space-y-4" data-testid={testId}>
        {groups.map((g) => (
          <div key={g.key} data-group={g.key}>
            {g.title && <h3 className="mb-2 text-sm font-semibold text-gray-700">{g.title} <span className="font-normal text-gray-400">({g.items.length})</span></h3>}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
              {g.items.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setOpenId(p.id)}
                  data-testid="photo-thumb"
                  data-photo-id={p.id}
                  className="group relative aspect-[4/3] overflow-hidden rounded-md bg-gray-200 ring-1 ring-gray-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  title={p.caption ?? p.label}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/photos/${p.id}/thumb`} alt={p.caption ?? "Photo"} loading="lazy" className="h-full w-full object-cover transition-transform group-hover:scale-105" />
                  {p.stage && <span className={cn("absolute left-1 top-1 rounded px-1.5 py-0.5 text-[10px] font-semibold text-white", STAGE_TONE[p.stage])}>{STAGE_LABEL[p.stage]}</span>}
                  {p.onParent?.mode === "linked" && <span className="absolute bottom-6 left-1 rounded bg-white/90 px-1.5 py-0.5 text-[10px] font-medium text-gray-700" data-testid="linked-badge" title="Linked from its property / suite / checklist: not a copy">🔗 Linked</span>}
                  {p.lat !== null && <span className="absolute right-1 top-1 rounded bg-black/60 px-1 text-[10px] text-white" title="Has GPS location">📍</span>}
                  {p.caption && <span className="absolute inset-x-0 bottom-0 truncate bg-black/60 px-1.5 py-1 text-left text-[11px] text-white">{p.caption}</span>}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      {openId && <Lightbox ordered={ordered} openId={openId} setOpenId={setOpenId} />}
    </>
  );
}

function Lightbox({ ordered, openId, setOpenId }: { ordered: PhotoView[]; openId: string; setOpenId: (id: string | null) => void }) {
  const i = ordered.findIndex((p) => p.id === openId);
  const photo = ordered[i];
  const prev = ordered[(i - 1 + ordered.length) % ordered.length];
  const next = ordered[(i + 1) % ordered.length];

  useEffect(() => {
    if (!photo) setOpenId(null);
  }, [photo, setOpenId]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.matches?.("input, textarea, select");
      if (e.key === "Escape") setOpenId(null);
      else if (!typing && e.key === "ArrowLeft") setOpenId(prev.id);
      else if (!typing && e.key === "ArrowRight") setOpenId(next.id);
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [prev, next, setOpenId]);

  if (!photo) return null;
  return (
    <div className="fixed inset-0 z-50 flex bg-black/90" role="dialog" aria-modal="true" aria-label="Photo viewer" data-testid="lightbox" onClick={(e) => e.target === e.currentTarget && setOpenId(null)}>
      <div className="relative flex min-w-0 flex-1 items-center justify-center p-4" onClick={(e) => e.target === e.currentTarget && setOpenId(null)}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img key={photo.id} src={`/api/photos/${photo.id}/display`} alt={photo.caption ?? "Photo"} className="max-h-full max-w-full rounded object-contain" data-testid="lightbox-image" />
        {ordered.length > 1 && (
          <>
            <button type="button" aria-label="Previous photo" data-testid="lightbox-prev" onClick={() => setOpenId(prev.id)} className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-white/15 px-3 py-2 text-xl text-white hover:bg-white/30">‹</button>
            <button type="button" aria-label="Next photo" data-testid="lightbox-next" onClick={() => setOpenId(next.id)} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-white/15 px-3 py-2 text-xl text-white hover:bg-white/30">›</button>
          </>
        )}
        <span className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded bg-black/60 px-2 py-0.5 text-xs text-white/80">{i + 1} / {ordered.length}</span>
      </div>
      <aside className="flex w-80 shrink-0 flex-col overflow-y-auto bg-white p-4 text-sm">
        <div className="mb-3 flex items-start justify-between gap-2">
          <h2 className="font-semibold text-gray-900">Photo details</h2>
          <button type="button" onClick={() => setOpenId(null)} aria-label="Close" data-testid="lightbox-close" className="rounded px-2 text-lg leading-none text-gray-500 hover:bg-gray-100">×</button>
        </div>
        <PhotoDetails key={photo.id} photo={photo} onDeleted={() => setOpenId(ordered.length > 1 ? next.id : null)} />
      </aside>
    </div>
  );
}

function PhotoDetails({ photo, onDeleted }: { photo: PhotoView; onDeleted: () => void }) {
  const router = useRouter();
  const wo = photo.onParent;
  const hvac = wo?.kind === "hvac";
  const linked = wo?.mode === "linked";
  // On a work order a linked photo's caption is an override: empty means "use the photo's own caption".
  const initialCaption = linked && photo.caption === wo.baseCaption ? "" : (photo.caption ?? "");
  const [caption, setCaption] = useState(initialCaption);
  const [tags, setTags] = useState(photo.tags.join(", "));
  const [stage, setStage] = useState<string>(photo.stage ?? "");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const dirty = caption !== initialCaption || (!linked && tags !== photo.tags.join(", ")) || stage !== (photo.stage ?? "");

  const save = () =>
    start(async () => {
      const r = wo && linked ? await (hvac ? updateHvacPhoto(wo.parentId, photo.id, { caption }) : updateWorkOrderPhoto(wo.parentId, photo.id, { caption, stage: stage || null })) : await updatePhoto(photo.id, { caption, tags, stage: stage || null });
      setMsg(r.ok ? { ok: true, text: "Saved" } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
    });
  const others = photo.usedOn.length;
  // Inside a work order gallery the button is either "Remove from work order" (never touches a photo owned elsewhere)
  // or "Delete photo" (only for a photo uploaded to this work order and used nowhere else).
  const removeOnly = !!wo && (linked || wo.usedElsewhere > 0);
  const parentName = hvac ? "HVAC unit" : "work order";
  const confirmText = !wo
    ? `Delete this photo? This can't be undone.${others ? `\n\nIt is also shown on ${photo.usedOn.map((w) => w.title).join(", ")} and will disappear from ${others === 1 ? "it" : "them"}.` : ""}`
    : linked
      ? `Remove this photo from the ${parentName}?\n\nThe photo itself is not deleted: it stays on ${photo.label}.`
      : wo.usedElsewhere > 0
        ? `Remove this photo from the ${parentName}?\n\nSomething else still uses it, so it is kept on the property.`
        : `Delete this photo? It was uploaded to this ${parentName} and can't be recovered.`;
  const remove = () => {
    if (!window.confirm(confirmText)) return;
    start(async () => {
      const r = wo ? await (hvac ? removeHvacPhoto(wo.parentId, photo.id) : removeWorkOrderPhoto(wo.parentId, photo.id)) : await deletePhoto(photo.id);
      if (!r.ok) return setMsg({ ok: false, text: r.error });
      onDeleted();
      router.refresh();
    });
  };

  const field = "w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500";
  return (
    <div className="space-y-3">
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-gray-500">{linked ? `Caption on this ${parentName}` : "Caption"}</span>
        <textarea value={caption} onChange={(e) => setCaption(e.target.value)} rows={2} maxLength={500} className={field} data-testid="photo-caption" placeholder={linked ? (wo.baseCaption ?? "Uses the photo's own caption") : undefined} />
      </label>
      {linked ? (
        <p className="text-xs text-gray-500" data-testid="photo-tags-readonly">Tags: {photo.tags.length ? photo.tags.join(", ") : "—"} <span className="text-gray-400">(edit them where the photo lives)</span></p>
      ) : (
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-gray-500">Tags (comma separated)</span>
          <input value={tags} onChange={(e) => setTags(e.target.value)} className={field} data-testid="photo-tags" placeholder="leak, ceiling" />
        </label>
      )}
      {!hvac && <label className="block">
        <span className="mb-1 block text-xs font-medium text-gray-500">{wo ? "Phase on this work order" : "Stage"}</span>
        <select value={stage} onChange={(e) => setStage(e.target.value)} className={field} data-testid="photo-stage">
          <option value="">None</option>
          <option value="BEFORE">Before</option>
          <option value="DURING">During</option>
          <option value="AFTER">After</option>
        </select>
      </label>}
      <div className="flex items-center gap-2">
        <button type="button" onClick={save} disabled={pending || !dirty} data-testid="photo-save" className="rounded-md bg-gray-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-gray-700 disabled:opacity-40">
          {pending ? "Saving…" : "Save"}
        </button>
        {msg && <span className={cn("text-xs", msg.ok ? "text-green-700" : "text-red-600")} data-testid="photo-msg">{msg.text}</span>}
      </div>

      <dl className="space-y-2 border-t border-gray-100 pt-3 text-xs text-gray-600">
        <div><dt className="font-medium text-gray-500">Taken</dt><dd>{fmtTaken(photo.takenAt)}</dd></div>
        {photo.lat !== null && photo.lng !== null && (
          <div>
            <dt className="font-medium text-gray-500">GPS (from photo)</dt>
            <dd data-testid="photo-gps">
              <a className="text-blue-700 hover:underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${photo.lat},${photo.lng}`}>
                {photo.lat.toFixed(6)}, {photo.lng.toFixed(6)} ↗
              </a>
            </dd>
          </div>
        )}
        <div>
          <dt className="font-medium text-gray-500">{linked ? "Stored with" : "Attached to"}</dt>
          <dd data-testid="photo-origin">{photo.href ? <Link href={photo.href} className="text-blue-700 hover:underline">{photo.label}</Link> : photo.label}</dd>
        </div>
        {photo.usedOn.length > 0 && (
          <div data-testid="photo-used-on">
            <dt className="font-medium text-gray-500">{wo ? "Also used on" : "Also shown on"}</dt>
            <dd>{photo.usedOn.map((w, k) => <span key={w.id}>{k > 0 && ", "}<Link href={w.href} className="text-blue-700 hover:underline">{w.title}</Link></span>)}</dd>
          </div>
        )}
        {photo.width && photo.height && <div><dt className="font-medium text-gray-500">Size</dt><dd>{photo.width} × {photo.height}{photo.originalName ? ` · ${photo.originalName}` : ""}</dd></div>}
      </dl>

      <div className="flex items-center justify-between border-t border-gray-100 pt-3">
        <a href={`/api/photos/${photo.id}/original?download=1`} className="text-xs font-medium text-blue-700 hover:underline">Download original</a>
        <button type="button" onClick={remove} disabled={pending} data-testid={removeOnly ? "photo-unlink" : "photo-delete"} className="text-xs font-medium text-red-600 hover:underline disabled:opacity-40">
          {removeOnly ? `Remove from ${parentName}` : "Delete photo"}
        </button>
      </div>
    </div>
  );
}
