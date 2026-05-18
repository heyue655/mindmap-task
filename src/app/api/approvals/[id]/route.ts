import { prisma } from "@/lib/prisma";
import { ok, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { NotFoundError, ForbiddenError, ValidationError, parseId } from "@/lib/errors";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

const MONTHS   = ["1月","2月","3月","4月","5月","6月","7月","8月","9月","10月","11月","12月"];
const QUARTERS = ["Q1","Q2","Q3","Q4"];

/**
 * 查找或创建用户该年份的年度 MindMap，并返回指定月份节点（含 mindMapId）。
 */
async function ensureMonthNode(userId: number, year: number, month: number) {
  const db = prisma as any;
  let mm = await db.mindMap.findFirst({ where: { userId, year, template: "yearly" } });
  if (!mm) {
    mm = await db.mindMap.create({
      data: { userId, name: `${year}年度计划`, year, template: "yearly" },
    });
  }
  const mindMapId: number = mm.id;

  // mini-migration：将该用户该年份 mindMapId=null 的孤立节点回填，防止重复骨架导致节点挂错位置
  await (prisma.mindMapNode as any).updateMany({
    where: { userId, year, mindMapId: null },
    data: { mindMapId },
  });

  let root = await prisma.mindMapNode.findFirst({ where: { userId, mindMapId, type: "root" } as any });
  if (!root) {
    root = await prisma.mindMapNode.create({
      data: { userId, mindMapId, parentId: null, title: `${year}年工作计划`, type: "root", year, order: 0, posX: 0, posY: 0 } as any,
    });
    for (let i = 0; i < MONTHS.length; i++) {
      await prisma.mindMapNode.create({
        data: { userId, mindMapId, parentId: root.id, title: MONTHS[i], type: "month", year, order: i, posX: 0, posY: 0 } as any,
      });
    }
    for (let i = 0; i < QUARTERS.length; i++) {
      await prisma.mindMapNode.create({
        data: { userId, mindMapId, parentId: root.id, title: QUARTERS[i], type: "quarter", year, order: i, posX: 0, posY: 0 } as any,
      });
    }
  }
  const monthNode = await prisma.mindMapNode.findFirst({
    where: { userId, mindMapId, year, type: "month", order: month - 1 } as any,
  });
  if (!monthNode) throw new Error("月份节点不存在");
  return { ...monthNode, mindMapId };
}

// PATCH /api/approvals/:id - 审批（通过/拒绝）M-07-F-02
export const PATCH = withApiLogger(async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const { userId } = getAuth(req);
    const { id: idStr } = await params;
    const id = parseId(idStr);
    const { status, comment, action, rejectReason } = await req.json();
    const resolvedAction = (status ?? action ?? "").toUpperCase();
    const resolvedComment = comment ?? rejectReason ?? "";

    if (!["APPROVED", "REJECTED"].includes(resolvedAction))
      throw new ValidationError("status 必须为 APPROVED 或 REJECTED");

    const approval = await prisma.approvalRequest.findUnique({
      where: { id },
      include: {
        task: true,
        requester: { select: { id: true, name: true } },
      },
    });
    if (!approval) throw new NotFoundError("审批申请");
    if (approval.approverId !== userId) throw new ForbiddenError("无审批权限");
    if (approval.status !== "PENDING") throw new ValidationError("该申请已处理");

    // 更新审批状态（comment 字段保留原始申请原因，不覆写）
    const updated = await prisma.approvalRequest.update({
      where: { id },
      data: {
        status: resolvedAction,
        rejectReason: resolvedComment || null,
      } as any,
    });

    if (resolvedAction === "APPROVED") {
      // 将 changeRequest 应用到 task
      if (approval.changeRequest) {
        const changes = approval.changeRequest as Record<string, any>;
        const allowedFields = ["title", "description", "priority", "startDate", "endDate", "progress"];
        const taskUpdate: Record<string, any> = {};
        for (const field of allowedFields) {
          if (changes[field] !== undefined) {
            taskUpdate[field] = (field === "startDate" || field === "endDate")
              ? (changes[field] ? new Date(changes[field]) : null)
              : changes[field];
          }
        }
        if (Object.keys(taskUpdate).length > 0) {
          await prisma.task.update({ where: { id: approval.taskId }, data: taskUpdate });
        }
      }

      // TASK_MODIFICATION_REQUEST: 为申请人建脑图节点，更新 acceptStatus
      if (approval.type === "TASK_MODIFICATION_REQUEST") {
        const assignment = await prisma.taskAssignee.findFirst({
          where: { taskId: approval.taskId, userId: approval.requesterId },
        });
        if (assignment) {
          await prisma.taskAssignee.update({
            where: { id: assignment.id },
            data: { acceptStatus: "accepted" },
          });

          // 建节点（若未存在）
          const existing = await prisma.mindMapNode.findFirst({
            where: { userId: approval.requesterId, taskId: approval.taskId },
          });
          if (!existing) {
            const task = await prisma.task.findUnique({
              where: { id: approval.taskId },
              select: { title: true, endDate: true, startDate: true },
            });
            if (task) {
              const refDate = task.endDate ?? task.startDate ?? new Date();
              const year    = new Date(refDate).getFullYear();
              const month   = new Date(refDate).getMonth() + 1;
              const monthNode = await ensureMonthNode(approval.requesterId, year, month);
              const lastNode  = await prisma.mindMapNode.findFirst({
                where: { parentId: monthNode.id },
                orderBy: { order: "desc" },
              });
              await prisma.mindMapNode.create({
                data: {
                  userId: approval.requesterId,
                  mindMapId: monthNode.mindMapId,
                  parentId: monthNode.id,
                  title: task.title,
                  type: "custom", year,
                  order: (lastNode?.order ?? -1) + 1,
                  posX: 0, posY: 0,
                  taskId: approval.taskId,
                } as any,
              });
            }
          }
        }
      }
    } else {
      // REJECTED: 若是修改申请，将 acceptStatus 重置为 pending（允许重新接受或再次申请）
      if (approval.type === "TASK_MODIFICATION_REQUEST") {
        await prisma.taskAssignee.updateMany({
          where: { taskId: approval.taskId, userId: approval.requesterId },
          data: { acceptStatus: "pending" },
        });
      }
    }

    // 通知申请人结果
    await prisma.notification.create({
      data: {
        userId: approval.requesterId,
        type: resolvedAction === "APPROVED" ? "approval_approved" : "approval_rejected",
        title: resolvedAction === "APPROVED" ? "修改申请已通过" : "修改申请被拒绝",
        content: resolvedAction === "APPROVED"
          ? `您对任务「${approval.task.title}」的修改申请已通过，任务已加入您的脑图`
          : `您对任务「${approval.task.title}」的修改申请被拒绝：${resolvedComment}`,
        relatedId: approval.taskId,
      },
    });

    return ok(updated);
  } catch (e) {
    return fail(e);
  }
});

