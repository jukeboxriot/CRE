"use client";

import dynamic from "next/dynamic";

/** Client-only, code-split map. Import this (not MapCanvas) from pages and components. */
export const Map = dynamic(() => import("./MapCanvas"), {
  ssr: false,
  loading: () => (
    <div className="flex h-96 items-center justify-center rounded-lg border bg-gray-100 text-sm text-gray-500">Loading map…</div>
  ),
});

export type { MapPin, PickerValue } from "./MapCanvas";
