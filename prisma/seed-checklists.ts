import path from "node:path";
import type { PrismaClient } from "@prisma/client";
import sharp from "sharp";
import piexif from "piexifjs";
import { createPhoto } from "../lib/photos/service";
import { LocalStorage } from "../lib/storage/local";
import type { StorageAdapter } from "../lib/storage/types";

/**
 * Demo checklist templates, runs and photos.
 *  - templates are matched by name, so re-running never duplicates them
 *  - runs and photos are only seeded when the organization has none yet
 *  - photos are placeholder scenes drawn locally with sharp (no hotlinking); the ones with a GPS
 *    position carry real EXIF GPS + DateTimeOriginal so the upload pipeline is exercised end to end
 *  - files go to the local-disk driver (UPLOAD_DIR, default ./uploads), whatever STORAGE_DRIVER is
 */

type ItemType = "PASS_FAIL" | "TEXT" | "NUMBER" | "PHOTO";
type TItem = { d: string; t?: ItemType; photo?: boolean; unit?: string; min?: number; max?: number };
type Template = { name: string; description: string; type: "MOVE_IN" | "MOVE_OUT" | "CONDITION" | "PREVENTIVE_MAINTENANCE" | "COMPLIANCE" | "CUSTOM"; items: TItem[] };

export const templates: Template[] = [
  {
    name: "Monthly Property Inspection",
    description: "Walk the common areas and exterior once a month. Photograph anything that fails.",
    type: "CONDITION",
    items: [
      { d: "Exterior and parking-lot lighting all working" },
      { d: "Parking lot surface free of potholes and trip hazards" },
      { d: "Signage (monument, pylon, blade) intact and lit" },
      { d: "Landscaping and irrigation in good order" },
      { d: "Dumpster enclosures clean and gates closing", photo: true },
      { d: "Roof drains and downspouts clear", photo: true },
      { d: "Fire extinguisher tags current in common areas" },
      { d: "Overall observations", t: "TEXT" },
    ],
  },
  {
    name: "Move-In Condition",
    description: "Document the premises as delivered to the tenant. Photograph each room.",
    type: "MOVE_IN",
    items: [
      { d: "Keys, fobs and alarm codes handed over", t: "TEXT" },
      { d: "Walls, ceiling and paint condition" },
      { d: "Flooring condition" },
      { d: "Storefront glass and doors" },
      { d: "Restroom fixtures operate" },
      { d: "Electrical panel labelled and breakers working" },
      { d: "HVAC runs and holds set-point" },
      { d: "Overall condition photo", t: "PHOTO" },
    ],
  },
  {
    name: "Move-Out Condition",
    description: "Inspect the suite at turnover, compare with the move-in record and capture damage.",
    type: "MOVE_OUT",
    items: [
      { d: "Keys, fobs and alarm codes returned", t: "TEXT" },
      { d: "Walls, ceiling and paint condition", photo: true },
      { d: "Flooring condition", photo: true },
      { d: "Storefront glass and doors" },
      { d: "Restroom fixtures operate" },
      { d: "HVAC runs and holds set-point" },
      { d: "Tenant signage and equipment removed" },
      { d: "Overall condition photo", t: "PHOTO" },
    ],
  },
  {
    name: "Restaurant Grease Trap / Hood / Roof Check",
    description: "Quarterly check of the kitchen exhaust, grease interceptor and roof equipment for restaurant tenants.",
    type: "PREVENTIVE_MAINTENANCE",
    items: [
      { d: "Grease trap fullness", t: "NUMBER", unit: "%", min: 0, max: 25, photo: true },
      { d: "Grease trap lid, gasket and baffles intact" },
      { d: "Hood filters clean and seated" },
      { d: "Hood cleaning service tag (photo of current tag)", t: "PHOTO" },
      { d: "Ansul / fire-suppression inspection tag current" },
      { d: "Rooftop exhaust fan belt and bearings", photo: true },
      { d: "Rooftop grease containment tray not overflowing" },
      { d: "Roof surface and flashing around penetrations" },
      { d: "Walk-in cooler temperature", t: "NUMBER", unit: "°F", min: 33, max: 41 },
    ],
  },
  {
    name: "Fire & Life Safety Walk",
    description: "Annual compliance walk: extinguishers, exit signs, emergency lighting and sprinkler access.",
    type: "COMPLIANCE",
    items: [
      { d: "Exit signs lit and unobstructed" },
      { d: "Emergency lighting tests for 30 seconds" },
      { d: "Extinguishers charged, tagged and accessible" },
      { d: "Sprinkler risers accessible, gauges in range" },
      { d: "Fire lane markings and hydrant clearance" },
      { d: "Notes", t: "TEXT" },
    ],
  },
];

// ---------------------------------------------------------------- placeholder pictures
type Scene = "lot-dark" | "pole" | "trap" | "hood" | "roof" | "hvac" | "patio-before" | "patio-after" | "storefront" | "suite" | "floor" | "paint" | "drain" | "facade";
const PALETTES: Record<Scene, { sky: [string, string]; ground: string; accent: string; label: string }> = {
  "lot-dark": { sky: ["#1b2338", "#3a4a6b"], ground: "#2a2d33", accent: "#f4c542", label: "Parking lot at dusk" },
  pole: { sky: ["#1b2338", "#47557a"], ground: "#33363c", accent: "#9aa4b8", label: "Light pole" },
  trap: { sky: ["#5b5f66", "#7d838c"], ground: "#4b4e54", accent: "#c9a227", label: "Grease interceptor" },
  hood: { sky: ["#8c9099", "#b7bcc5"], ground: "#6b6f78", accent: "#d5d9e0", label: "Exhaust hood" },
  roof: { sky: ["#7fb2e5", "#cfe6f7"], ground: "#6c6f73", accent: "#e8e8e8", label: "Roof equipment" },
  hvac: { sky: ["#7fb2e5", "#d6ebfa"], ground: "#85888c", accent: "#b9bec6", label: "Rooftop unit" },
  "patio-before": { sky: ["#2b2f4a", "#59607f"], ground: "#4a4136", accent: "#6a6f80", label: "Patio, lights out" },
  "patio-after": { sky: ["#2b2f4a", "#7a6fa0"], ground: "#4a4136", accent: "#ffd66b", label: "Patio, lights restored" },
  storefront: { sky: ["#9fc9ee", "#e6f2fb"], ground: "#b9b4aa", accent: "#d9534f", label: "Storefront" },
  suite: { sky: ["#d9d4c8", "#efebe1"], ground: "#a89f8d", accent: "#8a7f6a", label: "Vacant suite" },
  floor: { sky: ["#d9d4c8", "#efebe1"], ground: "#8b7f6b", accent: "#5a1f1f", label: "Flooring damage" },
  paint: { sky: ["#e2ddd0", "#f4f0e6"], ground: "#a89f8d", accent: "#b9a488", label: "Wall condition" },
  drain: { sky: ["#6e747c", "#9aa1ab"], ground: "#50555c", accent: "#2d4a63", label: "Floor drain" },
  facade: { sky: ["#8fbde8", "#e9f4fc"], ground: "#a7a49b", accent: "#c0c6cf", label: "Building exterior" },
};

function sceneSvg(scene: Scene, caption: string, w = 1600, h = 1200): string {
  const p = PALETTES[scene];
  const g = Math.round(h * 0.62);
  let art = "";
  switch (scene) {
    case "lot-dark":
    case "pole":
      art = `<rect x="780" y="${g - 520}" width="22" height="520" fill="${p.accent}"/><rect x="700" y="${g - 540}" width="190" height="26" rx="8" fill="${p.accent}"/>
        <rect x="120" y="${g + 120}" width="1360" height="10" fill="#e6e6e6" opacity=".5"/><rect x="300" y="${g + 220}" width="1000" height="10" fill="#e6e6e6" opacity=".35"/>
        ${scene === "lot-dark" ? `<circle cx="1180" cy="${g - 380}" r="90" fill="${p.accent}" opacity=".25"/>` : ""}`;
      break;
    case "trap":
      art = `<ellipse cx="800" cy="${g + 160}" rx="420" ry="190" fill="#2b2e33"/><ellipse cx="800" cy="${g + 150}" rx="360" ry="150" fill="#3c4046"/><ellipse cx="800" cy="${g + 145}" rx="300" ry="120" fill="none" stroke="${p.accent}" stroke-width="14"/>`;
      break;
    case "hood":
      art = `<polygon points="360,${g - 360} 1240,${g - 360} 1400,${g - 40} 200,${g - 40}" fill="${p.accent}"/><rect x="460" y="${g - 20}" width="680" height="90" fill="#555a63"/>${[0, 1, 2, 3, 4].map((i) => `<rect x="${500 + i * 130}" y="${g - 10}" width="110" height="70" fill="#3b3f46"/>`).join("")}`;
      break;
    case "roof":
    case "hvac":
      art = `<rect x="420" y="${g - 260}" width="560" height="300" fill="${p.accent}"/><circle cx="700" cy="${g - 110}" r="110" fill="#6d727b"/><rect x="1080" y="${g - 120}" width="260" height="160" fill="#cfd3d9"/>`;
      break;
    case "patio-before":
    case "patio-after":
      art = `<path d="M120 ${g - 160} Q 800 ${g - 60} 1480 ${g - 160}" stroke="#222" stroke-width="6" fill="none"/>${[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => { const x = 180 + i * 150; const y = g - 150 + Math.sin((i / 8) * Math.PI) * 90; return `<circle cx="${x}" cy="${y + 24}" r="${scene === "patio-after" ? 34 : 18}" fill="${p.accent}" ${scene === "patio-after" ? 'opacity=".95"' : 'opacity=".5"'}/>`; }).join("")}<rect x="500" y="${g + 80}" width="600" height="20" fill="#6b5a45"/>`;
      break;
    case "storefront":
    case "facade":
      art = `<rect x="260" y="${g - 380}" width="1080" height="420" fill="#d7d3c8"/><rect x="260" y="${g - 380}" width="1080" height="90" fill="${p.accent}"/><rect x="360" y="${g - 240}" width="360" height="240" fill="#4d7aa6" opacity=".8"/><rect x="880" y="${g - 240}" width="360" height="240" fill="#4d7aa6" opacity=".8"/>`;
      break;
    case "suite":
    case "paint":
    case "floor":
      art = `<rect x="0" y="${g - 80}" width="${w}" height="12" fill="#c8c1b0"/>${scene === "paint" ? `<ellipse cx="900" cy="${g - 380}" rx="150" ry="90" fill="${p.accent}" opacity=".7"/>` : ""}${scene === "floor" ? `<polygon points="500,${g + 220} 900,${g + 170} 1100,${g + 260} 760,${g + 330}" fill="${p.accent}" opacity=".75"/>` : ""}`;
      break;
    case "drain":
      art = `<rect x="560" y="${g + 80}" width="480" height="240" rx="26" fill="#3b4047"/>${[0, 1, 2, 3, 4, 5].map((i) => `<rect x="${600 + i * 70}" y="${g + 100}" width="26" height="200" fill="${p.accent}"/>`).join("")}`;
      break;
  }
  const esc = (s: string) => s.replace(/[<>&"]/g, "");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p.sky[0]}"/><stop offset="1" stop-color="${p.sky[1]}"/></linearGradient></defs>
    <rect width="${w}" height="${h}" fill="url(#s)"/><rect y="${g}" width="${w}" height="${h - g}" fill="${p.ground}"/>${art}
    <rect x="0" y="${h - 96}" width="${w}" height="96" fill="#000" opacity=".55"/>
    <text x="40" y="${h - 36}" font-family="DejaVu Sans, Arial, sans-serif" font-size="40" fill="#fff">${esc(caption)}</text>
    <text x="${w - 40}" y="${h - 36}" font-family="DejaVu Sans, Arial, sans-serif" font-size="26" fill="#ffd" text-anchor="end">sample placeholder</text>
  </svg>`;
}

function dms(deg: number) {
  return piexif.GPSHelper.degToDmsRational(Math.abs(deg));
}
function exifDate(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}:${p(d.getMonth() + 1)}:${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

async function sceneJpeg(scene: Scene, caption: string, takenAt: Date, gps?: { lat: number; lng: number }): Promise<Buffer> {
  const base = await sharp(Buffer.from(sceneSvg(scene, caption))).jpeg({ quality: 82 }).toBuffer();
  const exif: Record<number, unknown> = { [piexif.ExifIFD.DateTimeOriginal]: exifDate(takenAt) };
  const gpsIfd: Record<number, unknown> = {};
  if (gps) {
    gpsIfd[piexif.GPSIFD.GPSLatitudeRef] = gps.lat < 0 ? "S" : "N";
    gpsIfd[piexif.GPSIFD.GPSLatitude] = dms(gps.lat);
    gpsIfd[piexif.GPSIFD.GPSLongitudeRef] = gps.lng < 0 ? "W" : "E";
    gpsIfd[piexif.GPSIFD.GPSLongitude] = dms(gps.lng);
  }
  return Buffer.from(piexif.insert(piexif.dump({ "0th": {}, Exif: exif, GPS: gpsIfd }), base.toString("binary")), "binary");
}

// ---------------------------------------------------------------- demo runs
type Pic = { scene: Scene; caption: string; tags?: string[]; stage?: "BEFORE" | "DURING" | "AFTER"; d?: [number, number]; ago?: number; toWorkOrder?: boolean };
type Ans = { s?: "pass" | "fail" | "na"; text?: string; num?: number; note?: string; pics?: Pic[] };
type Run = {
  template: string;
  property: string;
  unit?: string;
  workOrder?: string; // run is attached to this work order (by title)
  startedAgo: number;
  completedAgo?: number;
  notes?: string;
  answers: Record<number, Ans>;
  spawned?: Record<number, string>; // item index -> work order title raised from that item
};

const runs: Run[] = [
  {
    template: "Monthly Property Inspection",
    property: "Lakeline Plaza",
    startedAgo: 6,
    completedAgo: 6,
    answers: {
      0: { s: "fail", note: "Pole 7 on the east drive aisle is dark; poles 5 and 8 flicker.", pics: [{ scene: "pole", caption: "East drive aisle, pole 7 dark", tags: ["lighting", "parking"], d: [-0.00012, 0.00046], ago: 6, toWorkOrder: true }, { scene: "lot-dark", caption: "Dark stretch of the east aisle at dusk", tags: ["lighting"], d: [-0.00009, 0.00043], ago: 6, toWorkOrder: true }] },
      1: { s: "pass" },
      2: { s: "pass" },
      3: { s: "na", note: "Irrigation work order already open." },
      4: { s: "pass", pics: [{ scene: "facade", caption: "North dumpster enclosure", tags: ["dumpster"], d: [0.0002, -0.0003], ago: 6 }] },
      5: { s: "pass", pics: [{ scene: "roof", caption: "Roof drain, west bay, clear", tags: ["roof", "drains"], d: [0.00022, 0.0001], ago: 6 }] },
      6: { s: "pass" },
      7: { text: "Overall in good shape. Anchor tenant asked about re-striping the fire lane before spring." },
    },
    spawned: { 0: "Parking lot light pole #7 out" },
  },
  {
    template: "Restaurant Grease Trap / Hood / Roof Check",
    property: "Riverwalk Dining Pavilion",
    unit: "B",
    startedAgo: 1,
    answers: {
      0: { num: 31, note: "Needs pumping, scum layer about 8 inches.", pics: [{ scene: "trap", caption: "Grease interceptor at 31%", tags: ["grease trap"], d: [0.00012, 0.00034], ago: 1 }] },
      1: { s: "pass" },
      2: { s: "pass", note: "Filters swapped last week." },
      // 3 (hood tag photo) still needed
      4: { s: "pass" },
    },
  },
  {
    template: "Move-Out Condition",
    property: "Harbor Street Corner",
    unit: "201",
    startedAgo: 12,
    completedAgo: 11,
    notes: "Tenant vacated on the 1st. Security deposit review pending.",
    answers: {
      0: { text: "2 keys, 1 alarm fob returned. Code reset." },
      1: { s: "pass", pics: [{ scene: "paint", caption: "Scuffed wall by the rear door", tags: ["paint", "wall"], ago: 12 }] },
      2: { s: "fail", note: "Water staining and lifted planks near the sink.", pics: [{ scene: "floor", caption: "Lifted planks near the sink", tags: ["flooring", "damage"], ago: 12 }] },
      3: { s: "pass" },
      4: { s: "pass" },
      5: { s: "fail", note: "Unit does not hold 72°F, short-cycles.", pics: [{ scene: "hvac", caption: "Second-floor air handler", tags: ["hvac"], ago: 12, toWorkOrder: true }] },
      6: { s: "pass" },
      7: { pics: [{ scene: "suite", caption: "Suite 201 after move-out", tags: ["overall"], ago: 12 }] },
    },
    spawned: { 5: "Service second-floor HVAC before re-leasing" },
  },
  {
    template: "Move-In Condition",
    property: "Mesa Crossing",
    unit: "4",
    startedAgo: 2,
    answers: {
      0: { text: "Two keys and one fob, alarm code to be set." },
      1: { s: "pass" },
      2: { s: "pass", pics: [] },
    },
  },
];

// Pictures that live on a property, a unit or a completed work order rather than a checklist item.
type Loose = { property: string; unit?: string; workOrder?: string; /** link the photo to this work order instead of owning it */ linkTo?: { workOrder: string; stage: "BEFORE" | "DURING" | "AFTER"; caption?: string }; pic: Pic };
const loose: Loose[] = [
  { property: "Lakeline Plaza", pic: { scene: "facade", caption: "Main building, front elevation", tags: ["exterior", "marketing"], d: [0.0001, -0.0001], ago: 40 } },
  { property: "Lakeline Plaza", unit: "120", pic: { scene: "storefront", caption: "Taqueria storefront", tags: ["storefront"], d: [0.00006, -0.00024], ago: 33 } },
  { property: "Harbor Street Corner", unit: "201", pic: { scene: "suite", caption: "Vacant second-floor suite, ready to market", tags: ["vacant", "marketing"], ago: 9 } },
  { property: "Harbor Street Corner", unit: "201", linkTo: { workOrder: "Service second-floor HVAC before re-leasing", stage: "BEFORE", caption: "Suite as found, before HVAC service" }, pic: { scene: "suite", caption: "Second-floor suite interior, north wall", tags: ["interior", "marketing"], ago: 8 } },
  { property: "Riverwalk Dining Pavilion", workOrder: "Patio string lights and receptacle repair", pic: { scene: "patio-before", caption: "Before: patio lights out, GFCI tripped", tags: ["lighting", "patio"], stage: "BEFORE", d: [0.00031, -0.00022], ago: 14 } },
  { property: "Riverwalk Dining Pavilion", workOrder: "Patio string lights and receptacle repair", pic: { scene: "patio-after", caption: "After: new GFCI and string lights restored", tags: ["lighting", "patio"], stage: "AFTER", d: [0.00031, -0.00022], ago: 5 } },
  { property: "Mesa Crossing", workOrder: "Pothole at main entrance drive aisle", pic: { scene: "lot-dark", caption: "Pothole at the Main St turn lane", tags: ["paving", "hazard"], stage: "BEFORE", d: [0.00048, -0.00021], ago: 20 } },
];

const tzNoon = (daysAgo: number) => {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(10 + (daysAgo % 5), (daysAgo * 7) % 60, 0, 0);
  return d;
};

export async function seedChecklists(prisma: PrismaClient, organizationId: string, storage: StorageAdapter = new LocalStorage(path.resolve(process.env.UPLOAD_DIR ?? "uploads"))) {
  // ---- templates (idempotent by name)
  for (const t of templates) {
    if (await prisma.checklistTemplate.findFirst({ where: { organizationId, name: t.name } })) continue;
    await prisma.checklistTemplate.create({
      data: {
        organizationId,
        name: t.name,
        description: t.description,
        type: t.type,
        items: {
          create: t.items.map((i, order) => ({
            order,
            description: i.d,
            itemType: i.t ?? "PASS_FAIL",
            requiresPhoto: !!i.photo,
            numberUnit: i.unit,
            numberMin: i.min,
            numberMax: i.max,
          })),
        },
      },
    });
    console.log(`Seeded checklist template ${t.name}`);
  }

  if ((await prisma.checklist.count({ where: { organizationId } })) > 0 || (await prisma.photo.count({ where: { organizationId } })) > 0) {
    console.log("Skipping checklist runs and photos (organization already has some)");
    return;
  }

  const user = await prisma.user.findFirst({ where: { organizationId }, orderBy: { createdAt: "asc" } });
  const deps = { db: prisma, storage };

  const coords = async (propertyId: string) => {
    const r = await prisma.$queryRaw<{ lat: number | null; lng: number | null }[]>`
      SELECT ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng FROM "Property" WHERE id = ${propertyId}`;
    return r[0]?.lat != null && r[0]?.lng != null ? { lat: r[0].lat, lng: r[0].lng } : undefined;
  };
  const addPic = async (pic: Pic, target: { propertyId: string; unitId?: string; workOrderId?: string; checklistItemId?: string }, home?: { lat: number; lng: number }) => {
    const takenAt = tzNoon(pic.ago ?? 3);
    const gps = pic.d && home ? { lat: Math.round((home.lat + pic.d[0]) * 1e6) / 1e6, lng: Math.round((home.lng + pic.d[1]) * 1e6) / 1e6 } : undefined;
    const buffer = await sceneJpeg(pic.scene, pic.caption, takenAt, gps);
    const photo = await createPhoto(deps, {
      buffer,
      originalName: `${pic.scene}-${Math.abs(pic.caption.length * 31)}.jpg`,
      target: { organizationId, ...target },
      caption: pic.caption,
      tags: pic.tags,
      stage: pic.stage ?? null,
      uploadedById: user?.id,
    });
    return photo.id;
  };

  // ---- runs
  let photos = 0;
  for (const r of runs) {
    const template = await prisma.checklistTemplate.findFirst({ where: { organizationId, name: r.template }, include: { items: { orderBy: { order: "asc" } } } });
    const property = await prisma.property.findFirst({ where: { organizationId, name: r.property } });
    if (!template || !property) {
      console.log(`  skip run "${r.template}": template or property not found`);
      continue;
    }
    const unit = r.unit ? await prisma.unit.findFirst({ where: { propertyId: property.id, unitNumber: r.unit } }) : null;
    const home = await coords(property.id);
    const started = tzNoon(r.startedAgo);
    const completedAt = r.completedAgo !== undefined ? tzNoon(r.completedAgo) : null;
    const run = await prisma.checklist.create({
      data: {
        organizationId,
        templateId: template.id,
        propertyId: property.id,
        unitId: unit?.id,
        name: template.name,
        type: template.type,
        notes: r.notes,
        startedById: user?.id,
        completedById: completedAt ? user?.id : undefined,
        completedAt,
        createdAt: started,
        items: {
          create: template.items.map((ti, order) => {
            const a = r.answers[order] ?? {};
            const answered = a.s !== undefined || a.text !== undefined || a.num !== undefined || (a.pics?.length ?? 0) > 0;
            return {
              templateItemId: ti.id,
              order,
              description: ti.description,
              itemType: ti.itemType,
              requiresPhoto: ti.requiresPhoto,
              numberUnit: ti.numberUnit,
              numberMin: ti.numberMin,
              numberMax: ti.numberMax,
              status: a.s,
              textValue: a.text,
              numberValue: a.num,
              notes: a.note,
              answeredAt: answered ? new Date(started.getTime() + (order + 1) * 90_000) : null,
            };
          }),
        },
      },
      include: { items: { orderBy: { order: "asc" } } },
    });

    for (const [idx, title] of Object.entries(r.spawned ?? {})) {
      const wo = await prisma.workOrder.findFirst({ where: { organizationId, propertyId: property.id, title } });
      if (!wo) continue;
      await prisma.checklistItem.update({ where: { id: run.items[Number(idx)].id }, data: { workOrderId: wo.id } });
      await prisma.workOrderEvent.create({
        data: { workOrderId: wo.id, type: "NOTE", message: `Raised from checklist "${run.name}": ${run.items[Number(idx)].description}`, createdById: user?.id, createdAt: new Date(started.getTime() + 600_000) },
      });
    }

    for (const [idx, a] of Object.entries(r.answers)) {
      const item = run.items[Number(idx)];
      for (const pic of a.pics ?? []) {
        // Photos taken for a checklist item belong to that item. The work order raised from it LINKS them as
        // "before" photos (a link row, no copy, no move), so deleting the work order never deletes them.
        const photoId = await addPic({ ...pic, stage: undefined }, { propertyId: property.id, unitId: unit?.id, checklistItemId: item.id }, home);
        if (pic.toWorkOrder) {
          const woId = (await prisma.checklistItem.findUnique({ where: { id: item.id }, select: { workOrderId: true } }))?.workOrderId;
          if (woId) await prisma.workOrderPhoto.create({ data: { workOrderId: woId, photoId, stage: "BEFORE" } });
        }
        photos++;
      }
    }
    console.log(`Seeded checklist run ${run.name} · ${property.name}${unit ? ` ${unit.unitNumber}` : ""}`);
  }

  // ---- property / unit / work-order pictures
  for (const l of loose) {
    const property = await prisma.property.findFirst({ where: { organizationId, name: l.property } });
    if (!property) continue;
    const unit = l.unit ? await prisma.unit.findFirst({ where: { propertyId: property.id, unitNumber: l.unit } }) : null;
    const wo = l.workOrder ? await prisma.workOrder.findFirst({ where: { organizationId, propertyId: property.id, title: l.workOrder } }) : null;
    if (l.linkTo) {
      // A property/unit photo shown on a work order by reference: owned by the unit, linked to the work order.
      const target = await prisma.workOrder.findFirst({ where: { organizationId, propertyId: property.id, title: l.linkTo.workOrder } });
      const photoId = await addPic(l.pic, { propertyId: property.id, unitId: unit?.id }, await coords(property.id));
      if (target) await prisma.workOrderPhoto.create({ data: { workOrderId: target.id, photoId, stage: l.linkTo.stage, caption: l.linkTo.caption } });
    } else {
      await addPic(l.pic, { propertyId: property.id, unitId: unit?.id, workOrderId: wo?.id }, await coords(property.id));
    }
    photos++;
  }
  console.log(`Seeded ${photos} sample photos (generated placeholders)`);
}
