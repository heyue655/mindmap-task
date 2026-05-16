"use client";
import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import api from "@/lib/api";
import { useAuthStore } from "@/store/auth";
import { toast } from "@/store/toast";

// ── shared constants ──────────────────────────────────────────────────────────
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
const STATUS_COLOR: Record<string, string> = {
  pending:     "bg-gray-100 text-gray-600",
  in_progress: "bg-blue-100 text-blue-700",
  paused:      "bg-amber-100 text-amber-700",
  done:        "bg-green-100 text-green-700",
};
const PRIORITY_COLOR: Record<string, string> = {
  low:    "bg-gray-100 text-gray-500",
  medium: "bg-blue-100 text-blue-600",
  high:   "bg-orange-100 text-orange-600",
  urgent: "bg-red-100 text-red-600",
};

const inputClass = "w-full rounded-lg border border-gray-200 px-2.5 py-1.5 text-sm outline-none focus:border-blue-500 bg-white";

interface TaskDetailDrawerProps {
  taskId: number | null;
  onClose: () => void;
  /** Called after the watcher unfollows from inside the drawer */
  onUnfollowed?: (taskId: number) => void;
  /** When true, hides the feedback submit form (e.g. opened from 我的关注) */
  disableFeedback?: boolean;
  /**
   * ISO 时间字符串；在此时间之后的反馈条目将显示红色 NEW 标签。
   * 通常传入用户上次查看关注页面的时间。
   */
  newFeedbackSince?: string;
  /**
   * 加载完反馈后回调，告知调用方该任务有多少条未读反馈。
   * (taskId, unreadCount) => void
   */
  onAlertSeen?: (taskId: number, unreadCount: number) => void;
}

export function TaskDetailDrawer({ taskId, onClose, onUnfollowed, disableFeedback, newFeedbackSince, onAlertSeen }: TaskDetailDrawerProps) {
  const currentUser = useAuthStore((s) => s.user);
  const [task, setTask]             = useState<any>(null);
  const [loading, setLoading]       = useState(false);
  const [collaborators, setCollaborators] = useState<any[]>([]);
  const [allUsers, setAllUsers]     = useState<any[]>([]);
  const [feedback, setFeedback]     = useState<any[]>([]);

  // form (editable if creator/assignee)
  const [form, setForm] = useState({
    status: "pending", priority: "medium", progress: 0,
    startDate: "", endDate: "", description: "", title: "",
  });
  const [saveState, setSaveState] = useState<"idle"|"saving"|"saved"|"error">("idle");
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isFirstRender = useRef(true);

  // collab
  const [collabSaving, setCollabSaving] = useState(false);
  const [collabInput, setCollabInput] = useState("");
  const [collabDropdownOpen, setCollabDropdownOpen] = useState(false);
  const [collabHighlight, setCollabHighlight] = useState(0);
  const collabInputRef = useRef<HTMLInputElement>(null);

  // assignees (multi-select, same pattern as collab)
  const [assignees, setAssignees] = useState<any[]>([]);
  const [assigneeSaving, setAssigneeSaving] = useState(false);
  const [assigneeInput, setAssigneeInput] = useState("");
  const [assigneeDropdownOpen, setAssigneeDropdownOpen] = useState(false);
  const [assigneeHighlight, setAssigneeHighlight] = useState(0);
  const assigneeInputRef = useRef<HTMLInputElement>(null);

  // feedback submit
  const [fbContent, setFbContent] = useState("");
  const [fbSubmitting, setFbSubmitting] = useState(false);
  const [fbAttachments, setFbAttachments] = useState<{url:string;name:string;type:string}[]>([]);
  const [fbUploading, setFbUploading] = useState(false);
  const fbFileRef = useRef<HTMLInputElement>(null);
  // 图片预览
  const [previewUrl, setPreviewUrl] = useState<string|null>(null);

  // follow state
  const [isWatched, setIsWatched]   = useState(true); // assumed true since opened from follows page
  const [watchBusy, setWatchBusy]   = useState(false);

  // share / delete
  const [shareMsg, setShareMsg]         = useState("");
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleting, setDeleting]         = useState(false);

  // ── permissions ──────────────────────────────────────────────────────────────
  const isCreator = !!(currentUser && task && Number(task.creatorId) === Number(currentUser.id));
  console.log("[TaskDetailDrawer] permission", {
    taskId: task?.id,
    creatorId: task?.creatorId, creatorIdType: typeof task?.creatorId,
    currentUserId: currentUser?.id, currentUserIdType: typeof currentUser?.id,
    isCreator,
  });

  const canEdit = !!(currentUser && task && (
    Number(task.creatorId) === Number(currentUser.id) ||
    task.assigneeId === currentUser.id ||
    (task.assignees && task.assignees.some((a: any) => a.userId === currentUser.id))
  ));

  const canFeedback = !!(currentUser && task && (
    Number(task.creatorId) === Number(currentUser.id) ||
    task.assigneeId === currentUser.id ||
    (task.assignees && task.assignees.some((a: any) => a.userId === currentUser.id)) ||
    collaborators.some((c: any) => c.userId === currentUser.id)
  ));

  // ── fetch on taskId change ────────────────────────────────────────────────────
  useEffect(() => {
    if (!taskId) return;
    setLoading(true);
    setTask(null);
    setCollaborators([]);
    setFeedback([]);
    setFbContent("");
    isFirstRender.current = true;

    Promise.all([
      api.get(`/tasks/${taskId}`),
      api.get(`/tasks/${taskId}/collaborators`),
      api.get(`/tasks/${taskId}/feedback`),
      api.get("/users"),
    ]).then(([tRes, cRes, fRes, uRes]) => {
      const t = tRes.data.data;
      setTask(t);
      setAssignees(t.assignees ?? []);
      setForm({
        title:       t.title       ?? "",
        status:      t.status      ?? "pending",
        priority:    t.priority    ?? "medium",
        progress:    t.progress    ?? 0,
        startDate:   t.startDate   ? t.startDate.slice(0, 10) : "",
        endDate:     t.endDate     ? t.endDate.slice(0, 10)   : "",
        description: t.description ?? "",
      });
      setCollaborators(cRes.data.data ?? []);
      const loadedFeedback = fRes.data.data ?? [];
      setFeedback(loadedFeedback);
      setAllUsers(uRes.data.data ?? []);

      // 通知调用方：此任务有多少条未读反馈
      if (onAlertSeen) {
        const unreadCount = newFeedbackSince
          ? loadedFeedback.filter((fb: any) => new Date(fb.createdAt) > new Date(newFeedbackSince)).length
          : 0;
        onAlertSeen(taskId, unreadCount);
      }
    }).catch(() => {}).finally(() => setLoading(false));
  }, [taskId]);

  // ── auto-save ──────────────────────────────────────────────────────────────
  useEffect(() => {
    if (isFirstRender.current) { isFirstRender.current = false; return; }
    if (!canEdit || !task) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    setSaveState("saving");
    debounceRef.current = setTimeout(async () => {
      try {
        await api.patch(`/tasks/${task.id}`, {
          title: form.title || undefined,
          status: form.status, priority: form.priority,
          progress: Number(form.progress),
          startDate: form.startDate || null,
          endDate:   form.endDate   || null,
          description: form.description || null,
        });
        setSaveState("saved");
        setTimeout(() => setSaveState("idle"), 1800);
      } catch {
        setSaveState("error");
        setTimeout(() => setSaveState("idle"), 2500);
      }
    }, 600);
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current); };
  }, [form]);

  // ── progress ↔ status sync ────────────────────────────────────────────────
  const update = useCallback((patch: Partial<typeof form>) => {
    setForm((prev) => {
      const next = { ...prev, ...patch };
      if ("progress" in patch) {
        const p = Number(patch.progress);
        if (p === 100) next.status = "done";
        else if (p > 0 && prev.status === "pending") next.status = "in_progress";
      }
      if ("status" in patch) {
        if (patch.status === "done" && next.progress < 100) next.progress = 100;
        if (patch.status === "pending") next.progress = 0;
      }
      return next;
    });
  }, []);

  // ── assignees ──────────────────────────────────────────────────────────────
  const assigneeSuggestions = useMemo(() => {
    const q = assigneeInput.trim().toLowerCase();
    if (!q) return [];
    const addedIds = assignees.map((a: any) => a.userId);
    return allUsers.filter((u: any) =>
      !addedIds.includes(u.id) && (
        u.name?.toLowerCase().includes(q) ||
        u.employeeId?.toLowerCase().includes(q) ||
        u.email?.toLowerCase().includes(q)
      )
    ).slice(0, 8);
  }, [assigneeInput, allUsers, assignees]);

  async function saveAssignees(newIds: number[]) {
    setAssigneeSaving(true);
    try {
      const r = await api.post(`/tasks/${task.id}/assignees`, { userIds: newIds });
      setAssignees(r.data.data ?? []);
    } catch {} finally { setAssigneeSaving(false); }
  }

  async function addAssignee(user: any) {
    if (assignees.some((a: any) => a.userId === user.id)) return;
    setAssigneeInput(""); setAssigneeDropdownOpen(false); setAssigneeHighlight(0);
    await saveAssignees([...assignees.map((a: any) => a.userId), user.id]);
  }

  async function removeAssignee(uid: number) {
    await saveAssignees(assignees.filter((a: any) => a.userId !== uid).map((a: any) => a.userId));
  }

  // ── collaborators ─────────────────────────────────────────────────────────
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

  async function saveCollaborators(newIds: number[]) {
    setCollabSaving(true);
    try {
      const r = await api.post(`/tasks/${task.id}/collaborators`, { userIds: newIds });
      setCollaborators(r.data.data ?? []);
    } catch {} finally { setCollabSaving(false); }
  }

  async function addCollab(user: any) {
    if (collaborators.some((c: any) => c.userId === user.id)) return;
    setCollabInput(""); setCollabDropdownOpen(false); setCollabHighlight(0);
    await saveCollaborators([...collaborators.map((c: any) => c.userId), user.id]);
  }

  async function removeCollab(userId: number) {
    await saveCollaborators(collaborators.filter((c: any) => c.userId !== userId).map((c: any) => c.userId));
  }

  // ── feedback ──────────────────────────────────────────────────────────────
  async function handleAttachmentSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setFbUploading(true);
    try {
      const uploaded: {url:string;name:string;type:string}[] = [];
      for (const file of Array.from(files)) {
        const fd = new FormData();
        fd.append("file", file);
        const r = await api.post("/upload/attachment", fd);
        uploaded.push(r.data.data);
      }
      setFbAttachments((prev) => [...prev, ...uploaded]);
    } catch {} finally {
      setFbUploading(false);
      if (fbFileRef.current) fbFileRef.current.value = "";
    }
  }

  async function submitFeedback() {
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
    } catch {} finally { setFbSubmitting(false); }
  }

  // ── follow / unfollow ────────────────────────────────────────────────────
  async function handleToggleFollow() {
    if (!task) return;
    setWatchBusy(true);
    try {
      if (isWatched) {
        await api.delete(`/tasks/${task.id}/follow`);
        setIsWatched(false);
        onUnfollowed?.(task.id);
      } else {
        await api.post(`/tasks/${task.id}/follow`);
        setIsWatched(true);
      }
    } catch {} finally { setWatchBusy(false); }
  }

  // ── share ─────────────────────────────────────────────────────────────────
  async function handleShare() {
    if (!task) return;
    const lines = [
      `【任务】${task.title}`,
      task.description ? `描述：${task.description}` : null,
      `状态：${STATUS_OPTIONS.find(o=>o.value===form.status)?.label}　优先级：${PRIORITY_OPTIONS.find(o=>o.value===form.priority)?.label}　进度：${form.progress}%`,
      task.assignee ? `负责人：${task.assignee.name}` : null,
      (form.startDate || form.endDate) ? `时间：${form.startDate||"—"} → ${form.endDate||"—"}` : null,
    ].filter(Boolean).join("\n");
    try { await navigator.clipboard.writeText(lines); setShareMsg("已复制"); }
    catch { setShareMsg("复制失败"); }
    setTimeout(() => setShareMsg(""), 2000);
  }

  // ── delete ────────────────────────────────────────────────────────────────
  async function handleDelete() {
    console.log("[TaskDetailDrawer] handleDelete called", {
      taskId: task?.id,
      creatorId: task?.creatorId, creatorIdType: typeof task?.creatorId,
      currentUserId: currentUser?.id, currentUserIdType: typeof currentUser?.id,
      isCreator,
    });
    if (!isCreator) {
      const creatorName = (task as any)?.creator?.name ?? "任务创建人";
      toast.error(`您无权删除该任务，请联系「${creatorName}」删除`);
      return;
    }
    if (!deleteDialogOpen) {
      setDeleteDialogOpen(true);
      setTimeout(() => setDeleteDialogOpen(false), 3000);
      return;
    }
    setDeleting(true);
    try {
      await api.delete(`/tasks/${task.id}`);
      onUnfollowed?.(task.id);
      setDeleteDialogOpen(false);
      onClose();
    } catch (e: any) {
      toast.error(e?.response?.data?.error?.message ?? "删除失败，请重试");
    } finally {
      setDeleting(false);
    }
  }

  // 已接受的负责人姓名（用于删除提示）
  const acceptedAssigneeNames: string[] = task
    ? (task.assignees ?? [])
        .filter((a: any) => a.acceptStatus === "accepted")
        .map((a: any) => a.user?.name ?? "未知")
    : [];

  const isOverdue = !!(task?.endDate && task.endDate.slice(0, 10) < new Date().toISOString().slice(0, 10) && task.status !== "done");

  // ── render ────────────────────────────────────────────────────────────────
  const open = taskId !== null;

  return (
    <>
      {/* backdrop */}
      {open && <div className="fixed inset-0 z-40 bg-black/10" onClick={onClose} />}

      {/* drawer */}
      <div className={`fixed right-0 top-0 z-50 flex h-full w-[500px] flex-col bg-white shadow-2xl border-l border-gray-200 transition-transform duration-200 ${open ? "translate-x-0" : "translate-x-full"}`}>

        {/* header */}
        <div className="flex items-center gap-2 border-b border-gray-200 px-5 py-3.5 shrink-0">
          <span className="rounded-full bg-purple-100 px-2.5 py-0.5 text-xs font-medium text-purple-700">关注任务</span>
          <h2 className="flex-1 truncate text-sm font-semibold text-gray-900">{task?.title ?? "加载中…"}</h2>
          <button onClick={onClose} className="shrink-0 text-lg leading-none text-gray-400 hover:text-gray-600">✕</button>
        </div>

        {loading ? (
          <div className="flex-1 flex items-center justify-center text-gray-400 text-sm">加载中…</div>
        ) : !task ? (
          <div className="flex-1 flex items-center justify-center text-gray-400 text-sm">任务不存在</div>
        ) : (
          <div className="flex flex-col flex-1 overflow-hidden">
            {/* scrollable body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">

              {/* title + description + save state */}
              <div className={`rounded-xl px-4 py-3 ${isOverdue ? "bg-red-50 border border-red-100" : "bg-gray-50"}`}>
                <div className="flex items-start justify-between gap-2">
                  {canEdit ? (
                    <input
                      type="text"
                      value={form.title}
                      onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                      className={`flex-1 bg-transparent text-sm font-semibold leading-snug outline-none border-b border-transparent focus:border-blue-400 transition-colors ${isOverdue ? "text-red-700" : "text-gray-800"}`}
                      placeholder="任务标题"
                    />
                  ) : (
                    <p className={`text-sm font-semibold leading-snug ${isOverdue ? "text-red-700" : "text-gray-800"}`}>{task.title}</p>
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
                  form.description
                    ? <p className="mt-1.5 text-xs text-gray-500 leading-relaxed whitespace-pre-wrap">{form.description}</p>
                    : <p className="mt-1.5 text-xs text-gray-400">暂无描述</p>
                )}
                {isOverdue && (
                  <span className="mt-2 inline-block text-xs bg-red-100 text-red-600 px-2 py-0.5 rounded-full font-medium">已逾期</span>
                )}
              </div>

              {/* meta badges row */}
              <div className="flex items-center gap-2 flex-wrap">
                <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${STATUS_COLOR[form.status]}`}>
                  {STATUS_OPTIONS.find(o=>o.value===form.status)?.label}
                </span>
                <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${PRIORITY_COLOR[form.priority]}`}>
                  {PRIORITY_OPTIONS.find(o=>o.value===form.priority)?.label} 优先级
                </span>
                {assignees.length > 0 ? (
                  assignees.map((a: any) => (
                    <span key={a.userId} className="text-xs bg-blue-50 text-blue-700 px-2 py-0.5 rounded-full">
                      负责人：{a.user?.name ?? a.userId}
                    </span>
                  ))
                ) : task?.assignee ? (
                  <span className="text-xs bg-blue-50 text-blue-700 px-2 py-0.5 rounded-full">负责人：{task.assignee.name}</span>
                ) : null}
                {task.creator && (
                  <span className="text-xs bg-gray-100 text-gray-500 px-2 py-0.5 rounded-full">创建人：{task.creator.name}</span>
                )}
              </div>

              {/* status + priority (editable if canEdit) */}
              {canEdit && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-gray-600">状态</label>
                    <select value={form.status} onChange={(e)=>update({status:e.target.value})} className={inputClass}>
                      {STATUS_OPTIONS.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-gray-600">优先级</label>
                    <select value={form.priority} onChange={(e)=>update({priority:e.target.value})} className={inputClass}>
                      {PRIORITY_OPTIONS.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </div>
                </div>
              )}

              {/* progress */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label className="text-xs font-medium text-gray-600">进度</label>
                  <span className="text-sm font-bold text-blue-600">{form.progress}%</span>
                </div>
                <div className="relative">
                  <div className="h-2 w-full rounded-full bg-gray-200">
                    <div
                      className={`h-full rounded-full transition-all ${form.status==="done"?"bg-green-500":isOverdue?"bg-red-400":"bg-blue-500"}`}
                      style={{ width: `${form.progress}%` }}
                    />
                  </div>
                  {canEdit && (
                    <input
                      type="range" min={0} max={100} step={5}
                      value={form.progress}
                      onChange={(e)=>update({progress:Number(e.target.value)})}
                      className="absolute inset-0 w-full opacity-0 cursor-pointer h-2"
                    />
                  )}
                </div>
                {canEdit && (
                  <div className="mt-1 flex justify-between text-[10px] text-gray-400">
                    <span>0%</span><span>50%</span><span>100%</span>
                  </div>
                )}
              </div>

              {/* dates */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-600">开始时间</label>
                  {canEdit
                    ? <input type="date" value={form.startDate} onChange={(e)=>update({startDate:e.target.value})} className={inputClass} />
                    : <p className="text-sm text-gray-700 px-2.5 py-1.5 bg-gray-50 rounded-lg">{form.startDate || "—"}</p>
                  }
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-600">截止时间</label>
                  {canEdit
                    ? <input type="date" value={form.endDate} onChange={(e)=>update({endDate:e.target.value})} className={inputClass} />
                    : <p className={`text-sm px-2.5 py-1.5 rounded-lg ${isOverdue ? "bg-red-50 text-red-600 font-medium" : "text-gray-700 bg-gray-50"}`}>{form.endDate || "—"}</p>
                  }
                </div>
              </div>

              {/* ── 负责人（多选，与协作人同款 tag 输入）──────────────────────── */}
              <div className="border-t border-gray-100 pt-4">
                <p className="mb-2 text-sm font-medium text-gray-700">负责人</p>

                {assignees.length === 0 && !isCreator ? (
                  <p className="text-xs text-gray-400">暂无负责人</p>
                ) : (
                  <div
                    className={`flex flex-wrap gap-1.5 rounded-lg border px-2 py-1.5 min-h-[36px] ${isCreator ? "border-gray-300 focus-within:border-blue-400 cursor-text" : "border-gray-100 bg-gray-50"}`}
                    onClick={() => isCreator && assigneeInputRef.current?.focus()}
                  >
                    {assignees.map((a: any) => (
                      <span key={a.userId} className="inline-flex items-center gap-1 rounded-md bg-blue-100 px-2 py-0.5 text-xs text-blue-700 font-medium">
                        {a.user?.name ?? a.userId}
                        {isCreator && (
                          <button type="button" onClick={(e) => { e.stopPropagation(); removeAssignee(a.userId); }} className="ml-0.5 text-blue-400 hover:text-blue-700 leading-none">×</button>
                        )}
                      </span>
                    ))}
                    {isCreator && (
                      <input
                        ref={assigneeInputRef}
                        type="text"
                        value={assigneeInput}
                        onChange={(e) => { setAssigneeInput(e.target.value); setAssigneeDropdownOpen(true); setAssigneeHighlight(0); }}
                        onFocus={() => { if (assigneeInput) setAssigneeDropdownOpen(true); }}
                        onBlur={() => setTimeout(() => setAssigneeDropdownOpen(false), 150)}
                        onKeyDown={(e) => {
                          if (e.key === "ArrowDown") { e.preventDefault(); setAssigneeHighlight(h => Math.min(h + 1, assigneeSuggestions.length - 1)); }
                          else if (e.key === "ArrowUp") { e.preventDefault(); setAssigneeHighlight(h => Math.max(h - 1, 0)); }
                          else if (e.key === "Enter" && assigneeDropdownOpen && assigneeSuggestions[assigneeHighlight]) { e.preventDefault(); addAssignee(assigneeSuggestions[assigneeHighlight]); }
                          else if (e.key === "Backspace" && !assigneeInput && assignees.length > 0) { removeAssignee(assignees[assignees.length - 1].userId); }
                        }}
                        placeholder={assignees.length === 0 ? "搜索姓名或工号…" : ""}
                        className="flex-1 min-w-[100px] bg-transparent text-xs outline-none py-0.5 placeholder-gray-400"
                      />
                    )}
                    {assigneeSaving && <span className="self-center text-[10px] text-gray-400">保存中…</span>}
                  </div>
                )}

                {assigneeDropdownOpen && assigneeSuggestions.length > 0 && (
                  <div className="relative">
                    <div className="absolute z-50 w-full mt-1 rounded-lg border border-gray-200 bg-white shadow-lg overflow-hidden">
                      {assigneeSuggestions.map((u: any, idx: number) => (
                        <div
                          key={u.id}
                          onMouseDown={() => addAssignee(u)}
                          className={`flex items-center gap-2 px-3 py-2 cursor-pointer text-xs ${idx === assigneeHighlight ? "bg-blue-50 text-blue-700" : "text-gray-700 hover:bg-gray-50"}`}
                        >
                          <span className="font-medium">{u.name}</span>
                          <span className="text-gray-400">{u.employeeId}</span>
                          {u.department?.name && <span className="ml-auto text-gray-400">{u.department.name}</span>}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* ── 协作人 ──────────────────────────────────────────────────────── */}
              <div className="border-t border-gray-100 pt-4">
                <p className="mb-2 text-sm font-medium text-gray-700">协作人</p>

                {collaborators.length === 0 && !canEdit ? (
                  <p className="text-xs text-gray-400">暂无协作人</p>
                ) : (
                  <div
                    className={`flex flex-wrap gap-1.5 rounded-lg border px-2 py-1.5 min-h-[36px] ${canEdit ? "border-gray-300 focus-within:border-indigo-400 cursor-text" : "border-gray-100 bg-gray-50"}`}
                    onClick={() => canEdit && collabInputRef.current?.focus()}
                  >
                    {collaborators.map((c: any) => (
                      <span key={c.userId} className="inline-flex items-center gap-1 rounded-md bg-indigo-100 px-2 py-0.5 text-xs text-indigo-700 font-medium">
                        {c.user?.name ?? c.userId}
                        {canEdit && (
                          <button type="button" onClick={(e)=>{e.stopPropagation();removeCollab(c.userId);}} className="ml-0.5 text-indigo-400 hover:text-indigo-700 leading-none">×</button>
                        )}
                      </span>
                    ))}
                    {canEdit && (
                      <input
                        ref={collabInputRef}
                        type="text"
                        value={collabInput}
                        onChange={(e)=>{setCollabInput(e.target.value);setCollabDropdownOpen(true);setCollabHighlight(0);}}
                        onFocus={()=>{if(collabInput)setCollabDropdownOpen(true);}}
                        onBlur={()=>setTimeout(()=>setCollabDropdownOpen(false),150)}
                        onKeyDown={(e)=>{
                          if(e.key==="ArrowDown"){e.preventDefault();setCollabHighlight(h=>Math.min(h+1,collabSuggestions.length-1));}
                          else if(e.key==="ArrowUp"){e.preventDefault();setCollabHighlight(h=>Math.max(h-1,0));}
                          else if(e.key==="Enter"&&collabDropdownOpen&&collabSuggestions[collabHighlight]){e.preventDefault();addCollab(collabSuggestions[collabHighlight]);}
                          else if(e.key==="Backspace"&&!collabInput&&collaborators.length>0){removeCollab(collaborators[collaborators.length-1].userId);}
                        }}
                        placeholder={collaborators.length===0?"搜索姓名或工号…":""}
                        className="flex-1 min-w-[100px] bg-transparent text-xs outline-none py-0.5 placeholder-gray-400"
                      />
                    )}
                    {collabSaving && <span className="self-center text-[10px] text-gray-400">保存中…</span>}
                  </div>
                )}

                {collabDropdownOpen && collabSuggestions.length > 0 && (
                  <div className="relative">
                    <div className="absolute z-50 w-full mt-1 rounded-lg border border-gray-200 bg-white shadow-lg overflow-hidden">
                      {collabSuggestions.map((u: any, idx: number) => (
                        <div
                          key={u.id}
                          onMouseDown={()=>addCollab(u)}
                          className={`flex items-center gap-2 px-3 py-2 cursor-pointer text-xs ${idx===collabHighlight?"bg-indigo-50 text-indigo-700":"text-gray-700 hover:bg-gray-50"}`}
                        >
                          <span className="font-medium">{u.name}</span>
                          <span className="text-gray-400">{u.employeeId}</span>
                          {u.department?.name && <span className="ml-auto text-gray-400">{u.department.name}</span>}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* ── 时间轴反馈日志 ──────────────────────────────────────────────── */}
              <div className="border-t border-gray-100 pt-4">
                <p className="mb-3 text-sm font-medium text-gray-700">时间轴 · 反馈日志</p>

                {feedback.length === 0 ? (
                  <p className="mb-3 text-xs text-gray-400 text-center py-4">暂无反馈记录</p>
                ) : (
                  <div className="mb-4 relative">
                    {/* vertical line */}
                    <div className="absolute left-[7px] top-2 bottom-2 w-px bg-gray-200" />
                    {feedback.slice().reverse().map((fb: any) => {
                      const isNew = newFeedbackSince
                        ? new Date(fb.createdAt) > new Date(newFeedbackSince)
                        : false;
                      return (
                      <div key={fb.id} className="relative flex gap-3 pb-4">
                        <div className={`mt-0.5 h-3.5 w-3.5 shrink-0 rounded-full border-2 border-white ring-2 z-10 ${
                          fb.user?.id === task.assigneeId ? "bg-blue-500 ring-blue-300" :
                          fb.user?.id === task.creatorId  ? "bg-gray-400 ring-gray-200" :
                          "bg-indigo-400 ring-indigo-200"
                        }`} />
                        <div className={`flex-1 min-w-0 rounded-lg px-3 py-2 ${isNew ? "bg-red-50 ring-1 ring-red-200" : "bg-gray-50"}`}>
                          <div className="flex items-baseline gap-2 flex-wrap">
                            <span className="text-xs font-semibold text-gray-800">{fb.user?.name ?? "未知"}</span>
                            {fb.user?.id === task.assigneeId && (
                              <span className="rounded-full bg-blue-100 px-1.5 py-0.5 text-[10px] text-blue-700">负责人</span>
                            )}
                            {fb.user?.id === task.creatorId && (
                              <span className="rounded-full bg-gray-200 px-1.5 py-0.5 text-[10px] text-gray-600">创建人</span>
                            )}
                            {collaborators.some((c:any)=>c.userId===fb.user?.id) &&
                             fb.user?.id !== task.assigneeId && fb.user?.id !== task.creatorId && (
                              <span className="rounded-full bg-indigo-100 px-1.5 py-0.5 text-[10px] text-indigo-600">协作人</span>
                            )}
                            {/* NEW 标签：上次查看后新增的反馈 */}
                            {isNew && (
                              <span className="rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-bold text-white animate-pulse">NEW</span>
                            )}
                            <span className="text-[10px] text-gray-400 ml-auto">
                              {new Date(fb.createdAt).toLocaleString("zh-CN",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"})}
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
                      );
                    })}
                  </div>
                )}

                {canFeedback && !disableFeedback ? (
                  <div className="space-y-2">
                    <textarea
                      value={fbContent}
                      onChange={(e)=>setFbContent(e.target.value)}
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
                      {/* 附件上传按钮 */}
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
                        onClick={submitFeedback}
                        disabled={fbSubmitting || fbUploading || (!fbContent.trim() && fbAttachments.length === 0)}
                        className="flex-1 rounded-lg bg-blue-600 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
                      >
                        {fbSubmitting ? "提交中…" : "提交反馈"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-gray-400 text-center">仅创建人、负责人、协作人可填写反馈</p>
                )}
              </div>

            </div>{/* end scroll */}

            {/* ── 底部操作栏 ────────────────────────────────────────────────────── */}
            <div className="border-t border-gray-100 px-5 pt-3 pb-4 shrink-0 space-y-2">
              {shareMsg && <p className="text-center text-xs text-gray-500">{shareMsg}</p>}
              <div className={`grid gap-2 ${canEdit ? "grid-cols-4" : "grid-cols-3"}`}>

                {/* 分享 */}
                <button onClick={handleShare} className="flex flex-col items-center gap-0.5 rounded-xl border border-gray-200 py-2 text-gray-600 hover:bg-gray-50 transition-colors">
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m6.632 4.684C14.886 15.938 15 17a3 3 0 11-1.316-2.658m1.316-7.684A3 3 0 1115 7c0-.482-.114-.938-.316-1.342M15 7c0 .482-.114.938-.316 1.342m0 0a3 3 0 01-6.632 4.684" />
                  </svg>
                  <span className="text-[10px]">分享</span>
                </button>

                {/* 关注状态 */}
                <button
                  onClick={handleToggleFollow}
                  disabled={watchBusy}
                  className={`flex flex-col items-center gap-0.5 rounded-xl border py-2 transition-colors disabled:opacity-60 ${
                    isWatched
                      ? "border-purple-200 bg-purple-50 text-purple-700 hover:bg-red-50 hover:text-red-600 hover:border-red-200"
                      : "border-purple-200 bg-purple-50 text-purple-700 hover:bg-purple-100"
                  }`}
                >
                  <svg className="h-4 w-4" fill={isWatched?"currentColor":"none"} viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                  </svg>
                  <span className="text-[10px]">{watchBusy?"处理中…":isWatched?"已关注":"关注"}</span>
                </button>

                {/* 申请上级关注（仅限 creator/assignee） */}
                {canEdit && (
                  <WatchRequestButton taskId={task.id} />
                )}

                {/* 删除（仅 creator） */}
                {currentUser && Number(task.creatorId) === Number(currentUser.id) && (
                  <button
                    onClick={handleDelete}
                    disabled={deleting}
                    className={`flex flex-col items-center gap-0.5 rounded-xl border py-2 transition-colors disabled:opacity-60 ${
                      deleteDialogOpen
                        ? "border-red-400 bg-red-500 text-white hover:bg-red-600"
                        : "border-red-200 text-red-500 hover:bg-red-50"
                    }`}
                  >
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                    </svg>
                    <span className="text-[10px]">
                      {deleting ? "删除中…" : deleteDialogOpen
                        ? acceptedAssigneeNames.length > 0
                          ? `「${acceptedAssigneeNames.join("、")}」已接受，确认?`
                          : "确认删除?"
                        : "删除"}
                    </span>
                  </button>
                )}
              </div>
            </div>

          </div>
        )}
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

// ── 申请上级关注按钮（小型独立组件）──────────────────────────────────────────
function WatchRequestButton({ taskId }: { taskId: number }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg]   = useState("");

  async function handleWatch() {
    setBusy(true);
    try {
      const r = await api.post(`/tasks/${taskId}/watch`, {});
      setMsg(r.data.data?.message ?? "已通知");
    } catch (e: any) {
      setMsg(e?.response?.data?.message ?? "操作失败");
    } finally {
      setBusy(false);
      setTimeout(() => setMsg(""), 3000);
    }
  }

  return (
    <div className="relative flex flex-col items-center">
      <button
        onClick={handleWatch}
        disabled={busy}
        className="flex flex-col items-center gap-0.5 rounded-xl border border-amber-200 bg-amber-50 py-2 px-3 w-full text-amber-700 hover:bg-amber-100 disabled:opacity-60 transition-colors"
      >
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
        </svg>
        <span className="text-[10px]">{busy ? "发送中…" : "申请关注"}</span>
      </button>
      {msg && (
        <span className="absolute -top-6 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-gray-800 px-2 py-0.5 text-[10px] text-white">
          {msg}
        </span>
      )}
    </div>
  );
}
