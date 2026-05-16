"use client";
import { type EdgeProps } from "@xyflow/react";

/**
 * 自定义 tree-style 边。
 *
 * 单子节点（stub=false）：直接水平连接
 *   M sourceX sourceY → L targetX targetY
 *
 * 多子节点（stub=true）：先水平延伸一段短线（trunk stub），再向下，再水平到目标
 *   M sourceX sourceY
 *   L (sourceX + STUB) sourceY    ← 水平短线，视觉上形成"主干"延伸效果
 *   L (sourceX + STUB) targetY    ← 竖线段，同级所有边共享同一 X → 合并为单条主干
 *   L targetX targetY             ← 水平到子节点左侧 handle
 */
const STUB_LEN = 18; // 主干延伸短线长度（px）

export default function TreeBranchEdge({
  sourceX,
  sourceY,
  targetX,
  targetY,
  style,
  markerEnd,
  data,
}: EdgeProps) {
  const hasStub = (data as any)?.stub === true;
  const trunkX = sourceX + (hasStub ? STUB_LEN : 0);

  const d = hasStub
    ? `M ${sourceX} ${sourceY} L ${trunkX} ${sourceY} L ${trunkX} ${targetY} L ${targetX} ${targetY}`
    : `M ${sourceX} ${sourceY} L ${sourceX} ${targetY} L ${targetX} ${targetY}`;

  return (
    <g>
      {/* 透明加宽路径，提升点击命中区域 */}
      <path d={d} fill="none" strokeWidth={12} stroke="transparent" />
      {/* 可见路径 */}
      <path
        d={d}
        fill="none"
        style={style}
        markerEnd={markerEnd}
        className="react-flow__edge-path"
      />
    </g>
  );
}
