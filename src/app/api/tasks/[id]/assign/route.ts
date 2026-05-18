import { prisma } from "@/lib/prisma";
import { ok, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { NotFoundError, ForbiddenError, ValidationError, parseId } from "@/lib/errors";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

// POST /api/tasks/:id/assign - 派发任务给指定用户 M-04-F-04
export const POST = withApiLogger(async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const { userId } = getAuth(req);
    const { id: idStr } = await params;
    const id = parseId(idStr);
    const { assigneeId: assigneeIdRaw } = await req.json();

    if (!assigneeIdRaw) throw new ValidationError("assigneeId 不能为空");
    const assigneeId = Number(assigneeIdRaw);

    const task = await prisma.task.findUnique({ where: { id } });
    if (!task) throw new NotFoundError("任务");
    if (task.creatorId !== userId) throw new ForbiddenError("只有任务创建人可派发任务");

    // 验证被指派人存在
    const assignee = await prisma.user.findUnique({ where: { id: assigneeId }, select: { id: true } });
    if (!assignee) throw new NotFoundError("被指派用户");

    const updated = await prisma.task.update({
      where: { id },
      data: { assigneeId },
      select: { id: true, title: true, assignee: { select: { id: true, name: true } } },
    });

    // 通知被指派人
    await prisma.notification.create({
      data: {
        userId: assigneeId,
        type: "task_assigned",
        title: "您有一个新任务",
        content: `${task.title} 已被派发给您，请及时处理`,
        relatedId: id,
      },
    });

    return ok(updated);
  } catch (e) {
    return fail(e);
  }
});
