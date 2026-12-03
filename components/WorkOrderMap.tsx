"use client";

import { useEffect, useRef } from "react";
import mapboxgl from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";

// Skeleton for satellite map with work order pinning
// Requires NEXT_PUBLIC_MAPBOX_TOKEN

export default function WorkOrderMap() {
  const mapContainer = useRef<HTMLDivElement>(null);
  const map = useRef<mapboxgl.Map | null>(null);

  useEffect(() => {
    if (!mapContainer.current || map.current) return;

    mapboxgl.accessToken = process.env.NEXT_PUBLIC_MAPBOX_TOKEN || "";

    map.current = new mapboxgl.Map({
      container: mapContainer.current,
      style: "mapbox://styles/mapbox/satellite-streets-v12",
      center: [-97.7431, 30.2672], // Example: Austin, TX
      zoom: 16,
    });

    // Example pin
    new mapboxgl.Marker({ color: "#ef4444" })
      .setLngLat([-97.7431, 30.2672])
      .setPopup(new mapboxgl.Popup().setHTML("<h4>Sample Work Order</h4><p>HVAC repair</p>"))
      .addTo(map.current);

    return () => {
      map.current?.remove();
    };
  }, []);

  return (
    <div className="border rounded-lg overflow-hidden">
      <div ref={mapContainer} className="h-96 w-full" />
      <p className="text-sm text-gray-500 p-2">
        Satellite map for pinning work order locations. Click-to-pin to be implemented.
      </p>
    </div>
  );
}
