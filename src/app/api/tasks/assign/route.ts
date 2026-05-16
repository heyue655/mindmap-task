import { prisma } from "@/lib/prisma";
import { created, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { ValidationError, NotFoundError } from "@/lib/errors";
import { NextRequest } from "next/server";

const MONTHS   = ["1月","2月","3月","4月","5月","6月","7月","8月","9月","10月","11月","12月"];
const QUARTERS = ["Q1","Q2","Q3","Q4"];

/** 确保指派者在指定年份有脑图骨架，返回指定月份节点（含 mindMapId） */
async function ensureCreatorMonthNode(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  userId: number,
  year: number,
  month: number,
  mindMapId: number,
) {
  let root = await tx.mindMapNode.findFirst({ where: { userId, mindMapId, type: "root" } as any });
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
  if (!monthNode) throw new ValidationError("目标月份节点不存在");
  return monthNode;
}

/**
 * POST /api/tasks/assign
 * 指派任务给一个或多个人。
 * - 创建 ONE 共享任务
 * - 指派者脑图中添加节点
 * - 每个被指派人只收到通知，不自动建节点（需接受后才建）
 */
export async function POST(req: NextRequest) {
  try {
    const { userId } = getAuth(req);
    const body = await req.json();
    const {
      title, description, priority = "medium",
      startDate, endDate,
      assigneeIds: rawIds,
      assigneeId: legacyId,
      month: monthRaw,
      year: yearRaw,
      sourceNodeId,
    } = body;

    if (!title?.trim()) throw new ValidationError("任务标题不能为空");

    const rawList: number[] = rawIds?.length
      ? rawIds.map(Number)
      : legacyId ? [Number(legacyId)] : [];
    if (!rawList.length) throw new ValidationError("请选择指派对象");

    const year  = yearRaw  ? Number(yearRaw)  : new Date().getFullYear();
    const month = monthRaw ? Number(monthRaw) : new Date().getMonth() + 1;
    if (month < 1 || month > 12) throw new ValidationError("月份无效");

    const assignees = await prisma.user.findMany({
      where: { id: { in: rawList } },
      select: { id: true, name: true },
    });
    if (assignees.length !== rawList.length) throw new NotFoundError("部分指派对象");

    const creator = await prisma.user.findUnique({
      where: { id: userId },
      select: { name: true },
    });

    // 在事务外提前查找/创建指派者的年度 MindMap（避免嵌套事务问题）
    const db = prisma as any;
    let creatorMindMap = await db.mindMap.findFirst({ where: { userId, year, template: "yearly" } });
    if (!creatorMindMap) {
      creatorMindMap = await db.mindMap.create({
        data: { userId, name: `${year}年度计划`, year, template: "yearly" },
      });
    }
    const creatorMindMapId: number = creatorMindMap.id;

    const task = await prisma.$transaction(async (tx) => {
      // 1. 创建共享任务
      const newTask = await tx.task.create({
        data: {
          title: title.trim(),
          description: description?.trim() || null,
          priority,
          status: "pending",
          progress: 0,
          startDate: startDate ? new Date(startDate) : null,
          endDate:   endDate   ? new Date(endDate)   : null,
          creatorId: userId,
          assigneeId: null,
        },
        select: { id: true, title: true, priority: true, status: true },
      });

      // 2. 创建 TaskAssignee 记录（acceptStatus 默认 pending）
      await tx.taskAssignee.createMany({
        data: rawList.map((uid) => ({ taskId: newTask.id, userId: uid })),
        skipDuplicates: true,
      });

      // 3. 指派者脑图建节点（指派者不在被指派列表时才建）
      if (!rawList.includes(userId)) {
        if (sourceNodeId) {
          // 直接将原有节点与新任务关联，无需另建节点
          await tx.mindMapNode.updateMany({
            where: { id: Number(sourceNodeId), userId },
            data: { taskId: newTask.id },
          });
        } else {
          const creatorMonthNode = await ensureCreatorMonthNode(tx, userId, year, month, creatorMindMapId);
          const lastNode = await tx.mindMapNode.findFirst({
            where: { parentId: creatorMonthNode.id },
            orderBy: { order: "desc" },
          });
          await tx.mindMapNode.create({
            data: {
              userId, mindMapId: creatorMindMapId, parentId: creatorMonthNode.id, title: newTask.title,
              type: "custom", year,
              order: (lastNode?.order ?? -1) + 1,
              posX: 0, posY: 0, taskId: newTask.id,
            } as any,
          });
        }
      }

      // 4. 给每个被指派人发通知（不建节点，待其接受）
      await tx.notification.createMany({
        data: rawList.map((uid) => ({
          userId: uid,
          type: "task_assigned",
          title: "您有一个新指派任务",
          content: `${creator?.name ?? "有人"} 指派了任务「${newTask.title}」给您，请确认是否接受`,
          relatedId: newTask.id,
        })),
      });

      return newTask;
    });

    return created(task);
  } catch (e) {
    return fail(e);
  }
}
