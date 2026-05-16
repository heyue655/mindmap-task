"use client";
import { memo, useState } from "react";
import { createPortal } from "react-dom";
import { Handle, Position, NodeProps } from "@xyflow/react";
import { PriorityBadge, StatusBadge } from "@/components/ui/Badge";

export type MindMapNodeData = {
  label: string;
  type: "root" | "quarter" | "month" | "custom";
  isDropTarget?: boolean;
  isDragging?: boolean;
  /** org 模板使用上下布局，handle 位置改为 Top/Bottom */
  layoutDirection?: "TB" | "LR";
  /** org 模板第三级及以下节点文字竖排 */
  verticalText?: boolean;
  /** 节点附图 URL（旧字段，向后兼容） */
  imageUrl?: string | null;
  /** 节点附件列表，JSON 字符串，格式 [{url,name,type}] */
  attachments?: string | null;
  /** 该节点是否有子节点（用于折叠/展开按钮） */
  hasChildren?: boolean;
  /** 该节点当前是否处于折叠状态 */
  isCollapsed?: boolean;
  /** 切换折叠状态的回调，由 MindMapCanvas 注入 */
  onToggleCollapse?: (nodeId: string) => void;
  task?: {
    id: number; title: string; priority: string; status: string; progress: number;
    startDate?: string | null; endDate?: string | null;
    assignee?: { id: number; name: string } | null;
    assignees?: { userId: number; acceptStatus?: string; user?: { id: number; name: string } }[];
  } | null;
  /** 季度节点专用：汇总其3个月的数据 */
  summary?: {
    nodeCount: number;
    taskCount: number;
    doneCount: number;
  } | null;
};

const typeStyles: Record<string, string> = {
  root:    "bg-blue-600 text-white shadow-lg border-blue-700",
  quarter: "bg-indigo-500 text-white border-indigo-600",
  month:   "bg-blue-50 text-blue-800 border-blue-200",
  custom:  "", // computed dynamically below
};

function isOverdue(task: MindMapNodeData["task"]): boolean {
  if (!task || task.status === "done") return false;
  if (!task.endDate) return false;
  return task.endDate.slice(0, 10) < new Date().toISOString().slice(0, 10);
}

// ─── 图片预览全屏浮层 ─────────────────────────────────────────────────────────
function ImagePreview({ url, onClose }: { url: string; onClose: () => void }) {
  // 通过 portal 挂到 document.body，彻底脱离 ReactFlow stacking context
  return createPortal(
    <div
      className="fixed inset-0 flex items-center justify-center bg-black/75 backdrop-blur-sm"
      style={{ zIndex: 99999 }}
      onClick={onClose}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={url}
        alt="附图预览"
        className="max-h-[90vh] max-w-[90vw] rounded-2xl shadow-2xl object-contain"
        onClick={(e) => e.stopPropagation()}
      />
      <button
        className="absolute top-5 right-5 flex h-9 w-9 items-center justify-center rounded-full bg-white/20 text-white hover:bg-white/40 transition-colors cursor-pointer"
        onClick={onClose}
        aria-label="关闭预览"
      >
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-5 h-5">
          <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z" />
        </svg>
      </button>
    </div>,
    document.body
  );
}

function MindMapNode({ data, selected, id }: NodeProps) {
  const d = data as MindMapNodeData;
  const hasSummary = d.type === "quarter" && d.summary &&
    (d.summary.nodeCount > 0 || d.summary.taskCount > 0);

  const overdue = d.type === "custom" && isOverdue(d.task);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  // 解析附件（优先 attachments，向后兼容 imageUrl）
  const attachments: { url: string; name: string; type: string }[] = (() => {
    if (d.attachments) {
      try { return JSON.parse(d.attachments); } catch { return []; }
    }
    if (d.imageUrl) {
      return [{ url: d.imageUrl, name: "附图", type: "image/jpeg" }];
    }
    return [];
  })();

  // Dynamic styles for custom nodes
  let customBase = "";
  let customBorder = "";
  if (d.type === "custom") {
    if (d.task) {
      if (overdue) {
        customBase   = "bg-blue-100 text-blue-900";
        customBorder = "border-red-500";
      } else if (d.task.status === "paused") {
        customBase   = "bg-yellow-100 text-yellow-900";
        customBorder = "border-yellow-400";
      } else if (d.task.status === "done") {
        customBase   = "bg-green-100 text-green-900";
        customBorder = "border-green-400";
      } else {
        customBase   = "bg-blue-100 text-blue-900";
        customBorder = "border-blue-300";
      }
    } else {
      customBase   = "bg-gray-100 text-gray-800";
      customBorder = "border-gray-300";
    }
  }

  const baseClass = d.type === "custom"
    ? `${customBase} ${customBorder}`
    : typeStyles[d.type];

  return (
    <>
      {/* 附件图片全屏预览（挂在 DOM 顶层） */}
      {previewUrl && (
        <ImagePreview url={previewUrl} onClose={() => setPreviewUrl(null)} />
      )}

        <div
        className={`relative rounded-xl border-2 transition-all select-none
          ${baseClass}
          ${selected ? "ring-2 ring-blue-400 ring-offset-1" : ""}
          ${d.isDropTarget ? "ring-2 ring-indigo-500 ring-offset-2 shadow-lg shadow-indigo-200 scale-105" : ""}
          ${d.isDragging ? "opacity-50 scale-95" : ""}
          ${d.verticalText
            ? "min-w-[36px] px-2 py-3"
            : d.type === "root" ? "min-w-[160px] px-5 py-3" : "min-w-[110px] px-3 py-2"}`}
      >
        <Handle type="target" position={d.layoutDirection === "TB" ? Position.Top : Position.Left} className="!w-2 !h-2 !bg-gray-400" />

        {/* 逾期警告角标 */}
        {overdue && (
          <div className="absolute top-1.5 right-1.5 z-10 pointer-events-none">
            <svg width="16" height="16" viewBox="0 0 20 20" fill="none">
              <path
                d="M10.98 3.74 L17.53 14.39 Q18.8 16.5 16.5 16.5 L3.5 16.5 Q1.2 16.5 2.47 14.39 L9.02 3.74 Q10 2.2 10.98 3.74 Z"
                fill="#facc15"
              />
              <text x="10" y="15" textAnchor="middle" fontSize="9" fontWeight="bold" fill="#dc2626">!</text>
            </svg>
          </div>
        )}

        {/* 节点标题 */}
        <div className={`font-semibold text-center ${d.type === "root" ? "text-base" : "text-sm"} ${overdue ? "text-red-600 pr-4" : ""}`}
          style={d.verticalText ? { writingMode: "vertical-rl", textOrientation: "upright", letterSpacing: "0.1em" } : undefined}
        >
          {d.label}
        </div>

        {/* 节点附件（仅 custom 节点） */}
        {d.type === "custom" && attachments.length > 0 && (
          <div className="mt-2 flex flex-wrap justify-center gap-1">
            {attachments.map((att, i) =>
              att.type?.startsWith("image/") ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  key={i}
                  src={att.url}
                  alt={att.name}
                  title="点击查看大图"
                  className="h-14 w-14 rounded-lg object-cover cursor-pointer border border-white/30 hover:opacity-90 transition-opacity shadow-sm"
                  onClick={(e) => { e.stopPropagation(); setPreviewUrl(att.url); }}
                />
              ) : (
                <div
                  key={i}
                  className="inline-flex items-center gap-1 rounded-md border border-gray-300 bg-white/70 px-1.5 py-0.5 text-[10px] text-gray-700 max-w-[120px]"
                  title={att.name}
                >
                  <svg className="h-3 w-3 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
                  </svg>
                  <span className="truncate">{att.name}</span>
                </div>
              )
            )}
          </div>
        )}

        {/* 季度汇总信息 */}
        {hasSummary && d.summary && (
          <div className="mt-1.5 space-y-1">
            <div className="text-xs text-center opacity-80">
              {d.summary.nodeCount} 节点
              {d.summary.taskCount > 0 && ` · ${d.summary.taskCount} 任务`}
            </div>
            {d.summary.taskCount > 0 && (
              <div className="h-1.5 w-full rounded-full bg-black/20">
                <div
                  className="h-full rounded-full bg-green-400 transition-all"
                  style={{ width: `${Math.round(d.summary.doneCount / d.summary.taskCount * 100)}%` }}
                />
              </div>
            )}
          </div>
        )}

        {/* 任务信息（custom 节点绑定任务后显示） */}
        {d.task && (
          <div className="mt-3 space-y-1.5">
            <div className="flex items-center gap-1 flex-wrap justify-center">
              <PriorityBadge priority={d.task.priority} />
              <StatusBadge status={d.task.status} />
            </div>
            <div className="h-1.5 w-full rounded-full bg-black/10">
              <div
                className="h-full rounded-full bg-green-400 transition-all"
                style={{ width: `${d.task.progress}%` }}
              />
            </div>
            {/* 指派中提示：有被指派人尚未接受 */}
            {d.task.assignees?.some((a) => a.acceptStatus === "pending") && (
              <div className="mt-1 text-center">
                <span className="inline-flex items-center rounded-full bg-yellow-100 px-2 py-0.5 text-xs font-medium text-yellow-700 border border-yellow-200">
                  ⏳ 指派中
                </span>
              </div>
            )}
            {(() => {
              const names = (d.task.assignees ?? []).length > 0
                ? d.task.assignees!.map((a) => (a.user ?? {name: String(a.userId)}).name)
                : d.task.assignee ? [d.task.assignee.name] : [];
              return names.length
                ? <p className="px-1 text-center text-xs opacity-70">{names.join("、")}</p>
                : null;
            })()}
          </div>
        )}

        <Handle type="source" position={d.layoutDirection === "TB" ? Position.Bottom : Position.Right} className="!w-2 !h-2 !bg-gray-400" />

        {/* 折叠/展开切换按钮（有子节点时显示，位于节点右侧居中） */}
        {d.hasChildren && d.onToggleCollapse && (
          <button
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => { e.stopPropagation(); d.onToggleCollapse!(id); }}
            className="absolute top-1/2 -translate-y-1/2 z-20 flex h-[18px] w-[18px] items-center justify-center rounded-full bg-white border border-gray-300 shadow-sm hover:bg-indigo-50 hover:border-indigo-400 text-gray-500 hover:text-indigo-600 text-[13px] font-bold leading-none transition-colors"
            style={{ right: -22 }}
            title={d.isCollapsed ? "展开子节点" : "折叠子节点"}
          >
            {d.isCollapsed ? "+" : "−"}
          </button>
        )}
      </div>
    </>
  );
}

export default memo(MindMapNode);

