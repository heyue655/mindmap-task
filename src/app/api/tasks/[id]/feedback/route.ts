import { prisma } from "@/lib/prisma";
import { ok, created, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { NotFoundError, ForbiddenError, ValidationError, parseId } from "@/lib/errors";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

// GET /api/tasks/:id/feedback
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

    // 权限校验：仅创建人、负责人（含多指派人）、协作人可查看反馈
    const isCreator = task.creatorId === userId;
    const isAssignee = task.assigneeId === userId || task.assignees.some((a) => a.userId === userId);
    if (!isCreator && !isAssignee) {
      const collab = await prisma.taskCollaborator.findUnique({
        where: { taskId_userId: { taskId, userId } },
      });
      if (!collab) throw new ForbiddenError("无权查看此任务的反馈");
    }

    const list = await prisma.taskFeedback.findMany({
      where: { taskId },
      include: { user: { select: { id: true, name: true, employeeId: true } } },
      orderBy: { createdAt: "asc" },
    });
    return ok(list);
  } catch (e) { return fail(e); }
});

// POST /api/tasks/:id/feedback  — body: { content: string }
// Allowed: creator, assignee, collaborators
export const POST = withApiLogger(async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const { userId } = getAuth(req);
    const { id: idStr } = await params;
    const taskId = parseId(idStr);
    const task = await prisma.task.findUnique({ where: { id: taskId } });
    if (!task) throw new NotFoundError("任务");

    const { content, attachments } = await req.json();
    if (!content?.trim()) throw new ValidationError("反馈内容不能为空");

    // Check permission: creator, assignee (含多指派人), or collaborator
    const isCreator = task.creatorId === userId;
    const isAssignee = task.assigneeId === userId ||
      (await prisma.taskAssignee.count({ where: { taskId, userId } })) > 0;
    let isCollab = false;
    if (!isCreator && !isAssignee) {
      const collab = await prisma.taskCollaborator.findUnique({
        where: { taskId_userId: { taskId, userId } },
      });
      isCollab = !!collab;
    }
    if (!isCreator && !isAssignee && !isCollab) {
      throw new ForbiddenError("只有任务负责人和协作人可以填写反馈");
    }

    const fb = await prisma.taskFeedback.create({
      data: {
        taskId,
        userId,
        content: content.trim(),
        attachments: attachments ? JSON.stringify(attachments) : null,
      },
      include: { user: { select: { id: true, name: true, employeeId: true } } },
    });
    return created(fb);
  } catch (e) { return fail(e); }
});
