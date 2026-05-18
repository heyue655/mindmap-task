import { prisma } from "@/lib/prisma";
import { ok, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { ValidationError, NotFoundError, ForbiddenError } from "@/lib/errors";
import { NextRequest } from "next/server";
import { ensureYearlyMindMap, resolveParentNode, getSourceYearMonth } from "@/lib/mindmap-utils";
import { withApiLogger } from "@/lib/withApiLogger"

/**
 * POST /api/tasks/assignments/:id/accept
 * 接受任务指派 → 在自己脑图中按层级建节点。
 *
 * 节点位置规则（通过 resolveParentNode 递归实现）：
 *   - 指派者节点直属月份 → 挂被指派者对应月份
 *   - 指派者节点在某任务节点下 → 在被指派者导图中找/建同任务的祖先节点，再挂其下
 *   - 找不到匹配祖先 → fallback 到月份节点
 */
export const POST = withApiLogger(async (
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) => {
  try {
    const { userId } = getAuth(req);
    const { id: idStr } = await params;
    const assignmentId = parseInt(idStr);
    if (isNaN(assignmentId)) throw new ValidationError("无效的指派ID");

    const assignment = await (prisma as any).taskAssignee.findUnique({
      where: { id: assignmentId },
      include: { task: { select: { id: true, title: true, endDate: true, startDate: true } } },
    });
    if (!assignment) throw new NotFoundError("指派记录");
    if (assignment.userId !== userId) throw new ForbiddenError();
    if (assignment.acceptStatus === "accepted") {
      return ok({ message: "已接受" });
    }

    // Issue 3 修复：优先取指派者源节点实际所在的月份节点位置，fallback 到任务日期
    const sourceYM = await getSourceYearMonth(assignment.sourceNodeId ?? null);
    const refDate  = assignment.task.endDate ?? assignment.task.startDate ?? new Date();
    const year     = sourceYM?.year  ?? new Date(refDate).getFullYear();
    const month    = sourceYM?.month ?? (new Date(refDate).getMonth() + 1);

    // 检查是否已有节点（防重复创建）
    const existing = await prisma.mindMapNode.findFirst({
      where: { userId, taskId: assignment.taskId },
    });

    // 若尚无节点，提前（事务外）确保年度导图骨架存在
    let mindMapId: number | null = null;
    if (!existing) {
      const result = await ensureYearlyMindMap(userId, year, month);
      mindMapId = result.mindMapId;
    }

    await prisma.$transaction(async (tx) => {
      // 1. 更新接受状态
      await (tx as any).taskAssignee.update({
        where: { id: assignmentId },
        data: { acceptStatus: "accepted" },
      });

      // 2. 在导图中建节点（如不存在）
      if (!existing && mindMapId) {
        // 用递归定位正确的父节点
        const parentNode = await resolveParentNode(
          tx,
          userId,
          mindMapId,
          year,
          month,
          assignment.sourceNodeId ?? null,
        );

        const lastChild = await tx.mindMapNode.findFirst({
          where: { userId, mindMapId, parentId: parentNode.id } as any,
          orderBy: { order: "desc" },
        });

        await tx.mindMapNode.create({
          data: {
            userId,
            mindMapId,
            parentId: parentNode.id,
            title: assignment.task.title,
            type: "custom",
            year,
            order: ((lastChild as any)?.order ?? -1) + 1,
            posX: 0,
            posY: 0,
            taskId: assignment.task.id,
          } as any,
        });
      }

      // 3. 将相关通知标为已读
      await tx.notification.updateMany({
        where: { userId, type: "task_assigned", relatedId: assignment.taskId, isRead: false },
        data: { isRead: true },
      });
    });

    // 4. 通知指派人（事务外）
    const task = await prisma.task.findUnique({
      where: { id: assignment.taskId },
      select: { creatorId: true, title: true },
    });
    const accepter = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
    if (task) {
      await prisma.notification.create({
        data: {
          userId: task.creatorId,
          type: "task_accept",
          title: "任务已被接受",
          content: `${accepter?.name ?? "接收人"} 接受了任务「${task.title}」`,
          relatedId: assignment.taskId,
        },
      });
    }

    return ok({ message: "已接受，任务已加入您的脑图" });
  } catch (e) {
    return fail(e);
  }
});
