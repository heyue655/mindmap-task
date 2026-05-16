"use client";
import { useMemo, useRef, useEffect, useState, Fragment } from "react";

// ─── 类型 ─────────────────────────────────────────────────────────────────────
export interface GanttTask {
  id: number;
  title: string;
  status: string;
  priority: string;
  progress: number;
  startDate?: string | null;
  endDate?: string | null;
  assigneeNames?: string[];      // 负责人（支持多人）
  collaboratorNames?: string[];  // 协作人
}

type ViewMode      = "month" | "week" | "day";
type ViewDimension = "task" | "person";
/** 空 Set 表示"全部"，非空时只显示 Set 内的优先级 */
type PriorityFilter = Set<string>;

interface Props {
  tasks: GanttTask[];
  year: number;
  /** 双击任务行时回调，传入任务 id */
  onTaskDoubleClick?: (taskId: number) => void;
}

// ─── 常量 ─────────────────────────────────────────────────────────────────────
const MONTHS_CN = ["1月","2月","3月","4月","5月","6月","7月","8月","9月","10月","11月","12月"];

const STATUS_CONFIG: Record<string, { bg: string; textColor: string; label: string }> = {
  done:        { bg: "#16a34a", textColor: "#ffffff", label: "已完成" },
  in_progress: { bg: "#2563eb", textColor: "#ffffff", label: "进行中" },
  overdue:     { bg: "#dc2626", textColor: "#ffffff", label: "已延期" },
  paused:      { bg: "#b45309", textColor: "#ffffff", label: "已暂停" },
  pending:     { bg: "#94a3b8", textColor: "#1e293b", label: "待开始" },
};

/** 各视图每天对应的像素宽度 */
const PX_PER_DAY: Record<ViewMode, number> = {
  month: 2.4,
  week:  8,
  day:   16,
};

const ROW_H   = 40;   // 行高 px
const LEFT_W  = 220;  // 左侧名称列宽 px
const GROUP_H = 32;   // 人员分组标题行高 px

// ─── 优先级配置 ───────────────────────────────────────────────────────────────
const PRIORITY_CONFIG: Record<string, {
  dot: string;           // 小圆点 class（中/低优先级保留）
  badge: string;         // 醒目标签（紧急/高）
  rowBorderClass: string;// 行左侧粗边
  rowBgLight: string;    // 行底色（浅）
  nameClass: string;     // 任务名文字样式
  label: string;
}> = {
  urgent: {
    dot:           "bg-red-500",
    badge:         "inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-bold bg-red-500 text-white leading-none shrink-0",
    rowBorderClass:"border-l-[3px] border-l-red-500",
    rowBgLight:    "bg-red-50",
    nameClass:     "text-red-700 font-semibold",
    label:         "紧急",
  },
  high: {
    dot:           "bg-orange-400",
    badge:         "inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-bold bg-orange-400 text-white leading-none shrink-0",
    rowBorderClass:"border-l-[3px] border-l-orange-400",
    rowBgLight:    "bg-orange-50",
    nameClass:     "text-orange-700 font-medium",
    label:         "高",
  },
  medium: {
    dot: "bg-yellow-400", badge: "", rowBorderClass: "", rowBgLight: "", nameClass: "text-gray-800", label: "中",
  },
  low: {
    dot: "bg-gray-300",   badge: "", rowBorderClass: "", rowBgLight: "", nameClass: "text-gray-800", label: "低",
  },
};

const PRIORITY_FILTER_OPTIONS: { value: string; label: string; activeClass: string }[] = [
  { value: "urgent", label: "紧急", activeClass: "bg-red-500 text-white" },
  { value: "high",   label: "高",   activeClass: "bg-orange-400 text-white" },
  { value: "medium", label: "中",   activeClass: "bg-yellow-400 text-gray-800" },
  { value: "low",    label: "低",   activeClass: "bg-gray-300 text-gray-700" },
];

// ─── 工具函数 ─────────────────────────────────────────────────────────────────
function daysInYear(year: number): number {
  return (year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)) ? 366 : 365;
}
function daysInMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate();
}
function dayOffset(dateStr: string, year: number): number {
  const d     = new Date(dateStr);
  const start = new Date(year, 0, 1);
  return Math.floor((d.getTime() - start.getTime()) / 86400000);
}
function monthStartOff(year: number, month: number): number {
  const d     = new Date(year, month, 1);
  const start = new Date(year, 0, 1);
  return Math.floor((d.getTime() - start.getTime()) / 86400000);
}

// ─── 组件 ─────────────────────────────────────────────────────────────────────
export default function GanttChart({ tasks, year, onTaskDoubleClick }: Props) {
  const [viewMode,       setViewMode]       = useState<ViewMode>("day");
  const [viewDimension,  setViewDimension]  = useState<ViewDimension>("task");
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>(new Set());
  const scrollRef = useRef<HTMLDivElement>(null);

  const totalDays  = daysInYear(year);
  const ppd        = PX_PER_DAY[viewMode];
  const chartWidth = Math.ceil(totalDays * ppd);

  // 切换视图时自动滚动：今日线出现在可视区左侧第 15 列位置
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || new Date().getFullYear() !== year) return;
    const off = dayOffset(new Date().toISOString().slice(0, 10), year);
    el.scrollLeft = Math.max(0, (off - 14) * ppd);
  }, [viewMode, year, ppd]);

  // ── 优先级过滤 ──────────────────────────────────────────────────────────────
  const filteredTasks = useMemo(() => {
    if (priorityFilter.size === 0) return tasks;
    return tasks.filter((t) => priorityFilter.has(t.priority));
  }, [tasks, priorityFilter]);

  // ── 任务维度：排序分组 ──────────────────────────────────────────────────────
  const { dated, undated, allRows } = useMemo(() => {
    const dated:   GanttTask[] = [];
    const undated: GanttTask[] = [];
    filteredTasks.forEach((t) => (t.startDate || t.endDate ? dated : undated).push(t));
    dated.sort((a, b) =>
      (a.startDate ?? a.endDate ?? "").localeCompare(b.startDate ?? b.endDate ?? ""),
    );
    return { dated, undated, allRows: [...dated, ...undated] };
  }, [filteredTasks]);

  // ── 人员维度：按负责人分组 ──────────────────────────────────────────────────
  const personGroups = useMemo(() => {
    if (viewDimension !== "person") return [];
    const nameOrder: string[] = [];
    const nameSet = new Set<string>();
    filteredTasks.forEach((t) => {
      (t.assigneeNames ?? []).forEach((n) => {
        if (!nameSet.has(n)) { nameSet.add(n); nameOrder.push(n); }
      });
    });
    const groups = nameOrder.map((name) => ({
      name,
      tasks: filteredTasks.filter((t) => (t.assigneeNames ?? []).includes(name)),
    })).filter((g) => g.tasks.length > 0);

    // 未指派任务
    const unassigned = filteredTasks.filter((t) => !(t.assigneeNames?.length));
    if (unassigned.length > 0) groups.push({ name: "未指派", tasks: unassigned });

    return groups;
  }, [viewDimension, filteredTasks]);

  const isEmpty = viewDimension === "task"
    ? allRows.length === 0
    : personGroups.length === 0;

  if (isEmpty && priorityFilter.size === 0) {
    return (
      <div className="flex h-full items-center justify-center text-gray-400 text-sm">
        当前导图暂无关联任务
      </div>
    );
  }

  // ── 表头分段计算 ──────────────────────────────────────────────────────────
  const monthSegs = Array.from({ length: 12 }, (_, m) => ({
    label:    MONTHS_CN[m],
    x:        monthStartOff(year, m) * ppd,
    width:    daysInMonth(year, m) * ppd,
    startOff: monthStartOff(year, m),
  }));

  const weekSegs = useMemo(() => {
    const segs: { label: string; x: number; width: number }[] = [];
    let off = 0;
    while (off < totalDays) {
      const len  = Math.min(7, totalDays - off);
      const date = new Date(year, 0, 1 + off);
      segs.push({ label: `${date.getMonth() + 1}/${date.getDate()}`, x: off * ppd, width: len * ppd });
      off += 7;
    }
    return segs;
  }, [year, totalDays, ppd]);

  const daySegs = useMemo(() => {
    const segs: { label: string; x: number; isWeekend: boolean }[] = [];
    for (let off = 0; off < totalDays; off++) {
      const d   = new Date(year, 0, 1 + off);
      const dow = d.getDay();
      segs.push({ label: String(d.getDate()), x: off * ppd, isWeekend: dow === 0 || dow === 6 });
    }
    return segs;
  }, [year, totalDays, ppd]);

  const todayOff = new Date().getFullYear() === year
    ? dayOffset(new Date().toISOString().slice(0, 10), year)
    : null;

  const HEADER_H = viewMode === "month" ? 36 : 56;

  // ── 任务行渲染工具 ─────────────────────────────────────────────────────────
  function renderTaskRow(task: GanttTask, idx: number, dimBg?: string) {
    const isUndated = !task.startDate && !task.endDate;
    const effectiveStatus =
      !isUndated && task.endDate && task.endDate.slice(0, 10) < new Date().toISOString().slice(0, 10) && task.status !== "done" && task.status !== "paused"
        ? "overdue" : task.status;
    const barCfg = STATUS_CONFIG[effectiveStatus] ?? STATUS_CONFIG.pending;
    const pCfg   = PRIORITY_CONFIG[task.priority] ?? PRIORITY_CONFIG.low;

    let barLeft = 0, barW = 0;
    if (!isUndated) {
      const sd   = task.startDate ?? task.endDate!;
      const ed   = task.endDate   ?? task.startDate!;
      const sOff = Math.max(0, Math.min(dayOffset(sd, year), totalDays));
      const eOff = Math.max(0, Math.min(dayOffset(ed, year), totalDays));
      barLeft = sOff * ppd;
      barW    = Math.max((eOff - sOff + 1) * ppd, 4);
    }

    // 行底色：高/紧急优先级用专属色，其次交替行色
    const isHighlight = task.priority === "urgent" || task.priority === "high";
    const baseBg = isHighlight
      ? pCfg.rowBgLight
      : (dimBg ?? (idx % 2 === 1 ? "bg-slate-50" : "bg-white"));

    return (
      <div
        key={task.id}
        className={`flex border-b border-gray-100 group ${baseBg} ${onTaskDoubleClick ? "cursor-pointer" : ""}`}
        style={{ height: ROW_H }}
        onDoubleClick={() => onTaskDoubleClick?.(task.id)}
        title={onTaskDoubleClick ? "双击编辑任务" : undefined}
      >
        {/* 固定名称列：border-l 放在此处而非外层 flex 容器，避免 3px border 将整行右移导致格线错位 */}
        <div
          className={`sticky left-0 z-10 shrink-0 flex items-center gap-1.5 px-3 border-r border-gray-200 overflow-hidden ${baseBg} ${pCfg.rowBorderClass} ${onTaskDoubleClick ? "group-hover:bg-blue-50/60 transition-colors" : ""}`}
          style={{ width: LEFT_W, boxShadow: "2px 0 6px -2px rgba(0,0,0,0.06)" }}
        >
          {/* 优先级标识：紧急/高用醒目标签，中/低保留小圆点 */}
          {pCfg.badge ? (
            <span className={pCfg.badge}>{pCfg.label}</span>
          ) : (
            <span className={`h-2 w-2 rounded-full shrink-0 ${pCfg.dot}`} />
          )}
          <span className={`truncate text-sm ${pCfg.nameClass}`} title={task.title}>
            {task.title}
          </span>
          {/* 双击编辑铅笔图标（hover 时出现） */}
          {onTaskDoubleClick && (
            <svg className="ml-auto shrink-0 h-3 w-3 text-blue-400 opacity-0 group-hover:opacity-100 transition-opacity" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536M9 13l6.768-6.768a2 2 0 112.828 2.828L11.828 15.828a2 2 0 01-1.414.586H8v-2.414a2 2 0 01.586-1.414z" />
            </svg>
          )}
        </div>

        {/* 甘特图区域 */}
        <div className={`relative ${baseBg}`} style={{ width: chartWidth, height: ROW_H }}>
          {/* 周末底色 */}
          {viewMode === "day" && daySegs.filter((s) => s.isWeekend).map((s, i) => (
            <div key={i} className="absolute inset-y-0 z-0" style={{ left: s.x, width: ppd, background: "rgba(99,102,241,0.05)" }} />
          ))}
          {/* 日分割线 */}
          {viewMode === "day" && daySegs.map((s, i) => (
            <div key={i} className="absolute inset-y-0 z-0 border-l border-gray-200" style={{ left: s.x }} />
          ))}
          {/* 月份分割线 */}
          {monthSegs.map((s, i) => (
            <div key={i} className="absolute inset-y-0 z-0 border-l border-gray-300" style={{ left: s.x }} />
          ))}
          {/* 周分割线 */}
          {viewMode === "week" && weekSegs.map((s, i) => {
            const isMonthBoundary = monthSegs.some((m) => Math.abs(m.x - s.x) < 0.5);
            if (isMonthBoundary) return null;
            return <div key={i} className="absolute inset-y-0 z-0 border-l border-gray-200" style={{ left: s.x }} />;
          })}
          {/* 今日线 */}
          {todayOff !== null && (
            <div className="absolute inset-y-0 z-10 pointer-events-none" style={{ left: todayOff * ppd, width: 2, background: "rgba(239,68,68,0.85)", borderRadius: 1 }} />
          )}
          {/* 无日期提示 */}
          {isUndated && (
            <div className="absolute inset-y-0 left-2 z-[1] flex items-center">
              <span className="text-[10px] text-gray-400 italic">无日期</span>
            </div>
          )}
          {/* ── 任务条 ── */}
          {!isUndated && (() => {
            const assignees  = task.assigneeNames ?? [];
            const collabs    = task.collaboratorNames ?? [];
            const allPeople  = [...assignees, ...collabs];
            const tooltip    = [
              task.title,
              `状态：${barCfg.label}　进度：${task.progress}%`,
              assignees.length ? `负责人：${assignees.join("、")}` : "",
              collabs.length   ? `协作人：${collabs.join("、")}` : "",
            ].filter(Boolean).join("\n");

            // 紧急任务加强边框
            const barBorderStyle = task.priority === "urgent"
              ? { outline: "2px solid rgba(239,68,68,0.7)", outlineOffset: 1 }
              : task.priority === "high"
              ? { outline: "1.5px solid rgba(251,146,60,0.7)", outlineOffset: 1 }
              : {};

            return (
              <div
                className="absolute z-[1] top-1/2 -translate-y-1/2 rounded overflow-hidden"
                style={{
                  left: barLeft, width: barW, height: 24,
                  background: barCfg.bg,
                  boxShadow: "inset 0 1px 0 rgba(255,255,255,0.18), 0 1px 3px rgba(0,0,0,0.18)",
                  ...barBorderStyle,
                }}
                title={tooltip}
              >
                {/* ── 进度：剩余部分用白色半透明遮罩，已完成保持饱满色 ── */}
                <div
                  className="absolute inset-y-0 right-0"
                  style={{ left: `${task.progress}%`, background: "rgba(255,255,255,0.45)" }}
                />

                {/* 条内内容（bar ≥ 40px 才显示）*/}
                {barW >= 40 && (() => {
                  const isLightText = barCfg.textColor === "#ffffff";
                  const collabBg     = isLightText ? "rgba(255,255,255,0.22)" : "rgba(0,0,0,0.10)";
                  const collabBorder = isLightText ? "1.5px solid rgba(255,255,255,0.65)" : "1.5px solid rgba(0,0,0,0.25)";
                  return (
                    <div className="absolute inset-0 flex items-center gap-1 px-1.5 overflow-hidden">
                      {assignees.map((name, i) => (
                        <span
                          key={i}
                          className="shrink-0 flex items-center justify-center rounded-full text-[9px] font-bold"
                          style={{ width: 18, height: 18, background: "white", color: barCfg.bg, flexShrink: 0 }}
                          title={`负责人：${name}`}
                        >
                          {name.slice(-1)}
                        </span>
                      ))}
                      {collabs.map((name, i) => (
                        <span
                          key={i}
                          className="shrink-0 flex items-center justify-center rounded-full text-[9px] font-medium"
                          style={{ width: 18, height: 18, background: collabBg, border: collabBorder, color: barCfg.textColor, flexShrink: 0 }}
                          title={`协作人：${name}`}
                        >
                          {name.slice(-1)}
                        </span>
                      ))}
                      {barW >= 90 && allPeople.length > 0 && (
                        <span className="truncate text-[10px] font-medium" style={{ color: barCfg.textColor, opacity: 0.9, marginLeft: 1 }}>
                          {allPeople.join(" · ")}
                        </span>
                      )}
                      {barW >= 130 && (
                        <span className="ml-auto shrink-0 text-[10px] font-semibold" style={{ color: barCfg.textColor, opacity: 0.85 }}>
                          {task.progress}%
                        </span>
                      )}
                    </div>
                  );
                })()}
              </div>
            );
          })()}
        </div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-white select-none">

      {/* ── 工具栏 ── */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 border-b border-gray-100 shrink-0">

        {/* 维度切换：任务 / 人员 */}
        <div className="flex items-center gap-1">
          {(["task", "person"] as ViewDimension[]).map((d) => (
            <button
              key={d}
              onClick={() => setViewDimension(d)}
              className={`px-3 py-1 text-xs rounded-md font-medium transition-colors ${
                viewDimension === d ? "bg-indigo-600 text-white shadow-sm" : "bg-gray-100 text-gray-600 hover:bg-gray-200"
              }`}
            >
              {{ task: "任务视图", person: "人员视图" }[d]}
            </button>
          ))}
        </div>

        <div className="h-4 w-px bg-gray-200 hidden sm:block" />

        {/* 优先级过滤（多选，空=全部） */}
        <div className="flex items-center gap-1">
          <span className="text-xs text-gray-400 mr-1">优先级：</span>
          {/* 全部：仅在没有任何选中时激活，点击后清空筛选 */}
          <button
            onClick={() => setPriorityFilter(new Set())}
            className={`px-2.5 py-0.5 text-xs rounded-full font-medium transition-colors ${
              priorityFilter.size === 0 ? "bg-gray-700 text-white" : "bg-gray-100 text-gray-500 hover:bg-gray-200"
            }`}
          >
            全部
          </button>
          {PRIORITY_FILTER_OPTIONS.map((opt) => {
            const active = priorityFilter.has(opt.value);
            return (
              <button
                key={opt.value}
                onClick={() => {
                  setPriorityFilter((prev) => {
                    const next = new Set(prev);
                    if (next.has(opt.value)) {
                      next.delete(opt.value);
                    } else {
                      next.add(opt.value);
                    }
                    return next;
                  });
                }}
                className={`px-2.5 py-0.5 text-xs rounded-full font-medium transition-colors ${
                  active ? opt.activeClass : "bg-gray-100 text-gray-500 hover:bg-gray-200"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="h-4 w-px bg-gray-200 hidden sm:block ml-auto" />

        {/* 视图模式 */}
        <div className="flex items-center gap-1">
          <span className="text-xs text-gray-400 mr-1">视图：</span>
          {(["day", "week", "month"] as ViewMode[]).map((m) => (
            <button
              key={m}
              onClick={() => setViewMode(m)}
              className={`px-3 py-1 text-xs rounded-md font-medium transition-colors ${
                viewMode === m ? "bg-blue-500 text-white shadow-sm" : "bg-gray-100 text-gray-600 hover:bg-gray-200"
              }`}
            >
              {{ month: "月", week: "周", day: "日" }[m]}
            </button>
          ))}
        </div>
      </div>

      {/* 过滤后无结果 */}
      {isEmpty && (
        <div className="flex flex-1 items-center justify-center text-gray-400 text-sm">
          没有符合条件的任务
        </div>
      )}

      {/* ── 主滚动区 ── */}
      {!isEmpty && (
        <div ref={scrollRef} className="flex-1 overflow-auto">
          <div style={{ minWidth: LEFT_W + chartWidth }}>

            {/* ── 表头 ── */}
            <div className="sticky top-0 z-20 flex bg-white border-b border-gray-200" style={{ height: HEADER_H }}>
              <div
                className="sticky left-0 z-30 bg-white shrink-0 flex items-end pb-1.5 px-3 border-r border-gray-200"
                style={{ width: LEFT_W, boxShadow: "2px 0 6px -2px rgba(0,0,0,0.08)" }}
              >
                <span className="text-xs font-medium text-gray-500">
                  {viewDimension === "person" ? "人员 / 任务" : "任务名称"}
                </span>
              </div>
              <div className="relative overflow-hidden" style={{ width: chartWidth }}>
                {todayOff !== null && (
                  <div className="absolute inset-y-0 pointer-events-none z-10" style={{ left: todayOff * ppd, width: 2, background: "rgba(248,113,113,0.8)" }} />
                )}
                {viewMode === "month" && monthSegs.map((s) => (
                  <div key={s.label} className="absolute inset-y-0 flex items-center justify-center text-xs text-gray-500 border-r border-gray-200" style={{ left: s.x, width: s.width }}>
                    {s.label}
                  </div>
                ))}
                {viewMode === "week" && (
                  <>
                    {monthSegs.map((s) => (
                      <div key={s.label} className="absolute top-0 flex items-center justify-center text-xs font-semibold text-gray-600 border-l border-gray-300 border-b border-gray-200" style={{ left: s.x, width: s.width, height: 28 }}>{s.label}</div>
                    ))}
                    {weekSegs.map((s, i) => (
                      <div key={i} className="absolute bottom-0 flex items-center border-l border-gray-200 pl-1 text-[10px] text-gray-400" style={{ left: s.x, width: s.width, height: 28 }}>
                        {s.width >= 22 ? s.label : ""}
                      </div>
                    ))}
                  </>
                )}
                {viewMode === "day" && (
                  <>
                    {monthSegs.map((s) => (
                      <div key={s.label} className="absolute top-0 flex items-center justify-center text-xs font-semibold text-gray-600 border-l border-gray-300 border-b border-gray-200" style={{ left: s.x, width: s.width, height: 28 }}>{s.label}</div>
                    ))}
                    {daySegs.map((s, i) => (
                      <div key={i} className={`absolute bottom-0 flex items-center border-l pl-px text-[9px] ${s.isWeekend ? "text-indigo-400 bg-indigo-50/50 border-indigo-200" : "text-gray-400 border-gray-200"}`} style={{ left: s.x, width: ppd, height: 28 }}>
                        {s.label}
                      </div>
                    ))}
                  </>
                )}
              </div>
            </div>

            {/* ── 任务视图 ── */}
            {viewDimension === "task" && (
              <>
                {allRows.map((task, idx) => renderTaskRow(task, idx))}
                {undated.length > 0 && dated.length > 0 && (
                  <div className="flex border-t border-gray-100">
                    <div className="sticky left-0 bg-white border-r border-gray-200 shrink-0" style={{ width: LEFT_W }} />
                    <div className="px-3 py-1 text-[10px] text-gray-400 italic">↑ 以上任务无时间信息</div>
                  </div>
                )}
              </>
            )}

            {/* ── 人员视图 ── */}
            {viewDimension === "person" && personGroups.map((group) => (
              <Fragment key={group.name}>
                {/* 人员分组标题行 */}
                <div className="flex border-b border-indigo-100" style={{ height: GROUP_H }}>
                  <div
                    className="sticky left-0 z-10 shrink-0 flex items-center gap-2 px-3 bg-indigo-50 border-r border-indigo-200"
                    style={{ width: LEFT_W, boxShadow: "2px 0 6px -2px rgba(0,0,0,0.06)" }}
                  >
                    <span className="text-sm">👤</span>
                    <span className="text-xs font-semibold text-indigo-700 truncate">{group.name}</span>
                    <span className="ml-auto text-[10px] text-indigo-400 shrink-0">{group.tasks.length} 项</span>
                  </div>
                  <div className="bg-indigo-50/40 border-b border-indigo-100" style={{ width: chartWidth }}>
                    {/* 月份分割线（组标题行也显示）*/}
                    {monthSegs.map((s, i) => (
                      <div key={i} className="absolute inset-y-0 border-l border-indigo-100" style={{ left: s.x }} />
                    ))}
                  </div>
                </div>
                {/* 该人员的任务行 */}
                {group.tasks.map((task, idx) => renderTaskRow(task, idx, idx % 2 === 1 ? "bg-slate-50" : "bg-white"))}
              </Fragment>
            ))}

          </div>
        </div>
      )}

      {/* ── 图例 ── */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-gray-100 bg-white px-4 py-2 shrink-0">
        {Object.entries(STATUS_CONFIG).map(([, v]) => (
          <div key={v.label} className="flex items-center gap-1.5">
            <span className="h-3 w-5 rounded-sm" style={{ background: v.bg }} />
            <span className="text-xs font-medium" style={{ color: v.bg }}>{v.label}</span>
          </div>
        ))}
        <div className="ml-2 flex items-center gap-1.5">
          <span className="h-3 w-0.5 rounded-full bg-red-500" />
          <span className="text-xs text-red-500">今日</span>
        </div>
        <div className="ml-auto flex items-center gap-2 text-[10px] text-gray-400 flex-wrap">
          <span className="flex items-center gap-1">
            <span className="inline-flex items-center rounded px-1.5 py-0.5 text-[9px] font-bold bg-red-500 text-white">紧急</span>
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-flex items-center rounded px-1.5 py-0.5 text-[9px] font-bold bg-orange-400 text-white">高</span>
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-yellow-400" /> 中
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-gray-300" /> 低
          </span>
        </div>
      </div>
    </div>
  );
}
