import { prisma } from "@/lib/prisma";
import { ok, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { ValidationError, NotFoundError, ForbiddenError } from "@/lib/errors";
import { NextRequest } from "next/server";

const MONTHS   = ["1月","2月","3月","4月","5月","6月","7月","8月","9月","10月","11月","12月"];
const QUARTERS = ["Q1","Q2","Q3","Q4"];

/**
 * 查找或创建用户该年份的年度 MindMap，并返回指定月份节点。
 * 创建的所有节点均携带正确的 mindMapId，确保画布可见。
 */
async function ensureMonthNode(userId: number, year: number, month: number) {
  // Step1: 找到或创建该年度的 MindMap 记录
  const db = prisma as any;
  let mm = await db.mindMap.findFirst({ where: { userId, year, template: "yearly" } });
  if (!mm) {
    mm = await db.mindMap.create({
      data: { userId, name: `${year}年度计划`, year, template: "yearly" },
    });
  }
  const mindMapId: number = mm.id;

  // Step2: 在事务中确保骨架节点存在，并返回目标月份节点
  return prisma.$transaction(async (tx) => {
    // 先将该用户同年份的孤立节点（mindMapId=null）回填，防止重复创建骨架导致节点挂错位置
    await tx.mindMapNode.updateMany({
      where: { userId, year, mindMapId: null } as any,
      data: { mindMapId } as any,
    });
    let root = await tx.mindMapNode.findFirst({
      where: { userId, mindMapId, type: "root" } as any,
    });
    if (!root) {
      root = await tx.mindMapNode.create({
        data: { userId, mindMapId, parentId: null, title: `${year}年工作计划`, type: "root", year, order: 0, posX: 0, posY: 0 } as any,
      });
      for (let i = 0; i < MONTHS.length; i++) {
        await tx.mindMapNode.create({
          data: { userId, mindMapId, parentId: root.id, title: MONTHS[i], type: "month", year, order: i, posX: 0, posY: 0 } as any,
        });
      }
      for (let i = 0; i < QUARTERS.length; i++) {
        await tx.mindMapNode.create({
          data: { userId, mindMapId, parentId: root.id, title: QUARTERS[i], type: "quarter", year, order: i, posX: 0, posY: 0 } as any,
        });
      }
    }
    const monthNode = await tx.mindMapNode.findFirst({
      where: { userId, mindMapId, year, type: "month", order: month - 1 } as any,
    });
    if (!monthNode) throw new ValidationError("月份节点不存在");
    return { ...monthNode, mindMapId };
  });
}

/**
 * POST /api/tasks/assignments/:id/accept
 * 接受任务指派 → 在自己脑图中建节点
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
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

    const refDate = assignment.task.endDate ?? assignment.task.startDate ?? new Date();
    const year    = new Date(refDate).getFullYear();
    const month   = new Date(refDate).getMonth() + 1;

    const existing = await prisma.mindMapNode.findFirst({
      where: { userId, taskId: assignment.taskId },
    });

    // ensureMonthNode 内部有自己的事务，必须在外层事务之外调用
    const monthNode = existing ? null : await ensureMonthNode(userId, year, month);

    await prisma.$transaction(async (tx) => {
      await tx.taskAssignee.update({
        where: { id: assignmentId },
        data: { acceptStatus: "accepted" },
      });

      if (!existing && monthNode) {
        const lastNode = await tx.mindMapNode.findFirst({
          where: { parentId: monthNode.id },
          orderBy: { order: "desc" },
        });
        await tx.mindMapNode.create({
          data: {
            userId, mindMapId: monthNode.mindMapId, parentId: monthNode.id,
            title: assignment.task.title,
            type: "custom", year,
            order: (lastNode?.order ?? -1) + 1,
            posX: 0, posY: 0,
            taskId: assignment.task.id,
          } as any,
        });
      }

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
}
