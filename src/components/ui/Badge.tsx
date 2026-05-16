"use client";

const priorityMap: Record<string, { label: string; color: string }> = {
  urgent: { label: "紧急", color: "bg-red-100 text-red-700" },
  high:   { label: "高",   color: "bg-orange-100 text-orange-700" },
  medium: { label: "中",   color: "bg-blue-100 text-blue-700" },
  low:    { label: "低",   color: "bg-gray-100 text-gray-600" },
};

const statusMap: Record<string, { label: string; color: string }> = {
  pending:     { label: "待开始", color: "bg-gray-100 text-gray-600" },
  in_progress: { label: "进行中", color: "bg-blue-100 text-blue-700" },
  paused:      { label: "已暂停", color: "bg-amber-100 text-amber-700" },
  done:        { label: "已完成", color: "bg-green-100 text-green-700" },
};

export function PriorityBadge({ priority }: { priority: string }) {
  const p = priorityMap[priority] ?? { label: priority, color: "bg-gray-100 text-gray-600" };
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${p.color}`}>
      {p.label}
    </span>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const s = statusMap[status] ?? { label: status, color: "bg-gray-100 text-gray-600" };
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${s.color}`}>
      {s.label}
    </span>
  );
}
