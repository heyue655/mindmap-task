"use client";
import { memo } from "react";
import type { NodeProps } from "@xyflow/react";

/**
 * BracketNode — renders a ] summary bracket shape.
 * Placed to the right of a group of month nodes, with no handles or edges.
 * data.height: pixel height of the bracket (spans topY..bottomY of the 3 months)
 */
export interface BracketNodeData extends Record<string, unknown> {
  height: number;
}

function BracketNode({ data }: NodeProps) {
  const h = (data as BracketNodeData).height ?? 80;
  const w = 16;      // bracket arm width
  const arm = 10;    // top/bottom arm length
  const stroke = "#6366f1";
  const sw = 2.5;

  // SVG path: top-left corner → right → down → right → bottom
  // Draws a "]" shape
  const path = [
    `M 0 0`,
    `H ${w}`,
    `V ${h}`,
    `H 0`,
  ].join(" ");

  return (
    <div style={{ width: w, height: h, pointerEvents: "none" }}>
      <svg width={w} height={h} overflow="visible">
        {/* top arm */}
        <line x1={0} y1={arm} x2={w} y2={arm} stroke={stroke} strokeWidth={sw} strokeLinecap="round" />
        {/* vertical bar */}
        <line x1={w} y1={arm} x2={w} y2={h - arm} stroke={stroke} strokeWidth={sw} strokeLinecap="round" />
        {/* bottom arm */}
        <line x1={0} y1={h - arm} x2={w} y2={h - arm} stroke={stroke} strokeWidth={sw} strokeLinecap="round" />
      </svg>
    </div>
  );
}

export default memo(BracketNode);
