import { prisma } from "@/lib/prisma";
import { ok, noContent, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { NotFoundError, ForbiddenError, ValidationError, parseId } from "@/lib/errors";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

const taskSelect = {
  id: true, title: true, description: true, priority: true, status: true,
  progress: true, startDate: true, endDate: true, dingTalkEventId: true,
  createdAt: true, updatedAt: true,
  creatorId: true, assigneeId: true,
  creator: { select: { id: true, name: true, employeeId: true } },
  assignee: { select: { id: true, name: true, employeeId: true } },
  assignees: { select: { userId: true, acceptStatus: true, user: { select: { id: true, name: true, employeeId: true } } } },
  nodes: { select: { id: true, title: true, type: true }, take: 1 },
  watchers: { select: { id: true } },
};

// GET /api/tasks/:id M-04-F-02
export const GET = withApiLogger(async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const { userId } = getAuth(req);
    const { id: idStr } = await params;
    const id = parseId(idStr);
    const task = await prisma.task.findUnique({ where: { id }, select: taskSelect });
    if (!task) throw new NotFoundError("任务");

    // 权限校验：仅创建人、负责人（含多指派人）、关注者可查看
    const isCreator = task.creatorId === userId;
    const isAssignee = task.assigneeId === userId || task.assignees.some((a) => a.userId === userId);
    const isWatcher = task.watchers.some((w) => w.id === userId);
    if (!isCreator && !isAssignee && !isWatcher) {
      // 再查协作人（不在 select 中，单独查一次）
      const collab = await prisma.taskCollaborator.findUnique({
        where: { taskId_userId: { taskId: id, userId } },
      });
      if (!collab) throw new ForbiddenError("无权查看此任务");
    }

    return ok(task);
  } catch (e) {
    return fail(e);
  }
});

// PATCH /api/tasks/:id - 更新任务 M-04-F-03
// 注意：被指派人只能通过审批申请修改，创建人可直接修改
export const PATCH = withApiLogger(async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const { userId } = getAuth(req);
    const { id: idStr } = await params;
    const id = parseId(idStr);
    const body = await req.json();

    const task = await prisma.task.findUnique({ where: { id }, include: { assignees: { select: { userId: true } } } });
    if (!task) throw new NotFoundError("任务");
    const isAssignee = task.assigneeId === userId || task.assignees.some((a) => a.userId === userId);
    if (task.creatorId !== userId && !isAssignee)
      throw new ForbiddenError("只有任务创建人或负责人可修改此任务");

    const { title, description, priority, status, progress, startDate, endDate, assigneeId } = body;

    if (progress !== undefined && (progress < 0 || progress > 100))
      throw new ValidationError("进度必须在 0-100 之间");

    const parsedAssigneeId = assigneeId != null ? Number(assigneeId) : undefined;

    const updated = await prisma.task.update({
      where: { id },
      data: {
        ...(title !== undefined && { title }),
        ...(description !== undefined && { description }),
        ...(priority !== undefined && { priority }),
        ...(status !== undefined && { status }),
        ...(progress !== undefined && { progress }),
        ...(startDate !== undefined && { startDate: startDate ? new Date(startDate) : null }),
        ...(endDate !== undefined && { endDate: endDate ? new Date(endDate) : null }),
        ...(assigneeId !== undefined && { assigneeId: parsedAssigneeId ?? null }),
      },
      select: taskSelect,
    });

    // 如果指派人变更，通知新的负责人
    if (parsedAssigneeId && parsedAssigneeId !== task.assigneeId) {
      await prisma.notification.create({
        data: {
          userId: parsedAssigneeId,
          type: "task_assigned",
          title: "您有一个新任务",
          content: `${updated.title} 已被指派给您`,
          relatedId: id,
        },
      });
    }

    return ok(updated);
  } catch (e) {
    return fail(e);
  }
});

// DELETE /api/tasks/:id M-04
// 删除策略：
//   1. 从创建人节点树递归收集所有后代 taskId（穿越无 taskId 结构节点）
//   2. 对每个 taskId 找所有用户节点，整棵子树递归删除（存在性检查防重复删除）
//   3. 裁剪被指派者导图中因删除而空置的结构节点
//   4. 删除本任务和子任务记录（级联删 TaskAssignee / ApprovalRequest 等）
export const DELETE = withApiLogger(async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const { userId } = getAuth(req);
    const { id: idStr } = await params;
    const id = parseId(idStr);
    const task = await prisma.task.findUnique({ where: { id } });
    if (!task) throw new NotFoundError("任务");
    if (task.creatorId !== userId) throw new ForbiddenError("只有任务创建人可删除任务");

    // ── 递归收集节点子树中的所有后代 taskId（穿越无 taskId 结构节点）──
    async function collectDescendantTaskIds(nodeId: number, result: Set<number>): Promise<void> {
      const children = await (prisma as any).mindMapNode.findMany({ where: { parentId: nodeId } });
      for (const child of children) {
        const childTaskId = (child as any).taskId as number | null;
        if (childTaskId) result.add(childTaskId);
        await collectDescendantTaskIds(child.id, result);
      }
    }

    // ── 递归删除节点及其所有子节点（含存在性检查，防止重复删除报错）──
    async function deleteNodeTree(nodeId: number): Promise<void> {
      const n = await (prisma as any).mindMapNode.findUnique({ where: { id: nodeId } });
      if (!n) return; // 已被上层树删除，跳过
      const children = await (prisma as any).mindMapNode.findMany({ where: { parentId: nodeId } });
      for (const child of children) await deleteNodeTree(child.id);
      await (prisma as any).mindMapNode.delete({ where: { id: nodeId } });
    }

    // ── 向上裁剪空余结构节点（type=custom 且无 taskId 且无子节点）──
    async function pruneEmptyStructural(nodeId: number | null): Promise<void> {
      if (!nodeId) return;
      const n = await (prisma as any).mindMapNode.findUnique({ where: { id: nodeId } });
      if (!n) return;
      if (n.type !== "custom" || (n as any).taskId) return;
      const childCount = await (prisma as any).mindMapNode.count({ where: { parentId: nodeId } });
      if (childCount > 0) return;
      const parentId = n.parentId as number | null;
      await (prisma as any).mindMapNode.delete({ where: { id: nodeId } });
      await pruneEmptyStructural(parentId);
    }

    // Step 1：从创建人的任务节点出发，DFS 收集所有后代子任务 ID
    const creatorNodes = await (prisma as any).mindMapNode.findMany({
      where: { taskId: id, userId: task.creatorId },
    });
    const descendantTaskIds = new Set<number>();
    for (const creatorNode of creatorNodes) {
      await collectDescendantTaskIds(creatorNode.id, descendantTaskIds);
    }

    // Step 2：全量 taskId 集合（本任务 + 所有后代子任务）
    const allTaskIds = [id, ...Array.from(descendantTaskIds)];

    // Step 3：对每个 taskId，找所有用户节点，记录父节点用于结构裁剪，然后删除整棵子树
    const parentsToCheck = new Set<number | null>();
    for (const taskId of allTaskIds) {
      const allNodes = await (prisma as any).mindMapNode.findMany({
        where: { taskId },
        select: { id: true, parentId: true },
      });
      for (const node of allNodes) {
        parentsToCheck.add(node.parentId as number | null);
        await deleteNodeTree(node.id as number);
      }
    }

    // Step 4：裁剪因节点删除而空置的结构节点（主要针对被指派者导图中的中间节点）
    for (const parentId of parentsToCheck) {
      await pruneEmptyStructural(parentId);
    }

    // Step 5：先删后代子任务（级联删 TaskAssignee/ApprovalRequest 等），再删本任务
    const childTaskIds = Array.from(descendantTaskIds);
    if (childTaskIds.length > 0) {
      await prisma.task.deleteMany({ where: { id: { in: childTaskIds } } });
    }
    await prisma.task.delete({ where: { id } });

    return noContent();
  } catch (e) {
    return fail(e);
  }
});
