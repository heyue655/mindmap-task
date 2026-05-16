"use client";
import { useState, useEffect, useCallback } from "react";
import api from "@/lib/api";
import dayjs from "dayjs";
import { TaskDetailDrawer } from "@/components/task/TaskDetailDrawer";

interface CollabTask {
  collabId: number;
  joinedAt: string;
  id: number;
  title: string;
  description?: string;
  priority: string;
  status: string;
  progress: number;
  startDate?: string;
  endDate?: string;
  creator?:  { id: number; name: string; employeeId: string };
  assignee?: { id: number; name: string; employeeId: string };
  node?: { id: number; title: string };
}

const priorityLabel: Record<string, string> = {
  low: "低", medium: "中", high: "高", urgent: "紧急",
};
const priorityColor: Record<string, string> = {
  low:    "bg-gray-100 text-gray-500",
  medium: "bg-blue-100 text-blue-600",
  high:   "bg-orange-100 text-orange-600",
  urgent: "bg-red-100 text-red-600",
};
const statusLabel: Record<string, string> = {
  pending: "待开始", in_progress: "进行中", paused: "已暂停", done: "已完成",
};
const statusColor: Record<string, string> = {
  pending:     "bg-gray-100 text-gray-500",
  in_progress: "bg-blue-100 text-blue-600",
  paused:      "bg-amber-100 text-amber-700",
  done:        "bg-green-100 text-green-700",
};

export default function CollaborationsPage() {
  const [tasks, setTasks]               = useState<CollabTask[]>([]);
  const [loading, setLoading]           = useState(true);
  const [drawerTaskId, setDrawerTaskId] = useState<number | null>(null);

  const fetchCollabs = useCallback(async () => {
    try {
      const res = await api.get("/collaborations");
      setTasks(res.data.data || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchCollabs(); }, [fetchCollabs]);

  const isOverdue = (t: CollabTask) =>
    !!t.endDate && t.endDate.slice(0, 10) < new Date().toISOString().slice(0, 10) && t.status !== "done";

  return (
    <div className="p-6 max-w-4xl mx-auto">
      <div className="mb-6">
        <h1 className="text-xl font-semibold text-gray-900">我的协作</h1>
        <p className="text-sm text-gray-500 mt-1">
          {loading
            ? "加载中..."
            : tasks.length > 0
              ? `共 ${tasks.length} 个协作任务`
              : "暂无协作任务"}
        </p>
      </div>

      {loading ? (
        <div className="text-center py-16 text-gray-400">加载中...</div>
      ) : tasks.length === 0 ? (
        <div className="text-center py-16">
          <div className="text-4xl mb-3">🤝</div>
          <p className="text-gray-500 text-sm">暂无协作任务</p>
          <p className="text-gray-400 text-xs mt-1">当任务创建人将您加入协作后，任务将显示在这里</p>
        </div>
      ) : (
        <div className="space-y-3">
          {tasks.map((t) => (
            <div
              key={t.collabId}
              onClick={() => setDrawerTaskId(t.id)}
              className={`rounded-xl border bg-white p-4 flex gap-4 items-start cursor-pointer transition-all hover:shadow-md hover:-translate-y-px ${
                drawerTaskId === t.id
                  ? "ring-2 ring-indigo-300 border-indigo-200"
                  : isOverdue(t) ? "border-red-200" : "border-gray-100"
              }`}
            >
              {/* 进度环 */}
              <div className="shrink-0 pt-0.5">
                <div className="relative h-10 w-10">
                  <svg className="h-10 w-10 -rotate-90" viewBox="0 0 36 36">
                    <circle cx="18" cy="18" r="15" fill="none" stroke="#e5e7eb" strokeWidth="3" />
                    <circle
                      cx="18" cy="18" r="15" fill="none"
                      stroke={t.status === "done" ? "#16a34a" : isOverdue(t) ? "#ef4444" : "#6366f1"}
                      strokeWidth="3"
                      strokeDasharray={`${(t.progress / 100) * 94.2} 94.2`}
                    />
                  </svg>
                  <span className="absolute inset-0 flex items-center justify-center text-[10px] font-semibold text-gray-600">
                    {t.progress}%
                  </span>
                </div>
              </div>

              {/* 主要内容 */}
              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`font-medium text-sm ${isOverdue(t) ? "text-red-600" : "text-gray-900"}`}>
                        {t.title}
                      </span>
                      {isOverdue(t) && (
                        <span className="text-xs bg-red-100 text-red-600 px-1.5 py-0.5 rounded font-medium">已逾期</span>
                      )}
                    </div>
                    {t.node && (
                      <p className="text-xs text-gray-400 mt-0.5">来自节点：{t.node.title}</p>
                    )}
                  </div>
                  {/* 协作人标签 */}
                  <span className="shrink-0 text-xs bg-indigo-50 text-indigo-600 px-2 py-0.5 rounded-full font-medium">
                    协作人
                  </span>
                </div>

                {t.description && (
                  <p className="text-xs text-gray-500 mt-1 line-clamp-2">{t.description}</p>
                )}

                <div className="flex items-center gap-2 mt-2 flex-wrap">
                  <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${statusColor[t.status] ?? "bg-gray-100 text-gray-500"}`}>
                    {statusLabel[t.status] ?? t.status}
                  </span>
                  <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${priorityColor[t.priority] ?? "bg-gray-100 text-gray-500"}`}>
                    {priorityLabel[t.priority] ?? t.priority} 优先级
                  </span>
                  {t.assignee && (
                    <span className="text-xs text-gray-400">负责人：{t.assignee.name}</span>
                  )}
                  {t.creator && (
                    <span className="text-xs text-gray-400">创建人：{t.creator.name}</span>
                  )}
                  {t.endDate && (
                    <span className={`text-xs ${isOverdue(t) ? "text-red-500" : "text-gray-400"}`}>
                      截止：{dayjs(t.endDate).format("YYYY-MM-DD")}
                    </span>
                  )}
                  <span className="text-xs text-gray-300 ml-auto">
                    加入于 {dayjs(t.joinedAt).format("MM-DD")} · 点击查看详情
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 任务详情抽屉 */}
      <TaskDetailDrawer
        taskId={drawerTaskId}
        onClose={() => setDrawerTaskId(null)}
      />
    </div>
  );
}
