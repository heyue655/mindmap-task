import { prisma } from "@/lib/prisma";
import { ok, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { NotFoundError, ForbiddenError, ValidationError, parseId } from "@/lib/errors";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

/**
 * POST /api/tasks/:id/urge
 * 催办：当前用户向该任务的所有相关人（除自己外）发送催办通知。
 * - 可催办条件：当前用户是任务创建人、负责人或协作人之一
 * - 禁止催办条件：负责人是自己且没有协作人
 * - 通知对象：creatorId + assigneeId + 所有协作人，排除自己
 */
export const POST = withApiLogger(async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const { userId } = getAuth(req);
    const { id: idStr } = await params;
    const taskId = parseId(idStr);

    // 1. 取任务（含 assignee、creator、协作人）
    const task = await prisma.task.findUnique({
      where: { id: taskId },
      select: {
        id: true,
        title: true,
        creatorId: true,
        assigneeId: true,
      },
    });
    if (!task) throw new NotFoundError("任务");

    // 2. 取协作人列表
    const collabRecords = await prisma.taskCollaborator.findMany({
      where: { taskId },
      select: { userId: true },
    });
    const collaboratorIds = collabRecords.map((c) => c.userId);

    // 3. 鉴权：必须是创建人、负责人或协作人之一
    const isRelated =
      task.creatorId === userId ||
      task.assigneeId === userId ||
      collaboratorIds.includes(userId);
    if (!isRelated) throw new ForbiddenError("只有任务相关人员才能催办");

    // 4. 禁止催办：负责人是自己且没有协作人
    const isSelfAssignee = task.assigneeId === userId;
    if (isSelfAssignee && collaboratorIds.length === 0) {
      throw new ValidationError("负责人是自己且没有协作人，无法催办");
    }

    // 5. 获取催办人姓名
    const urger = await prisma.user.findUnique({
      where: { id: userId },
      select: { name: true },
    });

    // 6. 构建通知目标：creatorId + assigneeId + 协作人，排除自己
    const targetSet = new Set<number>();
    if (task.creatorId) targetSet.add(task.creatorId);
    if (task.assigneeId) targetSet.add(task.assigneeId);
    collaboratorIds.forEach((id) => targetSet.add(id));
    targetSet.delete(userId); // 排除自己

    if (targetSet.size === 0) {
      return ok({ message: "没有可通知的对象" });
    }

    // 7. 批量写入通知
    await prisma.notification.createMany({
      data: Array.from(targetSet).map((uid) => ({
        userId: uid,
        type: "task_urged",
        title: "任务催办提醒",
        content: `${urger?.name ?? "有人"} 催办了任务「${task.title}」，请及时跟进。`,
        relatedId: taskId,
      })),
      skipDuplicates: false,
    });

    return ok({ message: "催办已发送", notifiedCount: targetSet.size });
  } catch (e) {
    return fail(e);
  }
});
