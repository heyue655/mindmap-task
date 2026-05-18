import { prisma } from "@/lib/prisma";
import { ok, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { NotFoundError, ForbiddenError, parseId } from "@/lib/errors";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

// GET /api/tasks/:id/collaborators
export const GET = withApiLogger(async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const { userId } = getAuth(req);
    const { id: idStr } = await params;
    const taskId = parseId(idStr);
    const task = await prisma.task.findUnique({
      where: { id: taskId },
      include: { assignees: { select: { userId: true } } },
    });
    if (!task) throw new NotFoundError("任务");

    // 权限校验：仅创建人、负责人（含多指派人）、协作人可查看协作人列表
    const isCreator = task.creatorId === userId;
    const isAssignee = task.assigneeId === userId || task.assignees.some((a) => a.userId === userId);
    if (!isCreator && !isAssignee) {
      const collab = await prisma.taskCollaborator.findUnique({
        where: { taskId_userId: { taskId, userId } },
      });
      if (!collab) throw new ForbiddenError("无权查看此任务的协作人");
    }

    const list = await prisma.taskCollaborator.findMany({
      where: { taskId },
      include: { user: { select: { id: true, name: true, employeeId: true } } },
      orderBy: { createdAt: "asc" },
    });
    return ok(list);
  } catch (e) { return fail(e); }
});

// POST /api/tasks/:id/collaborators  — body: { userIds: number[] }  (full replace)
export const POST = withApiLogger(async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const { userId } = getAuth(req);
    const { id: idStr } = await params;
    const taskId = parseId(idStr);
    const task = await prisma.task.findUnique({ where: { id: taskId } });
    if (!task) throw new NotFoundError("任务");

    const { userIds }: { userIds: number[] } = await req.json();
    const ids: number[] = Array.isArray(userIds) ? userIds.map(Number).filter(Boolean) : [];

    // 先查出当前协作人 ID，用于计算新增人员
    const prevCollabs = await prisma.taskCollaborator.findMany({ where: { taskId } });
    const prevIds = prevCollabs.map((c) => c.userId);

    // Full replace: delete all then re-insert
    await prisma.$transaction([
      prisma.taskCollaborator.deleteMany({ where: { taskId } }),
      ...(ids.length > 0
        ? [prisma.taskCollaborator.createMany({
            data: ids.map((uid) => ({ taskId, userId: uid })),
            skipDuplicates: true,
          })]
        : []),
    ]);

    // Notify newly added collaborators (不通知操作者自身)
    const newIds = ids.filter((uid) => !prevIds.includes(uid) && uid !== userId);
    if (newIds.length > 0) {
      await prisma.notification.createMany({
        data: newIds.map((uid) => ({
          userId: uid,
          type: "task_assigned",
          title: "您被加入任务协作",
          content: `您已被邀请协作任务「${task.title}」`,
          relatedId: taskId,
        })),
      });
    }

    const result = await prisma.taskCollaborator.findMany({
      where: { taskId },
      include: { user: { select: { id: true, name: true, employeeId: true } } },
    });
    return ok(result);
  } catch (e) { return fail(e); }
});
