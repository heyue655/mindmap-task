import { prisma } from "@/lib/prisma";
import { ok, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { NotFoundError, ForbiddenError, ValidationError, parseId } from "@/lib/errors";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

const MONTHS   = ["1月","2月","3月","4月","5月","6月","7月","8月","9月","10月","11月","12月"];
const QUARTERS = ["Q1","Q2","Q3","Q4"];

/**
 * 查找或创建指定用户该年份的年度 MindMap，并返回目标月份节点（含 mindMapId）。
 * 与 accept/route.ts 中的同名函数逻辑一致，用于立即为新负责人建节点。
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

  return prisma.$transaction(async (tx: any) => {
    // 先将该用户同年份的孤立节点（mindMapId=null）回填，防止重复创建骨架导致节点挂错位置
    await tx.mindMapNode.updateMany({
      where: { userId, year, mindMapId: null },
      data: { mindMapId },
    });
    let root = await tx.mindMapNode.findFirst({ where: { userId, mindMapId, type: "root" } });
    if (!root) {
      root = await tx.mindMapNode.create({
        data: { userId, mindMapId, parentId: null, title: `${year}年工作计划`, type: "root", year, order: 0, posX: 0, posY: 0 },
      });
      for (let i = 0; i < MONTHS.length; i++) {
        await tx.mindMapNode.create({
          data: { userId, mindMapId, parentId: root.id, title: MONTHS[i], type: "month", year, order: i, posX: 0, posY: 0 },
        });
      }
      for (let i = 0; i < QUARTERS.length; i++) {
        await tx.mindMapNode.create({
          data: { userId, mindMapId, parentId: root.id, title: QUARTERS[i], type: "quarter", year, order: i, posX: 0, posY: 0 },
        });
      }
    }
    const monthNode = await tx.mindMapNode.findFirst({
      where: { userId, mindMapId, year, type: "month", order: month - 1 },
    });
    if (!monthNode) throw new ValidationError("月份节点不存在");
    return { ...monthNode, mindMapId };
  });
}

/**
 * POST /api/tasks/:id/assignees
 * 全量替换任务负责人列表（仅创建人可操作）。
 * Body: { userIds: number[] }
 * - 删除旧的 TaskAssignee 记录，插入新的（acceptStatus 直接置为 accepted）
 * - 同步更新 task.assigneeId = 第一个 userId（或 null）
 * - 向新增的负责人发送通知
 * - 为新增的负责人立即在年度导图中建 MindMapNode（不依赖用户手动 accept）
 */
export const POST = withApiLogger(async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const { userId } = getAuth(req);
    const { id: idStr } = await params;
    const taskId = parseId(idStr);

    const task = await prisma.task.findUnique({
      where: { id: taskId },
      include: { assignees: { select: { userId: true } } },
    });
    if (!task) throw new NotFoundError("任务");
    if (task.creatorId !== userId) throw new ForbiddenError("只有任务创建人可修改负责人");

    const { userIds }: { userIds: number[] } = await req.json();
    const ids: number[] = Array.isArray(userIds) ? userIds.map(Number).filter(Boolean) : [];

    // 记录当前负责人，用于计算新增人员
    const prevIds = task.assignees.map((a) => a.userId);

    // 全量替换 TaskAssignee
    await prisma.$transaction([
      prisma.taskAssignee.deleteMany({ where: { taskId } }),
      ...(ids.length > 0
        ? [prisma.taskAssignee.createMany({
            data: ids.map((uid) => ({ taskId, userId: uid, acceptStatus: "accepted" })),
            skipDuplicates: true,
          })]
        : []),
      // 同步主 assigneeId 字段（取第一位，无则 null）
      prisma.task.update({
        where: { id: taskId },
        data: { assigneeId: ids[0] ?? null },
      }),
    ]);

    // 通知新增负责人（不通知操作者自身）
    const newIds = ids.filter((uid) => !prevIds.includes(uid) && uid !== userId);
    if (newIds.length > 0) {
      await prisma.notification.createMany({
        data: newIds.map((uid) => ({
          userId: uid,
          type: "task_assigned",
          title: "您有一个新任务",
          content: `「${task.title}」已指派给您，请及时处理`,
          relatedId: taskId,
        })),
      });
    }

    // 为新增负责人立即建 MindMapNode（年度导图对应月份节点下的 custom 叶节点）
    if (newIds.length > 0) {
      const taskAny = task as any;
      const refDate = taskAny.endDate ?? taskAny.startDate ?? task.createdAt;
      const year    = new Date(refDate).getFullYear();
      const month   = new Date(refDate).getMonth() + 1;
      for (const uid of newIds) {
        try {
          // 检查该用户是否已有该任务的节点（防重建）
          const existing = await prisma.mindMapNode.findFirst({
            where: { userId: uid, taskId } as any,
          });
          if (!existing) {
            const monthNode = await ensureMonthNode(uid, year, month);
            const lastNode  = await prisma.mindMapNode.findFirst({
              where: { parentId: monthNode.id },
              orderBy: { order: "desc" },
            });
            await prisma.mindMapNode.create({
              data: {
                userId:    uid,
                mindMapId: monthNode.mindMapId,
                parentId:  monthNode.id,
                title:     task.title,
                type:      "custom",
                year,
                order:     (lastNode?.order ?? -1) + 1,
                posX: 0, posY: 0,
                taskId,
              } as any,
            });
          }
        } catch {
          // 单条失败不影响整体响应
        }
      }
    }

    // 返回最新负责人列表（含 user 信息）
    const result = await prisma.taskAssignee.findMany({
      where: { taskId },
      include: { user: { select: { id: true, name: true, employeeId: true } } },
      orderBy: { createdAt: "asc" },
    });
    return ok(result);
  } catch (e) {
    return fail(e);
  }
});
