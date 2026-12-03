"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { mapboxTokenConfigured } from "@/lib/work-orders";

/**
 * Satellite map used for work order pins. Client-only (loaded via components/maps/Map.tsx with
 * ssr:false) and the map libraries are dynamically imported, so no other page pays for them.
 *
 *  - No (real) NEXT_PUBLIC_MAPBOX_TOKEN: MapLibre GL + Esri World Imagery + Esri labels overlay.
 *  - With a token: Mapbox GL with the satellite-streets style.
 */
export type MapPin = { id: string; lat: number; lng: number; color: string; title: string; href?: string };
export type PickerValue = { lat: number | null; lng: number | null };

type Props = {
  /** View mode: read-only pins; clicking a pin opens `href`. */
  pins?: MapPin[];
  /** Pick mode: one draggable pin; click the map to place it. */
  picker?: { value: PickerValue; color: string; onChange: (lat: number, lng: number) => void };
  /** Where to start (and to fly to when `centerKey` changes). */
  center?: { lat: number; lng: number } | null;
  centerKey?: string;
  zoom?: number;
  heightClass?: string;
};

const ESRI_ATTRIBUTION = "Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community";
const esriImagerySource = {
  type: "raster" as const,
  tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
  tileSize: 256,
  maxzoom: 19,
  attribution: ESRI_ATTRIBUTION,
};
const esriStyle = {
  version: 8 as const,
  sources: {
    imagery: {
      type: "raster" as const,
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
      tileSize: 256,
      maxzoom: 19,
      attribution: ESRI_ATTRIBUTION,
    },
    labels: {
      type: "raster" as const,
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"],
      tileSize: 256,
      maxzoom: 19,
    },
  },
  layers: [
    { id: "imagery", type: "raster" as const, source: "imagery" },
    { id: "labels", type: "raster" as const, source: "labels" },
  ],
};

/* eslint-disable @typescript-eslint/no-explicit-any */
async function loadLib(): Promise<{ lib: any; style: any }> {
  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
  if (mapboxTokenConfigured(token)) {
    const mod: any = await import("mapbox-gl");
    await import("mapbox-gl/dist/mapbox-gl.css");
    const lib = mod.default ?? mod;
    lib.accessToken = token;
    return { lib, style: MAPBOX_STYLE };
  }
  const mod: any = await import("maplibre-gl");
  await import("maplibre-gl/dist/maplibre-gl.css");
  const lib = mod.default ?? mod;
  // The prebuilt worker is copied to /public by scripts/copy-maplibre-worker.mjs (bundling it fails).
  lib.setWorkerUrl(`${window.location.origin}/maplibre/maplibre-gl-worker.mjs`);
  return { lib, style: esriStyle };
}

const MAPBOX_STYLE = "mapbox://styles/mapbox/satellite-streets-v12";
const DEFAULT_CENTER = { lat: 39, lng: -98 };

function pinElement(color: string, title: string, id?: string, clickable?: boolean) {
  const el = document.createElement("div");
  // A round dot anchored at its centre, so the pin sits exactly on the coordinate.
  el.style.cssText = `width:20px;height:20px;border-radius:50%;background:${color};border:3px solid #fff;box-shadow:0 0 0 1px rgba(0,0,0,.5),0 2px 5px rgba(0,0,0,.6);cursor:${clickable ? "pointer" : "grab"};`;
  el.title = title;
  if (id) el.dataset.pinId = id;
  return el;
}

export default function MapCanvas({ pins, picker, center, centerKey, zoom, heightClass = "h-96" }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const libRef = useRef<any>(null);
  const markersRef = useRef<any[]>([]);
  const pickerMarkerRef = useRef<any>(null);
  const lastEmitted = useRef<string>("");
  const pickerRef = useRef(picker);
  pickerRef.current = picker;
  const router = useRouter();
  const routerRef = useRef(router);
  routerRef.current = router;
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [basemap, setBasemap] = useState<"mapbox" | "mapbox+esri" | "esri">("esri");

  // ---- create the map once
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { lib, style } = await loadLib();
        if (cancelled || !container.current) return;
        libRef.current = lib;
        const start = (picker && picker.value.lat != null && picker.value.lng != null
          ? { lat: picker.value.lat, lng: picker.value.lng }
          : center) ?? DEFAULT_CENTER;
        const hasStart = !!center || (picker && picker.value.lat != null);
        const map = new lib.Map({
          container: container.current,
          style,
          center: [start.lng, start.lat],
          zoom: zoom ?? (hasStart ? 17 : 3.5),
          attributionControl: true,
        });
        const usingMapbox = style === MAPBOX_STYLE;
        setBasemap(usingMapbox ? "mapbox" : "esri");
        if (usingMapbox) {
          // If Mapbox refuses the satellite imagery tiles (rate-limited / plan or token restrictions),
          // keep the Mapbox roads + labels and put Esri World Imagery underneath so the map stays usable.
          let fellBack = false;
          map.on("error", (e: any) => {
            const status = e?.error?.status;
            const url: string = e?.error?.url ?? "";
            if (fellBack || ![401, 402, 403, 429].includes(status) || !/mapbox\.satellite|\/v4\/mapbox\./.test(url) || !/satellite/.test(url)) return;
            fellBack = true;
            try {
              // Directly above the (empty) Mapbox satellite layer, below roads and labels.
              const layers: { id: string; source?: string; type: string }[] = map.getStyle().layers ?? [];
              const sat = layers.findIndex((l) => l.type === "raster" && /satellite/.test(`${l.id}${l.source ?? ""}`));
              const before = sat >= 0 ? layers[sat + 1]?.id : layers.find((l) => l.type !== "background")?.id;
              map.addSource("esri-fallback", esriImagerySource);
              map.addLayer({ id: "esri-fallback", type: "raster", source: "esri-fallback" }, before);
              setBasemap("mapbox+esri");
            } catch { /* style not ready; ignore */ }
          });
        }
        map.addControl(new lib.NavigationControl({ showCompass: false }), "top-right");
        mapRef.current = map;
        map.on("load", () => {
          if (cancelled) return;
          setReady(true);
        });
        if (pickerRef.current) {
          map.on("click", (e: any) => {
            const p = pickerRef.current;
            if (!p) return;
            const lat = round(e.lngLat.lat), lng = round(e.lngLat.lng);
            lastEmitted.current = `${lat},${lng}`;
            p.onChange(lat, lng);
          });
          map.getCanvas().style.cursor = "crosshair";
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "The map could not be loaded.");
      }
    })();
    return () => {
      cancelled = true;
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      pickerMarkerRef.current?.remove();
      pickerMarkerRef.current = null;
      mapRef.current?.remove();
      mapRef.current = null;
      setReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- view mode: render pins and fit them
  useEffect(() => {
    const map = mapRef.current, lib = libRef.current;
    if (!ready || !map || !lib || !pins) return;
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = pins.map((p) => {
      const el = pinElement(p.color, p.title, p.id, true);
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (p.href) routerRef.current.push(p.href);
      });
      return new lib.Marker({ element: el, anchor: "center" }).setLngLat([p.lng, p.lat]).addTo(map);
    });
    if (pins.length === 1) {
      map.jumpTo({ center: [pins[0].lng, pins[0].lat], zoom: zoom ?? 17 });
    } else if (pins.length > 1) {
      const b = new lib.LngLatBounds();
      pins.forEach((p) => b.extend([p.lng, p.lat]));
      map.fitBounds(b, { padding: 60, maxZoom: 16, duration: 0 });
    }
  }, [ready, pins, zoom]);

  // ---- pick mode: keep the draggable marker in sync with the value
  const lat = picker?.value.lat ?? null;
  const lng = picker?.value.lng ?? null;
  useEffect(() => {
    const map = mapRef.current, lib = libRef.current;
    if (!ready || !map || !lib || !pickerRef.current) return;
    if (lat == null || lng == null || Number.isNaN(lat) || Number.isNaN(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      pickerMarkerRef.current?.remove();
      pickerMarkerRef.current = null;
      return;
    }
    if (!pickerMarkerRef.current) {
      const el = pinElement(pickerRef.current.color, "Drag to move the pin");
      const marker = new lib.Marker({ element: el, draggable: true, anchor: "center" }).setLngLat([lng, lat]).addTo(map);
      marker.on("dragend", () => {
        const ll = marker.getLngLat();
        const la = round(ll.lat), lo = round(ll.lng);
        lastEmitted.current = `${la},${lo}`;
        pickerRef.current?.onChange(la, lo);
      });
      pickerMarkerRef.current = marker;
    } else {
      pickerMarkerRef.current.setLngLat([lng, lat]);
    }
    // External change (typed coordinates, geolocation): bring the pin into view.
    if (lastEmitted.current !== `${lat},${lng}`) map.easeTo({ center: [lng, lat], duration: 400 });
  }, [ready, lat, lng]);

  // ---- recenter when the property changes
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !center || centerKey === undefined) return;
    map.easeTo({ center: [center.lng, center.lat], zoom: Math.max(map.getZoom(), 17), duration: 600 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, centerKey]);

  return (
    <div className={`relative overflow-hidden rounded-lg border ${heightClass}`}>
      <div ref={container} className="h-full w-full" data-testid="map" data-ready={ready ? "1" : "0"} data-basemap={basemap} />
      {!ready && !error && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-gray-100 text-sm text-gray-500">Loading map…</div>
      )}
      {error && (
        <div className="absolute inset-0 flex items-center justify-center bg-gray-100 p-4 text-center text-sm text-red-600">
          Map unavailable: {error}
        </div>
      )}
    </div>
  );
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;
