"use client";
import { useState, useEffect } from "react";
import dayjs from "dayjs";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input, selectClassName } from "@/components/ui/Input";
import { UserPicker, PickableUser } from "@/components/ui/UserPicker";
import { toast } from "@/store/toast";
import api from "@/lib/api";

// ── 常量 ─────────────────────────────────────────────────────────────────────
const PRIORITY_OPTIONS = [
  { value: "low",    label: "低" },
  { value: "medium", label: "中" },
  { value: "high",   label: "高" },
  { value: "urgent", label: "紧急" },
];
const MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => ({
  value: i + 1, label: `${i + 1} 月`,
}));

// ── Props ─────────────────────────────────────────────────────────────────────
interface Props {
  /** 右键触发的原始节点 */
  node: any;
  /** 当前导图的全量原始节点（用于推断父节点月份） */
  rawNodes: any[];
  onClose: () => void;
  onSuccess: () => void;
}

// ── 工具函数：从父节点推断月份 ────────────────────────────────────────────────
function deriveMonth(node: any, rawNodes: any[]): number {
  const parent = rawNodes.find((n) => n.id === node.parentId);
  if (parent?.type === "month") return (parent.order ?? 0) + 1; // order 0-indexed
  return new Date().getMonth() + 1;
}

// ── 组件 ─────────────────────────────────────────────────────────────────────
export function AssignFromNodeModal({ node, rawNodes, onClose, onSuccess }: Props) {
  const task = node?.task ?? null;
  const hasTask = !!task;

  // 表单初始值
  const initialMonth = deriveMonth(node, rawNodes);
  const initialYear  = node?.year ?? new Date().getFullYear();

  const [form, setForm] = useState({
    title:       task?.title       ?? node?.title ?? "",
    description: task?.description ?? "",
    priority:    task?.priority    ?? "medium",
    startDate:   task?.startDate   ? task.startDate.slice(0, 10) : dayjs().format("YYYY-MM-DD"),
    endDate:     task?.endDate     ? task.endDate.slice(0, 10)   : dayjs().format("YYYY-MM-DD"),
    month:       String(initialMonth),
    year:        String(initialYear),
  });
  const [assigneeIds, setAssigneeIds] = useState<number[]>([]);
  const [users, setUsers]             = useState<PickableUser[]>([]);
  const [submitting, setSubmitting]   = useState(false);
  const [error, setError]             = useState("");

  useEffect(() => {
    api.get("/users").then((r) => setUsers(r.data.data ?? [])).catch(() => {});
  }, []);

  function set(key: string, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.title.trim()) { setError("请填写任务标题"); return; }
    if (!assigneeIds.length) { setError("请选择指派对象"); return; }
    setError("");
    setSubmitting(true);
    try {
      await api.post("/tasks/assign", {
        title:        form.title.trim(),
        description:  form.description.trim() || undefined,
        priority:     form.priority,
        startDate:    form.startDate || undefined,
        endDate:      form.endDate   || undefined,
        assigneeIds,
        month:        Number(form.month),
        year:         Number(form.year),
        sourceNodeId: node?.id,
      });
      toast.success("任务已指派，等待对方确认");
      onSuccess();
      onClose();
    } catch (e: any) {
      setError(e?.response?.data?.message ?? "指派失败，请重试");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={hasTask ? "指派任务（已有任务信息）" : "指派任务"}
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">

        {/* 提示条：有任务信息时说明来源 */}
        {hasTask && (
          <div className="rounded-lg bg-blue-50 border border-blue-100 px-3 py-2 text-xs text-blue-700">
            已带入节点现有任务信息，可按需修改后指派给他人。
          </div>
        )}

        {/* 任务标题 */}
        <Input
          label="任务标题"
          required
          placeholder="请输入任务标题"
          value={form.title}
          onChange={(e) => set("title", e.target.value)}
          autoFocus
        />

        {/* 任务描述 */}
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-gray-700">任务描述</label>
          <textarea
            value={form.description}
            onChange={(e) => set("description", e.target.value)}
            rows={2}
            placeholder="可选，填写任务说明…"
            className="rounded-xl border border-gray-200 px-3 py-2 text-sm outline-none transition-all focus:border-blue-500 focus:ring-2 focus:ring-blue-100 placeholder:text-gray-400 text-gray-900 resize-none"
          />
        </div>

        {/* 优先级 + 月份 */}
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-gray-700">优先级</label>
            <select
              value={form.priority}
              onChange={(e) => set("priority", e.target.value)}
              className={selectClassName}
            >
              {PRIORITY_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-gray-700">添加至月份</label>
            <select
              value={form.month}
              onChange={(e) => set("month", e.target.value)}
              className={selectClassName}
            >
              {MONTH_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>
        </div>

        {/* 开始 + 截止日期 */}
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-gray-700">开始日期</label>
            <input
              type="date"
              value={form.startDate}
              onChange={(e) => set("startDate", e.target.value)}
              className="rounded-xl border border-gray-200 px-3 py-2 text-sm outline-none transition-all focus:border-blue-500 focus:ring-2 focus:ring-blue-100 text-gray-900"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-gray-700">截止日期</label>
            <input
              type="date"
              value={form.endDate}
              onChange={(e) => set("endDate", e.target.value)}
              className="rounded-xl border border-gray-200 px-3 py-2 text-sm outline-none transition-all focus:border-blue-500 focus:ring-2 focus:ring-blue-100 text-gray-900"
            />
          </div>
        </div>

        {/* 指派对象 */}
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-gray-700">
            指派对象 <span className="text-red-500">*</span>
          </label>
          <UserPicker
            users={users}
            value={assigneeIds}
            onChange={setAssigneeIds}
            multiple
            placeholder="搜索姓名或工号…"
          />
        </div>

        {error && <p className="text-xs text-red-500">{error}</p>}

        <div className="flex justify-end gap-2 pt-1">
          <Button variant="secondary" type="button" onClick={onClose}>取消</Button>
          <Button type="submit" loading={submitting}>
            {submitting ? "指派中…" : "确认指派"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
