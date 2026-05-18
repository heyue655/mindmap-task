import { prisma } from "@/lib/prisma";
import { ok, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { NotFoundError, ValidationError, parseId } from "@/lib/errors";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

// POST /api/tasks/:id/watch — 申请上级关注
export const POST = withApiLogger(async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const { userId } = getAuth(req);
    const { id: idStr } = await params;
    const taskId = parseId(idStr);

    const task = await prisma.task.findUnique({ where: { id: taskId } });
    if (!task) throw new NotFoundError("任务");

    const me = await prisma.user.findUnique({ where: { id: userId } });
    if (!me) throw new NotFoundError("用户");
    if (!me.managerId) throw new ValidationError("您暂未设置上级，无法发起关注申请");

    await prisma.notification.create({
      data: {
        userId: me.managerId,
        type: "watch_request",
        title: "下属申请您关注任务",
        content: `${me.name} 申请您关注任务「${task.title}」，请关注其进展`,
        relatedId: taskId,
      },
    });

    return ok({ message: "已通知上级" });
  } catch (e) { return fail(e); }
});
