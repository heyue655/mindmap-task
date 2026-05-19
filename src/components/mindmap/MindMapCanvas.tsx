"use client";
import { useState, useEffect, useRef, useCallback } from "react";
import dayjs from "dayjs";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import {
  ReactFlow, Background, Controls, MiniMap,
  useNodesState, useEdgesState, useReactFlow, useNodesInitialized,
  Position,
  type Node, type Edge,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import api from "@/lib/api";
import MindMapNodeComponent, { type MindMapNodeData } from "./MindMapNode";
import BracketNode from "./BracketNode";
import TreeBranchEdge from "./TreeBranchEdge";
import { NodeDrawer } from "./NodeDrawer";
import { AssignFromNodeModal } from "./AssignFromNodeModal";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { UserPicker, PickableUser } from "@/components/ui/UserPicker";
import { useAuthStore } from "@/store/auth";

const nodeTypes = { mindmap: MindMapNodeComponent, bracket: BracketNode };
const edgeTypes = { treeBranch: TreeBranchEdge };

// Module-level dedup cache: prevents concurrent /mindmap/init calls (e.g. React StrictMode
// double-invocation) from both seeing 0 nodes and creating two root nodes.
const initInFlight = new Map<string, Promise<void>>();

// ─── 组织架构上下树形布局 ─────────────────────────────────────────────────────
function buildOrgFlowData(rawNodes: any[], flowNodes: Node[], flowEdges: Edge[]) {
  const X_GAP = 200; // 同层节点水平间距
  const Y_GAP = 120; // 层级垂直间距

  const nodeMap: Record<number, any> = {};
  rawNodes.forEach((n) => { nodeMap[n.id] = { ...n }; });

  const childrenMap: Record<string, any[]> = {};
  rawNodes.forEach((n) => {
    const key = String(n.parentId ?? "root");
    if (!childrenMap[key]) childrenMap[key] = [];
    childrenMap[key].push(nodeMap[n.id]);
  });
  Object.values(childrenMap).forEach((arr) => arr.sort((a, b) => a.order - b.order));

  // 递归计算每棵子树的宽度（叶节点宽=1，父节点宽=子节点宽之和）
  function subtreeWidth(nodeId: any): number {
    const key = nodeId != null ? String(nodeId) : "root";
    const children = childrenMap[key] ?? [];
    if (children.length === 0) return 1;
    return children.reduce((sum: number, c: any) => sum + subtreeWidth(c.id), 0);
  }

  // 递归设置 _x/_y/_depth，xOffset 是当前子树左边界的列位置
  function layoutOrg(nodeId: any, depth: number, xOffset: number) {
    const key = nodeId != null ? String(nodeId) : "root";
    const children = childrenMap[key] ?? [];
    const width = subtreeWidth(nodeId);

    if (nodeId != null) {
      nodeMap[nodeId]._x = (xOffset + width / 2 - 0.5) * X_GAP;
      nodeMap[nodeId]._y = depth * Y_GAP;
      nodeMap[nodeId]._depth = depth; // 记录深度供竖排判断
    }

    let cursor = xOffset;
    for (const child of children) {
      const w = subtreeWidth(child.id);
      layoutOrg(child.id, depth + 1, cursor);
      cursor += w;
    }
  }

  layoutOrg(null, -1, 0);

  // 构建 Flow 节点
  rawNodes.forEach((n) => {
    const node = nodeMap[n.id];
    const depth: number = node._depth ?? 0;
    flowNodes.push({
      id: String(n.id),
      type: "mindmap",
      position: { x: node._x ?? 0, y: node._y ?? 0 },
      sourcePosition: Position.Bottom,
      targetPosition: Position.Top,
      data: {
        label: n.title,
        type: n.type,
        task: n.task ?? null,
        summary: null,
        imageUrl: n.imageUrl ?? null,
        attachments: n.attachments ?? null,
        layoutDirection: "TB",
        verticalText: depth >= 2, // 第三级（depth=2）及以下竖排
      } satisfies MindMapNodeData,
    });
  });

  // 构建边：上下直连
  rawNodes.forEach((n) => {
    if (!n.parentId) return;
    flowEdges.push({
      id: `e-${n.parentId}-${n.id}`,
      source: String(n.parentId),
      target: String(n.id),
      type: "smoothstep",
      style: { stroke: "#94a3b8", strokeWidth: 1.5 },
    });
  });

  return { nodes: flowNodes, edges: flowEdges };
}

// ─── 将后端节点数组转为 React Flow nodes + edges ───────────────────────────
function buildFlowData(rawNodes: any[], template = "yearly", collapsedIds: Set<string> = new Set()) {
  const flowNodes: Node[] = [];
  const flowEdges: Edge[] = [];

  // org 模板走独立的上下布局分支
  if (template === "org") {
    return buildOrgFlowData(rawNodes, flowNodes, flowEdges);
  }

  const nodeMap: Record<number, any> = {};
  rawNodes.forEach((n) => { nodeMap[n.id] = n; });

  // ── Step 0: Separate quarters from tree nodes ─────────────────────────
  const quarters = rawNodes.filter((n) => n.type === "quarter");
  const nonQuarters = rawNodes.filter((n) => n.type !== "quarter");

  // Build children map for non-quarter nodes only
  const fullChildrenMap: Record<string, any[]> = {};
  nonQuarters.forEach((n) => {
    const key = String(n.parentId ?? "root");
    if (!fullChildrenMap[key]) fullChildrenMap[key] = [];
    fullChildrenMap[key].push(n);
  });
  Object.values(fullChildrenMap).forEach((arr) => arr.sort((a, b) => a.order - b.order));

  // 布局用 childrenMap：折叠节点视为叶节点（其子节点不参与布局计算，从而让兄弟节点紧凑靠拢）
  const childrenMap: Record<string, any[]> = {};
  nonQuarters.forEach((n) => {
    if (n.parentId != null && collapsedIds.has(String(n.parentId))) return;
    const key = String(n.parentId ?? "root");
    if (!childrenMap[key]) childrenMap[key] = [];
    childrenMap[key].push(n);
  });
  Object.values(childrenMap).forEach((arr) => arr.sort((a, b) => a.order - b.order));

  // ── Step 1: Recursive tree layout on non-quarter nodes only ──────────
  const X_GAP = 220;
  const NODE_Y_GAP = 20; // 节点边缘之间的最小间距（px）

  /**
   * 估算节点卡片的像素高度（nodeOrigin=[0.5,0.5]，position 是中心点）。
   * 必须与 MindMapNode.tsx 的实际渲染高度保持同步。
   */
  function estimateNodeHeight(node: any): number {
    // 基础：标题 + 上下内边距 (py-2 = 8px×2 = 16px) + 文字 ~20px
    let h = 44;
    if (node.type !== "custom") return h;

    // 附件区域（h-14=56px 图片 / chip，加上 mt-2=8px）
    const hasAttachments = node.attachments
      ? (() => { try { return (JSON.parse(node.attachments) as any[]).length > 0; } catch { return false; } })()
      : !!node.imageUrl;
    if (hasAttachments) h += 64; // 单行附件缩略图/chip 高度 + margin

    if (!node.task) return h;
    h += 30;  // 优先级 + 状态 badge 行（mt-3 + flex + gap）
    h += 16;  // 进度条 + margin
    if (node.task.assignees?.some((a: any) => a.acceptStatus === "pending")) h += 26; // 指派中 badge
    const hasAssignees = (node.task.assignees?.length ?? 0) > 0 || !!node.task.assignee;
    if (hasAssignees) h += 18; // 负责人姓名行
    return h;
  }

  // yCursor 追踪下一个可用的像素顶部坐标
  let yCursor = 0;

  function layout(nodeId: any, depth: number): number {
    // 返回本节点/子树的中心 Y 坐标
    const key = nodeId != null ? String(nodeId) : "root";
    const children = childrenMap[key] ?? [];
    if (children.length === 0) {
      if (nodeId == null) return 0;
      const node = nodeMap[nodeId];
      const h = estimateNodeHeight(node);
      const cy = yCursor + h / 2;
      node._x = depth * X_GAP;
      node._y = cy;
      yCursor += h + NODE_Y_GAP;
      return cy;
    }
    let firstCY = -1, lastCY = -1;
    children.forEach((child) => {
      const cy = layout(child.id, depth + 1);
      if (firstCY < 0) firstCY = cy;
      lastCY = cy;
    });
    const midCY = (firstCY + lastCY) / 2;
    if (nodeId != null) {
      nodeMap[nodeId]._x = depth * X_GAP;
      nodeMap[nodeId]._y = midCY;
      // 父节点自身有高度，确保 yCursor 至少推进到父节点底部 + 间距，
      // 防止父节点与下一个兄弟节点在视觉上重叠
      const parentH = estimateNodeHeight(nodeMap[nodeId]);
      const minYCursor = midCY + parentH / 2 + NODE_Y_GAP;
      if (yCursor < minYCursor) yCursor = minYCursor;
    }
    return midCY;
  }

  layout(null, -1);

  // ── Step 2: globalMaxX across ALL non-quarter nodes ──────────────────
  const allX = nonQuarters.map((n) => (n._x ?? 0) as number);
  const globalMaxX = allX.length > 0 ? Math.max(...allX) : 0;

  const BRACKET_W = 16;
  const NODE_WIDTH = 240;   // generous estimate — accounts for task-content nodes with long assignee names
  const BRACKET_GAP = 36;   // gap between node right edge and bracket
  const QUARTER_GAP = 20;   // gap between bracket right edge and quarter node

  const BRACKET_X = globalMaxX + NODE_WIDTH + BRACKET_GAP;
  const QUARTER_X = BRACKET_X + BRACKET_W + QUARTER_GAP;

  // ── Step 3: Root node's direct month children (sorted by order) ──────
  const rootNode = rawNodes.find((n) => n.type === "root");
  const monthSiblings = rootNode
    ? (childrenMap[String(rootNode.id)] ?? [])
        .filter((n: any) => n.type === "month")
        .sort((a: any, b: any) => a.order - b.order)
    : [];

  // ── Step 4: Position each quarter + bracket ───────────────────────────
  // Q_i (order=i, 0-indexed) → months with month.order ∈ [i*3, i*3+2]
  quarters.forEach((q) => {
    const groupMonths = monthSiblings.filter(
      (m: any) => m.order >= q.order * 3 && m.order <= q.order * 3 + 2,
    );
    if (groupMonths.length === 0) return;

    const ys = groupMonths.map((m: any) => m._y ?? 0);
    const topY = Math.min(...ys);
    const bottomY = Math.max(...ys);
    const midY = (topY + bottomY) / 2;

    const PADDING = 22;   // extend bracket above/below outermost month center
    q._bracketX = BRACKET_X;
    q._bracketY = (topY + bottomY) / 2;   // center Y (nodeOrigin=[0.5,0.5])
    q._bracketH = bottomY - topY + PADDING * 2;
    q._x = QUARTER_X;
    q._y = midY;
  });

  // ── Step 5: Summary stats helper ─────────────────────────────────────
  function countDesc(id: number): { nodeCount: number; taskCount: number; doneCount: number } {
    const children = fullChildrenMap[String(id)] ?? [];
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

  // ── Step 6: Build React Flow nodes ───────────────────────────────────
  // 6a. Non-quarter nodes
  // origin=[0,0.5]：position.x 为节点左边缘，确保同深度所有卡片左侧对齐
  nonQuarters.forEach((n) => {
    let summary = null;
    flowNodes.push({
      id: String(n.id),
      type: "mindmap",
      position: { x: n._x ?? 0, y: n._y ?? 0 },
      origin: [0, 0.5] as [number, number],
      data: { label: (n.type === "custom" && n.task?.title) ? n.task.title : n.title, type: n.type, task: n.task ?? null, summary, imageUrl: n.imageUrl ?? null, attachments: n.attachments ?? null } satisfies MindMapNodeData,
    });
  });

  // 6b. Quarter nodes + bracket nodes
  quarters.forEach((q) => {
    if (q._bracketX == null) return;

    // Summary stats for the quarter
    const groupMonths = monthSiblings.filter(
      (m: any) => m.order >= q.order * 3 && m.order <= q.order * 3 + 2,
    );
    let nodeCount = 0, taskCount = 0, doneCount = 0;
    for (const m of groupMonths) {
      const s = countDesc(m.id);
      nodeCount += s.nodeCount; taskCount += s.taskCount; doneCount += s.doneCount;
    }
    const summary = { nodeCount, taskCount, doneCount };

    // Bracket node (purely visual, not interactive)
    flowNodes.push({
      id: `bracket-${q.id}`,
      type: "bracket",
      position: { x: q._bracketX, y: q._bracketY },
      data: { height: q._bracketH },
      draggable: false,
      selectable: false,
    });

    // Quarter node
    flowNodes.push({
      id: String(q.id),
      type: "mindmap",
      position: { x: q._x, y: q._y },
      data: { label: q.title, type: q.type, task: null, summary } satisfies MindMapNodeData,
    });
  });

  // ── Step 7: Edges — non-quarter nodes only (no edges to/from quarters or brackets) ──
  nonQuarters.forEach((n) => {
    if (!n.parentId) return;
    // stub=true → 父节点有多个子节点时，在竖主干前留出一段水平短线（tree-trunk 效果）
    const siblingCount = (childrenMap[String(n.parentId)] ?? []).length;
    flowEdges.push({
      id: `e-${n.parentId}-${n.id}`,
      source: String(n.parentId),
      target: String(n.id),
      type: "treeBranch",
      style: { stroke: "#94a3b8", strokeWidth: 1.5 },
      data: { stub: siblingCount > 1 },
    });
  });

  return { nodes: flowNodes, edges: flowEdges };
}

// ─── 计算因折叠而需要隐藏的节点 ID 集合（递归隐藏所有子节点） ────────────────────
function computeHiddenIds(rawNodes: any[], collapsedIds: Set<string>): Set<string> {
  const childrenOf: Record<number, number[]> = {};
  rawNodes.forEach((n) => {
    if (n.parentId != null) {
      if (!childrenOf[n.parentId]) childrenOf[n.parentId] = [];
      childrenOf[n.parentId].push(n.id);
    }
  });

  const hidden = new Set<string>();
  function hideDescendants(nodeId: number) {
    (childrenOf[nodeId] ?? []).forEach((childId) => {
      hidden.add(String(childId));
      hideDescendants(childId);
    });
  }
  collapsedIds.forEach((id) => {
    const num = parseInt(id, 10);
    if (!isNaN(num)) hideDescendants(num);
  });
  return hidden;
}

// ─── 类型 ─────────────────────────────────────────────────────────────────────
interface ContextMenu { nodeId: string; rawNode: any; x: number; y: number }

// ─── 首次加载初始折叠：按深度规则 ─────────────────────────────────────────────────
// 所有模板：根(depth1)→二级(depth2)→三级(depth3) 共 3 层可见，depth≥3 且有子节点则折叠。
// 年度模板额外规则：月份节点（depth2）中，非当月的月份额外折叠（其子节点不可见）。
// 注意：yearly 模板的树结构为 root→月份/季度（均为 depth2），季度是月份的兄弟节点
//       而非父节点，故 yearly 与其他模板使用相同的 depth 阈值（3）。
function computeInitialCollapsedIds(rawNodes: any[], tmpl: string): Set<string> {
  // 构建父→子映射
  const childrenOf: Record<number, number[]> = {};
  rawNodes.forEach((n: any) => {
    if (n.parentId != null) {
      if (!childrenOf[n.parentId]) childrenOf[n.parentId] = [];
      childrenOf[n.parentId].push(n.id);
    }
  });

  // BFS 计算每个节点的深度（根节点 depth = 1）
  const depthMap: Record<number, number> = {};
  const rootNode = rawNodes.find((n: any) => n.parentId == null);
  if (!rootNode) return new Set();
  const queue: Array<{ id: number; depth: number }> = [{ id: rootNode.id, depth: 1 }];
  while (queue.length > 0) {
    const { id, depth } = queue.shift()!;
    depthMap[id] = depth;
    (childrenOf[id] ?? []).forEach((childId) => queue.push({ id: childId, depth: depth + 1 }));
  }

  const collapsed = new Set<string>();

  if (tmpl === "yearly") {
    const currentMonth = new Date().getMonth(); // 0-indexed
    rawNodes.forEach((n: any) => {
      if ((childrenOf[n.id]?.length ?? 0) === 0) return; // 叶节点无需折叠
      // 非当月的月份节点：折叠（其子节点不可见）
      if (n.type === "month" && n.order !== currentMonth) {
        collapsed.add(String(n.id));
        return;
      }
      // depth >= 3 且有子节点：折叠，保证最多只展示 3 层
      const depth = depthMap[n.id] ?? 1;
      if (depth >= 3) collapsed.add(String(n.id));
    });
  } else {
    // 非年度模板：depth >= 3 且有子节点的折叠（展示 3 层：根→二级→三级）
    rawNodes.forEach((n: any) => {
      const depth = depthMap[n.id] ?? 1;
      if (depth >= 3 && (childrenOf[n.id]?.length ?? 0) > 0) {
        collapsed.add(String(n.id));
      }
    });
  }

  return collapsed;
}

// ─── 初始加载后自动聚焦到目标节点 ───────────────────────────────────────────────
// 使用 useNodesInitialized 等待 ReactFlow 完成所有节点的 DOM 测量后再调用 fitView，
// 避免 setTimeout 固定延迟在慢机器/节点多时不可靠的问题。
function AutoFitView({ targetIds }: { targetIds: string[] }) {
  const { fitView } = useReactFlow();
  const nodesInitialized = useNodesInitialized();
  const fittedRef = useRef(false);
  useEffect(() => {
    if (targetIds.length === 0 || fittedRef.current || !nodesInitialized) return;
    fittedRef.current = true;
    fitView({
      nodes: targetIds.map((id) => ({ id })),
      padding: 0.4,
      minZoom: 0.75,
      maxZoom: 1.0,
      duration: 600,
    });
  }, [targetIds, nodesInitialized, fitView]);
  return null;
}

// ─── 组件 ─────────────────────────────────────────────────────────────────────
export default function MindMapCanvas({ year, mindMapId }: { year: number; mindMapId?: number | null }) {
  const { user } = useAuthStore();
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [rawNodes, setRawNodes] = useState<any[]>([]);
  const [template, setTemplate] = useState("yearly");
  const [loading, setLoading] = useState(true);
  const [fitTargetIds, setFitTargetIds] = useState<string[]>([]);

  // ── 折叠/展开状态 ──────────────────────────────────────────────────────────
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set());
  const collapsedIdsRef = useRef<Set<string>>(new Set());
  // 用于判断是否为当前 mindmap 的首次加载（切换 mindmap 时重置）
  const isInitialLoadRef = useRef(true);
  // 缓存最后一次 buildFlowData 结果，折叠变化时直接复用（避免重复布局计算）
  const builtNodesRef = useRef<Node[]>([]);
  const builtEdgesRef = useRef<Edge[]>([]);

  // 右键菜单
  const [contextMenu, setContextMenu] = useState<ContextMenu | null>(null);
  // 删除普通节点确认弹窗
  const [pendingDeleteNodeId, setPendingDeleteNodeId] = useState<number | null>(null);
  // 删除任务节点/任务确认弹窗
  const [pendingDeleteTask, setPendingDeleteTask] = useState<{ taskId: number; taskTitle: string; acceptedNames: string[] } | null>(null);
  const [deletingTask, setDeletingTask] = useState(false);

  // 右侧详情抽屉
  const [drawerNode, setDrawerNode] = useState<any | null>(null);

  // Modal states
  const [addModal, setAddModal]           = useState<{ open: boolean; parentId: string }>({ open: false, parentId: "" });
  const [addTaskModal, setAddTaskModal]   = useState<{ open: boolean; parentId: string }>({ open: false, parentId: "" });
  const [convertModal, setConvertModal]   = useState<{ open: boolean; node: any | null }>({ open: false, node: null });
  const [editModal, setEditModal]         = useState<{ open: boolean; node: any | null }>({ open: false, node: null });
  const [assignFromNodeModal, setAssignFromNodeModal] = useState<{ open: boolean; node: any | null }>({ open: false, node: null });
  const [allUsers, setAllUsers]           = useState<any[]>([]);

  // Form states
  const [newNodeTitle, setNewNodeTitle]   = useState("");
  const [convertForm, setConvertForm]     = useState({ priority: "medium", startDate: dayjs().format("YYYY-MM-DD"), endDate: dayjs().format("YYYY-MM-DD"), description: "", assigneeIds: [] as number[] });
  const [addTaskForm, setAddTaskForm]     = useState({ title: "", priority: "medium", startDate: dayjs().format("YYYY-MM-DD"), endDate: dayjs().format("YYYY-MM-DD"), assigneeIds: [] as number[] });
  const [editTitle, setEditTitle]         = useState("");
  const [actionLoading, setActionLoading] = useState(false);

  // fitView 触发器（已移除折叠后自动缩放）
  const [urgeLoading, setUrgeLoading]     = useState(false);

  // 附件上传
  const [pendingAttachments, setPendingAttachments] = useState<{ url: string; name: string; type: string }[]>([]);
  const [attachUploading, setAttachUploading]       = useState(false);
  const attachFileRef                               = useRef<HTMLInputElement>(null);
  // 图片预览（全屏）
  const [previewUrl, setPreviewUrl]                 = useState<string | null>(null);

  const rawNodesRef = useRef<any[]>([]);
  const templateRef = useRef("yearly");
  const draggingNodeIdRef = useRef<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const dropTargetIdRef = useRef<string | null>(null);
  const nodesRef = useRef<Node[]>([]);

  // 保持 ref 与 state 同步
  useEffect(() => { nodesRef.current = nodes; }, [nodes]);
  useEffect(() => { dropTargetIdRef.current = dropTargetId; }, [dropTargetId]);

  // ── 折叠切换回调（stable，注入到每个节点 data） ────────────────────────────
  const toggleCollapse = useCallback((nodeId: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      collapsedIdsRef.current = next;
      return next;
    });
  }, []);

  // ── 将折叠/hasChildren/callback 注入到已布局节点，并应用 hidden ────────────
  function applyCollapseToFlow(
    builtNodes: Node[],
    builtEdges: Edge[],
    raw: any[],
    collapsed: Set<string>,
  ) {
    const hiddenIds = computeHiddenIds(raw, collapsed);
    const childrenCountOf: Record<string, number> = {};
    raw.forEach((n: any) => {
      if (n.parentId != null) {
        const key = String(n.parentId);
        childrenCountOf[key] = (childrenCountOf[key] ?? 0) + 1;
      }
    });

    const finalNodes = builtNodes.map((n) => ({
      ...n,
      hidden: hiddenIds.has(n.id),
      data: {
        ...n.data,
        hasChildren:       (childrenCountOf[n.id] ?? 0) > 0,
        isCollapsed:       collapsed.has(n.id),
        onToggleCollapse:  toggleCollapse,
      },
    }));
    const finalEdges = builtEdges.map((e) => ({
      ...e,
      hidden: hiddenIds.has(e.source) || hiddenIds.has(e.target),
    }));
    return { finalNodes, finalEdges };
  }

  // ── 拖拽辅助：找到最近的有效 drop target 节点 ────────────────────────────
  function findDropTarget(draggedFlowNode: Node, allNodes: Node[]): string | null {
    const raw = rawNodesRef.current.find((n) => String(n.id) === draggedFlowNode.id);
    if (!raw || raw.type !== "custom") return null;

    // 用拖拽节点的中心坐标（nodeOrigin=[0.5,0.5]，position 本身就是中心）
    const dx_pos = draggedFlowNode.position.x;
    const dy_pos = draggedFlowNode.position.y;

    // 触发半径：只要拖拽节点中心进入目标节点 ±HALO px 的范围即高亮
    const HALO = 180;

    let best: string | null = null;
    let bestDist = Infinity;

    for (const n of allNodes) {
      if (n.id === draggedFlowNode.id) continue;
      if (n.id.startsWith("bracket-")) continue;
      const r = rawNodesRef.current.find((x) => String(x.id) === n.id);
      if (!r || r.type === "root" || r.type === "quarter") continue;

      const dx = dx_pos - n.position.x;
      const dy = dy_pos - n.position.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < HALO && dist < bestDist) { bestDist = dist; best = n.id; }
    }
    return best;
  }

  // 更新节点的 isDropTarget / isDragging data（不触发 rawNodes 重建）
  function applyDragOverlay(draggingId: string | null, targetId: string | null) {
    setNodes((prev) =>
      prev.map((n) => ({
        ...n,
        data: {
          ...n.data,
          isDragging:   draggingId != null && n.id === draggingId,
          isDropTarget: targetId   != null && n.id === targetId,
        },
      })),
    );
  }

  const onNodeDragStart = useCallback((_: React.MouseEvent, node: Node) => {
    const raw = rawNodesRef.current.find((n) => String(n.id) === node.id);
    if (!raw || raw.type !== "custom") return;
    draggingNodeIdRef.current = node.id;
    // 隐藏与被拖拽节点相连的边
    setEdges((prev) => prev.map((e) =>
      e.source === node.id || e.target === node.id
        ? { ...e, hidden: true }
        : e,
    ));
    applyDragOverlay(node.id, null);
  }, []);

  const onNodeDrag = useCallback((_: React.MouseEvent, node: Node) => {
    if (!draggingNodeIdRef.current) return;
    const target = findDropTarget(node, nodesRef.current);
    if (target !== dropTargetIdRef.current) {
      setDropTargetId(target);
      dropTargetIdRef.current = target;
      applyDragOverlay(node.id, target);
    }
  }, []);

  const onNodeDragStop = useCallback(async (_: React.MouseEvent, node: Node) => {
    const draggingId = draggingNodeIdRef.current;
    draggingNodeIdRef.current = null;
    const currentTarget = dropTargetIdRef.current;
    setDropTargetId(null);
    dropTargetIdRef.current = null;

    const revertLayout = () => {
      const { finalNodes, finalEdges } = applyCollapseToFlow(builtNodesRef.current, builtEdgesRef.current, rawNodesRef.current, collapsedIdsRef.current);
      setNodes(finalNodes); setEdges(finalEdges);
    };

    if (!draggingId || !currentTarget) {
      applyDragOverlay(null, null);
      revertLayout();
      return;
    }

    // 权限校验：绑定了任务的节点，只有任务创建人可以拖动（修改父节点）
    const rawNode = rawNodesRef.current.find((n) => String(n.id) === draggingId);
    if (rawNode?.task && Number(rawNode.task.creatorId) !== Number(user?.id)) {
      const { toast } = await import("@/store/toast");
      toast.error("只有任务创建人可以调整此节点的位置");
      applyDragOverlay(null, null);
      revertLayout();
      return;
    }

    const newParentIdNum = parseInt(currentTarget, 10);
    const newOrder = rawNodesRef.current.filter((n) => n.parentId === newParentIdNum).length;

    try {
      await api.patch(`/mindmap/nodes/${draggingId}`, { parentId: newParentIdNum, order: newOrder });
      await loadData(true);
    } catch {
      revertLayout();
    }
    applyDragOverlay(null, null);
  }, [user]);

  async function loadData(silent = false) {
    if (!silent) setLoading(true);
    try {
      // mindMapId 优先；否则回退到 year 参数（向后兼容）
      const query = mindMapId ? `/mindmap?mindMapId=${mindMapId}` : `/mindmap?year=${year}`;
      const res = await api.get(query);
      // API 现在返回 { nodes, template }；旧路径（year 查询）仍可能返回数组（向后兼容）
      const payload = res.data.data;
      const data: any[] = Array.isArray(payload) ? payload : (payload.nodes ?? []);
      const tmpl: string = Array.isArray(payload) ? "yearly" : (payload.template ?? "yearly");

      if (data.length === 0 && !mindMapId) {
        // 旧路径：按年份自动初始化
        const key = `${user?.id ?? "anon"}-${year}`;
        if (!initInFlight.has(key)) {
          const p = api.post("/mindmap/init", { year }).then(() => {}).finally(() => initInFlight.delete(key));
          initInFlight.set(key, p);
        }
        await initInFlight.get(key);
        const res2 = await api.get(`/mindmap?year=${year}`);
        const payload2 = res2.data.data;
        const data2: any[] = Array.isArray(payload2) ? payload2 : (payload2.nodes ?? []);
        rawNodesRef.current = data2;
        setRawNodes(data2);
        setTemplate("yearly");
        templateRef.current = "yearly";
      } else {
        rawNodesRef.current = data;
        setRawNodes(data);
        setTemplate(tmpl);
        templateRef.current = tmpl;
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }

  // 切换 mindmap 时重置折叠与 fitView 状态
  useEffect(() => {
    isInitialLoadRef.current = true;
    const empty = new Set<string>();
    setCollapsedIds(empty);
    collapsedIdsRef.current = empty;
    setFitTargetIds([]);
    loadData();
  }, [year, mindMapId]);

  // 自动刷新：30s 定时 + 切回前台时静默刷新（解决被指派人节点延迟问题）
  const loadDataRef = useRef<(silent?: boolean) => void>(() => {});
  useEffect(() => { loadDataRef.current = loadData; });

  useEffect(() => {
    const id = setInterval(() => loadDataRef.current(true), 30_000);
    return () => clearInterval(id);
  }, [mindMapId]);

  useEffect(() => {
    const onVisible = () => { if (!document.hidden) loadDataRef.current(true); };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [mindMapId]);

  // 获取全量用户列表（供负责人选人用）
  useEffect(() => {
    api.get("/users").then((r) => {
      setAllUsers(r.data.data ?? []);
    }).catch(() => {});
  }, []);

  // rawNodes 变化时：重建布局 + 初始折叠（首次加载）+ 应用折叠 + fitView
  useEffect(() => {
    if (rawNodes.length === 0) return;
    const tmpl = templateRef.current;

    // ── 首次加载：按深度规则初始化折叠状态（必须在 buildFlowData 之前计算） ──
    let effectiveCollapsed = collapsedIdsRef.current;
    if (isInitialLoadRef.current) {
      isInitialLoadRef.current = false;
      const toCollapse = computeInitialCollapsedIds(rawNodes, tmpl);
      effectiveCollapsed = toCollapse;
      collapsedIdsRef.current = toCollapse;
      setCollapsedIds(toCollapse);
    }

    const { nodes: built, edges: builtE } = buildFlowData(rawNodes, tmpl, effectiveCollapsed);
    builtNodesRef.current = built;
    builtEdgesRef.current = builtE;

    // 应用折叠
    const { finalNodes, finalEdges } = applyCollapseToFlow(built, builtE, rawNodes, effectiveCollapsed);
    setNodes(finalNodes);
    setEdges(finalEdges);

    // ── fitView（首次加载时：聚焦当月） ──
    if (fitTargetIds.length === 0) {
      if (tmpl !== "yearly") {
        setFitTargetIds(rawNodes.map((nd: any) => String(nd.id)));
      } else {
        const currentMonth = new Date().getMonth();
        const currentMonthNode = rawNodes.find((nd: any) => nd.type === "month" && nd.order === currentMonth);

        if (currentMonthNode) {
          // 递归收集当月下所有任务节点（type=custom && taskId 非空）
          const getTaskNodes = (parentId: number): any[] => {
            const children = rawNodes.filter((n: any) => n.parentId === parentId);
            const result: any[] = [];
            for (const c of children) {
              if (c.type === "custom" && c.taskId) result.push(c);
              result.push(...getTaskNodes(c.id));
            }
            return result;
          };
          const allTaskNodes  = getTaskNodes(currentMonthNode.id);
          const undoneTaskNodes = allTaskNodes.filter((n: any) => n.task?.status !== "done");

          // 按优先级依次查找第一个未完成任务：紧急 → 高 → 中 → 低
          const PRIORITY_ORDER = ["urgent", "high", "medium", "low"];
          let targetNode: any = null;
          for (const p of PRIORITY_ORDER) {
            const found = undoneTaskNodes.find((n: any) => n.task?.priority === p);
            if (found) { targetNode = found; break; }
          }
          // 没有未完成任务 → 聚焦最后一个任务（已完成也好）
          if (!targetNode && allTaskNodes.length > 0) {
            targetNode = allTaskNodes[allTaskNodes.length - 1];
          }

          if (targetNode) {
            // 同时包含当月节点，让用户能看到所在月份的标题
            setFitTargetIds([String(currentMonthNode.id), String(targetNode.id)]);
          } else {
            // 当月没有任何任务节点，仅聚焦当月
            setFitTargetIds([String(currentMonthNode.id)]);
          }
        } else {
          // 兜底：聚焦所有节点
          setFitTargetIds(rawNodes.map((nd: any) => String(nd.id)));
        }
      }
    }

    // 如果抽屉正在展示某节点，用新数据刷新它
    if (drawerNode) {
      const updated = rawNodes.find((n) => n.id === drawerNode.id);
      if (updated) setDrawerNode(updated);
    }
  }, [rawNodes]);

  // collapsedIds 变化时：重新布局（折叠节点视为叶节点，兄弟/父节点紧凑排列）+ 触发 fitView
  useEffect(() => {
    if (rawNodesRef.current.length === 0) return;
    const tmpl = templateRef.current;
    const { nodes: built, edges: builtE } = buildFlowData(rawNodesRef.current, tmpl, collapsedIds);
    builtNodesRef.current = built;
    builtEdgesRef.current = builtE;
    const { finalNodes, finalEdges } = applyCollapseToFlow(built, builtE, rawNodesRef.current, collapsedIds);
    setNodes(finalNodes);
    setEdges(finalEdges);
    // 折叠/展开不自动调整视口，保持用户当前的缩放与位置
  }, [collapsedIds]);

  // 右键菜单
  const onNodeContextMenu = useCallback((event: React.MouseEvent, node: Node) => {
    if (node.id.startsWith("bracket-")) return;
    event.preventDefault();
    const raw = rawNodesRef.current.find((n) => String(n.id) === node.id);
    setContextMenu({ nodeId: node.id, rawNode: raw, x: event.clientX, y: event.clientY });
  }, []);

  const closeContextMenu = useCallback(() => setContextMenu(null), []);

  // 双击打开详情抽屉
  const onNodeDoubleClick = useCallback((_event: React.MouseEvent, node: Node) => {
    if (node.id.startsWith("bracket-")) return;
    const raw = rawNodesRef.current.find((n) => String(n.id) === node.id);
    if (raw) setDrawerNode(raw);
  }, []);

  // 右键菜单操作
  function ctxAddChild() {
    if (!contextMenu) return;
    closeContextMenu();
    setAddModal({ open: true, parentId: contextMenu.nodeId });
    setNewNodeTitle("");
  }
  function ctxAddChildTask() {
    if (!contextMenu) return;
    closeContextMenu();
    setAddTaskModal({ open: true, parentId: contextMenu.nodeId });
    setAddTaskForm({ title: "", priority: "medium", startDate: dayjs().format("YYYY-MM-DD"), endDate: dayjs().format("YYYY-MM-DD"), assigneeIds: [] });
  }
  function ctxEdit() {
    if (!contextMenu) return;
    const node = contextMenu.rawNode;
    closeContextMenu();
    setEditModal({ open: true, node });
    setEditTitle(node.title);
  }
  function ctxConvert() {
    if (!contextMenu) return;
    const node = contextMenu.rawNode;
    closeContextMenu();
    setConvertModal({ open: true, node });
    setConvertForm({ priority: "medium", startDate: dayjs().format("YYYY-MM-DD"), endDate: dayjs().format("YYYY-MM-DD"), description: "", assigneeIds: [] });
  }
  function ctxAssignFromNode() {
    if (!contextMenu) return;
    const node = contextMenu.rawNode;
    closeContextMenu();
    setAssignFromNodeModal({ open: true, node });
  }
  async function ctxDelete() {
    if (!contextMenu) return;
    const node = contextMenu.rawNode;
    const id = contextMenu.nodeId;
    closeContextMenu();

    // 任务节点：统一走 DELETE /api/tasks/:id
    if (node?.task) {
      const task = node.task;
      // 非创建人拦截
      if (!user || Number(task.creatorId) !== Number(user.id)) {
        const creatorName = task.creator?.name ?? "任务创建人";
        const { toast } = await import("@/store/toast");
        toast.error(`只有任务创建人「${creatorName}」才能删除该任务`);
        return;
      }
      // 收集已接受的负责人姓名
      const acceptedNames: string[] = (task.assignees ?? [])
        .filter((a: any) => a.acceptStatus === "accepted")
        .map((a: any) => a.user?.name ?? "未知");
      setPendingDeleteTask({ taskId: task.id, taskTitle: task.title, acceptedNames });
      return;
    }

    // 普通节点
    setPendingDeleteNodeId(Number(id));
  }

  async function confirmDeleteTask() {
    if (!pendingDeleteTask) return;
    setDeletingTask(true);
    try {
      await api.delete(`/tasks/${pendingDeleteTask.taskId}`);
      setPendingDeleteTask(null);
      loadData(true);
    } catch (e: any) {
      const { toast } = await import("@/store/toast");
      toast.error(e?.response?.data?.error?.message ?? "删除失败，请重试");
    } finally {
      setDeletingTask(false);
    }
  }

  async function ctxUrge() {
    if (!contextMenu) return;
    const node = contextMenu.rawNode;
    const taskId = node?.task?.id;
    if (!taskId) return;
    closeContextMenu();
    setUrgeLoading(true);
    try {
      await api.post(`/tasks/${taskId}/urge`, {});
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

  async function confirmDeleteNode(id: number) {
    setPendingDeleteNodeId(null);
    await api.delete(`/mindmap/nodes/${id}`);
    loadData(true); // 静默刷新，不触发 loading 闪烁
  }

  async function handleAddNode() {
    // 标题和附件二选一，至少填写其中一个
    if (!newNodeTitle.trim() && pendingAttachments.length === 0) return;
    setActionLoading(true);
    try {
      const payload: Record<string, any> = {
        parentId: addModal.parentId,
        title: newNodeTitle.trim(),
        year,
      };
      if (pendingAttachments.length > 0) payload.attachments = pendingAttachments;
      await api.post("/mindmap/nodes", payload);
      setAddModal({ open: false, parentId: "" });
      setNewNodeTitle("");
      setPendingAttachments([]);
      loadData(true); // 静默刷新
    } finally { setActionLoading(false); }
  }

  async function handleAddChildTask() {
    if (!addTaskForm.title.trim()) return;
    setActionLoading(true);
    try {
      // 1. 先创建普通节点
      const nodeRes = await api.post("/mindmap/nodes", {
        parentId: addTaskModal.parentId,
        title: addTaskForm.title.trim(),
        year,
      });
      const newNodeId = nodeRes.data.data?.id;
      if (!newNodeId) throw new Error("节点创建失败");

      // 2. 立即转为任务
      await api.post(`/mindmap/nodes/${newNodeId}/convert`, {
        priority:    addTaskForm.priority,
        startDate:   addTaskForm.startDate || undefined,
        endDate:     addTaskForm.endDate   || undefined,
        assigneeIds: addTaskForm.assigneeIds.length > 0 ? addTaskForm.assigneeIds : undefined,
      });

      setAddTaskModal({ open: false, parentId: "" });
      loadData(true);
    } finally { setActionLoading(false); }
  }

  async function handleConvert() {
    setActionLoading(true);
    try {
      await api.post(`/mindmap/nodes/${convertModal.node.id}/convert`, {
        priority:    convertForm.priority,
        startDate:   convertForm.startDate  || undefined,
        endDate:     convertForm.endDate    || undefined,
        description: convertForm.description || undefined,
        assigneeIds: convertForm.assigneeIds.length > 0 ? convertForm.assigneeIds : undefined,
      });
      setConvertModal({ open: false, node: null });
      loadData(true); // 静默刷新
    } finally { setActionLoading(false); }
  }

  async function handleEdit() {
    if (!editTitle.trim()) return;
    setActionLoading(true);
    try {
      await api.patch(`/mindmap/nodes/${editModal.node.id}`, { title: editTitle.trim() });
      setEditModal({ open: false, node: null });
      loadData(true); // 静默刷新
    } finally { setActionLoading(false); }
  }

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="h-8 w-8 rounded-full border-4 border-blue-500 border-t-transparent animate-spin" />
      </div>
    );
  }

  const ctxNode = contextMenu?.rawNode;
  const isSystemNode = ctxNode?.type === "root" || ctxNode?.type === "quarter" || ctxNode?.type === "month";
  const isRoot       = ctxNode?.type === "root";
  const isQuarter    = ctxNode?.type === "quarter";

  // 是否年度导图：有 quarter 或 month 节点则为年度模板
  const isYearly = rawNodes.some((n) => n.type === "quarter" || n.type === "month");

  // 年度导图：month/custom 可添加子节点；非年度导图：root/custom 可添加子节点
  const canAddChild = isYearly
    ? (ctxNode?.type === "month" || ctxNode?.type === "custom")
    : (ctxNode?.type === "root" || ctxNode?.type === "custom");

  const hasTask      = !!ctxNode?.task;

  return (
    <>
      <ConfirmDialog
        open={pendingDeleteNodeId !== null}
        title="删除节点"
        message="确认删除该节点及其所有子节点？此操作不可撤销。"
        confirmText="删除"
        danger
        onConfirm={() => pendingDeleteNodeId !== null && confirmDeleteNode(pendingDeleteNodeId)}
        onCancel={() => setPendingDeleteNodeId(null)}
      />
      <ConfirmDialog
        open={pendingDeleteTask !== null}
        title="删除任务"
        message={
          pendingDeleteTask
            ? pendingDeleteTask.acceptedNames.length > 0
              ? `此任务已被「${pendingDeleteTask.acceptedNames.join("、")}」接受，此操作会同时删除他们的任务节点，确认删除吗？`
              : `确认删除任务「${pendingDeleteTask.taskTitle}」？此操作不可撤销。`
            : ""
        }
        confirmText={deletingTask ? "删除中…" : "删除"}
        danger
        onConfirm={confirmDeleteTask}
        onCancel={() => setPendingDeleteTask(null)}
      />
      <div className="h-full w-full" onClick={closeContextMenu}>
        <ReactFlow
          nodes={nodes} edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onNodeContextMenu={onNodeContextMenu}
          onNodeDoubleClick={onNodeDoubleClick}
          onNodeDragStart={onNodeDragStart}
          onNodeDrag={onNodeDrag}
          onNodeDragStop={onNodeDragStop}
          onPaneClick={closeContextMenu}
          nodeOrigin={[0.5, 0.5]}
          minZoom={0.3}
          maxZoom={2}
          proOptions={{ hideAttribution: true }}
        >
          <AutoFitView targetIds={fitTargetIds} />
          <Background color="#e2e8f0" gap={20} />
          <Controls showInteractive={false} />
          <MiniMap nodeColor={(n) => {
            const t = (n.data as any)?.type;
            if (t === "root")    return "#2563eb";
            if (t === "quarter") return "#6366f1";
            if (t === "month")   return "#93c5fd";
            return "#e2e8f0";
          }} />
        </ReactFlow>
      </div>

      {/* 右键上下文菜单 */}
      {contextMenu && (
        <div
          className="fixed z-50 min-w-[150px] rounded-xl bg-white border border-gray-200 shadow-xl py-1 text-sm"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            onClick={() => { const raw = contextMenu.rawNode; closeContextMenu(); if (raw) setDrawerNode(raw); }}
            className="flex w-full items-center gap-2 px-4 py-2 text-gray-700 hover:bg-gray-50"
          >
            <span className="text-blue-400">☰</span> 查看详情
          </button>
          {canAddChild && (
            <>
              <button onClick={ctxAddChild} className="flex w-full items-center gap-2 px-4 py-2 text-gray-700 hover:bg-gray-50">
                <span className="text-indigo-500">＋</span> 添加子节点
              </button>
              <button onClick={ctxAddChildTask} className="flex w-full items-center gap-2 px-4 py-2 text-gray-700 hover:bg-gray-50">
                <span className="text-green-500">✚</span> 新建任务节点
              </button>
            </>
          )}
          {!isSystemNode && !hasTask && (
            <button onClick={ctxConvert} className="flex w-full items-center gap-2 px-4 py-2 text-gray-700 hover:bg-gray-50">
              <span className="text-green-500">⇄</span> 转为任务
            </button>
          )}
          {!isSystemNode && (
            <button onClick={ctxAssignFromNode} className="flex w-full items-center gap-2 px-4 py-2 text-gray-700 hover:bg-gray-50">
              <span className="text-orange-500">↗</span> 指派任务
            </button>
          )}
          {hasTask && (() => {
            const t = ctxNode?.task;
            const collabCount = (t?.collaborators?.length ?? 0);
            const isSelfAssignee = t?.assigneeId === user?.id;
            const canUrge = !(isSelfAssignee && collabCount === 0);
            return (
              <button
                onClick={canUrge ? ctxUrge : undefined}
                disabled={!canUrge || urgeLoading}
                className={`flex w-full items-center gap-2 px-4 py-2 ${canUrge ? "text-amber-600 hover:bg-amber-50 cursor-pointer" : "text-gray-300 cursor-not-allowed"}`}
              >
                <span>⚡</span> {urgeLoading ? "发送中…" : "催办"}
              </button>
            );
          })()}
          {/* 编辑名称：非年度图的 root 也可编辑；系统节点（month/quarter/yearly-root）不可编辑 */}
          {(!isSystemNode || (isRoot && !isYearly)) && (
            <button onClick={ctxEdit} className="flex w-full items-center gap-2 px-4 py-2 text-gray-700 hover:bg-gray-50">
              <span className="text-blue-500">✎</span> 编辑名称
            </button>
          )}
          {(!isSystemNode || (isRoot && !isYearly)) && (
            <>
              <div className="my-1 border-t border-gray-100" />
              <button onClick={ctxDelete} className="flex w-full items-center gap-2 px-4 py-2 text-red-600 hover:bg-red-50">
                <span>✕</span> 删除节点
              </button>
            </>
          )}
          {/* 仅年度导图的 root/quarter 显示不可编辑提示 */}
          {isYearly && (isRoot || isQuarter) && (
            <div className="px-4 py-2 text-xs text-gray-400">
              {isRoot ? "根节点不可编辑" : "季度节点不可编辑"}
            </div>
          )}
        </div>
      )}

      {/* 右侧详情抽屉 */}
      <NodeDrawer
        node={drawerNode}
        rawNodes={rawNodes}
        open={!!drawerNode}
        onClose={() => setDrawerNode(null)}
        onRefresh={() => loadData(true)}
      />

      {/* 节点指派任务 Modal */}
      {assignFromNodeModal.open && assignFromNodeModal.node && (
        <AssignFromNodeModal
          node={assignFromNodeModal.node}
          rawNodes={rawNodes}
          onClose={() => setAssignFromNodeModal({ open: false, node: null })}
          onSuccess={() => loadData(true)}
        />
      )}

      {/* 新增子节点 Modal */}
      <Modal
        open={addModal.open}
        onClose={() => { setAddModal({ open: false, parentId: "" }); setPendingAttachments([]); setNewNodeTitle(""); }}
        title="新增子节点"
      >
        <div className="flex flex-col gap-4">
          <Input
            label="节点名称（与附件二选一）"
            placeholder="请输入节点名称（可留空，仅上传附件）"
            value={newNodeTitle}
            onChange={(e) => setNewNodeTitle(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleAddNode()}
            autoFocus
          />

          {/* 附件上传区 */}
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium text-gray-700">节点附件（可选）</label>

            {/* 已上传附件列表 */}
            {pendingAttachments.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {pendingAttachments.map((att, i) => (
                  <div key={i} className="relative group">
                    {att.type?.startsWith("image/") ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={att.url}
                        alt={att.name}
                        className="h-14 w-14 rounded-lg object-cover border border-gray-200 cursor-pointer hover:opacity-80 transition-opacity"
                        onClick={() => setPreviewUrl(att.url)}
                      />
                    ) : (
                      <div className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-gray-50 px-2 py-1.5 text-xs text-gray-600 max-w-[140px]">
                        <svg className="h-3.5 w-3.5 shrink-0 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
                        </svg>
                        <span className="truncate">{att.name}</span>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => setPendingAttachments((prev) => prev.filter((_, j) => j !== i))}
                      className="absolute -top-1 -right-1 hidden group-hover:flex h-4 w-4 items-center justify-center rounded-full bg-red-500 text-white text-[10px] leading-none"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* 上传按钮 */}
            <input
              ref={attachFileRef}
              type="file"
              multiple
              className="hidden"
              onChange={async (e) => {
                const files = e.target.files;
                if (!files || files.length === 0) return;
                setAttachUploading(true);
                try {
                  const uploaded: { url: string; name: string; type: string }[] = [];
                  for (const file of Array.from(files)) {
                    const fd = new FormData();
                    fd.append("file", file);
                    const res = await api.post("/upload/attachment", fd);
                    uploaded.push(res.data.data);
                  }
                  setPendingAttachments((prev) => [...prev, ...uploaded]);
                } catch {
                  // 上传失败静默忽略
                } finally {
                  setAttachUploading(false);
                  if (attachFileRef.current) attachFileRef.current.value = "";
                }
              }}
            />
            <button
              type="button"
              onClick={() => attachFileRef.current?.click()}
              disabled={attachUploading}
              className="flex items-center gap-1.5 self-start rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs text-gray-600 hover:bg-gray-50 disabled:opacity-50 transition-colors"
            >
              {attachUploading ? (
                <>
                  <div className="h-3.5 w-3.5 rounded-full border-2 border-gray-400 border-t-transparent animate-spin" />
                  <span>上传中…</span>
                </>
              ) : (
                <>
                  <svg className="h-3.5 w-3.5 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
                  </svg>
                  <span>上传附件</span>
                </>
              )}
            </button>
          </div>

          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => { setAddModal({ open: false, parentId: "" }); setPendingAttachments([]); setNewNodeTitle(""); }}>取消</Button>
            <Button onClick={handleAddNode} loading={actionLoading} disabled={!newNodeTitle.trim() && pendingAttachments.length === 0}>确认添加</Button>
          </div>
        </div>
      </Modal>

      {/* 直接新建任务节点 Modal */}
      <Modal
        open={addTaskModal.open}
        onClose={() => setAddTaskModal({ open: false, parentId: "" })}
        title="新建任务节点"
      >
        <div className="flex flex-col gap-3">
          <Input
            label="任务名称"
            placeholder="请输入任务名称"
            value={addTaskForm.title}
            onChange={(e) => setAddTaskForm({ ...addTaskForm, title: e.target.value })}
            autoFocus
          />
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-gray-700">优先级</label>
            <select
              value={addTaskForm.priority}
              onChange={(e) => setAddTaskForm({ ...addTaskForm, priority: e.target.value })}
              className="rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500"
            >
              <option value="low">低</option>
              <option value="medium">中</option>
              <option value="high">高</option>
              <option value="urgent">紧急</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label="开始日期" type="date" value={addTaskForm.startDate}
              onChange={(e) => setAddTaskForm({ ...addTaskForm, startDate: e.target.value })} />
            <Input label="结束日期" type="date" value={addTaskForm.endDate}
              onChange={(e) => setAddTaskForm({ ...addTaskForm, endDate: e.target.value })} />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-gray-700">负责人（可选，支持多选）</label>
            <UserPicker
              multiple
              users={allUsers as PickableUser[]}
              value={addTaskForm.assigneeIds}
              onChange={(ids) => setAddTaskForm({ ...addTaskForm, assigneeIds: ids })}
              placeholder="搜索姓名或工号…"
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="secondary" onClick={() => setAddTaskModal({ open: false, parentId: "" })}>取消</Button>
            <Button onClick={handleAddChildTask} loading={actionLoading} disabled={!addTaskForm.title.trim()}>创建任务</Button>
          </div>
        </div>
      </Modal>

      {/* 节点转任务 Modal */}
      <Modal open={convertModal.open} onClose={() => setConvertModal({ open: false, node: null })} title={`转为任务：${convertModal.node?.title}`}>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-gray-700">优先级</label>
            <select value={convertForm.priority}
              onChange={(e) => setConvertForm({ ...convertForm, priority: e.target.value })}
              className="rounded-lg border border-gray-300 px-3 py-2 text-sm">
              <option value="low">低</option>
              <option value="medium">中</option>
              <option value="high">高</option>
              <option value="urgent">紧急</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label="开始日期" type="date" value={convertForm.startDate}
              onChange={(e) => setConvertForm({ ...convertForm, startDate: e.target.value })} />
            <Input label="结束日期" type="date" value={convertForm.endDate}
              onChange={(e) => setConvertForm({ ...convertForm, endDate: e.target.value })} />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-gray-700">负责人（可选，支持多选）</label>
            <UserPicker
              multiple
              users={allUsers as PickableUser[]}
              value={convertForm.assigneeIds}
              onChange={(ids) => setConvertForm({ ...convertForm, assigneeIds: ids })}
              placeholder="搜索姓名或工号…"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-gray-700">备注</label>
            <textarea value={convertForm.description}
              onChange={(e) => setConvertForm({ ...convertForm, description: e.target.value })}
              className="rounded-lg border border-gray-300 px-3 py-2 text-sm h-20 resize-none outline-none focus:border-blue-500"
              placeholder="任务描述（可选）" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setConvertModal({ open: false, node: null })}>取消</Button>
            <Button onClick={handleConvert} loading={actionLoading}>确认转为任务</Button>
          </div>
        </div>
      </Modal>

      {/* 编辑节点 Modal */}
      <Modal open={editModal.open} onClose={() => setEditModal({ open: false, node: null })} title="编辑节点">
        <div className="flex flex-col gap-4">
          <Input label="节点名称" value={editTitle}
            onChange={(e) => setEditTitle(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleEdit()} autoFocus />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditModal({ open: false, node: null })}>取消</Button>
            <Button onClick={handleEdit} loading={actionLoading}>保存</Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
