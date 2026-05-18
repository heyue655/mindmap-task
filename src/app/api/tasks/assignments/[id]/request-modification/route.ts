import { prisma } from "@/lib/prisma";
import { created, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { ValidationError, NotFoundError, ForbiddenError } from "@/lib/errors";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

/**
 * POST /api/tasks/assignments/:id/request-modification
 * 接收人申请修改任务内容，产生 ApprovalRequest 待指派人审批
 *
 * body: {
 *   comment?: string,           // 申请原因
 *   changes: {                  // 希望修改的字段（至少一个）
 *     title?: string,
 *     description?: string,
 *     priority?: string,
 *     endDate?: string,
 *     startDate?: string,
 *   }
 * }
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

    const body = await req.json();
    const { comment, changes } = body;

    if (!changes || Object.keys(changes).length === 0) {
      throw new ValidationError("请至少填写一项希望修改的内容");
    }

    const ALLOWED = ["title", "description", "priority", "endDate", "startDate"];
    const filtered: Record<string, unknown> = {};
    for (const key of ALLOWED) {
      if (changes[key] !== undefined) filtered[key] = changes[key];
    }
    if (Object.keys(filtered).length === 0) {
      throw new ValidationError("包含不支持的修改字段");
    }

    const assignment = await prisma.taskAssignee.findUnique({
      where: { id: assignmentId },
      include: { task: { select: { id: true, title: true, creatorId: true } } },
    });
    if (!assignment) throw new NotFoundError("指派记录");
    if (assignment.userId !== userId) throw new ForbiddenError();
    if (assignment.acceptStatus === "accepted") {
      throw new ValidationError("任务已接受，无法再申请修改");
    }

    const requester = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });

    const approval = await prisma.$transaction(async (tx) => {
      // 更新指派状态
      await tx.taskAssignee.update({
        where: { id: assignmentId },
        data: { acceptStatus: "modification_requested" },
      });

      // 创建审批申请
      const newApproval = await tx.approvalRequest.create({
        data: {
          taskId:      assignment.taskId,
          requesterId: userId,
          approverId:  assignment.task.creatorId,
          type:        "TASK_MODIFICATION_REQUEST",
          changeRequest: filtered as any,
          comment:     comment?.trim() || null,
          status:      "PENDING",
        },
      });

      // 标记相关 task_assigned 通知为已读
      await tx.notification.updateMany({
        where: { userId, type: "task_assigned", relatedId: assignment.taskId, isRead: false },
        data: { isRead: true },
      });

      return newApproval;
    });

    return created({ approvalId: approval.id, message: "修改申请已提交，等待审批" });
  } catch (e) {
    return fail(e);
  }
});
