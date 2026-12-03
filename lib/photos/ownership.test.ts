import { test } from "node:test";
import assert from "node:assert/strict";
import type { StorageAdapter } from "../storage/types";
import {
  cleanupChecklistItemPhotos,
  cleanupHvacUnitPhotos,
  linkPhotosToHvacUnit,
  removePhotoFromHvacUnit,
  cleanupWorkOrderPhotos,
  linkItemPhotosToWorkOrder,
  linkPhotosToWorkOrder,
  partitionOwnedPhotos,
  removePhotoFromWorkOrder,
  type PhotoDb,
} from "./ownership";

// ------------------------------------------------------------------ a tiny in-memory stand-in for the Prisma calls ownership.ts makes
type P = { id: string; organizationId: string; propertyId: string | null; unitId: string | null; workOrderId: string | null; checklistItemId: string | null; hvacUnitId: string | null; storageKey: string; displayKey: string; thumbKey: string };
type L = { id: string; workOrderId: string; photoId: string; stage: string | null; caption: string | null };
type W = { id: string; organizationId: string; propertyId: string };
type H = { id: string; photoId: string; hvacUnitId: string; caption: string | null };

function world() {
  const photos: P[] = [];
  const links: L[] = [];
  const workOrders: W[] = [{ id: "wo1", organizationId: "org", propertyId: "prop" }, { id: "wo2", organizationId: "org", propertyId: "prop" }, { id: "woX", organizationId: "other", propertyId: "prop" }];
  const hvacLinks: H[] = [];
  const hvacUnits: W[] = [{ id: "h1", organizationId: "org", propertyId: "prop" }, { id: "h2", organizationId: "org", propertyId: "prop" }, { id: "hX", organizationId: "other", propertyId: "prop" }];
  const deletedKeys: string[] = [];
  const storage = { delete: async (k: string) => void deletedKeys.push(k) } as unknown as StorageAdapter;
  let seq = 0;
  const addPhoto = (id: string, o: Partial<P> = {}) => {
    photos.push({ id, organizationId: "org", propertyId: "prop", unitId: null, workOrderId: null, checklistItemId: null, hvacUnitId: null, storageKey: `${id}/original.jpg`, displayKey: `${id}/display.jpg`, thumbKey: `${id}/thumb.jpg`, ...o });
  };
  const link = (workOrderId: string, photoId: string, stage: string | null = null) => links.push({ id: `l${++seq}`, workOrderId, photoId, stage, caption: null });
  const hlink = (hvacUnitId: string, photoId: string) => hvacLinks.push({ id: `h${++seq}`, hvacUnitId, photoId, caption: null });

  const match = (row: Record<string, unknown>, where: Record<string, unknown> = {}): boolean =>
    Object.entries(where).every(([k, v]) => {
      if (k === "workOrder" || k === "workOrderLinks" || k === "hvacUnit") return true; // org check on the link's work order is done in the fake's findFirst
      if (v === null) return row[k] == null;
      if (v && typeof v === "object" && "in" in v) return ((v as { in: unknown[] }).in).includes(row[k]);
      return row[k] === v;
    });
  const withCount = (p: P) => ({ ...p, _count: { workOrderLinks: links.filter((l) => l.photoId === p.id).length, hvacLinks: hvacLinks.filter((l) => l.photoId === p.id).length } });

  const db = {
    photo: {
      findMany: async ({ where }: { where?: Record<string, unknown> }) => photos.filter((p) => match(p, where)).map(withCount),
      findFirst: async ({ where }: { where?: Record<string, unknown> }) => {
        const p = photos.find((x) => match(x, where));
        return p ? withCount(p) : null;
      },
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Partial<P> }) => {
        const rows = photos.filter((p) => match(p, where));
        rows.forEach((r) => Object.assign(r, data));
        return { count: rows.length };
      },
      deleteMany: async ({ where }: { where: Record<string, unknown> }) => {
        const gone = photos.filter((p) => match(p, where));
        for (const g of gone) {
          photos.splice(photos.indexOf(g), 1);
          for (let i = links.length - 1; i >= 0; i--) if (links[i].photoId === g.id) links.splice(i, 1); // onDelete: Cascade
          for (let i = hvacLinks.length - 1; i >= 0; i--) if (hvacLinks[i].photoId === g.id) hvacLinks.splice(i, 1);
        }
        return { count: gone.length };
      },
    },
    workOrderPhoto: {
      findMany: async ({ where }: { where?: Record<string, unknown> }) => links.filter((l) => match(l, where)),
      findFirst: async ({ where }: { where?: Record<string, unknown> }) => {
        const org = (where?.workOrder as { organizationId?: string } | undefined)?.organizationId;
        return links.find((l) => match(l, where) && (!org || workOrders.find((w) => w.id === l.workOrderId)?.organizationId === org)) ?? null;
      },
      deleteMany: async ({ where }: { where: Record<string, unknown> }) => {
        const gone = links.filter((l) => match(l, where));
        gone.forEach((g) => links.splice(links.indexOf(g), 1));
        return { count: gone.length };
      },
      createMany: async ({ data }: { data: Omit<L, "id">[] }) => {
        let count = 0;
        for (const d of data) {
          if (links.some((l) => l.workOrderId === d.workOrderId && l.photoId === d.photoId)) continue;
          links.push({ id: `l${++seq}`, ...d, stage: d.stage ?? null, caption: d.caption ?? null });
          count++;
        }
        return { count };
      },
    },
    hvacUnitPhoto: {
      findMany: async ({ where }: { where?: Record<string, unknown> }) => hvacLinks.filter((l) => match(l, where)),
      findFirst: async ({ where }: { where?: Record<string, unknown> }) => {
        const org = (where?.hvacUnit as { organizationId?: string } | undefined)?.organizationId;
        return hvacLinks.find((l) => match(l, where) && (!org || hvacUnits.find((w) => w.id === l.hvacUnitId)?.organizationId === org)) ?? null;
      },
      deleteMany: async ({ where }: { where: Record<string, unknown> }) => {
        const gone = hvacLinks.filter((l) => match(l, where));
        gone.forEach((g) => hvacLinks.splice(hvacLinks.indexOf(g), 1));
        return { count: gone.length };
      },
      createMany: async ({ data }: { data: Omit<H, "id">[] }) => {
        let count = 0;
        for (const d of data) {
          if (hvacLinks.some((l) => l.hvacUnitId === d.hvacUnitId && l.photoId === d.photoId)) continue;
          hvacLinks.push({ id: `h${++seq}`, ...d, caption: d.caption ?? null });
          count++;
        }
        return { count };
      },
    },
    hvacUnit: { findFirst: async ({ where }: { where: Record<string, unknown> }) => hvacUnits.find((w) => match(w, where)) ?? null },
    workOrder: { findFirst: async ({ where }: { where: Record<string, unknown> }) => workOrders.find((w) => match(w, where)) ?? null },
  } as unknown as PhotoDb;
  return { db, deps: { db, storage }, photos, links, hvacLinks, deletedKeys, addPhoto, link, hlink };
}
const filesOf = (...ids: string[]) => ids.flatMap((id) => [`${id}/original.jpg`, `${id}/display.jpg`, `${id}/thumb.jpg`]).sort();

test("partitionOwnedPhotos: only photos nobody links are removable", () => {
  assert.deepEqual(partitionOwnedPhotos([{ id: "a", linkCount: 0 }, { id: "b", linkCount: 2 }, { id: "c", linkCount: 0 }]), { remove: ["a", "c"], keep: ["b"] });
  assert.deepEqual(partitionOwnedPhotos([]), { remove: [], keep: [] });
});

test("deleting a work order: linked property/unit photos keep their rows and files; the direct upload goes", async () => {
  const w = world();
  w.addPhoto("propPhoto");
  w.addPhoto("unitPhoto", { unitId: "u1" });
  w.addPhoto("direct", { workOrderId: "wo1", unitId: "u1" });
  w.link("wo1", "propPhoto", "BEFORE");
  w.link("wo1", "unitPhoto", "AFTER");
  const r = await cleanupWorkOrderPhotos(w.deps, "wo1");
  assert.deepEqual(r, { linksRemoved: 2, deleted: 1, kept: 0 });
  assert.deepEqual(w.photos.map((p) => p.id).sort(), ["propPhoto", "unitPhoto"]);
  assert.deepEqual(w.deletedKeys.sort(), filesOf("direct"), "only the direct upload's original + renditions are deleted from storage");
  assert.equal(w.links.length, 0);
  // owners untouched
  assert.equal(w.photos.find((p) => p.id === "unitPhoto")?.unitId, "u1");
});

test("deleting a work order keeps a photo it owns when another work order still links it (released to the property)", async () => {
  const w = world();
  w.addPhoto("shared", { workOrderId: "wo1" });
  w.addPhoto("sole", { workOrderId: "wo1" });
  w.link("wo2", "shared", "BEFORE");
  const r = await cleanupWorkOrderPhotos(w.deps, "wo1");
  assert.deepEqual(r, { linksRemoved: 0, deleted: 1, kept: 1 });
  assert.deepEqual(w.photos.map((p) => [p.id, p.workOrderId]), [["shared", null]]);
  assert.deepEqual(w.deletedKeys.sort(), filesOf("sole"));
  assert.deepEqual(w.links.map((l) => [l.workOrderId, l.photoId]), [["wo2", "shared"]], "the other work order's link survives");
});

test("deleting a work order never touches another work order's links to the same property photo", async () => {
  const w = world();
  w.addPhoto("propPhoto");
  w.link("wo1", "propPhoto");
  w.link("wo2", "propPhoto");
  await cleanupWorkOrderPhotos(w.deps, "wo1");
  assert.equal(w.photos.length, 1);
  assert.deepEqual(w.links.map((l) => l.workOrderId), ["wo2"]);
  assert.deepEqual(w.deletedKeys, []);
});

test("deleting a work order with no photos is a no-op", async () => {
  const w = world();
  assert.deepEqual(await cleanupWorkOrderPhotos(w.deps, "wo1"), { linksRemoved: 0, deleted: 0, kept: 0 });
});

test("removePhotoFromWorkOrder: a linked photo is only unlinked", async () => {
  const w = world();
  w.addPhoto("propPhoto");
  w.link("wo1", "propPhoto");
  assert.equal(await removePhotoFromWorkOrder(w.deps, "org", "wo1", "propPhoto"), "unlinked");
  assert.equal(w.photos.length, 1);
  assert.equal(w.links.length, 0);
  assert.deepEqual(w.deletedKeys, []);
});

test("removePhotoFromWorkOrder: a direct upload is deleted, or released if another work order links it", async () => {
  const w = world();
  w.addPhoto("direct", { workOrderId: "wo1" });
  w.addPhoto("shared", { workOrderId: "wo1" });
  w.link("wo2", "shared");
  assert.equal(await removePhotoFromWorkOrder(w.deps, "org", "wo1", "direct"), "deleted");
  assert.equal(await removePhotoFromWorkOrder(w.deps, "org", "wo1", "shared"), "released");
  assert.deepEqual(w.photos.map((p) => [p.id, p.workOrderId]), [["shared", null]]);
  assert.deepEqual(w.deletedKeys.sort(), filesOf("direct"));
});

test("removePhotoFromWorkOrder: wrong work order / photo / organization returns null and changes nothing", async () => {
  const w = world();
  w.addPhoto("direct", { workOrderId: "wo1" });
  w.addPhoto("propPhoto");
  w.link("wo1", "propPhoto");
  assert.equal(await removePhotoFromWorkOrder(w.deps, "org", "wo2", "direct"), null);
  assert.equal(await removePhotoFromWorkOrder(w.deps, "org", "wo2", "propPhoto"), null);
  assert.equal(await removePhotoFromWorkOrder(w.deps, "org", "wo1", "nope"), null);
  assert.equal(await removePhotoFromWorkOrder(w.deps, "someone-else", "wo1", "direct"), null);
  assert.equal(await removePhotoFromWorkOrder(w.deps, "someone-else", "wo1", "propPhoto"), null);
  assert.equal(w.photos.length, 2);
  assert.equal(w.links.length, 1);
  assert.deepEqual(w.deletedKeys, []);
});

test("linkPhotosToWorkOrder: same-property, un-owned photos only; duplicates and strangers are skipped; nothing is copied", async () => {
  const w = world();
  w.addPhoto("a");
  w.addPhoto("b", { unitId: "u1" });
  w.addPhoto("otherProp", { propertyId: "elsewhere" });
  w.addPhoto("ownedByWo", { workOrderId: "wo2" });
  w.addPhoto("foreignOrg", { organizationId: "other" });
  w.link("wo1", "b");
  const r = await linkPhotosToWorkOrder(w.db, { organizationId: "org", workOrderId: "wo1", photoIds: ["a", "b", "otherProp", "ownedByWo", "foreignOrg", "missing", "a"], stage: "BEFORE" });
  assert.deepEqual(r, { linked: 1, skipped: 5 });
  assert.deepEqual(w.links.map((l) => [l.workOrderId, l.photoId, l.stage]), [["wo1", "b", null], ["wo1", "a", "BEFORE"]]);
  assert.equal(w.photos.length, 5, "no photo rows were created");
  assert.equal(w.photos.find((p) => p.id === "a")?.workOrderId, null, "the photo keeps its original owner");
});

test("linkPhotosToWorkOrder: validates the work order and the selection", async () => {
  const w = world();
  w.addPhoto("a");
  assert.deepEqual(await linkPhotosToWorkOrder(w.db, { organizationId: "org", workOrderId: "nope", photoIds: ["a"] }), { error: "Work order not found" });
  assert.deepEqual(await linkPhotosToWorkOrder(w.db, { organizationId: "org", workOrderId: "woX", photoIds: ["a"] }), { error: "Work order not found" });
  assert.deepEqual(await linkPhotosToWorkOrder(w.db, { organizationId: "org", workOrderId: "wo1", photoIds: [] }), { error: "Pick at least one photo" });
});

test("linkItemPhotosToWorkOrder links a checklist item's photos as BEFORE without changing their owner", async () => {
  const w = world();
  w.addPhoto("i1", { checklistItemId: "item1" });
  w.addPhoto("i2", { checklistItemId: "item1" });
  w.addPhoto("other", { checklistItemId: "item2" });
  assert.equal(await linkItemPhotosToWorkOrder(w.db, "item1", "wo1"), 2);
  assert.deepEqual(w.links.map((l) => [l.photoId, l.stage]), [["i1", "BEFORE"], ["i2", "BEFORE"]]);
  assert.deepEqual(w.photos.map((p) => [p.id, p.checklistItemId, p.workOrderId]), [["i1", "item1", null], ["i2", "item1", null], ["other", "item2", null]]);
  assert.equal(await linkItemPhotosToWorkOrder(w.db, "item1", "wo1"), 0, "idempotent");
});

test("deleting a checklist: its photos are deleted unless a work order links them (then they are kept, un-owned)", async () => {
  const w = world();
  w.addPhoto("plain", { checklistItemId: "item1" });
  w.addPhoto("spawned", { checklistItemId: "item1" });
  w.addPhoto("unrelated", { checklistItemId: "item9" });
  w.link("wo1", "spawned", "BEFORE");
  const r = await cleanupChecklistItemPhotos(w.deps, ["item1", "item2"]);
  assert.deepEqual(r, { deleted: 1, kept: 1 });
  assert.deepEqual(w.photos.map((p) => [p.id, p.checklistItemId]).sort(), [["spawned", null], ["unrelated", "item9"]]);
  assert.deepEqual(w.deletedKeys.sort(), filesOf("plain"));
  assert.equal(w.links.length, 1);
  assert.deepEqual(await cleanupChecklistItemPhotos(w.deps, []), { deleted: 0, kept: 0 });
});

// ------------------------------------------------------------------ HVAC units
test("deleting an HVAC unit: linked property/suite photos stay (rows + files); photos uploaded to the unit go", async () => {
  const w = world();
  w.addPhoto("propPhoto");
  w.addPhoto("suitePhoto", { unitId: "u1" });
  w.addPhoto("dataPlate", { hvacUnitId: "h1", unitId: "u1" });
  w.hlink("h1", "propPhoto");
  w.hlink("h1", "suitePhoto");
  const r = await cleanupHvacUnitPhotos(w.deps, "h1");
  assert.deepEqual(r, { linksRemoved: 2, deleted: 1, kept: 0 });
  assert.deepEqual(w.photos.map((p) => p.id).sort(), ["propPhoto", "suitePhoto"]);
  assert.deepEqual(w.deletedKeys.sort(), filesOf("dataPlate"));
  assert.equal(w.hvacLinks.length, 0);
});

test("deleting an HVAC unit keeps an owned photo that a work order or another unit still links (released to the property/suite)", async () => {
  const w = world();
  w.addPhoto("viaWo", { hvacUnitId: "h1" });
  w.addPhoto("viaUnit", { hvacUnitId: "h1" });
  w.addPhoto("sole", { hvacUnitId: "h1" });
  w.link("wo1", "viaWo", "BEFORE");
  w.hlink("h2", "viaUnit");
  const r = await cleanupHvacUnitPhotos(w.deps, "h1");
  assert.deepEqual(r, { linksRemoved: 0, deleted: 1, kept: 2 });
  assert.deepEqual(w.photos.map((p) => [p.id, p.hvacUnitId]).sort(), [["viaUnit", null], ["viaWo", null]]);
  assert.deepEqual(w.deletedKeys.sort(), filesOf("sole"));
  assert.equal(w.links.length, 1);
  assert.equal(w.hvacLinks.length, 1);
});

test("a work order delete keeps a work-order-owned photo that an HVAC unit links", async () => {
  const w = world();
  w.addPhoto("wopic", { workOrderId: "wo1" });
  w.hlink("h1", "wopic");
  assert.deepEqual(await cleanupWorkOrderPhotos(w.deps, "wo1"), { linksRemoved: 0, deleted: 0, kept: 1 });
  assert.equal(w.photos[0].workOrderId, null);
  assert.deepEqual(w.deletedKeys, []);
});

test("a work order delete does not touch an HVAC unit's owned photos or links", async () => {
  const w = world();
  w.addPhoto("unitPic", { hvacUnitId: "h1" });
  w.addPhoto("propPic");
  w.link("wo1", "unitPic");
  w.hlink("h2", "propPic");
  await cleanupWorkOrderPhotos(w.deps, "wo1");
  assert.deepEqual(w.photos.map((p) => [p.id, p.hvacUnitId]), [["unitPic", "h1"], ["propPic", null]]);
  assert.equal(w.hvacLinks.length, 1);
  assert.deepEqual(w.deletedKeys, []);
});

test("removePhotoFromHvacUnit: linked -> unlinked; owned alone -> deleted; owned + linked elsewhere -> released; strangers -> null", async () => {
  const w = world();
  w.addPhoto("linked");
  w.addPhoto("direct", { hvacUnitId: "h1" });
  w.addPhoto("shared", { hvacUnitId: "h1" });
  w.hlink("h1", "linked");
  w.link("wo1", "shared");
  assert.equal(await removePhotoFromHvacUnit(w.deps, "org", "h1", "linked"), "unlinked");
  assert.equal(await removePhotoFromHvacUnit(w.deps, "org", "h1", "direct"), "deleted");
  assert.equal(await removePhotoFromHvacUnit(w.deps, "org", "h1", "shared"), "released");
  assert.equal(await removePhotoFromHvacUnit(w.deps, "org", "h2", "shared"), null);
  assert.equal(await removePhotoFromHvacUnit(w.deps, "other", "h1", "linked"), null);
  assert.deepEqual(w.photos.map((p) => [p.id, p.hvacUnitId]).sort(), [["linked", null], ["shared", null]]);
  assert.deepEqual(w.deletedKeys.sort(), filesOf("direct"));
});

test("linkPhotosToHvacUnit: property photos not owned by a work order or another unit; dedupes; copies nothing", async () => {
  const w = world();
  w.addPhoto("a");
  w.addPhoto("b", { unitId: "u1" });
  w.addPhoto("ownedByWo", { workOrderId: "wo1" });
  w.addPhoto("ownedByUnit", { hvacUnitId: "h2" });
  w.addPhoto("otherProp", { propertyId: "elsewhere" });
  w.hlink("h1", "b");
  const r = await linkPhotosToHvacUnit(w.db, { organizationId: "org", hvacUnitId: "h1", photoIds: ["a", "b", "ownedByWo", "ownedByUnit", "otherProp", "a"] });
  assert.deepEqual(r, { linked: 1, skipped: 4 });
  assert.deepEqual(w.hvacLinks.map((l) => [l.hvacUnitId, l.photoId]), [["h1", "b"], ["h1", "a"]]);
  assert.equal(w.photos.length, 5);
  assert.deepEqual(await linkPhotosToHvacUnit(w.db, { organizationId: "org", hvacUnitId: "hX", photoIds: ["a"] }), { error: "HVAC unit not found" });
  assert.deepEqual(await linkPhotosToHvacUnit(w.db, { organizationId: "org", hvacUnitId: "h1", photoIds: [] }), { error: "Pick at least one photo" });
});
