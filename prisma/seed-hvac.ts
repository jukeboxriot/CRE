import path from "node:path";
import type { PrismaClient } from "@prisma/client";
import sharp from "sharp";
import { createPhoto } from "../lib/photos/service";
import { LocalStorage } from "../lib/storage/local";
import type { StorageAdapter } from "../lib/storage/types";

/**
 * Demo HVAC inventory for the four seeded properties.
 *  - units are matched by (property, tag): re-running never duplicates or overwrites them
 *  - placeholder photos (drawn locally with sharp, no hotlinking) are only added to units created by this run
 *  - existing work orders / photos are linked by title / caption when found; links are idempotent
 */

type Sub = "RTU" | "SPLIT_SYSTEM" | "MINI_SPLIT" | "EXHAUST" | "MAKE_UP_AIR";
type Status = "ACTIVE" | "NEEDS_REPAIR" | "OUT_OF_SERVICE" | "REMOVED";
type U = {
  tag: string;
  sub: Sub;
  suite?: string; // unit number; omitted = common area / landlord equipment
  mfr: string;
  model: string;
  cap: number; // tons for A/C, CFM for hoods
  heat?: string;
  ref?: string;
  installed: string;
  warranty?: string;
  loc: string;
  status?: Status;
  service?: string;
  notes?: string;
  photos?: 0 | 1 | 2; // 0 = none, 1 = unit only, 2 = unit + data plate (default)
};

const HOOD: Sub[] = ["EXHAUST", "MAKE_UP_AIR"];

const INVENTORY: Record<string, U[]> = {
  "Lakeline Plaza": [
    { tag: "RTU-1", sub: "RTU", suite: "100", mfr: "Carrier", model: "48TCDA17", cap: 15, heat: "Gas heat", ref: "R-410A", installed: "2016-05-12", warranty: "2026-05-12", loc: "Roof, north bay", service: "2026-09-14", notes: "Anchor sales floor. Economizer replaced 2024." },
    { tag: "RTU-2", sub: "RTU", suite: "100", mfr: "Trane", model: "YSC120G3", cap: 10, heat: "Gas heat", ref: "R-410A", installed: "2016-05-12", loc: "Roof, north bay", status: "NEEDS_REPAIR", service: "2026-10-28", notes: "Not holding set-point in the stock room. Suspect low charge / failing contactor." },
    { tag: "RTU-3", sub: "RTU", suite: "110", mfr: "Lennox", model: "LGH060H4B", cap: 5, heat: "Gas heat", ref: "R-410A", installed: "2019-08-02", warranty: "2029-08-02", loc: "Roof, center", service: "2026-06-03" },
    { tag: "RTU-4", sub: "RTU", suite: "140", mfr: "Carrier", model: "48HCDA06", cap: 5, heat: "Gas heat", ref: "R-410A", installed: "2021-03-18", warranty: "2031-03-18", loc: "Roof, south", service: "2026-06-03" },
    { tag: "RTU-5", sub: "RTU", suite: "150", mfr: "Goodman", model: "GPG1360", cap: 3, heat: "Gas heat", ref: "R-410A", installed: "2012-06-21", loc: "Roof, south", service: "2026-06-03", notes: "Past typical service life; budget replacement." },
    { tag: "RTU-6", sub: "RTU", suite: "130", mfr: "Lennox", model: "LGH048H4B", cap: 4, heat: "Gas heat", ref: "R-410A", installed: "2018-04-09", warranty: "2026-12-30", loc: "Roof, east end", service: "2026-06-03", notes: "Warranty expires end of December. Schedule a pre-expiry inspection." },
    { tag: "AC-1", sub: "SPLIT_SYSTEM", suite: "120", mfr: "Trane", model: "4TTR4036", cap: 3, heat: "Electric heat", ref: "R-410A", installed: "2020-07-14", warranty: "2030-07-14", loc: "Rear of suite; air handler in ceiling", service: "2026-04-22", notes: "Dining room split system. Condenser on a pad behind the building." },
    { tag: "MS-1", sub: "MINI_SPLIT", suite: "130", mfr: "Mitsubishi", model: "MSZ-FS12NA", cap: 1, heat: "Heat pump", ref: "R-410A", installed: "2022-10-05", warranty: "2027-10-05", loc: "Interior wall, office", service: "2026-04-22", notes: "Ductless head serving the back office and storeroom.", photos: 1 },
    { tag: "EF-1", sub: "EXHAUST", suite: "120", mfr: "CaptiveAire", model: "ND-3 upblast", cap: 3200, heat: "Unheated", installed: "2020-07-14", loc: "Roof above kitchen", service: "2026-08-19", notes: "Type I hood exhaust, taqueria cook line. Grease duct cleaned quarterly." },
    { tag: "MUA-1", sub: "MAKE_UP_AIR", suite: "120", mfr: "Greenheck", model: "DG-203-H20", cap: 2400, heat: "Direct-fired gas", installed: "2020-07-14", loc: "Roof above kitchen", service: "2026-08-19", notes: "Interlocked with EF-1 through the hood control panel." },
  ],
  "Riverwalk Dining Pavilion": [
    { tag: "RTU-1", sub: "RTU", suite: "A", mfr: "Carrier", model: "48TCDA14", cap: 12.5, heat: "Gas heat", ref: "R-410A", installed: "2017-03-30", loc: "Roof, riverfront side", service: "2026-05-11", notes: "Main dining room." },
    { tag: "RTU-2", sub: "RTU", suite: "A", mfr: "Trane", model: "YHC092F", cap: 7.5, heat: "Heat pump", ref: "R-410A", installed: "2019-02-12", warranty: "2029-02-12", loc: "Roof, riverfront side", service: "2026-05-11", notes: "Bar and patio vestibule." },
    { tag: "RTU-3", sub: "RTU", suite: "B", mfr: "Lennox", model: "LCH120H4B", cap: 10, heat: "Gas heat", ref: "R-410A", installed: "2015-09-08", loc: "Roof, center", service: "2026-05-11" },
    { tag: "RTU-4", sub: "RTU", suite: "D", mfr: "York", model: "ZF060N", cap: 5, heat: "Gas heat", ref: "R-410A", installed: "2014-06-25", loc: "Roof, north", status: "OUT_OF_SERVICE", service: "2026-02-04", notes: "Cracked heat exchanger. Unit tagged out until the suite is re-let." },
    { tag: "AC-1", sub: "SPLIT_SYSTEM", suite: "C", mfr: "Goodman", model: "GSX140601", cap: 5, heat: "Electric heat", ref: "R-410A", installed: "2023-04-17", warranty: "2033-04-17", loc: "Rear service yard; air handler in ceiling", service: "2026-05-11", notes: "Bakery sales floor and kitchen." },
    { tag: "MS-1", sub: "MINI_SPLIT", suite: "B", mfr: "Daikin", model: "FTX12NMVJU", cap: 1, heat: "Heat pump", ref: "R-410A", installed: "2024-01-22", warranty: "2029-01-22", loc: "Interior wall, wine room", service: "2026-05-11", notes: "Keeps the wine room at 58°F.", photos: 1 },
    { tag: "EF-1", sub: "EXHAUST", suite: "A", mfr: "Greenheck", model: "CUBE-300HP-30", cap: 6000, heat: "Unheated", installed: "2017-03-30", loc: "Roof above kitchen", service: "2026-09-02", notes: "Type I hood over the main line. Ansul fire suppression tied to the shunt trip." },
    { tag: "EF-2", sub: "EXHAUST", suite: "A", mfr: "Greenheck", model: "G-120-VG", cap: 1200, heat: "Unheated", installed: "2017-03-30", loc: "Roof above dish room", service: "2026-09-02", notes: "Dish machine condensate hood.", photos: 1 },
    { tag: "EF-3", sub: "EXHAUST", suite: "B", mfr: "CaptiveAire", model: "ND-4 upblast", cap: 4800, heat: "Unheated", installed: "2015-09-08", loc: "Roof above kitchen", service: "2026-08-12", notes: "Broiler hood. Grease duct cleaned quarterly." },
    { tag: "EF-4", sub: "EXHAUST", suite: "C", mfr: "Loren Cook", model: "ACE-D-120", cap: 2000, heat: "Unheated", installed: "2023-04-17", warranty: "2028-04-17", loc: "Roof above bake line", service: "2026-08-12", notes: "Type I hood over the ovens." },
    { tag: "EF-5", sub: "EXHAUST", suite: "D", mfr: "CaptiveAire", model: "ND-3 upblast", cap: 3000, heat: "Unheated", installed: "2014-06-25", loc: "Roof above former kitchen", status: "OUT_OF_SERVICE", notes: "Fan motor removed while the suite is vacant." },
    { tag: "MUA-1", sub: "MAKE_UP_AIR", suite: "A", mfr: "Greenheck", model: "DG-210-H30", cap: 5400, heat: "Direct-fired gas", installed: "2017-03-30", loc: "Roof above kitchen", service: "2026-09-02", notes: "Supplies 80% of EF-1 airflow." },
    { tag: "MUA-2", sub: "MAKE_UP_AIR", suite: "B", mfr: "CaptiveAire", model: "A2-IF-4000", cap: 4000, heat: "Indirect-fired gas", installed: "2015-09-08", loc: "Roof above kitchen", status: "NEEDS_REPAIR", service: "2026-08-12", notes: "Nuisance burner lockouts in cold weather." },
  ],
  "Mesa Crossing": [
    { tag: "RTU-1", sub: "RTU", suite: "1", mfr: "Carrier", model: "48TCEA25", cap: 25, heat: "Gas heat", ref: "R-410A", installed: "2018-07-20", warranty: "2028-07-20", loc: "Roof, west", service: "2026-07-08", notes: "Big box. Four RTUs share the sales floor." },
    { tag: "RTU-2", sub: "RTU", suite: "1", mfr: "Carrier", model: "48TCEA20", cap: 20, heat: "Gas heat", ref: "R-410A", installed: "2018-07-20", warranty: "2028-07-20", loc: "Roof, west", service: "2026-07-08" },
    { tag: "RTU-3", sub: "RTU", suite: "1", mfr: "Carrier", model: "48TCEA20", cap: 20, heat: "Gas heat", ref: "R-410A", installed: "2018-07-20", warranty: "2028-07-20", loc: "Roof, east", service: "2026-07-08" },
    { tag: "RTU-4", sub: "RTU", suite: "1", mfr: "Trane", model: "YSC180G3", cap: 15, heat: "Gas heat", ref: "R-454B", installed: "2025-05-09", warranty: "2035-05-09", loc: "Roof, east", service: "2026-07-08", notes: "Replaced the original unit in 2025 (R-454B)." },
    { tag: "RTU-5", sub: "RTU", suite: "3", mfr: "Lennox", model: "LGH060H4B", cap: 5, heat: "Gas heat", ref: "R-410A", installed: "2017-04-11", loc: "Roof, center", service: "2026-07-08" },
    { tag: "RTU-6", sub: "RTU", suite: "4", mfr: "Lennox", model: "LGH048H4B", cap: 4, heat: "Gas heat", ref: "R-410A", installed: "2017-04-11", loc: "Roof, center", service: "2026-07-08" },
    { tag: "RTU-7", sub: "RTU", suite: "2", mfr: "York", model: "ZJ060N", cap: 5, heat: "Gas heat", ref: "R-22", installed: "2008-06-03", loc: "Roof, south", status: "REMOVED", notes: "Removed 2025 when the suite was demised; curb capped.", photos: 1 },
    { tag: "AC-1", sub: "SPLIT_SYSTEM", suite: "5", mfr: "Rheem", model: "RA1636", cap: 3, heat: "Electric heat", ref: "R-410A", installed: "2021-09-27", warranty: "2031-09-27", loc: "Side of building", service: "2026-04-30", notes: "Suite 5 (vacant): kept in standby for showings." },
    { tag: "MS-1", sub: "MINI_SPLIT", suite: "3", mfr: "Fujitsu", model: "ASU12RLF", cap: 1, heat: "Heat pump", ref: "R-410A", installed: "2023-02-14", warranty: "2028-02-14", loc: "Interior wall, server closet", service: "2026-04-30", notes: "Cools the IT closet year-round.", photos: 1 },
  ],
  "Harbor Street Corner": [
    { tag: "AC-1", sub: "SPLIT_SYSTEM", suite: "101", mfr: "Carrier", model: "24ACC636", cap: 3, heat: "Heat pump", ref: "R-410A", installed: "2019-05-28", warranty: "2029-05-28", loc: "Rear of suite; condenser on the alley wall", service: "2026-05-20", notes: "Oyster bar dining room." },
    { tag: "AC-2", sub: "SPLIT_SYSTEM", suite: "201", mfr: "Trane", model: "4TWR4036", cap: 3, heat: "Heat pump", ref: "R-410A", installed: "2011-08-16", loc: "Roof deck; air handler in ceiling", status: "NEEDS_REPAIR", service: "2026-10-02", notes: "Second floor. Compressor short-cycles; needs service before re-leasing." },
    { tag: "MS-1", sub: "MINI_SPLIT", suite: "102", mfr: "Mitsubishi", model: "MSZ-GL09NA", cap: 0.75, heat: "Heat pump", ref: "R-410A", installed: "2022-03-03", warranty: "2027-03-03", loc: "Interior wall, retail floor", service: "2026-05-20", photos: 1 },
    { tag: "MS-2", sub: "MINI_SPLIT", mfr: "LG", model: "LS120HEV", cap: 1, heat: "Heat pump", ref: "R-410A", installed: "2024-06-18", warranty: "2029-06-18", loc: "Common corridor, ground floor", service: "2026-05-20", notes: "Landlord-owned. Serves the shared corridor and mail room.", photos: 1 },
    { tag: "EF-1", sub: "EXHAUST", suite: "101", mfr: "Greenheck", model: "CUBE-180HP-15", cap: 3500, heat: "Unheated", installed: "2019-05-28", loc: "Roof above kitchen", status: "NEEDS_REPAIR", service: "2026-07-30", notes: "Belt squealing; fan wheel out of balance. Oyster bar hood." },
    { tag: "MUA-1", sub: "MAKE_UP_AIR", suite: "101", mfr: "Greenheck", model: "IDF-2800", cap: 2800, heat: "Indirect-fired gas", installed: "2019-05-28", loc: "Roof above kitchen", service: "2026-07-30" },
  ],
};

const WO_LINKS: { property: string; title: string; tag: string }[] = [
  { property: "Lakeline Plaza", title: "Rooftop HVAC unit not cooling — anchor store", tag: "RTU-2" },
  { property: "Lakeline Plaza", title: "Taqueria hood and grease duct cleaning", tag: "EF-1" },
  { property: "Riverwalk Dining Pavilion", title: "Ansul system semi-annual inspection and hood tag", tag: "EF-1" },
  { property: "Harbor Street Corner", title: "Exhaust fan belt squealing at oyster bar", tag: "EF-1" },
  { property: "Harbor Street Corner", title: "Service second-floor HVAC before re-leasing", tag: "AC-2" },
];
/** Existing property photos that also document a unit: linked, never copied. */
const PHOTO_LINKS: { property: string; caption: string; tag: string }[] = [{ property: "Lakeline Plaza", caption: "Roof drain, west bay, clear", tag: "RTU-2" }];

// ------------------------------------------------------------------ placeholder pictures
const esc = (s: string) => s.replace(/[<>&"]/g, "");
type Kind = "rtu" | "split" | "mini" | "exhaust" | "mua" | "plate";

function art(kind: Kind, u: U, label: string): string {
  switch (kind) {
    case "rtu":
      return `<rect x="0" y="760" width="1600" height="440" fill="#7a7d82"/><rect x="330" y="470" width="940" height="330" rx="10" fill="#c9ced6"/><rect x="330" y="470" width="940" height="46" fill="#aab1bc"/>
        ${[0, 1, 2, 3, 4, 5, 6].map((i) => `<rect x="${380 + i * 62}" y="${560 + (i % 2) * 6}" width="40" height="190" fill="#9aa2ae"/>`).join("")}
        <circle cx="1010" cy="640" r="105" fill="#6d727b"/><circle cx="1010" cy="640" r="70" fill="#4a4e55"/><circle cx="1010" cy="640" r="14" fill="#c9ced6"/>
        <rect x="300" y="800" width="1000" height="32" fill="#5b5f66"/><rect x="1190" y="520" width="50" height="270" fill="#8c929c"/>`;
    case "split":
      return `<rect x="0" y="780" width="1600" height="420" fill="#8a8f86"/><rect x="560" y="740" width="480" height="60" fill="#b7b7b0"/>
        <rect x="600" y="400" width="400" height="350" rx="14" fill="#cfd4da"/><circle cx="800" cy="570" r="140" fill="#3b3f46"/><circle cx="800" cy="570" r="120" fill="none" stroke="#7f8590" stroke-width="6"/>
        ${[40, 80, 120].map((r) => `<circle cx="800" cy="570" r="${r}" fill="none" stroke="#6b717b" stroke-width="3"/>`).join("")}<circle cx="800" cy="570" r="22" fill="#9aa1ab"/>
        <rect x="1060" y="520" width="14" height="230" fill="#555" /><rect x="1090" y="560" width="14" height="190" fill="#b86b32"/>`;
    case "mini":
      return `<rect x="0" y="0" width="1600" height="1200" fill="#e8e4da"/><rect x="0" y="780" width="1600" height="420" fill="#a39b8a"/>
        <rect x="320" y="260" width="960" height="210" rx="40" fill="#f6f7f8" stroke="#d3d6da" stroke-width="6"/><rect x="360" y="400" width="880" height="34" rx="14" fill="#dfe2e6"/>
        <circle cx="1170" cy="330" r="12" fill="#4ade80"/><rect x="380" y="320" width="220" height="20" rx="6" fill="#e1e4e8"/>
        <rect x="660" y="840" width="280" height="200" rx="10" fill="#cfd4da"/><circle cx="800" cy="940" r="68" fill="#3b3f46"/>`;
    case "exhaust":
      return `<rect x="0" y="800" width="1600" height="400" fill="#6c6f73"/><rect x="480" y="720" width="640" height="90" fill="#9aa0a8"/>
        <rect x="560" y="470" width="480" height="260" rx="14" fill="#b7bdc6"/><path d="M520 470 Q800 300 1080 470 Z" fill="#cfd4db"/><rect x="620" y="520" width="360" height="26" fill="#8c929c"/>
        ${[0, 1, 2, 3, 4, 5].map((i) => `<rect x="${600 + i * 62}" y="580" width="38" height="120" fill="#7d838d"/>`).join("")}<rect x="1090" y="560" width="30" height="200" fill="#555"/>`;
    case "mua":
      return `<rect x="0" y="800" width="1600" height="400" fill="#777a7e"/><rect x="330" y="480" width="940" height="330" rx="10" fill="#bcc3cc"/><rect x="330" y="450" width="940" height="46" fill="#9aa2ae"/>
        ${[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => `<rect x="${380 + i * 54}" y="540" width="30" height="230" fill="#8a919b"/>`).join("")}
        <rect x="900" y="540" width="320" height="230" fill="#d9d1c2"/><circle cx="1060" cy="655" r="52" fill="#b86b32"/><rect x="1235" y="420" width="42" height="400" fill="#c9462f"/>`;
    case "plate": {
      const cap = HOOD.includes(u.sub) ? `${u.cap.toLocaleString("en-US")} CFM` : `${u.cap} TONS`;
      const rows = [`MFR   ${u.mfr.toUpperCase()}`, `MODEL ${u.model}`, `SER   ${serial(u)}`, `CAP   ${cap}`, u.ref ? `REFRIG ${u.ref}` : `VOLTS 460V 3PH 60HZ`, `MFD   ${u.installed.slice(0, 4)}`];
      return `<rect width="1600" height="1200" fill="#4a4f57"/><rect x="220" y="230" width="1160" height="660" rx="26" fill="#d6d9de" stroke="#9aa0a8" stroke-width="10"/>
        ${[[260, 270], [1340, 270], [260, 850], [1340, 850]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="16" fill="#7c828b"/>`).join("")}
        <text x="800" y="330" font-family="DejaVu Sans Mono, monospace" font-size="52" font-weight="bold" text-anchor="middle" fill="#222">${esc(label)}</text>
        ${rows.map((r, i) => `<text x="300" y="${430 + i * 70}" font-family="DejaVu Sans Mono, monospace" font-size="44" fill="#2b2e33">${esc(r)}</text>`).join("")}`;
    }
  }
}

const serial = (u: U) => `${u.installed.slice(2, 4)}${u.installed.slice(5, 7)}${u.tag.replace(/\D/g, "").padStart(2, "0")}${u.model.replace(/\W/g, "").slice(-3)}${(u.cap * 10).toString().padStart(3, "0")}`.toUpperCase();

async function jpeg(kind: Kind, u: U, caption: string, label: string): Promise<Buffer> {
  const [a, b] = kind === "plate" ? ["#4a4f57", "#4a4f57"] : kind === "mini" ? ["#e8e4da", "#e8e4da"] : ["#8fbde8", "#e9f4fc"];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1200" viewBox="0 0 1600 1200">
    <defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>
    <rect width="1600" height="1200" fill="url(#s)"/>${art(kind, u, label)}
    <rect x="0" y="1104" width="1600" height="96" fill="#000" opacity=".55"/>
    <text x="40" y="1164" font-family="DejaVu Sans, Arial, sans-serif" font-size="40" fill="#fff">${esc(caption)}</text>
    <text x="1560" y="1164" font-family="DejaVu Sans, Arial, sans-serif" font-size="26" fill="#ffd" text-anchor="end">sample placeholder</text></svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 80 }).toBuffer();
}

const kindOf = (s: Sub): Kind => ({ RTU: "rtu", SPLIT_SYSTEM: "split", MINI_SPLIT: "mini", EXHAUST: "exhaust", MAKE_UP_AIR: "mua" }[s] as Kind);
const d = (s: string) => new Date(`${s}T12:00:00.000Z`);

export async function seedHvac(prisma: PrismaClient, organizationId: string, storage: StorageAdapter = new LocalStorage(path.resolve(process.env.UPLOAD_DIR ?? "uploads"))) {
  const user = await prisma.user.findFirst({ where: { organizationId }, orderBy: { createdAt: "asc" } });
  const deps = { db: prisma, storage };
  let created = 0;
  let photos = 0;
  const byKey = new Map<string, string>(); // "property|tag" -> unit id

  for (const [propName, units] of Object.entries(INVENTORY)) {
    const property = await prisma.property.findFirst({ where: { organizationId, name: propName } });
    if (!property) {
      console.log(`  skip HVAC for "${propName}": property not found`);
      continue;
    }
    const suites = new Map((await prisma.unit.findMany({ where: { propertyId: property.id } })).map((s) => [s.unitNumber, s.id]));
    for (const u of units) {
      const hood = HOOD.includes(u.sub);
      let row = await prisma.hvacUnit.findFirst({ where: { propertyId: property.id, tag: u.tag } });
      const isNew = !row;
      if (!row) {
        row = await prisma.hvacUnit.create({
          data: {
            organizationId,
            propertyId: property.id,
            unitId: u.suite ? suites.get(u.suite) ?? null : null,
            tag: u.tag,
            equipmentClass: hood ? "HOOD" : "AC",
            subtype: u.sub,
            manufacturer: u.mfr,
            model: u.model,
            serialNumber: serial(u),
            tonnage: hood ? null : u.cap,
            cfm: hood ? u.cap : null,
            heatType: u.heat,
            refrigerant: hood ? null : u.ref,
            installDate: d(u.installed),
            warrantyExpiry: u.warranty ? d(u.warranty) : null,
            location: u.loc,
            status: u.status ?? "ACTIVE",
            lastServiceDate: u.service ? d(u.service) : null,
            notes: u.notes,
          },
        });
        created++;
      }
      byKey.set(`${propName}|${u.tag}`, row.id);
      if (!isNew) continue;
      // placeholder pictures for new units only (so deleting a seeded photo and re-seeding doesn't resurrect it)
      const n = u.photos ?? 2;
      const target = { organizationId, propertyId: property.id, unitId: row.unitId ?? undefined, hvacUnitId: row.id };
      const shots: { kind: Kind; caption: string; tags: string[] }[] = [];
      if (n >= 1) shots.push({ kind: kindOf(u.sub), caption: `${u.tag}: ${u.mfr} ${u.model}`, tags: ["unit"] });
      if (n >= 2) shots.push({ kind: "plate", caption: `${u.tag} data plate`, tags: ["data plate"] });
      for (const [i, s] of shots.entries()) {
        const takenAt = new Date(Date.now() - (20 + i * 3 + created) * 86400_000);
        await createPhoto(deps, {
          buffer: await jpeg(s.kind, u, s.caption, u.tag),
          originalName: `${u.tag.toLowerCase()}-${s.kind}.jpg`,
          target,
          caption: s.caption,
          tags: s.tags,
          stage: null,
          uploadedById: user?.id,
          overrides: { takenAt },
        });
        photos++;
      }
    }
  }

  // ---- link existing seeded work orders and photos to their equipment (idempotent)
  let linkedWo = 0;
  for (const l of WO_LINKS) {
    const unitId = byKey.get(`${l.property}|${l.tag}`);
    const property = await prisma.property.findFirst({ where: { organizationId, name: l.property }, select: { id: true } });
    if (!unitId || !property) continue;
    const r = await prisma.workOrder.updateMany({ where: { organizationId, propertyId: property.id, title: l.title, hvacUnitId: null }, data: { hvacUnitId: unitId } });
    linkedWo += r.count;
  }
  let linkedPhotos = 0;
  for (const l of PHOTO_LINKS) {
    const unitId = byKey.get(`${l.property}|${l.tag}`);
    const photo = await prisma.photo.findFirst({ where: { organizationId, caption: l.caption, property: { name: l.property } }, select: { id: true } });
    if (!unitId || !photo) continue;
    const r = await prisma.hvacUnitPhoto.createMany({ data: [{ hvacUnitId: unitId, photoId: photo.id }], skipDuplicates: true });
    linkedPhotos += r.count;
  }
  console.log(`HVAC inventory: ${created} new unit(s), ${photos} photo(s), ${linkedWo} work order(s) and ${linkedPhotos} photo(s) linked`);
}
