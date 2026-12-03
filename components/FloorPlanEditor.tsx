"use client";

import { Stage, Layer, Rect, Text } from "react-konva";
import { useState } from "react";

// Skeleton for the 2D Floor Plan Editor with MEP symbol placement
// Full implementation would load geometry + PlacedSymbols from the database
// and allow drag-drop from the SymbolLibrary

export default function FloorPlanEditor() {
  const [symbols] = useState([
    { id: "1", name: "Walk-in Cooler", x: 100, y: 100 },
    { id: "2", name: "3-Comp Sink", x: 250, y: 180 },
  ]);

  return (
    <div className="border rounded-lg bg-white p-4">
      <h3 className="text-lg font-semibold mb-4">Floor Plan Editor (Skeleton)</h3>
      <Stage width={800} height={500}>
        <Layer>
          {/* Example room outline */}
          <Rect
            x={50}
            y={50}
            width={700}
            height={400}
            stroke="#333"
            strokeWidth={2}
            fill="#f9f9f9"
          />
          {symbols.map((s) => (
            <Text
              key={s.id}
              x={s.x}
              y={s.y}
              text={s.name}
              fontSize={14}
              fill="#1e40af"
              draggable
            />
          ))}
        </Layer>
      </Stage>
      <p className="text-sm text-gray-500 mt-2">
        Drag symbols to place them. Connect to SymbolLibrary + PlacedSymbol models.
      </p>
    </div>
  );
}
