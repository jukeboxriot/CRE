import { prisma } from "@/lib/prisma";

/**
 * Property.location is `Unsupported("geometry(Point, 4326)")`, so the Prisma client can
 * neither read nor write it. Use raw SQL (PostGIS) for both directions.
 */
export type LatLng = { lat: number; lng: number };

export async function getPropertyLocation(propertyId: string): Promise<LatLng | null> {
  const rows = await prisma.$queryRaw<{ lat: number | null; lng: number | null }[]>`
    SELECT ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng
    FROM "Property" WHERE id = ${propertyId}`;
  const r = rows[0];
  return r && r.lat != null && r.lng != null ? { lat: r.lat, lng: r.lng } : null;
}

export async function setPropertyLocation(propertyId: string, point: LatLng | null) {
  if (point) {
    await prisma.$executeRaw`
      UPDATE "Property"
      SET location = ST_SetSRID(ST_MakePoint(${point.lng}::double precision, ${point.lat}::double precision), 4326)
      WHERE id = ${propertyId}`;
  } else {
    await prisma.$executeRaw`UPDATE "Property" SET location = NULL WHERE id = ${propertyId}`;
  }
}

// ----------------------------------------------------------------- bulk / work orders
/** Every property location in an organization (raw SQL; the client can't read geometry). */
export async function getPropertyLocations(organizationId: string): Promise<Map<string, LatLng>> {
  const rows = await prisma.$queryRaw<{ id: string; lat: number; lng: number }[]>`
    SELECT id, ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng
    FROM "Property" WHERE "organizationId" = ${organizationId} AND location IS NOT NULL`;
  return new Map(rows.map((r) => [r.id, { lat: r.lat, lng: r.lng }]));
}

/** Pins for every work order in an organization that has one. */
export async function getWorkOrderPins(organizationId: string): Promise<Map<string, LatLng>> {
  const rows = await prisma.$queryRaw<{ id: string; lat: number; lng: number }[]>`
    SELECT id, ST_Y("locationPin"::geometry) AS lat, ST_X("locationPin"::geometry) AS lng
    FROM "WorkOrder" WHERE "organizationId" = ${organizationId} AND "locationPin" IS NOT NULL`;
  return new Map(rows.map((r) => [r.id, { lat: r.lat, lng: r.lng }]));
}

export async function getWorkOrderPin(workOrderId: string): Promise<LatLng | null> {
  const rows = await prisma.$queryRaw<{ lat: number | null; lng: number | null }[]>`
    SELECT ST_Y("locationPin"::geometry) AS lat, ST_X("locationPin"::geometry) AS lng
    FROM "WorkOrder" WHERE id = ${workOrderId}`;
  const r = rows[0];
  return r && r.lat != null && r.lng != null ? { lat: r.lat, lng: r.lng } : null;
}

export async function setWorkOrderPin(workOrderId: string, point: LatLng | null) {
  if (point) {
    await prisma.$executeRaw`
      UPDATE "WorkOrder"
      SET "locationPin" = ST_SetSRID(ST_MakePoint(${point.lng}::double precision, ${point.lat}::double precision), 4326)
      WHERE id = ${workOrderId}`;
  } else {
    await prisma.$executeRaw`UPDATE "WorkOrder" SET "locationPin" = NULL WHERE id = ${workOrderId}`;
  }
}
