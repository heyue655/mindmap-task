"use client";
import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import api from "@/lib/api";
import { useNotificationStore } from "@/store/notification";
import { toast } from "@/store/toast";
import dayjs from "dayjs";
import { Modal } from "@/components/ui/Modal";
import { Input, selectClassName } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";

interface NotificationItem {
  id: number;
  type: string;
  title: string;
  content: string;
  isRead: boolean;
  relatedId?: number;
  createdAt: string;
  // task_assigned 专属
  assignmentId?: number | null;
  acceptStatus?: string | null;
}

const typeLabel: Record<string, string> = {
  task_assigned:      "任务指派",
  task_accept:        "任务接受",
  TASK_ASSIGNED:      "任务指派",
  task_updated:       "任务更新",
  TASK_UPDATED:       "任务更新",
  watch_request:      "关注申请",
  approval_requested: "审批请求",
  approval_approved:  "审批通过",
  approval_rejected:  "审批拒绝",
  APPROVAL_REQUEST:   "审批请求",
  approval_result:    "审批结果",
  APPROVAL_RESULT:    "审批结果",
  SYSTEM:             "系统通知",
};

const typeBadgeColor: Record<string, string> = {
  task_assigned:      "bg-blue-100 text-blue-600",
  task_accept:        "bg-green-100 text-green-600",
  watch_request:      "bg-purple-100 text-purple-600",
  approval_requested: "bg-orange-100 text-orange-600",
  approval_approved:  "bg-green-100 text-green-600",
  approval_rejected:  "bg-red-100 text-red-600",
  approval_result:    "bg-green-100 text-green-600",
};

// 统一 textarea 样式（与 Input 组件保持一致）
const textareaClassName =
  "w-full rounded-xl border border-gray-200 px-3 py-2 text-sm text-gray-900 outline-none transition-all duration-150 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 focus:ring-offset-0 resize-none placeholder:text-gray-400";

// ── 申请修改弹窗 ──────────────────────────────────────────────────────────────
function ModificationModal({
  assignmentId,
  taskId,
  taskTitle,
  onClose,
  onSuccess,
}: {
  assignmentId: number;
  taskId?: number;
  taskTitle: string;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [form, setForm] = useState({
    title: "", description: "", priority: "", endDate: "", startDate: "", comment: "",
  });
  const [loadingTask, setLoadingTask] = useState(!!taskId);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  // 加载原任务信息并预填
  useEffect(() => {
    if (!taskId) return;
    api.get(`/tasks/${taskId}`).then((res) => {
      const t = res.data.data;
      setForm((f) => ({
        ...f,
        title:       t.title       ?? "",
        description: t.description ?? "",
        priority:    t.priority    ?? "",
        startDate:   t.startDate   ? t.startDate.slice(0, 10) : "",
        endDate:     t.endDate     ? t.endDate.slice(0, 10)   : "",
      }));
    }).catch(() => {}).finally(() => setLoadingTask(false));
  }, [taskId]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const changes: Record<string, string> = {};
    if (form.title.trim())       changes.title       = form.title.trim();
    if (form.description.trim()) changes.description = form.description.trim();
    if (form.priority)           changes.priority    = form.priority;
    if (form.endDate)            changes.endDate     = form.endDate;
    if (form.startDate)          changes.startDate   = form.startDate;
    if (Object.keys(changes).length === 0) { setError("请至少填写一项修改内容"); return; }
    setSubmitting(true);
    try {
      await api.post(`/tasks/assignments/${assignmentId}/request-modification`, {
        changes,
        comment: form.comment.trim() || undefined,
      });
      onSuccess();
    } catch (err: any) {
      setError(err?.response?.data?.error?.message ?? "提交失败");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open={true} onClose={onClose} title="申请修改任务">
      <div className="space-y-5">
        {/* 任务信息提示 */}
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
          <svg className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
          </svg>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-amber-800">修改需要的字段后提交申请</p>
            <p className="mt-0.5 truncate text-xs text-amber-700">{taskTitle}</p>
          </div>
        </div>

        {loadingTask ? (
          <div className="py-10 text-center text-sm text-gray-400">
            <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-gray-300 border-t-blue-500 mr-2 align-middle" />
            加载任务信息中...
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* ── 修改内容区 ── */}
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-gray-400">修改内容</span>
              <div className="h-px flex-1 bg-gray-100" />
            </div>

            <Input
              label="标题"
              value={form.title}
              placeholder="修改后的任务标题"
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            />

            <div className="grid grid-cols-2 gap-3">
              <Input
                type="date"
                label="开始日期"
                value={form.startDate}
                onChange={(e) => setForm((f) => ({ ...f, startDate: e.target.value }))}
              />
              <Input
                type="date"
                label="截止日期"
                value={form.endDate}
                onChange={(e) => setForm((f) => ({ ...f, endDate: e.target.value }))}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium tracking-wide text-gray-700">优先级</label>
              <select
                className={selectClassName}
                value={form.priority}
                onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value }))}
              >
                <option value="">不修改</option>
                <option value="low">低</option>
                <option value="medium">中</option>
                <option value="high">高</option>
                <option value="urgent">紧急</option>
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium tracking-wide text-gray-700">描述</label>
              <textarea
                className={textareaClassName}
                rows={2}
                placeholder="修改后的任务描述"
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              />
            </div>

            {/* ── 申请信息区 ── */}
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-gray-400">申请信息</span>
              <div className="h-px flex-1 bg-gray-100" />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium tracking-wide text-gray-700">
                申请原因
                <span className="ml-1 font-normal text-gray-400">（可选）</span>
              </label>
              <textarea
                className={textareaClassName}
                rows={2}
                placeholder="说明申请修改的原因，有助于审批人理解..."
                value={form.comment}
                onChange={(e) => setForm((f) => ({ ...f, comment: e.target.value }))}
              />
            </div>

            {/* 错误提示 */}
            {error && (
              <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2">
                <svg className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-500" fill="currentColor" viewBox="0 0 20 20">
                  <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-8-5a.75.75 0 01.75.75v4.5a.75.75 0 01-1.5 0v-4.5A.75.75 0 0110 5zm0 10a1 1 0 100-2 1 1 0 000 2z" clipRule="evenodd" />
                </svg>
                <p className="text-xs text-red-700">{error}</p>
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <Button type="button" variant="ghost" className="flex-1" onClick={onClose}>
                取消
              </Button>
              <Button
                type="submit"
                loading={submitting}
                className="flex-1 bg-orange-500 hover:bg-orange-600 active:bg-orange-700 focus:ring-orange-400"
              >
                提交申请
              </Button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}

// ── 主页面 ────────────────────────────────────────────────────────────────────
export default function NotificationsPage() {
  const router = useRouter();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [watchedIds, setWatchedIds] = useState<Set<number>>(new Set());
  const [watchLoading, setWatchLoading] = useState<Set<number>>(new Set());
  const [actionLoading, setActionLoading] = useState<Set<number>>(new Set());
  const [modModal, setModModal] = useState<{ assignmentId: number; taskId?: number; taskTitle: string } | null>(null);
  const { markRead } = useNotificationStore();

  const fetchNotifications = useCallback(async () => {
    try {
      const res = await api.get("/notifications");
      setItems(res.data.data?.notifications || []);
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchWatched = useCallback(async () => {
    try {
      const res = await api.get("/follows");
      const ids: number[] = (res.data.data || []).map((t: { id: number }) => t.id);
      setWatchedIds(new Set(ids));
    } catch {}
  }, []);

  useEffect(() => {
    fetchNotifications();
    fetchWatched();
  }, [fetchNotifications, fetchWatched]);

  async function handleReadAll() {
    await api.patch("/notifications/read", {});
    markRead();
    fetchNotifications();
  }

  async function handleReadOne(id: number) {
    await api.patch("/notifications/read", { ids: [id] });
    markRead([id]);
    fetchNotifications();
  }

  async function handleFollow(taskId: number, notifId: number) {
    setWatchLoading((s) => new Set(s).add(taskId));
    try {
      const already = watchedIds.has(taskId);
      if (already) {
        await api.delete(`/tasks/${taskId}/follow`);
        setWatchedIds((s) => { const n = new Set(s); n.delete(taskId); return n; });
      } else {
        await api.post(`/tasks/${taskId}/follow`);
        setWatchedIds((s) => new Set(s).add(taskId));
        const notif = items.find((n) => n.id === notifId);
        if (notif && !notif.isRead) {
          await api.patch("/notifications/read", { ids: [notifId] });
          markRead([notifId]);
          fetchNotifications();
        }
      }
    } catch (e) {
      console.error(e);
    } finally {
      setWatchLoading((s) => { const n = new Set(s); n.delete(taskId); return n; });
    }
  }

  async function handleAccept(assignmentId: number, notifId: number) {
    setActionLoading((s) => new Set(s).add(notifId));
    try {
      await api.post(`/tasks/assignments/${assignmentId}/accept`);
      fetchNotifications();
    } catch (e: any) {
      toast.error(e?.response?.data?.error?.message ?? "操作失败");
    } finally {
      setActionLoading((s) => { const n = new Set(s); n.delete(notifId); return n; });
    }
  }

  const unreadCount = items.filter((n) => !n.isRead).length;

  return (
    <div className="p-6 max-w-3xl mx-auto">
      {modModal && (
        <ModificationModal
          assignmentId={modModal.assignmentId}
          taskId={modModal.taskId}
          taskTitle={modModal.taskTitle}
          onClose={() => setModModal(null)}
          onSuccess={() => { setModModal(null); fetchNotifications(); toast.success("修改申请已提交，等待审批"); }}
        />
      )}

      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">通知中心</h1>
          <p className="text-sm text-gray-500 mt-1">
            {unreadCount > 0 ? `${unreadCount} 条未读` : "全部已读"}
          </p>
        </div>
        {unreadCount > 0 && (
          <button onClick={handleReadAll} className="text-sm text-blue-600 hover:underline">
            全部标为已读
          </button>
        )}
      </div>

      {loading ? (
        <div className="text-center py-16 text-gray-400">加载中...</div>
      ) : items.length === 0 ? (
        <div className="text-center py-16 text-gray-400">暂无通知</div>
      ) : (
        <div className="space-y-2">
          {items.map((n) => {
            const isWatchReq   = n.type === "watch_request";
            const isAssigned   = n.type === "task_assigned";
            const taskId       = n.relatedId;
            const isWatched    = taskId !== undefined && watchedIds.has(taskId);
            const isWatchBusy  = taskId !== undefined && watchLoading.has(taskId);
            const isActBusy    = actionLoading.has(n.id);
            const badgeColor   = typeBadgeColor[n.type] ?? "bg-gray-100 text-gray-500";
            const alreadyDone  = isAssigned && (n.acceptStatus === "accepted" || n.acceptStatus === "modification_requested");

            return (
              <div
                key={n.id}
                onClick={() => { if (!n.isRead) handleReadOne(n.id); }}
                className={`rounded-lg border p-4 flex items-start gap-3 transition-colors select-none cursor-pointer ${
                  n.isRead
                    ? "bg-white border-gray-100 hover:bg-gray-50"
                    : "bg-blue-50 border-blue-100 hover:bg-blue-100/60"
                }`}
              >
                <span className={`mt-1.5 h-2 w-2 rounded-full shrink-0 ${n.isRead ? "bg-transparent" : "bg-blue-500"}`} />

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`text-xs rounded px-1.5 py-0.5 font-medium ${badgeColor}`}>
                      {typeLabel[n.type] ?? n.type}
                    </span>
                    <span className="font-medium text-gray-900 text-sm">{n.title}</span>
                  </div>
                  <p className="text-sm text-gray-600 mt-1">{n.content}</p>
                  <p className="text-xs text-gray-400 mt-1">{dayjs(n.createdAt).format("YYYY-MM-DD HH:mm")}</p>

                  {/* task_assigned 操作按钮 */}
                  {isAssigned && n.assignmentId && (
                    <div className="mt-3 flex items-center gap-2 flex-wrap">
                      {alreadyDone ? (
                        <span className="text-xs text-gray-400">
                          {n.acceptStatus === "accepted" ? "✓ 已接受" : "⏳ 修改申请审批中"}
                        </span>
                      ) : (
                        <>
                          <button
                            onClick={(e) => { e.stopPropagation(); handleAccept(n.assignmentId!, n.id); }}
                            disabled={isActBusy}
                            className="text-xs px-3 py-1.5 rounded-md font-medium bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
                          >
                            {isActBusy ? "处理中..." : "接受任务"}
                          </button>
                          <button
                            onClick={(e) => { e.stopPropagation(); setModModal({ assignmentId: n.assignmentId!, taskId: n.relatedId, taskTitle: n.title }); }}
                            disabled={isActBusy}
                            className="text-xs px-3 py-1.5 rounded-md font-medium bg-orange-100 text-orange-700 hover:bg-orange-200 disabled:opacity-50 transition-colors"
                          >
                            申请修改
                          </button>
                        </>
                      )}
                    </div>
                  )}

                  {/* watch_request 关注按钮 */}
                  {isWatchReq && taskId !== undefined && (
                    <div className="mt-2">
                      <button
                        onClick={(e) => { e.stopPropagation(); handleFollow(taskId, n.id); }}
                        disabled={isWatchBusy}
                        className={`text-xs px-3 py-1.5 rounded-md font-medium transition-colors disabled:opacity-50 ${
                          isWatched
                            ? "bg-gray-100 text-gray-600 hover:bg-red-50 hover:text-red-600"
                            : "bg-purple-600 text-white hover:bg-purple-700"
                        }`}
                      >
                        {isWatchBusy ? "处理中..." : isWatched ? "已关注 · 取消关注" : "关注此任务"}
                      </button>
                    </div>
                  )}

                  {/* approval_requested 跳转引导 */}
                  {n.type === "approval_requested" && (
                    <div className="mt-2">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!n.isRead) handleReadOne(n.id);
                          router.push("/todos");
                        }}
                        className="text-xs px-3 py-1.5 rounded-md font-medium bg-orange-500 text-white hover:bg-orange-600 transition-colors"
                      >
                        前往待办处理 →
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
