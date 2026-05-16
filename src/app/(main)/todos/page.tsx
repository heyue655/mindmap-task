"use client";
import { useState, useEffect, useCallback } from "react";
import api from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { Input, selectClassName } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { PriorityBadge, StatusBadge } from "@/components/ui/Badge";
import { useNotificationStore } from "@/store/notification";
import { toast } from "@/store/toast";
import dayjs from "dayjs";

interface Todo {
  id: number;
  title: string;
  description?: string;
  status: "PENDING" | "IN_PROGRESS" | "DONE";
  priority: "LOW" | "MEDIUM" | "HIGH";
  dueDate?: string;
  createdAt: string;
}

interface ApprovalItem {
  id: number;
  type: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  comment?: string;
  rejectReason?: string;
  createdAt: string;
  changeRequest: Record<string, any>;
  task: { id: number; title: string };
  requester: { id: number; name: string; employeeId: string };
}

// 统一列表项类型
type ListItem =
  | { kind: "approval"; data: ApprovalItem }
  | { kind: "todo"; data: Todo };

const statusLabel: Record<string, string> = { PENDING: "待办", IN_PROGRESS: "进行中", DONE: "已完成" };

const priorityLabel: Record<string, string> = { low: "低", medium: "中", high: "高", urgent: "紧急" };

const changeFieldLabel: Record<string, string> = {
  title: "标题", description: "描述", priority: "优先级",
  startDate: "开始日期", endDate: "截止日期", progress: "进度",
};

// 字段展示顺序
const CHANGE_FIELD_ORDER = ["title", "startDate", "endDate", "priority", "description"];

export default function TodosPage() {
  const [todos, setTodos] = useState<Todo[]>([]);
  const [approvals, setApprovals] = useState<ApprovalItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ title: "", description: "", priority: "MEDIUM", dueDate: dayjs().format("YYYY-MM-DD") });
  const [saving, setSaving] = useState(false);
  const [filterStatus, setFilterStatus] = useState<string>("ALL");
  const [approvalActionLoading, setApprovalActionLoading] = useState<Set<number>>(new Set());
  const [rejectModal, setRejectModal] = useState<{ id: number; ap: ApprovalItem } | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [deleteConfirmId, setDeleteConfirmId] = useState<number | null>(null);

  const setPendingApprovalCount = useNotificationStore((s) => s.setPendingApprovalCount);

  const fetchTodos = useCallback(async () => {
    try {
      const params: any = {};
      if (filterStatus !== "ALL") params.status = filterStatus;
      const res = await api.get("/todos", { params });
      setTodos(res.data.data || []);
    } finally {
      setLoading(false);
    }
  }, [filterStatus]);

  const fetchApprovals = useCallback(async () => {
    try {
      const res = await api.get("/approvals", { params: { role: "approver" } });
      const list: ApprovalItem[] = res.data.data || [];
      setApprovals(list);
      setPendingApprovalCount(list.filter((a) => a.status === "PENDING").length);
    } catch {}
  }, [setPendingApprovalCount]);

  useEffect(() => {
    fetchTodos();
    fetchApprovals();
  }, [fetchTodos, fetchApprovals]);

  async function handleCreate() {
    if (!form.title.trim()) return;
    setSaving(true);
    try {
      await api.post("/todos", {
        title: form.title,
        description: form.description || undefined,
        priority: form.priority,
        dueDate: form.dueDate || undefined,
      });
      setShowCreate(false);
      setForm({ title: "", description: "", priority: "MEDIUM", dueDate: dayjs().format("YYYY-MM-DD") });
      fetchTodos();
    } finally {
      setSaving(false);
    }
  }

  async function handleStatusChange(id: number, status: string) {
    await api.patch(`/todos/${id}`, { status });
    fetchTodos();
  }

  async function handleDelete(id: number) {
    await api.delete(`/todos/${id}`);
    fetchTodos();
  }

  async function handleApprovalAction(approvalId: number, action: "APPROVED" | "REJECTED", reason?: string) {
    setApprovalActionLoading((s) => new Set(s).add(approvalId));
    try {
      const body: Record<string, any> = { status: action };
      if (action === "REJECTED") body.rejectReason = reason ?? "";
      else if (reason) body.comment = reason;
      await api.patch(`/approvals/${approvalId}`, body);
      fetchApprovals();
    } catch (e: any) {
      toast.error(e?.response?.data?.error?.message ?? "操作失败");
    } finally {
      setApprovalActionLoading((s) => { const n = new Set(s); n.delete(approvalId); return n; });
    }
  }

  async function handleRejectConfirm() {
    if (!rejectModal) return;
    await handleApprovalAction(rejectModal.id, "REJECTED", rejectReason.trim());
    setRejectModal(null);
    setRejectReason("");
  }

  // 合并列表：审批项放最前面；todo 项按筛选后正常排列
  const filteredTodos = todos.filter(t => filterStatus === "ALL" || t.status === filterStatus);

  // 按 tab 过滤审批项：全部=全部, 待办=PENDING, 已完成=APPROVED+REJECTED, 进行中=不展示
  const filteredApprovals = approvals.filter((a) => {
    if (filterStatus === "ALL") return true;
    if (filterStatus === "PENDING") return a.status === "PENDING";
    if (filterStatus === "DONE") return a.status === "APPROVED" || a.status === "REJECTED";
    return false;
  });

  const listItems: ListItem[] = [
    ...filteredApprovals.map((a): ListItem => ({ kind: "approval", data: a })),
    ...filteredTodos.map((t): ListItem => ({ kind: "todo", data: t })),
  ].sort((a, b) => new Date(b.data.createdAt).getTime() - new Date(a.data.createdAt).getTime());

  return (
    <div className="p-6">
      {/* 删除待办确认弹窗 */}
      <ConfirmDialog
        open={deleteConfirmId !== null}
        title="删除待办"
        message="确定删除这条待办？此操作不可撤销。"
        confirmText="删除"
        danger
        onConfirm={() => { if (deleteConfirmId !== null) handleDelete(deleteConfirmId); setDeleteConfirmId(null); }}
        onCancel={() => setDeleteConfirmId(null)}
      />
      {/* 拒绝原因弹窗 */}
      <Modal
        open={!!rejectModal}
        onClose={() => { setRejectModal(null); setRejectReason(""); }}
        title="拒绝申请"
        width="max-w-md"
      >
        {rejectModal && (() => {
          const ap = rejectModal.ap;
          const changes = ap.changeRequest as Record<string, any>;
          const changeEntries = CHANGE_FIELD_ORDER.filter((k) => k in changes);
          return (
            <div className="space-y-4">
              {/* 警示横幅 */}
              <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-red-100">
                  <svg className="h-4 w-4 text-red-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                  </svg>
                </div>
                <div>
                  <p className="text-sm font-semibold text-red-800">确认拒绝此修改申请？</p>
                  <p className="text-xs text-red-600 mt-0.5">任务：{ap.task.title}</p>
                </div>
              </div>

              {/* 申请原因 */}
              {ap.comment && (
                <div className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-2.5">
                  <p className="text-xs font-semibold text-blue-700 mb-0.5">申请原因</p>
                  <p className="text-sm text-blue-900">{ap.comment}</p>
                </div>
              )}

              {/* 申请修改内容高亮 */}
              {changeEntries.length > 0 && (
                <div className="rounded-xl border border-orange-200 bg-orange-50 px-3 py-2.5">
                  <p className="mb-1.5 text-xs font-semibold text-orange-700">申请修改内容</p>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
                    {CHANGE_FIELD_ORDER.map((key) => {
                      if (!(key in changes)) return null;
                      const val = changes[key];
                      const display = key === "priority"
                        ? (priorityLabel[String(val).toLowerCase()] ?? String(val))
                        : (key === "startDate" || key === "endDate")
                          ? dayjs(String(val)).format("YYYY-MM-DD")
                          : String(val);
                      return (
                        <span key={key} className="flex items-center gap-1">
                          <span className="text-gray-500">{changeFieldLabel[key]}：</span>
                          <span className="rounded-md bg-orange-100 px-1.5 py-0.5 font-medium text-orange-700">
                            {display}
                          </span>
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 驳回原因 */}
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium tracking-wide text-gray-700">
                  驳回原因
                  <span className="ml-1 font-normal text-gray-400">（可选）</span>
                </label>
                <textarea
                  className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm text-gray-800 outline-none transition-all duration-150 focus:border-red-400 focus:ring-2 focus:ring-red-100 focus:ring-offset-0 resize-none placeholder:text-gray-400"
                  rows={3}
                  placeholder="说明拒绝原因，将通知给申请人（可留空）"
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <Button variant="ghost" onClick={() => { setRejectModal(null); setRejectReason(""); }}>
                  取消
                </Button>
                <Button
                  variant="danger"
                  loading={approvalActionLoading.has(rejectModal.id)}
                  onClick={handleRejectConfirm}
                >
                  确认拒绝
                </Button>
              </div>
            </div>
          );
        })()}
      </Modal>

      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">待办事项</h1>
          <p className="text-sm text-gray-500 mt-1">管理你的个人待办清单</p>
        </div>
        <Button onClick={() => setShowCreate(true)}>+ 新建待办</Button>
      </div>

      {/* 筛选 */}
      <div className="flex gap-2 mb-4">
        {["ALL", "PENDING", "IN_PROGRESS", "DONE"].map(s => (
          <button
            key={s}
            onClick={() => setFilterStatus(s)}
            className={`px-3 py-1 rounded-full text-sm font-medium transition-colors ${
              filterStatus === s
                ? "bg-blue-600 text-white"
                : "bg-gray-100 text-gray-600 hover:bg-gray-200"
            }`}
          >
            {s === "ALL" ? "全部" : statusLabel[s]}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="text-center py-16 text-gray-400">加载中...</div>
      ) : listItems.length === 0 ? (
        <div className="text-center py-16 text-gray-400">暂无待办事项</div>
      ) : (
        <div className="space-y-3">
          {listItems.map((item) => {
            if (item.kind === "approval") {
              const ap = item.data;
              const isBusy = approvalActionLoading.has(ap.id);
              const changes = ap.changeRequest as Record<string, any>;
              const isPending = ap.status === "PENDING";
              return (
                <div key={`ap-${ap.id}`} className={`bg-white rounded-2xl border p-4 shadow-sm ${
                  isPending ? "border-orange-200" : "border-gray-200"
                }`}>
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1 min-w-0">
                      {/* 标题行 */}
                      <div className="flex items-center gap-2 flex-wrap">
                        {isPending ? (
                          <span className="text-xs rounded-lg px-2 py-0.5 font-medium bg-orange-100 text-orange-600">待审批</span>
                        ) : ap.status === "APPROVED" ? (
                          <span className="text-xs rounded-lg px-2 py-0.5 font-medium bg-green-100 text-green-700">已通过</span>
                        ) : (
                          <span className="text-xs rounded-lg px-2 py-0.5 font-medium bg-red-100 text-red-600">已拒绝</span>
                        )}
                        <span className={`font-medium text-sm ${isPending ? "text-gray-900" : "text-gray-500"}`}>
                          {ap.requester.name} 申请修改「{ap.task.title}」
                        </span>
                      </div>

                      {/* 字段行：按固定顺序，修改的值橙色高亮，原因普通展示 */}
                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
                        {CHANGE_FIELD_ORDER.map((k) => {
                          if (!(k in changes)) return null;
                          const v = changes[k];
                          const display = k === "priority"
                            ? (priorityLabel[String(v).toLowerCase()] ?? String(v))
                            : (k === "startDate" || k === "endDate")
                              ? dayjs(String(v)).format("YYYY-MM-DD")
                              : String(v);
                          return (
                            <span key={k} className="flex items-center gap-1">
                              <span className="text-gray-500">{changeFieldLabel[k]}：</span>
                              <span className={`rounded-md px-1.5 py-0.5 font-medium ${
                                isPending
                                  ? "bg-orange-100 text-orange-700"
                                  : "bg-gray-100 text-gray-600"
                              }`}>
                                {display}
                              </span>
                            </span>
                          );
                        })}
                        {ap.comment && (
                          <span className="flex items-center gap-1">
                            <span className="text-gray-500">原因：</span>
                            <span className="text-gray-700">{ap.comment}</span>
                          </span>
                        )}
                      </div>

                      {/* 已拒绝时展示驳回原因 */}
                      {ap.status === "REJECTED" && ap.rejectReason && (
                        <div className="mt-2 rounded-xl border border-red-100 bg-red-50 px-3 py-2">
                          <p className="text-xs font-semibold text-red-600 mb-0.5">驳回原因</p>
                          <p className="text-xs text-red-800">{ap.rejectReason}</p>
                        </div>
                      )}

                      <p className="mt-2 text-xs text-gray-400">{dayjs(ap.createdAt).format("MM-DD HH:mm")}</p>
                    </div>

                    {/* 操作按钮：仅 PENDING 时显示 */}
                    {isPending && (
                      <div className="flex flex-col items-end gap-2 shrink-0">
                        <Button
                          size="sm"
                          className="bg-green-600 hover:bg-green-700 active:bg-green-800 focus:ring-green-500 w-16"
                          loading={isBusy}
                          onClick={() => handleApprovalAction(ap.id, "APPROVED")}
                        >
                          通过
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          className="w-16"
                          disabled={isBusy}
                          onClick={() => setRejectModal({ id: ap.id, ap })}
                        >
                          拒绝
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              );
            }

            // 普通 todo
            const todo = item.data;
            return (
              <div key={`todo-${todo.id}`} className="bg-white rounded-lg border border-gray-200 p-4 flex items-start gap-4">
                <input
                  type="checkbox"
                  checked={todo.status === "DONE"}
                  onChange={() =>
                    handleStatusChange(todo.id, todo.status === "DONE" ? "PENDING" : "DONE")
                  }
                  className="mt-1 h-4 w-4 rounded border-gray-300 text-blue-600 cursor-pointer"
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`font-medium ${todo.status === "DONE" ? "line-through text-gray-400" : "text-gray-900"}`}>
                      {todo.title}
                    </span>
                    <PriorityBadge priority={todo.priority.toLowerCase()} />
                    <StatusBadge status={todo.status.toLowerCase() === "in_progress" ? "in_progress" : todo.status.toLowerCase()} />
                  </div>
                  {todo.description && (
                    <p className="text-sm text-gray-500 mt-1">{todo.description}</p>
                  )}
                  <div className="flex items-center gap-4 mt-2 text-xs text-gray-400">
                    <span>创建于 {dayjs(todo.createdAt).format("MM-DD HH:mm")}</span>
                    {todo.dueDate && <span className="text-orange-500">截止 {dayjs(todo.dueDate).format("MM-DD")}</span>}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {todo.status === "PENDING" && (
                    <button
                      onClick={() => handleStatusChange(todo.id, "IN_PROGRESS")}
                      className="text-xs text-blue-600 hover:underline"
                    >
                      开始
                    </button>
                  )}
                   <button
                    onClick={() => setDeleteConfirmId(todo.id)}
                    className="text-xs text-red-500 hover:underline"
                  >
                    删除
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal open={showCreate} onClose={() => setShowCreate(false)} title="新建待办">
        <div className="space-y-4">
          <Input
            label="标题"
            value={form.title}
            onChange={e => setForm({ ...form, title: e.target.value })}
            placeholder="输入待办标题"
          />
          <Input
            label="描述（可选）"
            value={form.description}
            onChange={e => setForm({ ...form, description: e.target.value })}
            placeholder="输入描述"
          />
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">优先级</label>
            <select
              value={form.priority}
              onChange={e => setForm({ ...form, priority: e.target.value })}
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="LOW">低</option>
              <option value="MEDIUM">中</option>
              <option value="HIGH">高</option>
            </select>
          </div>
          <Input
            label="截止日期（可选）"
            type="date"
            value={form.dueDate}
            onChange={e => setForm({ ...form, dueDate: e.target.value })}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setShowCreate(false)}>取消</Button>
            <Button onClick={handleCreate} loading={saving}>创建</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
