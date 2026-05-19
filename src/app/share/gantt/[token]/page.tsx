"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import GanttChart, { GanttTask } from "@/components/mindmap/GanttChart";

interface ShareData {
  mindMapName: string;
  year: number;
  tasks: GanttTask[];
}

export default function ShareGanttPage() {
  const params = useParams<{ token: string }>();
  const token = params?.token ?? "";

  const [data, setData]       = useState<ShareData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    fetch(`/api/share/gantt/${encodeURIComponent(token)}`)
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) {
          setError(json?.error?.message ?? "链接无效或已失效");
        } else {
          setData(json.data);
        }
      })
      .catch(() => setError("加载失败，请检查网络连接"))
      .finally(() => setLoading(false));
  }, [token]);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-gray-50">
        <div className="text-gray-500 text-sm">加载中...</div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-gray-50 gap-3">
        <div className="text-4xl">🔗</div>
        <div className="text-gray-700 font-medium">链接无效</div>
        <div className="text-gray-400 text-sm">{error ?? "该分享链接不存在或已损坏"}</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white flex flex-col">
      {/* 顶部标题栏 */}
      <header className="border-b border-gray-200 px-6 py-3 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <span className="text-lg font-semibold text-gray-800">{data.mindMapName}</span>
          <span className="text-xs text-gray-400 bg-gray-100 px-2 py-0.5 rounded">甘特图</span>
        </div>
        <span className="text-xs text-gray-400">只读视图</span>
      </header>

      {/* 甘特图主体（不传 onTaskDoubleClick → 只读，双击无反应） */}
      <div className="flex-1 overflow-hidden">
        <GanttChart tasks={data.tasks} year={data.year} />
      </div>
    </div>
  );
}
