"use client";

import dynamic from "next/dynamic";

const FloorPlanEditor = dynamic(() => import("@/components/FloorPlanEditor"), {
  ssr: false,
});

export default function FloorPlansPage() {
  return (
    <div>
      <h1 className="text-3xl font-bold mb-6">Floor Plans</h1>
      <FloorPlanEditor />
      <p className="mt-4 text-sm text-gray-500">
        2D-first editor with restaurant MEP symbol library. LiDAR capture path to be added via native mobile.
      </p>
    </div>
  );
}
