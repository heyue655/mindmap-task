"use client";
import { useState, useEffect, useCallback } from "react";
import dayjs from "dayjs";
import MindMapCanvas from "@/components/mindmap/MindMapCanvas";
import GanttChart, { type GanttTask } from "@/components/mindmap/GanttChart";
import { TaskDetailDrawer } from "@/components/task/TaskDetailDrawer";
import { UserPicker, PickableUser } from "@/components/ui/UserPicker";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input, selectClassName } from "@/components/ui/Input";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { toast } from "@/store/toast";
import api from "@/lib/api";

// ── types ──────────────────────────────────────────────────────────────────
interface TaskStat {
  id: number;
  status: string;
  endDate?: string;
}

interface MindMapRecord {
  id: number;
  name: string;
  year: number;
  template: string;
  createdAt: string;
  isDefault?: boolean;
}

const SESSION_KEY = "mindmap_selected_id";

interface MindMapNodeRaw {
  taskId: number | null;
  task: any | null;
}

const PRIORITY_OPTIONS = [
  { value: "low",    label: "低" },
  { value: "medium", label: "中" },
  { value: "high",   label: "高" },
  { value: "urgent", label: "紧急" },
];
const MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => ({
  value: i + 1, label: `${i + 1} 月`,
}));

function isOverdue(t: TaskStat) {
  return !!t.endDate && t.endDate.slice(0, 10) < new Date().toISOString().slice(0, 10) && t.status !== "done";
}

// ── AssignModal ────────────────────────────────────────────────────────────
function AssignModal({ onClose, onSuccess }: { onClose: () => void; onSuccess: () => void }) {
  const [users, setUsers]       = useState<PickableUser[]>([]);
  const [assigneeIds, setAssigneeIds] = useState<number[]>([]);
  const [form, setForm]         = useState({
    title: "", description: "", priority: "medium",
    startDate: dayjs().format("YYYY-MM-DD"), endDate: dayjs().format("YYYY-MM-DD"),
    month: String(new Date().getMonth() + 1),
    year:  String(new Date().getFullYear()),
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError]       = useState("");

  useEffect(() => {
    api.get("/users").then((r) => setUsers(r.data.data ?? [])).catch(() => {});
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.title.trim())   { setError("请填写任务标题"); return; }
    if (!assigneeIds.length)  { setError("请选择指派对象"); return; }
    setError("");
    setSubmitting(true);
    try {
      await api.post("/tasks/assign", {
        title:       form.title.trim(),
        description: form.description.trim() || undefined,
        priority:    form.priority,
        startDate:   form.startDate || undefined,
        endDate:     form.endDate   || undefined,
        assigneeIds,
        month:       Number(form.month),
        year:        Number(form.year),
      });
      onSuccess();
      onClose();
    } catch (e: any) {
      setError(e?.response?.data?.message ?? "指派失败，请重试");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />
      <div className="relative z-10 w-full max-w-md rounded-2xl bg-white shadow-2xl ring-1 ring-black/5 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between bg-gray-50/80 border-b border-gray-100 px-6 py-4">
          <div>
            <h2 className="text-sm font-semibold text-gray-900 tracking-tight">指派任务</h2>
            <p className="text-xs text-gray-400 mt-0.5">任务将同时添加到指定人员及您自己的思维导图中</p>
          </div>
          <button
            onClick={onClose}
            aria-label="关闭"
            className="flex items-center justify-center w-7 h-7 rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-200/60 transition-all duration-150 cursor-pointer"
          >
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4">
              <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z" />
            </svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="px-6 py-5 space-y-4">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-gray-700 tracking-wide">
              任务标题 <span className="text-red-500">*</span>
            </label>
            <input type="text" value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              placeholder="请输入任务标题"
              className="rounded-xl border border-gray-200 px-3 py-2 text-sm outline-none transition-all duration-150 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 placeholder:text-gray-400 text-gray-900" />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-gray-700 tracking-wide">
              指派对象 <span className="text-red-500">*</span>
            </label>
            <UserPicker users={users} value={assigneeIds} onChange={setAssigneeIds} multiple placeholder="搜索姓名或工号…" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-gray-700 tracking-wide">优先级</label>
              <select value={form.priority} onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value }))}
                className={selectClassName}>
                {PRIORITY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-gray-700 tracking-wide">添加至月份</label>
              <select value={form.month} onChange={(e) => setForm((f) => ({ ...f, month: e.target.value }))}
                className={selectClassName}>
                {MONTH_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-gray-700 tracking-wide">开始日期</label>
              <input type="date" value={form.startDate} onChange={(e) => setForm((f) => ({ ...f, startDate: e.target.value }))}
                className="rounded-xl border border-gray-200 px-3 py-2 text-sm outline-none transition-all duration-150 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 text-gray-900" />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-gray-700 tracking-wide">截止日期</label>
              <input type="date" value={form.endDate} onChange={(e) => setForm((f) => ({ ...f, endDate: e.target.value }))}
                className="rounded-xl border border-gray-200 px-3 py-2 text-sm outline-none transition-all duration-150 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 text-gray-900" />
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-gray-700 tracking-wide">任务描述</label>
            <textarea value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              rows={2} placeholder="可选，填写任务说明…"
              className="rounded-xl border border-gray-200 px-3 py-2 text-sm outline-none transition-all duration-150 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 placeholder:text-gray-400 text-gray-900 resize-none" />
          </div>
          {error && <p className="text-xs text-red-500">{error}</p>}
          <div className="flex gap-3 pt-1">
            <Button type="button" variant="secondary" onClick={onClose} className="flex-1">取消</Button>
            <Button type="submit" loading={submitting} className="flex-1">
              {submitting ? "指派中…" : "确认指派"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── NewMindMapModal ────────────────────────────────────────────────────────
const TEMPLATES = [
  {
    id: "yearly",
    label: "年度计划",
    desc: "自动生成 Q1-Q4 及 12 个月份节点",
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-5 h-5">
        <path fillRule="evenodd" d="M5.75 2a.75.75 0 0 1 .75.75V4h7V2.75a.75.75 0 0 1 1.5 0V4h.25A2.75 2.75 0 0 1 18 6.75v8.5A2.75 2.75 0 0 1 15.25 18H4.75A2.75 2.75 0 0 1 2 15.25v-8.5A2.75 2.75 0 0 1 4.75 4H5V2.75A.75.75 0 0 1 5.75 2Zm-1 5.5c-.69 0-1.25.56-1.25 1.25v6.5c0 .69.56 1.25 1.25 1.25h10.5c.69 0 1.25-.56 1.25-1.25v-6.5c0-.69-.56-1.25-1.25-1.25H4.75Z" clipRule="evenodd" />
      </svg>
    ),
  },
  {
    id: "blank",
    label: "空白导图",
    desc: "从零开始，自由创建节点",
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-5 h-5">
        <path d="M10.75 4.75a.75.75 0 0 0-1.5 0v4.5h-4.5a.75.75 0 0 0 0 1.5h4.5v4.5a.75.75 0 0 0 1.5 0v-4.5h4.5a.75.75 0 0 0 0-1.5h-4.5v-4.5Z" />
      </svg>
    ),
  },
  {
    id: "org",
    label: "组织架构",
    desc: "用于展示团队或部门结构",
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-5 h-5">
        <path d="M7 8a3 3 0 1 0 6 0 3 3 0 0 0-6 0ZM14.5 9a2.5 2.5 0 1 0 5 0 2.5 2.5 0 0 0-5 0ZM.5 9a2.5 2.5 0 1 0 5 0A2.5 2.5 0 0 0 .5 9ZM2.047 15.5a2.5 2.5 0 0 1 4.575-1.222A6.978 6.978 0 0 1 10 13c1.18 0 2.288.293 3.255.807a2.5 2.5 0 0 1 4.576 1.193.75.75 0 0 1-1.498.1 1 1 0 0 0-1.946-.14A5.483 5.483 0 0 0 10 14.5c-1.017 0-1.97.27-2.788.74a1 1 0 0 0-1.946.14.75.75 0 0 1-1.499-.1 2.5 2.5 0 0 1 .28-1.78Z" />
      </svg>
    ),
  },
  {
    id: "project",
    label: "项目推进",
    desc: "跟踪项目里程碑与进度",
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-5 h-5">
        <path fillRule="evenodd" d="M6 4.75A.75.75 0 0 1 6.75 4h10.5a.75.75 0 0 1 0 1.5H6.75A.75.75 0 0 1 6 4.75ZM6 10a.75.75 0 0 1 .75-.75h10.5a.75.75 0 0 1 0 1.5H6.75A.75.75 0 0 1 6 10Zm0 5.25a.75.75 0 0 1 .75-.75h10.5a.75.75 0 0 1 0 1.5H6.75a.75.75 0 0 1-.75-.75ZM1.99 4.75a1 1 0 0 1 1-1H3a1 1 0 0 1 1 1v.01a1 1 0 0 1-1 1h-.01a1 1 0 0 1-1-1v-.01ZM1.99 15.25a1 1 0 0 1 1-1H3a1 1 0 0 1 1 1v.01a1 1 0 0 1-1 1h-.01a1 1 0 0 1-1-1v-.01ZM1.99 10a1 1 0 0 1 1-1H3a1 1 0 0 1 1 1v.01a1 1 0 0 1-1 1h-.01a1 1 0 0 1-1-1V10Z" clipRule="evenodd" />
      </svg>
    ),
  },
] as const;

type TemplateId = typeof TEMPLATES[number]["id"];

function NewMindMapModal({ onClose, onSuccess }: { onClose: () => void; onSuccess: (mm: MindMapRecord) => void }) {
  const [template, setTemplate] = useState<TemplateId>("yearly");
  const [name, setName]         = useState("");
  const [year, setYear]         = useState(String(new Date().getFullYear()));
  const [loading, setLoading]   = useState(false);
  const [error, setError]       = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) { setError("请填写导图名称"); return; }
    setError("");
    setLoading(true);
    try {
      const res = await api.post("/mindmaps", {
        name: name.trim(),
        year: Number(year),
        template,
      });
      toast.success("导图已创建");
      onSuccess(res.data.data);
      onClose();
    } catch (e: any) {
      setError(e?.response?.data?.message ?? "创建失败，请重试");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="新建思维导图">
      <form onSubmit={handleSubmit} className="flex flex-col gap-5">
        {/* 模板选择 */}
        <div className="flex flex-col gap-2">
          <label className="text-xs font-medium text-gray-700 tracking-wide">选择模板</label>
          <div className="grid grid-cols-2 gap-2">
            {TEMPLATES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTemplate(t.id)}
                className={`flex items-start gap-3 rounded-xl border-2 p-3 text-left transition-all duration-150 cursor-pointer
                  ${template === t.id
                    ? "border-blue-500 bg-blue-50"
                    : "border-gray-200 hover:border-gray-300 hover:bg-gray-50"
                  }`}
              >
                <span className={`mt-0.5 flex-shrink-0 ${template === t.id ? "text-blue-600" : "text-gray-400"}`}>
                  {t.icon}
                </span>
                <span className="flex flex-col gap-0.5">
                  <span className={`text-sm font-medium ${template === t.id ? "text-blue-700" : "text-gray-800"}`}>
                    {t.label}
                  </span>
                  <span className="text-xs text-gray-400 leading-snug">{t.desc}</span>
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* 导图名称 */}
        <Input
          label="导图名称"
          placeholder={
            template === "yearly" ? "例如：2026年度计划" :
            template === "blank"  ? "例如：我的思维导图" :
            template === "org"    ? "例如：研发部组织架构" :
                                    "例如：XX项目推进图"
          }
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoFocus
        />

        {/* 年份（仅年度计划显示） */}
        {template === "yearly" && (
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-gray-700 tracking-wide">关联年份</label>
            <select
              value={year}
              onChange={(e) => setYear(e.target.value)}
              className={selectClassName}
            >
              {Array.from({ length: 10 }, (_, i) => new Date().getFullYear() - 2 + i).map((y) => (
                <option key={y} value={y}>{y} 年</option>
              ))}
            </select>
          </div>
        )}

        {error && <p className="text-xs text-red-500">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" type="button" onClick={onClose}>取消</Button>
          <Button type="submit" loading={loading}>创建导图</Button>
        </div>
      </form>
    </Modal>
  );
}

// ── MindMapPage ────────────────────────────────────────────────────────────
export default function MindMapPage() {
  const [stats, setStats]         = useState({ total: 0, inProgress: 0, overdue: 0, done: 0 });
  const [statsLoading, setStatsLoading] = useState(true);
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [showNewMapModal, setShowNewMapModal] = useState(false);
  const [canvasKey, setCanvasKey] = useState(0);

  // 导图列表
  const [mindMaps, setMindMaps] = useState<MindMapRecord[]>([]);
  const [selectedMindMapId, setSelectedMindMapId] = useState<number | null>(null);
  const [mapsLoading, setMapsLoading] = useState(true);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // 视图模式
  const [viewMode, setViewMode] = useState<"mindmap" | "gantt">("mindmap");

  // 甘特图数据（从当前导图节点提取）
  const [ganttTasks, setGanttTasks] = useState<GanttTask[]>([]);
  // 甘特图双击编辑：记录被双击的任务 ID
  const [ganttEditTaskId, setGanttEditTaskId] = useState<number | null>(null);

  // 当前导图的年份（用于甘特图年度轴）
  const currentYear = mindMaps.find((m) => m.id === selectedMindMapId)?.year ?? new Date().getFullYear();

  // 甘特图分享
  const [sharing, setSharing] = useState(false);

  async function handleShareGantt() {
    if (!selectedMindMapId) return;
    setSharing(true);
    let url = "";
    try {
      const res = await api.post("/share/gantt/generate", { mindMapId: selectedMindMapId });
      const token = res.data.data?.token as string;
      url = `${window.location.origin}/share/gantt/${token}`;
    } catch {
      toast.error("生成分享链接失败，请重试");
      setSharing(false);
      return;
    }

    // 复制到剪贴板（兼容 HTTP 非安全上下文）
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        // fallback：execCommand（兼容旧浏览器 / HTTP 环境）
        const el = document.createElement("textarea");
        el.value = url;
        el.style.cssText = "position:fixed;opacity:0;pointer-events:none";
        document.body.appendChild(el);
        el.select();
        document.execCommand("copy");
        document.body.removeChild(el);
      }
      toast.success("分享链接已复制到剪贴板");
    } catch {
      // 剪贴板彻底不可用时，直接展示链接让用户手动复制
      toast.info(`分享链接：${url}`);
    } finally {
      setSharing(false);
    }
  }

  // ── 加载导图列表 ──
  const fetchMindMaps = useCallback(async () => {
    try {
      setMapsLoading(true);
      const res = await api.get("/mindmaps");
      const list: MindMapRecord[] = res.data.data ?? [];
      setMindMaps(list);
      if (list.length > 0 && selectedMindMapId === null) {
        // 优先从 sessionStorage 恢复上次打开的导图
        const saved = typeof window !== "undefined"
          ? Number(sessionStorage.getItem(SESSION_KEY)) || null
          : null;
        const restoredInList = saved ? list.find((m) => m.id === saved) : null;
        if (restoredInList) {
          setSelectedMindMapId(restoredInList.id);
        } else {
          // 首次进入：选第一个年度导图，没有则取列表第一个
          const preferred = list.find((m) => m.template === "yearly") ?? list[0];
          setSelectedMindMapId(preferred.id);
          sessionStorage.setItem(SESSION_KEY, String(preferred.id));
        }
      }
    } catch {
      toast.error("加载导图列表失败");
    } finally {
      setMapsLoading(false);
    }
  }, []);

  useEffect(() => { fetchMindMaps(); }, [fetchMindMaps]);

  // ── 加载统计 + 甘特图数据 ──
  const fetchStats = useCallback(async () => {
    if (!selectedMindMapId) return;
    try {
      const res = await api.get(`/mindmap?mindMapId=${selectedMindMapId}`);
      const payload = res.data.data ?? [];
      const nodes: MindMapNodeRaw[] = Array.isArray(payload) ? payload : (payload.nodes ?? []);

      // 统计
      const seen = new Set<number>();
      const tasks: TaskStat[] = [];
      for (const n of nodes) {
        if (n.taskId && n.task && !seen.has(n.taskId)) {
          seen.add(n.taskId);
          tasks.push(n.task);
        }
      }
      setStats({
        total:      tasks.length,
        inProgress: tasks.filter((t) => t.status === "in_progress").length,
        overdue:    tasks.filter(isOverdue).length,
        done:       tasks.filter((t) => t.status === "done").length,
      });

      // 甘特图任务
      const gantt: GanttTask[] = [];
      const seenGantt = new Set<number>();
      for (const n of nodes) {
        if (n.taskId && n.task && !seenGantt.has(n.taskId)) {
          seenGantt.add(n.taskId);
          const t = n.task;
          gantt.push({
            id:           t.id,
            title:        t.title,
            status:       t.status,
            priority:     t.priority ?? "medium",
            progress:     t.progress ?? 0,
            startDate:    t.startDate ? t.startDate.slice(0, 10) : null,
            endDate:      t.endDate   ? t.endDate.slice(0, 10)   : null,
            assigneeNames: (t.assignees?.length ?? 0) > 0
              ? t.assignees.map((a: any) => (a.user ?? a).name).filter(Boolean)
              : t.assignee ? [t.assignee.name] : [],
            collaboratorNames: (t.collaborators ?? []).map((c: any) => c.user?.name).filter(Boolean),
          });
        }
      }
      setGanttTasks(gantt);
    } finally {
      setStatsLoading(false);
    }
  }, [selectedMindMapId]);

  useEffect(() => { fetchStats(); }, [fetchStats]);

  function handleAssignSuccess() {
    fetchStats();
    setCanvasKey((k) => k + 1);
  }

  function handleNewMapSuccess(mm: MindMapRecord) {
    setMindMaps((prev) => [mm, ...prev]);
    setSelectedMindMapId(mm.id);
    sessionStorage.setItem(SESSION_KEY, String(mm.id));
    setCanvasKey((k) => k + 1);
  }

  function handleMapChange(id: number) {
    setSelectedMindMapId(id);
    sessionStorage.setItem(SESSION_KEY, String(id));
    setCanvasKey((k) => k + 1);
    setStatsLoading(true);
  }

  async function handleDeleteMap() {
    if (!selectedMindMapId) return;
    setDeleting(true);
    try {
      await api.delete(`/mindmaps/${selectedMindMapId}`);
      const remaining = mindMaps.filter((m) => m.id !== selectedMindMapId);
      setMindMaps(remaining);
      const nextId = remaining.length > 0 ? remaining[0].id : null;
      setSelectedMindMapId(nextId);
      if (nextId) sessionStorage.setItem(SESSION_KEY, String(nextId));
      else sessionStorage.removeItem(SESSION_KEY);
      setCanvasKey((k) => k + 1);
      setDeleteConfirm(false);
      toast.success("导图已删除");
    } catch {
      toast.error("删除失败，请重试");
    } finally {
      setDeleting(false);
    }
  }

  const statCards = [
    { label: "总任务",  value: stats.total,      color: "text-gray-800",  bg: "bg-gray-50",  border: "border-gray-200"  },
    { label: "进行中",  value: stats.inProgress, color: "text-blue-700",  bg: "bg-blue-50",  border: "border-blue-100"  },
    { label: "已延期",  value: stats.overdue,    color: "text-red-600",   bg: "bg-red-50",   border: "border-red-100"   },
    { label: "已完成",  value: stats.done,        color: "text-green-700", bg: "bg-green-50", border: "border-green-100" },
  ];

  return (
    <div className="h-full flex flex-col">
      {/* ── 第一行：标题 + 统计 + 指派 ── */}
      <div className="px-6 py-3 border-b border-gray-200 flex items-center gap-4">
        <div className="flex-1 min-w-0">
          <h1 className="text-xl font-semibold text-gray-900">我的思维导图</h1>
          <p className="text-xs text-gray-400 mt-0.5">工作计划 · 点击节点可添加子节点或转为任务</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {statCards.map((s) => (
            <div key={s.label} className={`flex flex-col items-center rounded-xl border px-3 py-1.5 min-w-[56px] ${s.bg} ${s.border}`}>
              <span className={`text-lg font-bold leading-tight ${s.color}`}>
                {statsLoading ? "—" : s.value}
              </span>
              <span className="text-[10px] text-gray-500 whitespace-nowrap">{s.label}</span>
            </div>
          ))}
          <button
            onClick={() => setShowAssignModal(true)}
            className="ml-1 flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 transition-colors shadow-sm"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
            </svg>
            指派任务
          </button>
        </div>
      </div>

      {/* ── 第二行：工具栏（导图选择 + 新建 + 视图切换） ── */}
      <div className="px-6 py-2 border-b border-gray-100 bg-gray-50 flex items-center gap-3">
        {/* 导图选择器 */}
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <span className="text-xs text-gray-500 shrink-0">当前导图：</span>
          {mapsLoading ? (
            <div className="h-8 w-40 rounded-lg bg-gray-200 animate-pulse" />
          ) : (
            <select
              value={selectedMindMapId ?? ""}
              onChange={(e) => handleMapChange(Number(e.target.value))}
              className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm text-gray-800 outline-none focus:border-blue-500 max-w-[260px]"
            >
              {mindMaps.map((mm) => (
                <option key={mm.id} value={mm.id}>
                  {mm.name}（{mm.year}年）
                </option>
              ))}
            </select>
          )}

          {/* 新建导图按钮 */}
          <button
            onClick={() => setShowNewMapModal(true)}
            className="flex items-center gap-1 rounded-lg border border-dashed border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-600 hover:border-blue-400 hover:text-blue-600 transition-colors shrink-0"
          >
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
            </svg>
            新建导图
          </button>

          {/* 删除当前导图（默认导图不可删除） */}
          {selectedMindMapId && !mindMaps.find((m) => m.id === selectedMindMapId)?.isDefault && (
            <button
              onClick={() => setDeleteConfirm(true)}
              title="删除当前导图"
              className="flex items-center justify-center rounded-lg border border-gray-200 bg-white p-1.5 text-gray-400 hover:border-red-300 hover:text-red-500 transition-colors shrink-0"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
              </svg>
            </button>
          )}
        </div>

        {/* 视图切换 */}
        <div className="flex items-center gap-1 rounded-lg border border-gray-200 bg-white p-0.5 shrink-0">
          <button
            onClick={() => setViewMode("mindmap")}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              viewMode === "mindmap"
                ? "bg-blue-600 text-white shadow-sm"
                : "text-gray-500 hover:text-gray-700"
            }`}
          >
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <circle cx="12" cy="12" r="3" />
              <path d="M12 2v4M12 18v4M2 12h4M18 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8" />
            </svg>
            思维导图
          </button>
          <button
            onClick={() => { setViewMode("gantt"); fetchStats(); }}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              viewMode === "gantt"
                ? "bg-blue-600 text-white shadow-sm"
                : "text-gray-500 hover:text-gray-700"
            }`}
          >
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <rect x="3" y="4" width="6" height="3" rx="0.5" />
              <rect x="3" y="10" width="10" height="3" rx="0.5" />
              <rect x="3" y="16" width="8" height="3" rx="0.5" />
            </svg>
            甘特图
          </button>
        </div>

        {/* 分享按钮（仅甘特图视图显示） */}
        {viewMode === "gantt" && (
          <button
            onClick={handleShareGantt}
            disabled={sharing}
            className="flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-600 hover:border-blue-400 hover:text-blue-600 transition-colors shrink-0 disabled:opacity-50"
          >
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" />
            </svg>
            {sharing ? "生成中…" : "分享"}
          </button>
        )}
      </div>

      {/* ── 内容区 ── */}
      <div className="flex-1 overflow-hidden">
        {viewMode === "mindmap" ? (
          mapsLoading || selectedMindMapId === null ? (
            <div className="flex h-full items-center justify-center text-sm text-gray-400">
              {mapsLoading ? "加载中…" : "暂无导图，请新建一个"}
            </div>
          ) : (
            <MindMapCanvas
              key={canvasKey}
              year={currentYear}
              mindMapId={selectedMindMapId}
            />
          )
        ) : (
          <GanttChart tasks={ganttTasks} year={currentYear} onTaskDoubleClick={setGanttEditTaskId} />
        )}
      </div>

      {/* ── Modals ── */}
      {showAssignModal && (
        <AssignModal onClose={() => setShowAssignModal(false)} onSuccess={handleAssignSuccess} />
      )}
      {showNewMapModal && (
        <NewMindMapModal onClose={() => setShowNewMapModal(false)} onSuccess={handleNewMapSuccess} />
      )}

      {/* 甘特图双击编辑任务 */}
      {ganttEditTaskId !== null && (
        <TaskDetailDrawer
          taskId={ganttEditTaskId}
          onClose={() => { setGanttEditTaskId(null); fetchStats(); }}
        />
      )}

      {/* 删除导图确认 */}
      <ConfirmDialog
        open={deleteConfirm}
        title="删除导图"
        message={`确定要删除「${mindMaps.find((m) => m.id === selectedMindMapId)?.name ?? ""}」吗？导图内所有节点和关联将被永久删除，无法恢复。`}
        confirmText={deleting ? "删除中…" : "确认删除"}
        danger
        onConfirm={() => { handleDeleteMap(); }}
        onCancel={() => setDeleteConfirm(false)}
      />
    </div>
  );
}
