import { prisma } from "@/lib/prisma";
import { created, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { ValidationError, NotFoundError } from "@/lib/errors";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

/**
 * POST /api/tasks/assign
 * 指派任务给一个或多个人。
 * - 创建 ONE 共享任务
 * - 指派者脑图中添加节点，并将节点 ID 存入 TaskAssignee.sourceNodeId
 * - 每个被指派人只收到通知，不自动建节点（需接受后才建）
 */
export const POST = withApiLogger(async (req: NextRequest) => {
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

    // 确认事务外已知 sourceNodeId（来自已有节点）
    const knownSourceNodeId: number | null = sourceNodeId ? Number(sourceNodeId) : null;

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

      // 2. 确定指派者脑图节点 ID（用于写入 sourceNodeId）
      let creatorNodeId: number | null = knownSourceNodeId;

      if (!rawList.includes(userId)) {
        if (knownSourceNodeId) {
          // 使用已有节点 → 直接绑定任务
          await tx.mindMapNode.updateMany({
            where: { id: knownSourceNodeId, userId },
            data: { taskId: newTask.id },
          });
        } else {
          // 新建指派者节点 → 先找月份骨架（骨架在事务外已建，这里只查）
          let root = await tx.mindMapNode.findFirst({
            where: { userId, mindMapId: creatorMindMapId, type: "root" } as any,
          });
          if (!root) {
            const MONTHS   = ["1月","2月","3月","4月","5月","6月","7月","8月","9月","10月","11月","12月"];
            const QUARTERS = ["Q1","Q2","Q3","Q4"];
            root = await tx.mindMapNode.create({
              data: { userId, mindMapId: creatorMindMapId, parentId: null, title: `${year}年工作计划`, type: "root", year, order: 0, posX: 0, posY: 0 } as any,
            });
            for (let i = 0; i < MONTHS.length; i++) {
              await tx.mindMapNode.create({
                data: { userId, mindMapId: creatorMindMapId, parentId: root.id, title: MONTHS[i], type: "month", year, order: i, posX: 0, posY: 0 } as any,
              });
            }
            for (let i = 0; i < QUARTERS.length; i++) {
              await tx.mindMapNode.create({
                data: { userId, mindMapId: creatorMindMapId, parentId: root.id, title: QUARTERS[i], type: "quarter", year, order: i, posX: 0, posY: 0 } as any,
              });
            }
          }
          const creatorMonthNode = await tx.mindMapNode.findFirst({
            where: { userId, mindMapId: creatorMindMapId, year, type: "month", order: month - 1 } as any,
          });
          if (!creatorMonthNode) throw new ValidationError("目标月份节点不存在");

          const lastNode = await tx.mindMapNode.findFirst({
            where: { parentId: creatorMonthNode.id },
            orderBy: { order: "desc" },
          });
          const newNode = await tx.mindMapNode.create({
            data: {
              userId, mindMapId: creatorMindMapId, parentId: creatorMonthNode.id, title: newTask.title,
              type: "custom", year,
              order: (lastNode?.order ?? -1) + 1,
              posX: 0, posY: 0, taskId: newTask.id,
            } as any,
          });
          creatorNodeId = (newNode as any).id as number;
        }
      }

      // 3. 创建 TaskAssignee 记录（含 sourceNodeId）
      await (tx as any).taskAssignee.createMany({
        data: rawList.map((uid: number) => ({
          taskId: newTask.id,
          userId: uid,
          sourceNodeId: creatorNodeId,   // 指派者节点 ID，供被指派者接受时定位父节点
        })),
        skipDuplicates: true,
      });

      // 4. 给每个被指派人发通知（不建节点，待其接受）
      await tx.notification.createMany({
        data: rawList.map((uid: number) => ({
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
});
