import { prisma } from "@/lib/prisma";
import { ok, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { ValidationError, NotFoundError, ForbiddenError } from "@/lib/errors";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

const MONTHS   = ["1月","2月","3月","4月","5月","6月","7月","8月","9月","10月","11月","12月"];
const QUARTERS = ["Q1","Q2","Q3","Q4"];

/** 确保用户有脑图骨架并返回指定月份节点 */
async function ensureMonthNode(userId: number, year: number, month: number) {
  return prisma.$transaction(async (tx) => {
    let root = await tx.mindMapNode.findFirst({ where: { userId, year, type: "root" } });
    if (!root) {
      root = await tx.mindMapNode.create({
        data: { userId, parentId: null, title: `${year}年工作计划`, type: "root", year, order: 0, posX: 0, posY: 0 },
      });
      for (let i = 0; i < MONTHS.length; i++) {
        await tx.mindMapNode.create({
          data: { userId, parentId: root.id, title: MONTHS[i], type: "month", year, order: i, posX: 0, posY: 0 },
        });
      }
      for (let i = 0; i < QUARTERS.length; i++) {
        await tx.mindMapNode.create({
          data: { userId, parentId: root.id, title: QUARTERS[i], type: "quarter", year, order: i, posX: 0, posY: 0 },
        });
      }
    }
    const monthNode = await tx.mindMapNode.findFirst({
      where: { userId, year, type: "month", order: month - 1 },
    });
    if (!monthNode) throw new ValidationError("月份节点不存在");
    return monthNode;
  });
}

/** 在指定月份节点下为用户创建任务节点 */
async function createTaskNode(userId: number, parentId: number, year: number, title: string, taskId: number) {
  const lastNode = await prisma.mindMapNode.findFirst({
    where: { parentId },
    orderBy: { order: "desc" },
  });
  return prisma.mindMapNode.create({
    data: {
      userId, parentId, title, type: "custom", year,
      order: (lastNode?.order ?? -1) + 1,
      posX: 0, posY: 0, taskId,
    },
  });
}

/**
 * POST /api/tasks/assignments/:id/accept
 * 接受任务指派 → 在自己脑图中建节点
 * :id = taskAssignee.id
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

    const assignment = await prisma.taskAssignee.findUnique({
      where: { id: assignmentId },
      include: { task: { select: { id: true, title: true, endDate: true, startDate: true } } },
    });
    if (!assignment) throw new NotFoundError("指派记录");
    if (assignment.userId !== userId) throw new ForbiddenError();
    if (assignment.acceptStatus === "accepted") {
      return ok({ message: "已接受" });
    }

    // 根据任务日期推断月份，默认当前月
    const refDate  = assignment.task.endDate ?? assignment.task.startDate ?? new Date();
    const year     = new Date(refDate).getFullYear();
    const month    = new Date(refDate).getMonth() + 1;

    // 确认没有重复节点
    const existing = await prisma.mindMapNode.findFirst({
      where: { userId, taskId: assignment.taskId },
    });

    // 提前确保月份节点存在（内部有自己的事务，不能嵌套在外层事务里）
    const monthNode = existing ? null : await ensureMonthNode(userId, year, month);

    await prisma.$transaction(async (tx) => {
      // 更新接受状态
      await tx.taskAssignee.update({
        where: { id: assignmentId },
        data: { acceptStatus: "accepted" },
      });

      // 建脑图节点（若已存在则跳过）
      if (!existing && monthNode) {
        await createTaskNode(userId, monthNode.id, year, assignment.task.title, assignment.task.id);
      }

      // 标记相关通知为已读
      await tx.notification.updateMany({
        where: { userId, type: "task_assigned", relatedId: assignment.taskId, isRead: false },
        data: { isRead: true },
      });
    });

    // 通知指派人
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
