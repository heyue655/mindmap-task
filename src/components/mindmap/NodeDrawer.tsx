"use client";
import { useMemo, useState, useEffect, useRef, useCallback } from "react";
import api from "@/lib/api";
import { useAuthStore } from "@/store/auth";
import { Modal } from "@/components/ui/Modal";
interface NodeDrawerProps {
  node: any | null;
  rawNodes: any[];
  open: boolean;
  onClose: () => void;
  onRefresh: () => void;
}

const TYPE_LABEL: Record<string, string> = {
  root: "根节点", quarter: "季度", month: "月份", custom: "自定义节点",
};
const TYPE_BADGE: Record<string, string> = {
  root:    "bg-blue-600 text-white",
  quarter: "bg-indigo-500 text-white",
  month:   "bg-blue-100 text-blue-800",
  custom:  "bg-gray-100 text-gray-700",
};

function ProgressBar({ value, color = "bg-green-500" }: { value: number; color?: string }) {
  return (
    <div className="h-2 w-full rounded-full bg-gray-200">
      <div className={`h-full rounded-full transition-all ${color}`} style={{ width: `${Math.min(value, 100)}%` }} />
    </div>
  );
}

function StatCard({ value, label, color = "text-gray-800" }: { value: number; label: string; color?: string }) {
  return (
    <div className="flex flex-col items-center rounded-lg bg-white p-2 shadow-sm">
      <span className={`text-xl font-bold ${color}`}>{value}</span>
      <span className="text-xs text-gray-500">{label}</span>
    </div>
  );
}

const STATUS_OPTIONS = [
  { value: "pending",     label: "待开始" },
  { value: "in_progress", label: "进行中" },
  { value: "paused",      label: "已暂停" },
  { value: "done",        label: "已完成" },
];
const PRIORITY_OPTIONS = [
  { value: "low",    label: "低" },
  { value: "medium", label: "中" },
  { value: "high",   label: "高" },
  { value: "urgent", label: "紧急" },
];

// ─── Task edit panel ──────────────────────────────────────────────────────────
function TaskEditPanel({ task, nodeId, onSaved, onClose, onRefresh }: { task: any; nodeId: number; onSaved: () => void; onClose: () => void; onRefresh: () => void }) {
  const currentUser = useAuthStore((s) => s.user);

  const [form, setForm] = useState({
    title:       task.title ?? "",
    status:      task.status ?? "pending",
    priority:    task.priority ?? "medium",
    progress:    task.progress ?? 0,
    startDate:   task.startDate ? task.startDate.slice(0, 10) : "",
    endDate:     task.endDate   ? task.endDate.slice(0, 10)   : "",
    description: task.description ?? "",
  });
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isFirstRender = useRef(true);

  // ── assignee editing ──
  const initAssigneeList = () =>
    (task.assignees ?? []).length > 0
      ? task.assignees.map((a: any) => ({ userId: a.userId ?? a.id, user: a.user ?? a }))
      : task.assignee ? [{ userId: task.assignee.id, user: task.assignee }] : [];

  const [assigneeList, setAssigneeList] = useState<{ userId: number; user: any }[]>(initAssigneeList);
  const [assigneeInput, setAssigneeInput] = useState("");
  const [assigneeDropdownOpen, setAssigneeDropdownOpen] = useState(false);
  const [assigneeHighlight, setAssigneeHighlight] = useState(0);
  const [assigneeSaving, setAssigneeSaving] = useState(false);
  const assigneeInputRef = useRef<HTMLInputElement>(null);

  // ── collaborators ──
  const [collaborators, setCollaborators] = useState<any[]>([]);
  const [allUsers, setAllUsers] = useState<any[]>([]);
  const [collabSaving, setCollabSaving] = useState(false);
  const [collabInput, setCollabInput] = useState("");
  const [collabDropdownOpen, setCollabDropdownOpen] = useState(false);
  const [collabHighlight, setCollabHighlight] = useState(0);
  const collabInputRef = useRef<HTMLInputElement>(null);

  // ── watch ──
  const [watchLoading, setWatchLoading] = useState(false);
  const [watchMsg, setWatchMsg] = useState("");
  const [hasWatcher, setHasWatcher] = useState(false);

  // ── urge（催办）──
  const [urgeLoading, setUrgeLoading] = useState(false);

  // ── feedback ──
  const [feedback, setFeedback] = useState<any[]>([]);
  const [fbContent, setFbContent] = useState("");
  const [fbSubmitting, setFbSubmitting] = useState(false);
  const [fbAttachments, setFbAttachments] = useState<{url:string;name:string;type:string}[]>([]);
  const [fbUploading, setFbUploading] = useState(false);
  const fbFileRef = useRef<HTMLInputElement>(null);
  const [previewUrl, setPreviewUrl] = useState<string|null>(null);

  // ── permission: can current user edit? (creator or assignee) ──
  const isCreator  = currentUser ? Number(task.creatorId)  === Number(currentUser.id) : false;
  console.log("[NodeDrawer/TaskEditPanel] permission", {
    taskId: task?.id,
    creatorId: task?.creatorId, creatorIdType: typeof task?.creatorId,
    currentUserId: currentUser?.id, currentUserIdType: typeof currentUser?.id,
    isCreator,
  });
  const isAssignee = currentUser
    ? task.assigneeId === currentUser.id ||
      (task.assignees ?? []).some((a: any) => a.userId === currentUser.id)
    : false;
  const canEdit = isCreator || isAssignee;
  const canDirectEditAll = isCreator; // creator can change everything directly
  const canFeedback = currentUser
    ? Number(task.creatorId) === Number(currentUser.id) ||
      task.assigneeId === currentUser.id ||
      (task.assignees ?? []).some((a: any) => a.userId === currentUser.id) ||
      collaborators.some((c: any) => c.userId === currentUser.id)
    : false;

  // ── approval request (for assignee) ──
  const [showApprovalForm, setShowApprovalForm] = useState(false);
  const [approvalForm, setApprovalForm] = useState({
    priority: task.priority ?? "medium",
    endDate:  task.endDate ? task.endDate.slice(0, 10) : "",
    reason:   "",
  });
  const [approvalSubmitting, setApprovalSubmitting] = useState(false);
  const [approvalMsg, setApprovalMsg] = useState("");

  // Filtered users for assignee dropdown (exclude already-added)
  const assigneeSuggestions = useMemo(() => {
    const q = assigneeInput.trim().toLowerCase();
    if (!q) return [];
    const addedIds = assigneeList.map((a) => a.userId);
    return allUsers.filter((u: any) =>
      !addedIds.includes(u.id) && (
        u.name?.toLowerCase().includes(q) ||
        u.employeeId?.toLowerCase().includes(q) ||
        u.email?.toLowerCase().includes(q)
      )
    ).slice(0, 8);
  }, [assigneeInput, allUsers, assigneeList]);

  async function saveAssignees(newIds: number[]) {
    setAssigneeSaving(true);
    try {
      const r = await api.post(`/tasks/${task.id}/assignees`, { userIds: newIds });
      const updated: any[] = r.data.data ?? [];
      setAssigneeList(updated.map((a: any) => ({ userId: a.userId, user: a.user })));
    } catch (e: any) {
      const msg = e?.response?.data?.error?.message ?? "操作失败";
      const { toast } = await import("@/store/toast");
      toast.error(msg);
    } finally {
      setAssigneeSaving(false);
    }
  }

  async function addAssignee(user: any) {
    if (assigneeList.some((a) => a.userId === user.id)) return;
    setAssigneeInput(""); setAssigneeDropdownOpen(false); setAssigneeHighlight(0);
    await saveAssignees([...assigneeList.map((a) => a.userId), user.id]);
  }

  async function removeAssignee(uid: number) {
    await saveAssignees(assigneeList.filter((a) => a.userId !== uid).map((a) => a.userId));
  }

  // Filtered users for collaborators dropdown (exclude already-added)
  const collabSuggestions = useMemo(() => {
    const q = collabInput.trim().toLowerCase();
    if (!q) return [];
    const addedIds = collaborators.map((c: any) => c.userId);
    return allUsers.filter((u: any) =>
      !addedIds.includes(u.id) && (
        u.name?.toLowerCase().includes(q) ||
        u.employeeId?.toLowerCase().includes(q) ||
        u.email?.toLowerCase().includes(q)
      )
    ).slice(0, 8);
  }, [collabInput, allUsers, collaborators]);

  // fetch on mount
  useEffect(() => {
    api.get(`/tasks/${task.id}/collaborators`).then((r) => {
      const list = r.data.data ?? [];
      setCollaborators(list);
    }).catch(() => {});
    api.get("/users").then((r) => {
      setAllUsers(r.data.data ?? []);
    }).catch(() => {});
    api.get(`/tasks/${task.id}/feedback`).then((r) => {
      setFeedback(r.data.data ?? []);
    }).catch(() => {});
    api.get(`/tasks/${task.id}`).then((r) => {
      const t = r.data.data;
      setHasWatcher((t?.watchers?.length ?? 0) > 0);
    }).catch(() => {});
  }, [task.id]);

  // Auto-save: debounce 600ms after any form change
  useEffect(() => {
    if (isFirstRender.current) { isFirstRender.current = false; return; }
    if (!canEdit) return;    if (debounceRef.current) clearTimeout(debounceRef.current);
    setSaveState("saving");
    debounceRef.current = setTimeout(async () => {
      try {
        await api.patch(`/tasks/${task.id}`, {
          title:       form.title || undefined,
          status:      form.status,
          priority:    form.priority,
          progress:    Number(form.progress),
          startDate:   form.startDate || null,
          endDate:     form.endDate   || null,
          description: form.description || null,
        });
        // 创建人同步更新 mindmap 节点标题（assignee 无权限，静默忽略）
        if (isCreator && form.title) {
          api.patch(`/mindmap/nodes/${nodeId}`, { title: form.title }).catch(() => {});
        }
        setSaveState("saved");
        onSaved();
        setTimeout(() => setSaveState("idle"), 1800);
      } catch {
        setSaveState("error");
        setTimeout(() => setSaveState("idle"), 2500);
      }
    }, 600);
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current); };
  }, [form]);

  // ── req 1: progress ↔ status sync ──
  const update = useCallback((patch: Partial<typeof form>) => {
    setForm((prev) => {
      const next = { ...prev, ...patch };
      // progress → status
      if ("progress" in patch) {
        const p = Number(patch.progress);
        if (p === 100) next.status = "done";
        else if (p > 0 && prev.status === "pending") next.status = "in_progress";
      }
      // status → progress
      if ("status" in patch) {
        if (patch.status === "done" && next.progress < 100) next.progress = 100;
        if (patch.status === "pending") next.progress = 0;
      }
      return next;
    });
  }, []);

  async function handleSaveCollaborators(newIds: number[]) {
    setCollabSaving(true);
    try {
      const r = await api.post(`/tasks/${task.id}/collaborators`, { userIds: newIds });
      setCollaborators(r.data.data ?? []);
    } catch {}
    finally { setCollabSaving(false); }
  }

  async function addCollab(user: any) {
    const already = collaborators.some((c: any) => c.userId === user.id);
    if (already) return;
    const newIds = [...collaborators.map((c: any) => c.userId), user.id];
    setCollabInput("");
    setCollabDropdownOpen(false);
    setCollabHighlight(0);
    await handleSaveCollaborators(newIds);
  }

  async function removeCollab(userId: number) {
    const newIds = collaborators.filter((c: any) => c.userId !== userId).map((c: any) => c.userId);
    await handleSaveCollaborators(newIds);
  }

  async function handleWatch() {
    setWatchLoading(true);
    setWatchMsg("");
    try {
      const r = await api.post(`/tasks/${task.id}/watch`, {});
      setWatchMsg(r.data.data?.message ?? "已通知");
    } catch (e: any) {
      setWatchMsg(e?.response?.data?.message ?? "操作失败");
    } finally {
      setWatchLoading(false);
      setTimeout(() => setWatchMsg(""), 3000);
    }
  }

  async function handleUrge() {
    setUrgeLoading(true);
    try {
      await api.post(`/tasks/${task.id}/urge`, {});
      const { toast } = await import("@/store/toast");
      toast.success("催办已发送");
    } catch (e: any) {
      const msg = e?.response?.data?.error?.message ?? "催办失败";
      const { toast } = await import("@/store/toast");
      toast.error(msg);
    } finally {
      setUrgeLoading(false);
    }
  }

  async function handleShare() {
    const statusLabel = STATUS_OPTIONS.find((o) => o.value === form.status)?.label ?? form.status;
    const priorityLabel = PRIORITY_OPTIONS.find((o) => o.value === form.priority)?.label ?? form.priority;
      const assigneeNames = (() => {
        const list = (task.assignees ?? []).length > 0
          ? task.assignees.map((a: any) => (a.user ?? a).name)
          : task.assignee ? [task.assignee.name] : [];
        return list.length ? list.join("、") : null;
      })();
      const lines = [
        `【任务】${task.title}`,
        task.description ? `描述：${task.description}` : null,
        `状态：${statusLabel}　优先级：${priorityLabel}　进度：${form.progress}%`,
        assigneeNames ? `负责人：${assigneeNames}` : null,
        form.startDate || form.endDate ? `时间：${form.startDate || "—"} → ${form.endDate || "—"}` : null,
      ].filter(Boolean).join("\n");
    try {
      await navigator.clipboard.writeText(lines);
      setShareMsg("已复制到剪贴板");
    } catch {
      setShareMsg("复制失败，请手动复制");
    }
    setTimeout(() => setShareMsg(""), 2500);
  }

  const [shareMsg, setShareMsg] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // 已接受的负责人姓名列表（用于删除确认提示）
  const acceptedAssigneeNames: string[] = (task.assignees ?? [])
    .filter((a: any) => a.acceptStatus === "accepted")
    .map((a: any) => a.user?.name ?? "未知");

  async function handleDelete() {
    console.log("[NodeDrawer/TaskEditPanel] handleDelete called", {
      taskId: task?.id,
      creatorId: task?.creatorId, creatorIdType: typeof task?.creatorId,
      currentUserId: currentUser?.id, currentUserIdType: typeof currentUser?.id,
      isCreator,
    });
    if (!isCreator) {
      const creatorName = task.creator?.name ?? "任务创建人";
      import("@/store/toast").then(({ toast }) =>
        toast.error(`您无权删除该任务，请联系「${creatorName}」删除`)
      );
      return;
    }
    if (!deleteConfirm) {
      setDeleteConfirm(true);
      setTimeout(() => setDeleteConfirm(false), 3000);
      return;
    }
    setDeleting(true);
    try {
      await api.delete(`/tasks/${task.id}`);
      onRefresh();
      onClose();
    } catch (e: any) {
      const { toast } = await import("@/store/toast");
      toast.error(e?.response?.data?.error?.message ?? "删除失败，请重试");
    } finally {
      setDeleting(false);
      setDeleteConfirm(false);
    }
  }

  async function handleAttachmentSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setFbUploading(true);
    try {
      const uploaded: {url:string;name:string;type:string}[] = [];
      for (const file of Array.from(files)) {
        const fd = new FormData();
        fd.append("file", file);
        const r = await api.post("/upload/attachment", fd, {
          headers: { "Content-Type": "multipart/form-data" },
        });
        uploaded.push(r.data.data);
      }
      setFbAttachments((prev) => [...prev, ...uploaded]);
    } catch {} finally {
      setFbUploading(false);
      if (fbFileRef.current) fbFileRef.current.value = "";
    }
  }

  async function handleSubmitFeedback() {
    if (!fbContent.trim() && fbAttachments.length === 0) return;
    setFbSubmitting(true);
    try {
      const r = await api.post(`/tasks/${task.id}/feedback`, {
        content: fbContent.trim(),
        attachments: fbAttachments.length > 0 ? fbAttachments : undefined,
      });
      setFeedback((prev) => [...prev, r.data.data]);
      setFbContent("");
      setFbAttachments([]);
    } catch {}
    finally { setFbSubmitting(false); }
  }

  async function handleSubmitApproval() {
    if (!approvalForm.reason.trim()) {
      setApprovalMsg("请填写申请原因");
      return;
    }
    const changeRequest: Record<string, string> = {};
    if (approvalForm.priority !== task.priority) changeRequest.priority = approvalForm.priority;
    if (approvalForm.endDate !== (task.endDate ? task.endDate.slice(0, 10) : ""))
      changeRequest.endDate = approvalForm.endDate || "";
    if (!Object.keys(changeRequest).length) {
      setApprovalMsg("未检测到修改内容");
      return;
    }
    setApprovalSubmitting(true);
    setApprovalMsg("");
    try {
      await api.post("/approvals", {
        taskId: task.id,
        changeRequest,
        comment: approvalForm.reason.trim(),
      });
      setApprovalMsg("申请已提交，等待审批");
      setShowApprovalForm(false);
    } catch (e: any) {
      setApprovalMsg(e?.response?.data?.error?.message ?? "提交失败，请重试");
    } finally {
      setApprovalSubmitting(false);
      setTimeout(() => setApprovalMsg(""), 4000);
    }
  }

    const inputClass = "w-full rounded-lg border border-gray-300 px-2.5 py-1.5 text-sm outline-none focus:border-blue-500";

  return (
    <>
    <div className="flex flex-col h-full">
      {/* scrollable content */}
      <div className="flex-1 overflow-y-auto space-y-5 pb-4">

      {/* Task title + description + auto-save indicator */}
      <div className="rounded-xl bg-gray-50 px-4 py-3">
        <div className="flex items-start justify-between gap-2">
          {canEdit ? (
            <input
              type="text"
              value={form.title}
              onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
              className="flex-1 bg-transparent text-sm font-semibold text-gray-800 leading-snug outline-none border-b border-transparent focus:border-blue-400 transition-colors"
              placeholder="任务标题"
            />
          ) : (
            <p className="text-sm font-semibold text-gray-800 leading-snug">{task.title}</p>
          )}
          {/* saveState 指示器 */}
          <span className="shrink-0 flex items-center gap-1 text-xs min-w-[56px] justify-end">
            {saveState === "saving" && (
              <>
                <svg className="h-3.5 w-3.5 animate-spin text-blue-400" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
                </svg>
                <span className="text-blue-400">保存中</span>
              </>
            )}
            {saveState === "saved"  && <span className="text-green-500">✓ 已保存</span>}
            {saveState === "error"  && <span className="text-red-500">保存失败</span>}
          </span>
        </div>
        {canEdit ? (
          <textarea
            value={form.description}
            onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
            rows={2}
            placeholder="添加描述…"
            className="mt-1.5 w-full resize-none bg-transparent text-xs text-gray-500 leading-relaxed outline-none border-b border-transparent focus:border-blue-300 transition-colors placeholder-gray-300"
          />
        ) : (
          form.description ? (
            <p className="mt-1.5 text-xs text-gray-500 leading-relaxed whitespace-pre-wrap">{form.description}</p>
          ) : (
            <p className="mt-1.5 text-xs text-gray-400">暂无描述</p>
          )
        )}
      </div>

      {/* 状态 & 优先级 */}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-600">状态</label>
          <select
            value={form.status}
            onChange={(e) => update({ status: e.target.value })}
            disabled={!canEdit}
            className={`${inputClass} disabled:opacity-60`}
          >
            {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-600">
            优先级
            {!canDirectEditAll && isAssignee && (
              <span className="ml-1 text-[10px] text-amber-500">（需申请修改）</span>
            )}
          </label>
          <select
            value={form.priority}
            onChange={(e) => update({ priority: e.target.value })}
            disabled={!canDirectEditAll}
            className={`${inputClass} disabled:opacity-60`}
          >
            {PRIORITY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
      </div>

      {/* ── req 1: 进度 slider ↔ status ── */}
      <div>
        <div className="mb-2 flex items-center justify-between">
          <label className="text-xs font-medium text-gray-600">进度</label>
          <span className="text-sm font-bold text-blue-600">{form.progress}%</span>
        </div>
        <input
          type="range" min={0} max={100} step={5}
          value={form.progress}
          onChange={(e) => update({ progress: Number(e.target.value) })}
          disabled={!canEdit}
          className="w-full accent-blue-500 disabled:opacity-50"
        />
      </div>

      {/* 时间 */}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-600">开始时间</label>
          <input
            type="date" value={form.startDate}
            onChange={(e) => update({ startDate: e.target.value })}
            disabled={!canDirectEditAll}
            className={`${inputClass} disabled:opacity-60`}
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-600">
            结束时间
            {!canDirectEditAll && isAssignee && (
              <span className="ml-1 text-[10px] text-amber-500">（需申请修改）</span>
            )}
          </label>
          <input
            type="date" value={form.endDate}
            onChange={(e) => update({ endDate: e.target.value })}
            disabled={!canDirectEditAll}
            className={`${inputClass} disabled:opacity-60`}
          />
        </div>
      </div>

      {/* ── 申请修改（仅被指派人可见，且非创建人）── */}
      {isAssignee && !isCreator && (
        <div className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
          <div className="flex items-center gap-2">
            <svg className="h-4 w-4 text-amber-500 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
            </svg>
            <p className="text-xs font-medium text-amber-800">申请修改优先级 / 截止日期</p>
          </div>
          <button
            type="button"
            onClick={() => setShowApprovalForm(true)}
            className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-600 transition-colors cursor-pointer"
          >
            申请修改
          </button>
        </div>
      )}

      {/* 申请修改 Modal */}
      <Modal open={showApprovalForm} onClose={() => { setShowApprovalForm(false); setApprovalMsg(""); }} title="申请修改任务">
        <div className="space-y-4">
          {/* 任务名提示 */}
          <div className="rounded-lg border border-gray-100 bg-gray-50 px-3 py-2.5">
            <p className="text-xs text-gray-500 mb-0.5">任务</p>
            <p className="text-sm font-medium text-gray-800 leading-snug">{task.title}</p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-gray-700">新优先级</label>
              <select
                value={approvalForm.priority}
                onChange={(e) => setApprovalForm((f) => ({ ...f, priority: e.target.value }))}
                className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm text-gray-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition bg-white"
              >
                {PRIORITY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium text-gray-700">新截止日期</label>
              <input
                type="date"
                value={approvalForm.endDate}
                onChange={(e) => setApprovalForm((f) => ({ ...f, endDate: e.target.value }))}
                className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm text-gray-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition bg-white"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-gray-700">
              申请原因 <span className="text-red-500">*</span>
            </label>
            <textarea
              value={approvalForm.reason}
              onChange={(e) => setApprovalForm((f) => ({ ...f, reason: e.target.value }))}
              rows={3}
              placeholder="请说明申请修改的原因…"
              className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm text-gray-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition resize-none"
            />
          </div>

          {approvalMsg && (
            <p className={`text-sm rounded-lg px-3 py-2 ${
              approvalMsg.includes("已提交")
                ? "bg-green-50 text-green-700 border border-green-200"
                : "bg-red-50 text-red-700 border border-red-200"
            }`}>
              {approvalMsg}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => { setShowApprovalForm(false); setApprovalMsg(""); }}
              className="rounded-xl border border-gray-200 px-4 py-2 text-sm text-gray-600 hover:bg-gray-50 transition-colors cursor-pointer"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleSubmitApproval}
              disabled={approvalSubmitting}
              className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors cursor-pointer"
            >
              {approvalSubmitting ? "提交中…" : "提交申请"}
            </button>
          </div>
        </div>
      </Modal>

      {/* 负责人（tag 多选） */}
      <div className="border-t border-gray-100 pt-4">
        <p className="mb-2 text-sm font-medium text-gray-700">负责人</p>

        <div
          className="relative flex flex-wrap gap-1.5 rounded-lg border border-gray-300 px-2 py-1.5 focus-within:border-blue-400 cursor-text min-h-[36px]"
          onClick={() => isCreator && assigneeInputRef.current?.focus()}
        >
          {/* 已选负责人 tag */}
          {assigneeList.map((a) => (
            <span
              key={a.userId}
              className="inline-flex items-center gap-1 rounded-md bg-blue-100 px-2 py-0.5 text-xs text-blue-700 font-medium"
            >
              {a.user?.name ?? a.userId}
              {isCreator && (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); removeAssignee(a.userId); }}
                  className="ml-0.5 text-blue-400 hover:text-blue-700 leading-none"
                  disabled={assigneeSaving}
                >×</button>
              )}
            </span>
          ))}

          {/* 搜索输入框 */}
          {isCreator && (
            <input
              ref={assigneeInputRef}
              type="text"
              value={assigneeInput}
              onChange={(e) => {
                setAssigneeInput(e.target.value);
                setAssigneeDropdownOpen(true);
                setAssigneeHighlight(0);
              }}
              onFocus={() => { if (assigneeInput) setAssigneeDropdownOpen(true); }}
              onBlur={() => setTimeout(() => setAssigneeDropdownOpen(false), 150)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") { e.preventDefault(); setAssigneeHighlight((h) => Math.min(h + 1, assigneeSuggestions.length - 1)); }
                else if (e.key === "ArrowUp") { e.preventDefault(); setAssigneeHighlight((h) => Math.max(h - 1, 0)); }
                else if (e.key === "Enter" && assigneeDropdownOpen && assigneeSuggestions[assigneeHighlight]) {
                  e.preventDefault(); addAssignee(assigneeSuggestions[assigneeHighlight]);
                }
              }}
              placeholder={assigneeList.length === 0 ? "搜索姓名或工号…" : ""}
              disabled={assigneeSaving}
              className="min-w-[120px] flex-1 border-none bg-transparent text-xs outline-none placeholder-gray-400 disabled:opacity-50 py-0.5"
            />
          )}

          {assigneeSaving && (
            <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-gray-400">保存中…</span>
          )}

          {/* 下拉建议列表 */}
          {assigneeDropdownOpen && assigneeSuggestions.length > 0 && (
            <ul className="absolute left-0 top-full z-50 mt-1 w-full rounded-lg border border-gray-200 bg-white shadow-lg">
              {assigneeSuggestions.map((u: any, idx: number) => (
                <li
                  key={u.id}
                  onMouseDown={() => addAssignee(u)}
                  className={`flex cursor-pointer items-center gap-2 px-3 py-2 text-xs ${idx === assigneeHighlight ? "bg-blue-50" : "hover:bg-blue-50"}`}
                >
                  <span className="font-medium text-gray-800">{u.name}</span>
                  <span className="text-gray-400">{u.employeeId}</span>
                  {u.department?.name && (
                    <span className="ml-auto text-gray-400">{u.department.name}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        {assigneeList.length === 0 && !isCreator && (
          <p className="mt-1 text-xs text-gray-400">暂无负责人</p>
        )}
      </div>

      {/* ── req 2: 添加协作人 ── */}
      <div className="border-t border-gray-100 pt-4">
        <p className="mb-2 text-sm font-medium text-gray-700">添加协作人</p>

        {/* token input */}
        <div
          className="flex flex-wrap gap-1.5 rounded-lg border border-gray-300 px-2 py-1.5 focus-within:border-indigo-400 cursor-text min-h-[36px]"
          onClick={() => collabInputRef.current?.focus()}
        >
          {/* existing tokens */}
          {collaborators.map((c: any) => (
            <span
              key={c.userId}
              className="inline-flex items-center gap-1 rounded-md bg-indigo-100 px-2 py-0.5 text-xs text-indigo-700 font-medium"
            >
              {c.user?.name ?? c.userId}
              {canEdit && (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); removeCollab(c.userId); }}
                  className="ml-0.5 text-indigo-400 hover:text-indigo-700 leading-none"
                >×</button>
              )}
            </span>
          ))}

          {/* text input */}
          {canEdit && (
            <input
              ref={collabInputRef}
              type="text"
              value={collabInput}
              onChange={(e) => {
                setCollabInput(e.target.value);
                setCollabDropdownOpen(true);
                setCollabHighlight(0);
              }}
              onFocus={() => { if (collabInput) setCollabDropdownOpen(true); }}
              onBlur={() => setTimeout(() => setCollabDropdownOpen(false), 150)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") { e.preventDefault(); setCollabHighlight((h) => Math.min(h + 1, collabSuggestions.length - 1)); }
                else if (e.key === "ArrowUp") { e.preventDefault(); setCollabHighlight((h) => Math.max(h - 1, 0)); }
                else if (e.key === "Enter" && collabDropdownOpen && collabSuggestions[collabHighlight]) {
                  e.preventDefault(); addCollab(collabSuggestions[collabHighlight]);
                }
                else if (e.key === "Backspace" && !collabInput && collaborators.length > 0) {
                  removeCollab(collaborators[collaborators.length - 1].userId);
                }
              }}
              placeholder={collaborators.length === 0 ? "搜索姓名或工号…" : ""}
              className="flex-1 min-w-[100px] bg-transparent text-xs outline-none py-0.5 placeholder-gray-400"
            />
          )}

          {/* saving indicator */}
          {collabSaving && (
            <span className="self-center text-[10px] text-gray-400">保存中…</span>
          )}
        </div>

        {/* dropdown suggestions */}
        {collabDropdownOpen && collabSuggestions.length > 0 && (
          <div className="relative">
            <div className="absolute z-50 w-full mt-1 rounded-lg border border-gray-200 bg-white shadow-lg overflow-hidden">
              {collabSuggestions.map((u: any, idx: number) => (
                <div
                  key={u.id}
                  onMouseDown={() => addCollab(u)}
                  className={`flex items-center gap-2 px-3 py-2 cursor-pointer text-xs ${idx === collabHighlight ? "bg-indigo-50 text-indigo-700" : "text-gray-700 hover:bg-gray-50"}`}
                >
                  <span className="font-medium">{u.name}</span>
                  <span className="text-gray-400">{u.employeeId}</span>
                  {u.department?.name && (
                    <span className="ml-auto text-gray-400">{u.department.name}</span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ── 申请上级关注 ── */}

      {/* ── req 4: 反馈时间线 ── */}
      <div className="border-t border-gray-100 pt-4">
        <p className="mb-3 text-sm font-medium text-gray-700">任务反馈</p>

        {/* timeline */}
        {feedback.length === 0 ? (
          <p className="mb-3 text-xs text-gray-400 text-center">暂无反馈记录</p>
        ) : (
          <div className="mb-4 space-y-0 relative">
            {/* vertical line */}
            <div className="absolute left-[7px] top-2 bottom-2 w-px bg-gray-200" />
            {[...feedback].reverse().map((fb: any, idx: number) => (
              <div key={fb.id} className="relative flex gap-3 pb-4">
                {/* dot */}
                <div className={`mt-0.5 h-3.5 w-3.5 shrink-0 rounded-full border-2 border-white ring-2 z-10 ${
                  fb.user?.id === task.assigneeId ? "bg-blue-500 ring-blue-300" : "bg-indigo-400 ring-indigo-200"
                }`} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-baseline gap-2 flex-wrap">
                    <span className="text-xs font-medium text-gray-800">{fb.user?.name ?? "未知"}</span>
                    {fb.user?.id === task.assigneeId && (
                      <span className="rounded-full bg-blue-100 px-1.5 py-0.5 text-[10px] text-blue-700">负责人</span>
                    )}
                    {fb.user?.id === task.creatorId && (
                      <span className="rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] text-gray-600">创建人</span>
                    )}
                    <span className="text-[10px] text-gray-400 ml-auto">
                      {new Date(fb.createdAt).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-gray-600 leading-relaxed whitespace-pre-wrap">{fb.content}</p>
                  {/* 附件展示 */}
                  {fb.attachments && (() => {
                    let atts: {url:string;name:string;type:string}[] = [];
                    try { atts = typeof fb.attachments === "string" ? JSON.parse(fb.attachments) : fb.attachments; } catch {}
                    if (!atts.length) return null;
                    return (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {atts.map((att, i) =>
                          att.type?.startsWith("image/") ? (
                            <button key={i} type="button" onClick={() => setPreviewUrl(att.url)} className="shrink-0">
                              <img src={att.url} alt={att.name} className="h-16 w-16 rounded-lg object-cover border border-gray-200 hover:opacity-80 transition-opacity" />
                            </button>
                          ) : (
                            <a key={i} href={att.url} target="_blank" rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2 py-1 text-xs text-gray-600 hover:bg-gray-50 max-w-[180px]">
                              <svg className="h-3.5 w-3.5 shrink-0 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828L18 9.828A4 4 0 1012.343 4.17L5.757 10.757a6 6 0 108.485 8.486L20.5 13" />
                              </svg>
                              <span className="truncate">{att.name}</span>
                            </a>
                          )
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* submit feedback */}
        {canFeedback ? (
          <div className="space-y-2">
            <textarea
              value={fbContent}
              onChange={(e) => setFbContent(e.target.value)}
              rows={2}
              placeholder="填写工作反馈、进展说明…"
              className="w-full rounded-lg border border-gray-300 px-2.5 py-2 text-xs outline-none focus:border-blue-500 resize-none"
            />
            {/* 已选附件预览 */}
            {fbAttachments.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {fbAttachments.map((att, i) => (
                  <div key={i} className="relative group">
                    {att.type?.startsWith("image/") ? (
                      <img src={att.url} alt={att.name} className="h-14 w-14 rounded-lg object-cover border border-gray-200" />
                    ) : (
                      <div className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-gray-50 px-2 py-1 text-xs text-gray-600 max-w-[140px]">
                        <svg className="h-3.5 w-3.5 shrink-0 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828L18 9.828A4 4 0 1012.343 4.17L5.757 10.757a6 6 0 108.485 8.486L20.5 13" />
                        </svg>
                        <span className="truncate">{att.name}</span>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => setFbAttachments((prev) => prev.filter((_, j) => j !== i))}
                      className="absolute -top-1 -right-1 hidden group-hover:flex h-4 w-4 items-center justify-center rounded-full bg-red-500 text-white text-[10px] leading-none"
                    >×</button>
                  </div>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <input ref={fbFileRef} type="file" multiple className="hidden" onChange={handleAttachmentSelect} />
              <button
                type="button"
                onClick={() => fbFileRef.current?.click()}
                disabled={fbUploading}
                className="flex items-center gap-1 rounded-lg border border-gray-300 px-3 py-1.5 text-xs text-gray-600 hover:bg-gray-50 disabled:opacity-50 transition-colors shrink-0"
              >
                {fbUploading ? (
                  <span className="animate-pulse">上传中…</span>
                ) : (
                  <>
                    <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828L18 9.828A4 4 0 1012.343 4.17L5.757 10.757a6 6 0 108.485 8.486L20.5 13" />
                    </svg>
                    附件
                  </>
                )}
              </button>
              <button
                onClick={handleSubmitFeedback}
                disabled={fbSubmitting || fbUploading || (!fbContent.trim() && fbAttachments.length === 0)}
                className="flex-1 rounded-lg bg-blue-600 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
              >
                {fbSubmitting ? "提交中…" : "提交反馈"}
              </button>
            </div>
          </div>
        ) : (
          <p className="text-xs text-gray-400 text-center">仅负责人和协作人可填写反馈</p>
        )}
      </div>

      </div>{/* end scrollable */}

      {/* ── 底部操作栏 ── */}
      <div className="border-t border-gray-100 pt-3 pb-1 space-y-2">
        {/* toast messages */}
        {(shareMsg || watchMsg) && (
          <p className="text-center text-xs text-gray-500">{shareMsg || watchMsg}</p>
        )}
        <div className="grid grid-cols-4 gap-2">
          {/* 分享 */}
          <button
            onClick={handleShare}
            className="flex flex-col items-center gap-0.5 rounded-xl border border-gray-200 py-2 text-gray-600 hover:bg-gray-50 transition-colors"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m6.632 4.684C14.886 15.938 15 16.482 15 17a3 3 0 11-1.316-2.658m1.316-7.684A3 3 0 1115 7c0-.482-.114-.938-.316-1.342M15 7c0 .482-.114.938-.316 1.342m0 0a3 3 0 01-6.632 4.684" />
            </svg>
            <span className="text-[10px]">分享</span>
          </button>

          {/* 申请关注 / 上级已关注 */}
          {hasWatcher ? (
            <button
              disabled
              className="flex flex-col items-center gap-0.5 rounded-xl border border-green-200 bg-green-50 py-2 text-green-700 opacity-90 cursor-default"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
              </svg>
              <span className="text-[10px]">上级已关注</span>
            </button>
          ) : (
          <button
            onClick={handleWatch}
            disabled={watchLoading}
            className="flex flex-col items-center gap-0.5 rounded-xl border border-amber-200 bg-amber-50 py-2 text-amber-700 hover:bg-amber-100 disabled:opacity-60 transition-colors"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
            </svg>
            <span className="text-[10px]">{watchLoading ? "发送中…" : "申请关注"}</span>
          </button>
          )}

          {/* 催办 */}
          {(() => {
            const isSelfAssignee = task.assigneeId === currentUser?.id;
            const canUrge = !(isSelfAssignee && collaborators.length === 0);
            return (
              <button
                onClick={canUrge ? handleUrge : undefined}
                disabled={!canUrge || urgeLoading}
                title={!canUrge ? "负责人是自己且没有协作人，无法催办" : "催办"}
                className={`flex flex-col items-center gap-0.5 rounded-xl border py-2 transition-colors disabled:opacity-50 ${
                  canUrge
                    ? "border-orange-200 bg-orange-50 text-orange-600 hover:bg-orange-100 cursor-pointer"
                    : "border-gray-200 text-gray-400 cursor-not-allowed"
                }`}
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
                </svg>
                <span className="text-[10px]">{urgeLoading ? "发送中…" : "催办"}</span>
              </button>
            );
          })()}

          {/* 删除 */}
          {canEdit && (
            <button
              onClick={handleDelete}
              disabled={deleting}
              className={`flex flex-col items-center gap-0.5 rounded-xl border py-2 transition-colors disabled:opacity-60 ${
                deleteConfirm
                  ? "border-red-400 bg-red-500 text-white hover:bg-red-600"
                  : "border-red-200 text-red-500 hover:bg-red-50"
              }`}
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
              </svg>
              <span className="text-[10px]">
                {deleting ? "删除中…" : deleteConfirm
                  ? acceptedAssigneeNames.length > 0
                    ? `「${acceptedAssigneeNames.join("、")}」已接受，确认?`
                    : "确认删除?"
                  : "删除"}
              </span>
            </button>
          )}
          {/* placeholder when canEdit is false to keep grid layout */}
          {!canEdit && <div />}
        </div>
      </div>

    </div>

      {/* 图片预览 modal */}
      {previewUrl && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 backdrop-blur-sm" onClick={() => setPreviewUrl(null)}>
          <img src={previewUrl} alt="预览" className="max-h-[90vh] max-w-[90vw] rounded-xl shadow-2xl object-contain" onClick={(e) => e.stopPropagation()} />
          <button
            className="absolute top-4 right-4 flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors cursor-pointer"
            onClick={() => setPreviewUrl(null)}
            aria-label="关闭预览"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      )}
    </>
  );
}

// ─── 节点附件展示组件（含图片全屏预览） ──────────────────────────────────────
function NodeAttachments({ attachments }: { attachments: { url: string; name: string; type: string }[] }) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  return (
    <>
      {previewUrl && (
        <div
          className="fixed inset-0 flex items-center justify-center bg-black/75 backdrop-blur-sm"
          style={{ zIndex: 99999 }}
          onClick={() => setPreviewUrl(null)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={previewUrl}
            alt="附件预览"
            className="max-h-[90vh] max-w-[90vw] rounded-2xl shadow-2xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
          <button
            className="absolute top-5 right-5 flex h-9 w-9 items-center justify-center rounded-full bg-white/20 text-white hover:bg-white/40 transition-colors cursor-pointer"
            onClick={() => setPreviewUrl(null)}
            aria-label="关闭预览"
          >
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-5 h-5">
              <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z" />
            </svg>
          </button>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {attachments.map((att, i) =>
          att.type?.startsWith("image/") ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={i}
              src={att.url}
              alt={att.name}
              title="点击查看大图"
              className="h-20 w-20 rounded-lg object-cover cursor-pointer border border-gray-200 hover:opacity-90 transition-opacity shadow-sm"
              onClick={() => setPreviewUrl(att.url)}
            />
          ) : (
            <a
              key={i}
              href={att.url}
              download={att.name}
              title={att.name}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-gray-50 px-3 py-2 text-xs text-gray-700 hover:bg-gray-100 transition-colors max-w-[200px]"
              onClick={(e) => e.stopPropagation()}
            >
              <svg className="h-4 w-4 shrink-0 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
              </svg>
              <span className="truncate">{att.name}</span>
            </a>
          )
        )}
      </div>
    </>
  );
}

// ─── Main drawer ──────────────────────────────────────────────────────────────
export function NodeDrawer({ node, rawNodes, open, onClose, onRefresh }: NodeDrawerProps) {
  const summary = useMemo(() => {
    if (!node) return null;

    const childrenMap: Record<number, any[]> = {};
    rawNodes.forEach((n) => {
      if (n.parentId != null) {
        if (!childrenMap[n.parentId]) childrenMap[n.parentId] = [];
        childrenMap[n.parentId].push(n);
      }
    });

    function countDesc(id: number): { nodeCount: number; taskCount: number; doneCount: number } {
      const children = childrenMap[id] ?? [];
      let nodeCount = 0, taskCount = 0, doneCount = 0;
      for (const c of children) {
        if (c.type === "custom") {
          nodeCount++;
          if (c.taskId) { taskCount++; if (c.task?.status === "done") doneCount++; }
        }
        const sub = countDesc(c.id);
        nodeCount += sub.nodeCount; taskCount += sub.taskCount; doneCount += sub.doneCount;
      }
      return { nodeCount, taskCount, doneCount };
    }

    const isYearly = rawNodes.some((n) => n.type === "quarter" || n.type === "month");

    if (node.type === "root") {
      // 非年度导图：收集直接子节点列表
      const directChildren = (childrenMap[node.id] ?? []).sort((a: any, b: any) => a.order - b.order);
      return { kind: "root" as const, isYearly, directChildren, ...countDesc(node.id) };
    }
    if (node.type === "quarter") {
      const siblings = rawNodes.filter((n) => n.parentId === node.parentId);
      const months = siblings
        .filter((n) => n.type === "month" && n.order >= node.order * 3 && n.order <= node.order * 3 + 2)
        .sort((a, b) => a.order - b.order);
      let nodeCount = 0, taskCount = 0, doneCount = 0;
      for (const m of months) {
        const sub = countDesc(m.id);
        nodeCount += sub.nodeCount; taskCount += sub.taskCount; doneCount += sub.doneCount;
      }
      return { kind: "quarter" as const, months, nodeCount, taskCount, doneCount };
    }
    if (node.type === "month") {
      const children = (childrenMap[node.id] ?? []).sort((a, b) => a.order - b.order);
      return { kind: "month" as const, children, ...countDesc(node.id) };
    }
    if (node.type === "custom") {
      return { kind: "custom" as const, task: node.task ?? null };
    }
    return null;
  }, [node, rawNodes]);

  if (!open || !node) return null;

  const pct = (done: number, total: number) => total > 0 ? Math.round(done / total * 100) : 0;

  // 解析节点级附件（优先 attachments，向后兼容 imageUrl）
  const nodeAttachments: { url: string; name: string; type: string }[] = (() => {
    if (node.attachments) {
      try { return JSON.parse(node.attachments); } catch { return []; }
    }
    if (node.imageUrl) {
      return [{ url: node.imageUrl, name: "附图", type: "image/jpeg" }];
    }
    return [];
  })();

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/10" onClick={onClose} />

      <div className="fixed right-0 top-0 z-50 flex h-full w-[500px] flex-col bg-white shadow-2xl border-l border-gray-200">

        {/* 标题栏 */}
        <div className="flex items-center gap-2 border-b border-gray-200 px-5 py-3.5">
          <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${TYPE_BADGE[node.type]}`}>
            {TYPE_LABEL[node.type] ?? node.type}
          </span>
          <h2 className="flex-1 truncate text-sm font-semibold text-gray-900">{node.title}</h2>
          <button onClick={onClose} className="shrink-0 text-lg leading-none text-gray-400 hover:text-gray-600">✕</button>
        </div>

        {/* 内容区 —— 仅非 custom-task 节点使用此滚动容器 */}
        {!(summary?.kind === "custom" && summary.task) && (
          <div className="flex-1 overflow-y-auto p-5 space-y-5">

            {/* 基础元信息 */}
            <div className="rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-500 space-y-1">
              <div>年份：{node.year}</div>
              <div>创建时间：{new Date(node.createdAt).toLocaleString("zh-CN")}</div>
            </div>

          {/* ── 根节点 ── */}
          {summary?.kind === "root" && summary.isYearly && (
            <div className="space-y-3">
              <p className="text-sm font-medium text-gray-700">年度概览</p>
              <div className="grid grid-cols-3 gap-2 rounded-lg bg-blue-50 p-3">
                <StatCard value={summary.nodeCount} label="计划节点" />
                <StatCard value={summary.taskCount} label="关联任务" color="text-indigo-600" />
                <StatCard value={summary.doneCount} label="已完成"   color="text-green-600" />
              </div>
              {summary.taskCount > 0 && (
                <div>
                  <div className="mb-1 flex justify-between text-xs text-gray-500">
                    <span>整体完成率</span><span>{pct(summary.doneCount, summary.taskCount)}%</span>
                  </div>
                  <ProgressBar value={pct(summary.doneCount, summary.taskCount)} />
                </div>
              )}
            </div>
          )}

          {summary?.kind === "root" && !summary.isYearly && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-gray-700">导图概览</p>
                <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs text-blue-700">
                  {summary.directChildren.length} 个子节点
                </span>
              </div>
              {summary.directChildren.length === 0 ? (
                <p className="py-6 text-center text-sm text-gray-400">暂无子节点，右键可添加</p>
              ) : (
                <div className="space-y-1.5">
                  {summary.directChildren.map((c: any) => (
                    <div key={c.id} className="flex items-center gap-2 rounded-lg bg-gray-50 px-3 py-2">
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-blue-400" />
                      <span className="flex-1 truncate text-sm text-gray-700">{c.title || <span className="italic text-gray-400">（无标题）</span>}</span>
                      {c.taskId && (
                        <span className="shrink-0 rounded-full bg-green-100 px-1.5 py-0.5 text-xs text-green-700">已转任务</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {summary.taskCount > 0 && (
                <div className="rounded-lg bg-green-50 p-3 space-y-2">
                  <p className="text-xs font-medium text-green-700">任务进度</p>
                  <div className="flex justify-between text-xs text-gray-500">
                    <span>{summary.taskCount} 个任务</span><span>{summary.doneCount} 个完成</span>
                  </div>
                  <ProgressBar value={pct(summary.doneCount, summary.taskCount)} />
                </div>
              )}
              {summary.taskCount === 0 && summary.nodeCount > 0 && (
                <div className="rounded-lg bg-gray-50 p-3 text-center text-xs text-gray-400">
                  共 {summary.nodeCount} 个节点，暂无关联任务
                </div>
              )}
            </div>
          )}

          {/* ── 季度节点 ── */}
          {summary?.kind === "quarter" && (
            <div className="space-y-3">
              <p className="text-sm font-medium text-gray-700">包含月份</p>
              <div className="flex gap-1.5 flex-wrap">
                {summary.months.map((m: any) => (
                  <span key={m.id} className="rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-medium text-blue-700">{m.title}</span>
                ))}
              </div>
              <div className="grid grid-cols-3 gap-2 rounded-lg bg-indigo-50 p-3">
                <StatCard value={summary.nodeCount} label="计划节点" />
                <StatCard value={summary.taskCount} label="关联任务" color="text-indigo-600" />
                <StatCard value={summary.doneCount} label="已完成"   color="text-green-600" />
              </div>
              {summary.taskCount > 0 && (
                <div>
                  <div className="mb-1 flex justify-between text-xs text-gray-500">
                    <span>季度完成率</span><span>{pct(summary.doneCount, summary.taskCount)}%</span>
                  </div>
                  <ProgressBar value={pct(summary.doneCount, summary.taskCount)} />
                </div>
              )}
            </div>
          )}

          {/* ── 月份节点 ── */}
          {summary?.kind === "month" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-gray-700">计划节点</p>
                <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs text-blue-700">{summary.children.length} 个</span>
              </div>
              {summary.children.length === 0 ? (
                <p className="py-6 text-center text-sm text-gray-400">暂无计划节点，右键可添加</p>
              ) : (
                <div className="space-y-1.5">
                  {summary.children.map((c: any) => (
                    <div key={c.id} className="flex items-center gap-2 rounded-lg bg-gray-50 px-3 py-2">
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-blue-400" />
                      <span className="flex-1 truncate text-sm text-gray-700">{c.title}</span>
                      {c.taskId && <span className="shrink-0 rounded-full bg-green-100 px-1.5 py-0.5 text-xs text-green-700">已转任务</span>}
                    </div>
                  ))}
                </div>
              )}
              {summary.taskCount > 0 && (
                <div className="rounded-lg bg-green-50 p-3 space-y-2">
                  <p className="text-xs font-medium text-green-700">任务进度</p>
                  <div className="flex justify-between text-xs text-gray-500">
                    <span>{summary.taskCount} 个任务</span><span>{summary.doneCount} 个完成</span>
                  </div>
                  <ProgressBar value={pct(summary.doneCount, summary.taskCount)} />
                </div>
              )}
            </div>
          )}

          {/* ── 自定义节点（无任务） ── */}
          {summary?.kind === "custom" && !summary.task && (
            <div className="space-y-4">
              {/* 节点附件 */}
              {nodeAttachments.length > 0 && (
                <div className="space-y-2">
                  <p className="text-sm font-medium text-gray-700">附件</p>
                  <NodeAttachments attachments={nodeAttachments} />
                </div>
              )}
              <div className="space-y-2">
                <p className="text-sm font-medium text-gray-700">关联任务</p>
                <p className="py-6 text-center text-sm text-gray-400">暂未关联任务，右键可转为任务</p>
              </div>
            </div>
          )}
        </div>
        )}

        {/* ── 自定义节点（有任务）—— 独占 flex-1，底部操作栏固定 ── */}
        {summary?.kind === "custom" && summary.task && (
          <div className="flex-1 overflow-hidden flex flex-col">
            {/* 节点附件（有则展示，置于任务面板上方） */}
            {nodeAttachments.length > 0 && (
              <div className="shrink-0 border-b border-gray-100 px-5 py-3 space-y-2">
                <p className="text-xs font-medium text-gray-500">节点附件</p>
                <NodeAttachments attachments={nodeAttachments} />
              </div>
            )}
            <div className="flex-1 overflow-hidden p-5 pt-3">
              <TaskEditPanel task={summary.task} nodeId={node.id} onSaved={onRefresh} onClose={onClose} onRefresh={onRefresh} />
            </div>
          </div>
        )}

      </div>

    </>
  );
}
