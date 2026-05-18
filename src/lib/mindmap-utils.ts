/**
 * mindmap-utils.ts
 * 思维导图节点定位工具函数，供任务指派/接受/拖动级联场景复用。
 *
 * 核心逻辑：resolveParentNode
 *   根据指派者的"源节点"递归向上追溯，在被指派者的导图中找到（或自动创建）
 *   对应的父节点，从而保持层级结构一致。
 *
 * 算法：
 *   1. 无 sourceNodeId → fallback 到月份节点
 *   2. 取 sourceNode（指派者的节点），再取其 parentNode
 *   3. parentNode 为 null / type=root / type=quarter → fallback 到月份节点
 *   4. parentNode.type=month → 被指派者对应实际月份节点（取 parentNode.year / parentNode.order+1）
 *   5. parentNode 有 taskId：
 *      - 被指派者导图中有同 taskId 节点 → 直接返回
 *      - 没有 → 递归找该 parentNode 的父节点后，自动创建（title 取 task.title）
 *   6. parentNode 无 taskId（纯结构节点）→ 递归找 grandParent，在被指派者树中按 title 找/建同名结构节点
 */

import { prisma } from "@/lib/prisma";

const MONTHS   = ["1月","2月","3月","4月","5月","6月","7月","8月","9月","10月","11月","12月"];
const QUARTERS = ["Q1","Q2","Q3","Q4"];

/** Prisma 事务客户端类型 */
type TxClient = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

// ─────────────────────────────────────────────────────────────────────────────
// ensureYearlyMindMap
// ─────────────────────────────────────────────────────────────────────────────

/**
 * 查找或创建用户指定年份的年度 MindMap，并初始化骨架节点（root + 12月 + 4季度）。
 * 返回 mindMapId 和指定月份节点的 ID。
 *
 * 注意：内部包含自己的 $transaction，必须在外层事务之外调用。
 */
export async function ensureYearlyMindMap(
  userId: number,
  year: number,
  month: number,
): Promise<{ mindMapId: number; monthNodeId: number }> {
  const db = prisma as any;

  // 找或建年度导图记录
  let mm = await db.mindMap.findFirst({ where: { userId, year, template: "yearly" } });
  if (!mm) {
    mm = await db.mindMap.create({
      data: { userId, name: `${year}年度计划`, year, template: "yearly" },
    });
  }
  const mindMapId: number = mm.id;

  return prisma.$transaction(async (tx) => {
    // 回填同年份孤立节点的 mindMapId（向后兼容旧数据）
    await tx.mindMapNode.updateMany({
      where: { userId, year, mindMapId: null } as any,
      data: { mindMapId } as any,
    });

    // 确保 root 骨架存在
    let root = await tx.mindMapNode.findFirst({
      where: { userId, mindMapId, type: "root" } as any,
    });
    if (!root) {
      root = await tx.mindMapNode.create({
        data: {
          userId, mindMapId, parentId: null,
          title: `${year}年工作计划`, type: "root",
          year, order: 0, posX: 0, posY: 0,
        } as any,
      });
      for (let i = 0; i < MONTHS.length; i++) {
        await tx.mindMapNode.create({
          data: { userId, mindMapId, parentId: root.id, title: MONTHS[i], type: "month", year, order: i, posX: 0, posY: 0 } as any,
        });
      }
      for (let i = 0; i < QUARTERS.length; i++) {
        await tx.mindMapNode.create({
          data: { userId, mindMapId, parentId: root.id, title: QUARTERS[i], type: "quarter", year, order: i, posX: 0, posY: 0 } as any,
        });
      }
    }

    const monthNode = await tx.mindMapNode.findFirst({
      where: { userId, mindMapId, year, type: "month", order: month - 1 } as any,
    });
    if (!monthNode) throw new Error(`月份节点不存在 (year=${year} month=${month})`);

    return { mindMapId, monthNodeId: (monthNode as any).id as number };
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// getSourceYearMonth（事务外调用）
// ─────────────────────────────────────────────────────────────────────────────

/**
 * 在事务外，向上遍历 sourceNodeId 的祖先，找到其所在的月份节点，
 * 返回该月份节点的 { year, month }（month 为 1-indexed）。
 * 若找不到（无 sourceNodeId / 节点不存在 / 递归过深），返回 null。
 *
 * 调用方应在 fallback 时改用任务日期推断年月。
 */
export async function getSourceYearMonth(
  sourceNodeId: number | null,
): Promise<{ year: number; month: number } | null> {
  if (!sourceNodeId) return null;
  let nodeId: number | null = sourceNodeId;
  let depth = 0;
  while (nodeId !== null && depth < 30) {
    const node = await (prisma as any).mindMapNode.findUnique({ where: { id: nodeId } });
    if (!node) return null;
    if (node.type === "month") {
      return { year: node.year as number, month: (node.order as number) + 1 };
    }
    if (node.type === "root" || node.parentId === null) return null;
    nodeId = node.parentId as number;
    depth++;
  }
  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// 内部辅助：获取月份节点
// ─────────────────────────────────────────────────────────────────────────────

async function getMonthNode(
  tx: TxClient,
  userId: number,
  mindMapId: number,
  year: number,
  month: number,
): Promise<{ id: number }> {
  const node = await tx.mindMapNode.findFirst({
    where: { userId, mindMapId, year, type: "month", order: month - 1 } as any,
  });
  if (!node) throw new Error(`月份节点不存在 (year=${year} month=${month})`);
  return node as { id: number };
}

// ─────────────────────────────────────────────────────────────────────────────
// resolveParentNode
// ─────────────────────────────────────────────────────────────────────────────

/**
 * 在事务内，根据指派者的源节点递归向上，找到或自动创建被指派者导图中对应的父节点。
 *
 * @param tx             Prisma 事务客户端
 * @param assigneeUserId 被指派者用户 ID
 * @param mindMapId      被指派者目标年度导图 ID
 * @param year           任务所在年份（用于 fallback 月份节点 / 创建中间节点的 year 字段）
 * @param month          任务所在月份（1-12，用于 fallback）
 * @param sourceNodeId   指派者在其导图中的源节点 ID（即被指派的那个任务节点）
 * @param depth          递归深度保护（超过 20 层强制 fallback）
 * @returns              被指派者导图中应挂载的父节点 { id }
 */
export async function resolveParentNode(
  tx: TxClient,
  assigneeUserId: number,
  mindMapId: number,
  year: number,
  month: number,
  sourceNodeId: number | null,
  depth = 0,
): Promise<{ id: number }> {
  // 无源节点 或 防无限递归
  if (!sourceNodeId || depth > 20) {
    return getMonthNode(tx, assigneeUserId, mindMapId, year, month);
  }

  // 加载指派者的源节点
  const sourceNode = await tx.mindMapNode.findUnique({ where: { id: sourceNodeId } });
  if (!sourceNode || !sourceNode.parentId) {
    return getMonthNode(tx, assigneeUserId, mindMapId, year, month);
  }

  // 加载源节点的父节点
  const parentNode = await tx.mindMapNode.findUnique({ where: { id: sourceNode.parentId } });
  if (!parentNode) {
    return getMonthNode(tx, assigneeUserId, mindMapId, year, month);
  }

  // ── 终止条件 ──────────────────────────────────────────────

  // 父是根节点 → fallback 月份
  if (parentNode.type === "root") {
    return getMonthNode(tx, assigneeUserId, mindMapId, year, month);
  }

  // 父是季度节点 → fallback 月份（安全保障）
  if (parentNode.type === "quarter") {
    return getMonthNode(tx, assigneeUserId, mindMapId, year, month);
  }

  // 父是月份节点 → 被指派者对应实际月份节点
  // Issue 3 修复：使用 parentNode 自身的 year/order，而非调用方传入的任务日期推断值
  if (parentNode.type === "month") {
    const actualYear  = (parentNode as any).year  as number;
    const actualMonth = ((parentNode as any).order as number) + 1;
    return getMonthNode(tx, assigneeUserId, mindMapId, actualYear, actualMonth);
  }

  // ── 递归匹配 ──────────────────────────────────────────────

  if ((parentNode as any).taskId) {
    const parentTaskId = (parentNode as any).taskId as number;

    // 在被指派者名下查找同 taskId 的节点（不限 mindMapId）
    // 原因：一个用户对同一 taskId 最多只有一个节点（accept/route 去重检查保证），
    //       加 mindMapId 条件可能因边界条件导致误 null，移除更稳健。
    const existing = await tx.mindMapNode.findFirst({
      where: { userId: assigneeUserId, taskId: parentTaskId } as any,
    });
    if (existing) return existing as { id: number };

    // 不存在 → 先递归找到该节点自身的父节点，再自动创建
    const grandParent = await resolveParentNode(
      tx, assigneeUserId, mindMapId, year, month,
      parentNode.id, depth + 1,
    );

    // 用 task.title 作为新节点标题
    const task = await tx.task.findUnique({
      where: { id: parentTaskId },
      select: { title: true },
    });
    const title = (task?.title ?? (parentNode as any).title) as string;

    // 追加到 grandParent 末尾
    const lastChild = await tx.mindMapNode.findFirst({
      where: { userId: assigneeUserId, mindMapId, parentId: grandParent.id } as any,
      orderBy: { order: "desc" },
    });
    const created = await tx.mindMapNode.create({
      data: {
        userId: assigneeUserId,
        mindMapId,
        parentId: grandParent.id,
        title,
        type: "custom",
        year,
        order: ((lastChild as any)?.order ?? -1) + 1,
        posX: 0,
        posY: 0,
        taskId: parentTaskId,
      } as any,
    });
    return created as { id: number };
  }

  // Issue 1 修复：父节点无 taskId（纯结构节点）
  // 不再直接跳过，而是递归找 grandParent，再在被指派者树中按 title 找/建同名结构节点
  {
    const grandParent = await resolveParentNode(
      tx, assigneeUserId, mindMapId, year, month,
      parentNode.id, depth + 1,
    );

    const structTitle = (parentNode as any).title as string;

    // 在 grandParent 下查找同名且无 taskId 的结构节点（复用已有节点）
    const existingStructural = await tx.mindMapNode.findFirst({
      where: {
        userId: assigneeUserId,
        mindMapId,
        parentId: grandParent.id,
        title: structTitle,
        taskId: null,
      } as any,
    });
    if (existingStructural) return existingStructural as { id: number };

    // 不存在 → 创建对应结构节点
    const lastChild = await tx.mindMapNode.findFirst({
      where: { userId: assigneeUserId, mindMapId, parentId: grandParent.id } as any,
      orderBy: { order: "desc" },
    });
    const created = await tx.mindMapNode.create({
      data: {
        userId: assigneeUserId,
        mindMapId,
        parentId: grandParent.id,
        title: structTitle,
        type: "custom",
        year,
        order: ((lastChild as any)?.order ?? -1) + 1,
        posX: 0,
        posY: 0,
        taskId: null,
      } as any,
    });
    return created as { id: number };
  }
}
