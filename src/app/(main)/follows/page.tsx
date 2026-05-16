"use client";
import { useState, useEffect, useCallback, useRef } from "react";
import api from "@/lib/api";
import dayjs from "dayjs";
import { TaskDetailDrawer } from "@/components/task/TaskDetailDrawer";
import { useNotificationStore } from "@/store/notification";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { toast } from "@/store/toast";

interface WatchedTask {
  id: number;
  watchId: number;
  watchedAt: string;
  title: string;
  description?: string;
  priority: string;
  status: string;
  progress: number;
  startDate?: string;
  endDate?: string;
  unreadFeedbackCount: number;
  creator?: { id: number; name: string; employeeId: string };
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
  pending: "待处理", in_progress: "进行中", paused: "已暂停", done: "已完成",
};
const statusColor: Record<string, string> = {
  pending:     "bg-gray-100 text-gray-500",
  in_progress: "bg-blue-100 text-blue-600",
  paused:      "bg-amber-100 text-amber-700",
  done:        "bg-green-100 text-green-700",
};

/** 从 localStorage 读取 readMap，返回 Record<string, string> */
function loadReadMap(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem("follows_read_map") ?? "{}");
  } catch {
    return {};
  }
}

export default function FollowsPage() {
  const [tasks, setTasks]             = useState<WatchedTask[]>([]);
  const [loading, setLoading]         = useState(true);
  const [unfollowingId, setUnfollowingId] = useState<number | null>(null);
  const [drawerTaskId, setDrawerTaskId]   = useState<number | null>(null);
  const [urgeTarget, setUrgeTarget]       = useState<WatchedTask | null>(null);
  const [urgingId, setUrgingId]           = useState<number | null>(null);
  const decrementFollowsAlertBy = useNotificationStore((s) => s.decrementFollowsAlertBy);

  /**
   * readMap: per-task last-read timestamp map, persisted in localStorage.
   * { [taskId]: ISO string }
   */
  const [readMap, setReadMap] = useState<Record<string, string>>(() =>
    typeof window !== "undefined" ? loadReadMap() : {}
  );

  /**
   * drawerSince: snapshot of readMap[drawerTaskId] captured when drawer opens.
   * Frozen so NEW labels don't disappear while the drawer is still open.
   * 必须在同一事件处理器里与 setDrawerTaskId 一起设置，确保抽屉首次渲染就拿到正确值，
   * 否则 useEffect 异步设置会导致 TaskDetailDrawer 的 useEffect([taskId]) 先于它执行，
   * newFeedbackSince 为空 → unreadCount 计算为 0 → 侧边栏徽章无法减少。
   */
  const [drawerSince, setDrawerSince] = useState<string>("");

  function openDrawer(taskId: number) {
    // 同步设置快照（React 18 批量更新，与 setDrawerTaskId 同一渲染帧生效）
    setDrawerSince(readMap[String(taskId)] ?? "1970-01-01T00:00:00.000Z");
    setDrawerTaskId(taskId);
  }

  const fetchFollows = useCallback(async (rm?: Record<string, string>) => {
    try {
      const map = rm ?? readMap;
      const readMapStr = encodeURIComponent(JSON.stringify(map));
      const res = await api.get(`/follows?readMap=${readMapStr}`);
      setTasks(res.data.data || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchFollows(readMap); }, []);

  async function handleUnfollow(taskId: number) {
    setUnfollowingId(taskId);
    try {
      await api.delete(`/tasks/${taskId}/follow`);
      setTasks((prev) => prev.filter((t) => t.id !== taskId));
      if (drawerTaskId === taskId) setDrawerTaskId(null);
    } catch (e) {
      console.error(e);
    } finally {
      setUnfollowingId(null);
    }
  }

  async function handleUrge(taskId: number) {
    setUrgingId(taskId);
    try {
      const res = await api.post(`/tasks/${taskId}/urge`);
      toast.success(res.data.data?.message ?? "催办已发送");
    } catch (e: any) {
      toast.error(e?.response?.data?.error?.message ?? "催办失败，请稍后重试");
    } finally {
      setUrgingId(null);
      setUrgeTarget(null);
    }
  }

  function handleDrawerUnfollowed(taskId: number) {    setTasks((prev) => prev.filter((t) => t.id !== taskId));
    setDrawerTaskId(null);
  }

  /**
   * Called by TaskDetailDrawer after feedback loads.
   * unreadCount = number of feedback items newer than drawerSince.
   * - Update readMap[taskId] = now  (so next open shows no NEW labels)
   * - Persist to localStorage
   * - Decrement sidebar badge by unreadCount
   */
  function handleAlertSeen(taskId: number, unreadCount: number) {
    const now = new Date().toISOString();
    const next = { ...readMap, [String(taskId)]: now };
    setReadMap(next);
    localStorage.setItem("follows_read_map", JSON.stringify(next));
    // 立即把卡片上的未读数清零，无需重新 fetch
    setTasks((prev) =>
      prev.map((t) => t.id === taskId ? { ...t, unreadFeedbackCount: 0 } : t)
    );
    if (unreadCount > 0) {
      decrementFollowsAlertBy(unreadCount);
    }
  }

  const isOverdue = (t: WatchedTask) =>
    !!t.endDate && t.endDate.slice(0, 10) < new Date().toISOString().slice(0, 10) && t.status !== "done";

  return (
    <div className="p-6 max-w-4xl mx-auto">
      {/* 催办确认弹窗 */}
      <ConfirmDialog
        open={urgeTarget !== null}
        title="催办负责人"
        message={urgeTarget ? `确定催办「${urgeTarget.title}」的负责人 ${urgeTarget.assignee?.name ?? "（未指定）"} 吗？` : ""}
        confirmText={urgingId !== null ? "发送中..." : "确认催办"}
        onConfirm={() => urgeTarget && handleUrge(urgeTarget.id)}
        onCancel={() => setUrgeTarget(null)}
      />
      <div className="mb-6">
        <h1 className="text-xl font-semibold text-gray-900">我的关注</h1>
        <p className="text-sm text-gray-500 mt-1">
          {loading ? "加载中..." : tasks.length > 0 ? `共 ${tasks.length} 个关注任务` : "暂无关注任务"}
        </p>
      </div>

      {loading ? (
        <div className="text-center py-16 text-gray-400">加载中...</div>
      ) : tasks.length === 0 ? (
        <div className="text-center py-16">
          <div className="text-4xl mb-3">👁️</div>
          <p className="text-gray-500 text-sm">暂无关注任务</p>
          <p className="text-gray-400 text-xs mt-1">在通知中心点击「关注此任务」即可添加关注</p>
        </div>
      ) : (
        <div className="space-y-3">
          {tasks.map((t) => (
            <div
              key={t.id}
              onClick={() => openDrawer(t.id)}
              className={`rounded-xl border bg-white p-4 flex gap-4 items-start cursor-pointer transition-all hover:shadow-md hover:-translate-y-px ${
                drawerTaskId === t.id
                  ? "ring-2 ring-purple-300 border-purple-200"
                  : isOverdue(t) ? "border-red-200" : "border-gray-100"
              }`}
            >
              {/* 进度环 */}
              <div className="shrink-0 flex flex-col items-center gap-1 pt-0.5">
                <div className="relative h-10 w-10">
                  <svg className="h-10 w-10 -rotate-90" viewBox="0 0 36 36">
                    <circle cx="18" cy="18" r="15" fill="none" stroke="#e5e7eb" strokeWidth="3" />
                    <circle
                      cx="18" cy="18" r="15" fill="none"
                      stroke={t.status === "done" ? "#16a34a" : isOverdue(t) ? "#ef4444" : "#3b82f6"}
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
                      {t.unreadFeedbackCount > 0 && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-bold text-white animate-pulse">
                          {t.unreadFeedbackCount} 条新反馈
                        </span>
                      )}
                    </div>
                    {t.node && (
                      <p className="text-xs text-gray-400 mt-0.5">来自节点：{t.node.title}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {t.assignee && (
                      <button
                        onClick={(e) => { e.stopPropagation(); setUrgeTarget(t); }}
                        disabled={urgingId === t.id}
                        className="shrink-0 text-xs text-orange-500 hover:text-orange-600 transition-colors disabled:opacity-50 px-2 py-1 rounded hover:bg-orange-50"
                      >
                        催办
                      </button>
                    )}
                    <button
                      onClick={(e) => { e.stopPropagation(); handleUnfollow(t.id); }}
                      disabled={unfollowingId === t.id}
                      className="shrink-0 text-xs text-gray-400 hover:text-red-500 transition-colors disabled:opacity-50 px-2 py-1 rounded hover:bg-red-50"
                    >
                      {unfollowingId === t.id ? "处理中..." : "取消关注"}
                    </button>
                  </div>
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
                  {t.endDate && (
                    <span className={`text-xs ${isOverdue(t) ? "text-red-500" : "text-gray-400"}`}>
                      截止：{dayjs(t.endDate).format("YYYY-MM-DD")}
                    </span>
                  )}
                  <span className="text-xs text-gray-300 ml-auto">
                    关注于 {dayjs(t.watchedAt).format("MM-DD")} · 点击查看详情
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
        onUnfollowed={handleDrawerUnfollowed}
        disableFeedback
        newFeedbackSince={drawerSince}
        onAlertSeen={handleAlertSeen}
      />
    </div>
  );
}
