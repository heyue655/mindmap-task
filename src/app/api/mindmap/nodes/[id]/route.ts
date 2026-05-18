import { prisma } from "@/lib/prisma";
import { ok, noContent, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { ValidationError, NotFoundError, ForbiddenError, parseId } from "@/lib/errors";
import { NextRequest } from "next/server";
import { ensureYearlyMindMap, resolveParentNode } from "@/lib/mindmap-utils";
import { withApiLogger } from "@/lib/withApiLogger"

// PATCH /api/mindmap/nodes/:id - 编辑节点 M-03-F-03
// 当 parentId 发生变更且节点绑定了任务时，级联更新所有被指派者节点的 parentId。
export const PATCH = withApiLogger(async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const { userId } = getAuth(req);
    const { id: idStr } = await params;
    const id = parseId(idStr);
    const body = await req.json();
    const { title, posX, posY, parentId, order } = body;

    const node = await prisma.mindMapNode.findUnique({ where: { id } });
    if (!node) throw new NotFoundError("节点");
    if (node.userId !== userId) throw new ForbiddenError();

    if (title !== undefined && !title.trim()) throw new ValidationError("节点名称不能为空");
    // root/quarter/month 固定节点标题不可改
    if (title !== undefined && ["root", "quarter", "month"].includes(node.type))
      throw new ValidationError("系统节点标题不可修改");

    // 校验 parentId 变更
    if (parentId !== undefined) {
      // 系统节点不可移动
      if (["root", "quarter", "month"].includes(node.type))
        throw new ValidationError("系统节点不可移动");
      // 新父节点必须存在且属于同一用户
      const newParent = await prisma.mindMapNode.findUnique({ where: { id: parentId } });
      if (!newParent) throw new NotFoundError("目标节点");
      if (newParent.userId !== userId) throw new ForbiddenError();
      // 不允许挂到 root / quarter 节点下
      if (["root", "quarter"].includes(newParent.type))
        throw new ValidationError("不可移动到根节点或季度节点下");
      // 防止成环：新父节点不能是自己或自己的子孙
      async function isDescendant(ancestorId: number, targetId: number): Promise<boolean> {
        if (ancestorId === targetId) return true;
        const children = await prisma.mindMapNode.findMany({ where: { parentId: ancestorId } });
        for (const c of children) {
          if (await isDescendant(c.id, targetId)) return true;
        }
        return false;
      }
      if (await isDescendant(id, parentId))
        throw new ValidationError("不可将节点移动到自身的子孙节点下");
    }

    const oldParentId = node.parentId;

    const updated = await prisma.mindMapNode.update({
      where: { id },
      data: {
        ...(title    !== undefined && { title: title.trim() }),
        ...(posX     !== undefined && { posX }),
        ...(posY     !== undefined && { posY }),
        ...(parentId !== undefined && { parentId }),
        ...(order    !== undefined && { order }),
      },
    });

    // ── 拖动级联：若 parentId 实际发生变更且节点绑定了任务 ──────────────────
    const taskId = (node as any).taskId as number | null;
    const parentChanged = parentId !== undefined && parentId !== oldParentId;

    if (parentChanged && taskId) {
      // 找到该任务的所有其他用户节点（已接受的被指派者）
      const otherNodes = await prisma.mindMapNode.findMany({
        where: { taskId, userId: { not: userId } } as any,
        select: { id: true, userId: true, mindMapId: true },
      });

      // 获取任务年月（用于 fallback 月份节点）
      const task = await prisma.task.findUnique({
        where: { id: taskId },
        select: { endDate: true, startDate: true },
      });
      const refDate = task?.endDate ?? task?.startDate ?? new Date();
      const taskYear  = new Date(refDate).getFullYear();
      const taskMonth = new Date(refDate).getMonth() + 1;

      for (const otherNode of otherNodes) {
        if (!otherNode.mindMapId) continue;
        const assigneeMindMapId = otherNode.mindMapId as number;
        const assigneeUserId    = otherNode.userId as number;

        // 确保骨架存在（外层事务之外调用）
        await ensureYearlyMindMap(assigneeUserId, taskYear, taskMonth);

        await prisma.$transaction(async (tx) => {
          // 用当前节点（parentId 已更新）作为 sourceNodeId，递归找被指派者的父节点
          const newParentForAssignee = await resolveParentNode(
            tx,
            assigneeUserId,
            assigneeMindMapId,
            taskYear,
            taskMonth,
            id,   // 指派者已移动的节点 ID（其 parentId 在 DB 中已更新为新值）
          );

          // 计算新的 order：挂到 newParentForAssignee 最后
          const lastSibling = await tx.mindMapNode.findFirst({
            where: {
              userId: assigneeUserId,
              mindMapId: assigneeMindMapId,
              parentId: newParentForAssignee.id,
              id: { not: otherNode.id },
            } as any,
            orderBy: { order: "desc" },
          });

          await tx.mindMapNode.update({
            where: { id: otherNode.id },
            data: {
              parentId: newParentForAssignee.id,
              order: ((lastSibling as any)?.order ?? -1) + 1,
            },
          });
        });
      }
    }

    return ok(updated);
  } catch (e) {
    return fail(e);
  }
});

// DELETE /api/mindmap/nodes/:id - 删除节点 M-03-F-03
export const DELETE = withApiLogger(async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const { userId } = getAuth(req);
    const { id: idStr } = await params;
    const id = parseId(idStr);

    const node = await prisma.mindMapNode.findUnique({ where: { id } });
    if (!node) throw new NotFoundError("节点");
    if (node.userId !== userId) throw new ForbiddenError();
    if (["root", "quarter", "month"].includes(node.type))
      throw new ValidationError("系统节点不可删除");

    // 任务节点：仅任务创建人可删除
    if (node.taskId) {
      const task = await prisma.task.findUnique({ where: { id: node.taskId }, select: { creatorId: true } });
      if (task && task.creatorId !== userId) throw new ForbiddenError("只有任务创建人才能删除该节点");
    }

    // 递归删除指定用户的节点子树，同时收集子树中所有 taskId
    const collectedTaskIds = new Set<number>();
    async function deleteNodeAndChildren(nodeId: number) {
      const n = await prisma.mindMapNode.findUnique({ where: { id: nodeId } });
      if (!n) return;
      if ((n as any).taskId) collectedTaskIds.add((n as any).taskId as number);
      const children = await prisma.mindMapNode.findMany({ where: { parentId: nodeId } });
      for (const child of children) await deleteNodeAndChildren(child.id);
      await prisma.mindMapNode.delete({ where: { id: nodeId } });
    }

    // 递归删除节点子树（不收集 taskId，用于级联删除被指派者节点）
    // Issue 2 修复：加存在性检查，防止父子 taskId 同批次删除时重复删除同一节点抛出 500
    async function deleteSubtreeOnly(nodeId: number) {
      const n = await prisma.mindMapNode.findUnique({ where: { id: nodeId } });
      if (!n) return; // 已被删除，跳过
      const children = await prisma.mindMapNode.findMany({ where: { parentId: nodeId } });
      for (const child of children) await deleteSubtreeOnly(child.id);
      await prisma.mindMapNode.delete({ where: { id: nodeId } });
    }

    // 向上裁剪空余结构节点：若节点为无 taskId 的 custom 节点且已无子节点，递归向上清理
    async function pruneEmptyStructural(nodeId: number | null) {
      if (!nodeId) return;
      const n = await prisma.mindMapNode.findUnique({ where: { id: nodeId } });
      if (!n) return;
      if (n.type !== "custom" || (n as any).taskId) return;
      const childCount = await prisma.mindMapNode.count({ where: { parentId: nodeId } });
      if (childCount > 0) return;
      const parentId = n.parentId;
      await prisma.mindMapNode.delete({ where: { id: nodeId } });
      await pruneEmptyStructural(parentId);
    }

    await deleteNodeAndChildren(id);

    // 级联删除：找到其他用户导图中所有同 taskId 的节点，并删除其节点及子树
    // Issue 2 修复：记录被删节点的父节点，级联完成后清理空余结构节点
    const parentsToCheck = new Set<number | null>();
    for (const taskId of collectedTaskIds) {
      const otherNodes = await prisma.mindMapNode.findMany({
        where: { taskId, userId: { not: userId } } as any,
        select: { id: true, parentId: true },
      });
      for (const otherNode of otherNodes) {
        parentsToCheck.add(otherNode.parentId);
        await deleteSubtreeOnly(otherNode.id);
      }
    }

    // 清理被指派者导图中因级联删除而空置的结构节点
    for (const parentId of parentsToCheck) {
      await pruneEmptyStructural(parentId);
    }

    // 删除收集到的所有 Task 记录（MindMapNode 无 Cascade，需手动删；级联删 TaskAssignee/ApprovalRequest 等）
    if (collectedTaskIds.size > 0) {
      await prisma.task.deleteMany({ where: { id: { in: Array.from(collectedTaskIds) } } });
    }

    return noContent();
  } catch (e) {
    return fail(e);
  }
});
