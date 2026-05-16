import { prisma } from "@/lib/prisma";
import { ok, noContent, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { NotFoundError, ForbiddenError, ValidationError, parseId } from "@/lib/errors";
import { NextRequest } from "next/server";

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
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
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
}

// PATCH /api/tasks/:id - 更新任务 M-04-F-03
// 注意：被指派人只能通过审批申请修改，创建人可直接修改
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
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
}

// DELETE /api/tasks/:id M-04
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { userId } = getAuth(req);
    const { id: idStr } = await params;
    const id = parseId(idStr);
    const task = await prisma.task.findUnique({ where: { id } });
    if (!task) throw new NotFoundError("任务");
    if (task.creatorId !== userId) throw new ForbiddenError("只有任务创建人可删除任务");

    // 先删除所有关联的思维导图节点（MindMapNode.taskId 无 onDelete Cascade）
    await prisma.mindMapNode.deleteMany({ where: { taskId: id } });
    await prisma.task.delete({ where: { id } });
    return noContent();
  } catch (e) {
    return fail(e);
  }
}
