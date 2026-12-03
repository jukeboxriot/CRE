"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { useFormField, useFormValues } from "@/components/form";
import { Map } from "@/components/maps/Map";
import { PRIORITY_COLOR, type WoPriority } from "@/lib/work-orders";
import { cn } from "@/lib/utils";

export type PropertyOption = {
  id: string;
  name: string;
  lat: number | null;
  lng: number | null;
  units: { id: string; label: string }[];
  /** Equipment at the property that a work order can be about. */
  hvac: { id: string; label: string }[];
};

type Ctx = {
  properties: PropertyOption[];
  propertyId: string;
  setPropertyId: (v: string) => void;
  unitId: string;
  setUnitId: (v: string) => void;
  hvacUnitId: string;
  setHvacUnitId: (v: string) => void;
  lat: string;
  lng: string;
  setPin: (lat: string, lng: string) => void;
};

const LocCtx = createContext<Ctx | null>(null);
const useLoc = () => {
  const c = useContext(LocCtx);
  if (!c) throw new Error("Location fields must be inside <WorkOrderLocationProvider>");
  return c;
};

const inputCls =
  "w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 shadow-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500";

export type LocationDefaults = { propertyId?: string; unitId?: string | null; hvacUnitId?: string | null; lat?: number | null; lng?: number | null };

/** Holds property / unit / pin state so the selects, the map and the lat/lng inputs stay in sync. */
export function WorkOrderLocationProvider(props: { properties: PropertyOption[]; defaults: LocationDefaults; children: ReactNode }) {
  const echo = useFormValues();
  // After a validation error React resets the form; remount with what the user had typed.
  const key = echo ? `e:${echo.propertyId}|${echo.unitId}|${echo.hvacUnitId}|${echo.lat}|${echo.lng}` : "init";
  return <Inner key={key} {...props} echo={echo} />;
}

function Inner({
  properties,
  defaults,
  echo,
  children,
}: {
  properties: PropertyOption[];
  defaults: LocationDefaults;
  echo: Record<string, string> | undefined;
  children: ReactNode;
}) {
  const [propertyId, setPropertyIdState] = useState(echo ? echo.propertyId ?? "" : defaults.propertyId ?? "");
  const [unitId, setUnitId] = useState(echo ? echo.unitId ?? "" : defaults.unitId ?? "");
  const [hvacUnitId, setHvacUnitId] = useState(echo ? echo.hvacUnitId ?? "" : defaults.hvacUnitId ?? "");
  const [lat, setLat] = useState(echo ? echo.lat ?? "" : defaults.lat != null ? String(defaults.lat) : "");
  const [lng, setLng] = useState(echo ? echo.lng ?? "" : defaults.lng != null ? String(defaults.lng) : "");
  const setPropertyId = (v: string) => {
    setPropertyIdState(v);
    setUnitId("");
    setHvacUnitId(""); // equipment belongs to one property
  };
  const setPin = (a: string, b: string) => {
    setLat(a);
    setLng(b);
  };
  return (
    <LocCtx.Provider value={{ properties, propertyId, setPropertyId, unitId, setUnitId, hvacUnitId, setHvacUnitId, lat, lng, setPin }}>{children}</LocCtx.Provider>
  );
}

export function PropertyUnitFields() {
  const { properties, propertyId, setPropertyId, unitId, setUnitId, hvacUnitId, setHvacUnitId } = useLoc();
  const hErr = useFormField("hvacUnitId").error;
  const pErr = useFormField("propertyId").error;
  const uErr = useFormField("unitId").error;
  const property = properties.find((p) => p.id === propertyId);
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <div>
        <label htmlFor="propertyId" className="mb-1 block text-sm font-medium text-gray-700">Property *</label>
        <select id="propertyId" name="propertyId" value={propertyId} onChange={(e) => setPropertyId(e.target.value)} className={cn(inputCls, pErr && "border-red-400")}>
          <option value="">Select a property…</option>
          {properties.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
        {pErr && <p className="mt-1 text-xs text-red-600">{pErr}</p>}
      </div>
      <div>
        <label htmlFor="unitId" className="mb-1 block text-sm font-medium text-gray-700">Unit</label>
        <select id="unitId" name="unitId" value={unitId} onChange={(e) => setUnitId(e.target.value)} className={cn(inputCls, uErr && "border-red-400")} disabled={!property}>
          <option value="">{property ? "Common area / whole property" : "Select a property first"}</option>
          {property?.units.map((u) => (
            <option key={u.id} value={u.id}>{u.label}</option>
          ))}
        </select>
        {uErr && <p className="mt-1 text-xs text-red-600">{uErr}</p>}
      </div>
      <div className="md:col-span-2">
        <label htmlFor="hvacUnitId" className="mb-1 block text-sm font-medium text-gray-700">HVAC equipment <span className="font-normal text-gray-400">(optional)</span></label>
        <select id="hvacUnitId" name="hvacUnitId" value={hvacUnitId} onChange={(e) => setHvacUnitId(e.target.value)} className={cn(inputCls, hErr && "border-red-400")} disabled={!property || property.hvac.length === 0}>
          <option value="">{!property ? "Select a property first" : property.hvac.length ? "Not about a specific unit" : "No HVAC equipment recorded at this property"}</option>
          {property?.hvac.map((h) => (
            <option key={h.id} value={h.id}>{h.label}</option>
          ))}
        </select>
        {hErr && <p className="mt-1 text-xs text-red-600">{hErr}</p>}
      </div>
    </div>
  );
}

const num = (s: string) => (s.trim() === "" ? null : Number(s));

export function PinPicker({ priorityFieldValue = "MEDIUM" }: { priorityFieldValue?: WoPriority }) {
  const { properties, propertyId, lat, lng, setPin } = useLoc();
  const latErr = useFormField("lat").error;
  const lngErr = useFormField("lng").error;
  const [geoMsg, setGeoMsg] = useState<string | null>(null);
  const property = properties.find((p) => p.id === propertyId);
  const center = property && property.lat != null && property.lng != null ? { lat: property.lat, lng: property.lng } : null;
  const la = num(lat), lo = num(lng);

  const useMyLocation = () => {
    setGeoMsg(null);
    if (!("geolocation" in navigator)) return setGeoMsg("This browser doesn't support geolocation.");
    setGeoMsg("Locating…");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPin(String(Math.round(pos.coords.latitude * 1e6) / 1e6), String(Math.round(pos.coords.longitude * 1e6) / 1e6));
        setGeoMsg(`Pin set to your location (±${Math.round(pos.coords.accuracy)} m).`);
      },
      (err) => setGeoMsg(`Couldn't get your location: ${err.message}`),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  return (
    <div>
      <Map
        center={center}
        centerKey={propertyId}
        heightClass="h-[420px]"
        picker={{
          value: { lat: la != null && !Number.isNaN(la) ? la : null, lng: lo != null && !Number.isNaN(lo) ? lo : null },
          color: PRIORITY_COLOR[priorityFieldValue],
          onChange: (a, b) => setPin(String(a), String(b)),
        }}
      />
      <p className="mt-2 text-xs text-gray-500">
        Click the map to drop a pin, then drag it to fine-tune.{" "}
        {property ? (center ? "Centered on the selected property." : "This property has no map location yet; add coordinates on the property to center the map.") : "Select a property to center the map."}
      </p>
      <div className="mt-3 grid grid-cols-1 items-start gap-4 md:grid-cols-4">
        <div>
          <label htmlFor="lat" className="mb-1 block text-sm font-medium text-gray-700">Latitude</label>
          <input id="lat" name="lat" type="number" step="any" value={lat} onChange={(e) => setPin(e.target.value, lng)} className={cn(inputCls, latErr && "border-red-400")} />
          {latErr && <p className="mt-1 text-xs text-red-600">{latErr}</p>}
        </div>
        <div>
          <label htmlFor="lng" className="mb-1 block text-sm font-medium text-gray-700">Longitude</label>
          <input id="lng" name="lng" type="number" step="any" value={lng} onChange={(e) => setPin(lat, e.target.value)} className={cn(inputCls, lngErr && "border-red-400")} />
          {lngErr && <p className="mt-1 text-xs text-red-600">{lngErr}</p>}
        </div>
        <div className="flex gap-2 pt-6 md:col-span-2">
          <button type="button" onClick={useMyLocation} className="rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
            Use my current location
          </button>
          <button type="button" onClick={() => setPin("", "")} className="rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
            Clear pin
          </button>
        </div>
      </div>
      {geoMsg && <p className="mt-2 text-xs text-gray-600" data-testid="geo-msg">{geoMsg}</p>}
    </div>
  );
}
