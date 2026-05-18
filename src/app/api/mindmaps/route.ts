import { prisma } from "@/lib/prisma";
import { ok, created, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { ValidationError } from "@/lib/errors";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const MONTHS_LABELS   = ["1月","2月","3月","4月","5月","6月","7月","8月","9月","10月","11月","12月"];
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const QUARTERS_LABELS = ["Q1","Q2","Q3","Q4"];

/**
 * 查找或创建指定用户该年份的 yearly MindMap，并确保骨架节点（root/month/quarter）存在，
 * 返回目标月份节点（含 mindMapId）。
 */
async function ensureMonthNode(userId: number, year: number, month: number) {
  const db2 = prisma as any;
  let mm = await db2.mindMap.findFirst({ where: { userId, year, template: "yearly" } });
  if (!mm) {
    mm = await db2.mindMap.create({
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
      for (let i = 0; i < MONTHS_LABELS.length; i++) {
        await tx.mindMapNode.create({
          data: { userId, mindMapId, parentId: root.id, title: MONTHS_LABELS[i], type: "month", year, order: i, posX: 0, posY: 0 },
        });
      }
      for (let i = 0; i < QUARTERS_LABELS.length; i++) {
        await tx.mindMapNode.create({
          data: { userId, mindMapId, parentId: root.id, title: QUARTERS_LABELS[i], type: "quarter", year, order: i, posX: 0, posY: 0 },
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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = prisma as any;

/** 支持的导图模板 */
type MindMapTemplate = "yearly" | "blank" | "org" | "project";

/**
 * GET /api/mindmaps
 * 列出当前用户所有思维导图。
 * 自动迁移1：将历史 mindMapId=null 的旧节点，按年份归入自动创建的 MindMap 记录。
 * 自动迁移2：扫描无对应节点的已接受指派任务（含 task.assigneeId 旧字段 + TaskAssignee 表），自动补建节点。
 */
export const GET = withApiLogger(async (req: NextRequest) => {
  try {
    const { userId } = getAuth(req);

    // ── 迁移1：孤立节点（mindMapId=null）回填 mindMapId ──
    const orphanYears = await prisma.mindMapNode.findMany({
      where: { userId, mindMapId: null, type: "root" } as any,
      select: { year: true },
      distinct: ["year"],
    });

    for (const { year } of orphanYears) {
      let mm = await db.mindMap.findFirst({ where: { userId, year } });
      if (!mm) {
        mm = await db.mindMap.create({
          data: { userId, name: `${year}年度计划`, year },
        });
      }
      await prisma.mindMapNode.updateMany({
        where: { userId, year, mindMapId: null } as any,
        data: { mindMapId: mm.id } as any,
      });
    }

    // ── 迁移2：补建缺失的任务节点 ──
    // 覆盖两种来源：
    //   A. task.assigneeId=userId（旧版单字段直接指派，如 PATCH /api/tasks/:id 修改 assigneeId）
    //   B. TaskAssignee 表中 acceptStatus=accepted 但用户无对应节点（多负责人指派/修改负责人场景）
    const [unlinkedByAssigneeId, unlinkedByAssigneeTable] = await Promise.all([
      // A：旧版直接指派
      prisma.task.findMany({
        where: {
          assigneeId: userId,
          nodes: { none: { userId } },
        },
        select: { id: true, title: true, startDate: true, endDate: true, createdAt: true },
      }),
      // B：TaskAssignee 表已接受但无节点
      prisma.taskAssignee.findMany({
        where: {
          userId,
          acceptStatus: "accepted",
          task: { nodes: { none: { userId } } },
        },
        select: {
          task: { select: { id: true, title: true, startDate: true, endDate: true, createdAt: true } },
        },
      } as any),
    ]);

    // 合并去重（B 中的任务可能与 A 重叠）
    const seenIds = new Set<number>();
    const unlinkedTasks: { id: number; title: string; startDate: Date | null; endDate: Date | null; createdAt: Date }[] = [];
    for (const t of unlinkedByAssigneeId) {
      if (!seenIds.has(t.id)) { seenIds.add(t.id); unlinkedTasks.push(t); }
    }
    for (const row of (unlinkedByAssigneeTable as any[])) {
      const t = row.task;
      if (t && !seenIds.has(t.id)) { seenIds.add(t.id); unlinkedTasks.push(t); }
    }

    for (const task of unlinkedTasks) {
      const refDate = task.endDate ?? task.startDate ?? task.createdAt;
      const year    = new Date(refDate).getFullYear();
      const month   = new Date(refDate).getMonth() + 1;
      try {
        const monthNode = await ensureMonthNode(userId, year, month);
        const lastNode  = await prisma.mindMapNode.findFirst({
          where: { parentId: monthNode.id },
          orderBy: { order: "desc" },
        });
        await prisma.mindMapNode.create({
          data: {
            userId,
            mindMapId: monthNode.mindMapId,
            parentId:  monthNode.id,
            title:     task.title,
            type:      "custom",
            year,
            order:     (lastNode?.order ?? -1) + 1,
            posX: 0, posY: 0,
            taskId: task.id,
          } as any,
        });
      } catch {
        // 单条失败不影响整体列表返回
      }
    }

    const mindMaps = await db.mindMap.findMany({
      where: { userId },
      orderBy: [{ year: "desc" }, { createdAt: "desc" }],
    });

    return ok(mindMaps);
  } catch (e) {
    return fail(e);
  }
});

/**
 * POST /api/mindmaps
 * 创建新的命名思维导图，并自动初始化 root + 12个月份 + 4个季度节点。
 * Body: { name: string; year: number }
 */
export const POST = withApiLogger(async (req: NextRequest) => {
  try {
    const { userId } = getAuth(req);
    const body = await req.json();
    const { name, year: yearRaw, template: templateRaw } = body;
    const template: MindMapTemplate = ["yearly","blank","org","project"].includes(templateRaw)
      ? templateRaw
      : "yearly";

    if (!name?.trim()) throw new ValidationError("请填写导图名称");
    const year = Number(yearRaw) || new Date().getFullYear();
    if (template === "yearly" && (year < 2000 || year > 2100)) throw new ValidationError("年份无效");

    const result = await prisma.$transaction(async (tx: any) => {
      // 创建 MindMap 记录（非年度模板 year 用当前年，但不影响使用）
      const mm = await tx.mindMap.create({
        data: { userId, name: name.trim(), year, template },
      });

      // 初始化 root 节点
      const root = await tx.mindMapNode.create({
        data: {
          userId, mindMapId: mm.id,
          parentId: null, title: name.trim(),
          type: "root", year, order: 0, posX: 0, posY: 0,
        },
      });

      // 仅年度计划模板初始化季度 + 月份节点
      if (template === "yearly") {
        for (let i = 0; i < MONTHS_LABELS.length; i++) {
          await tx.mindMapNode.create({
            data: {
              userId, mindMapId: mm.id,
              parentId: root.id, title: MONTHS_LABELS[i],
              type: "month", year, order: i, posX: 0, posY: 0,
            },
          });
        }
        for (let i = 0; i < QUARTERS_LABELS.length; i++) {
          await tx.mindMapNode.create({
            data: {
              userId, mindMapId: mm.id,
              parentId: root.id, title: QUARTERS_LABELS[i],
              type: "quarter", year, order: i, posX: 0, posY: 0,
            },
          });
        }
      }

      return mm;
    });

    return created(result);
  } catch (e) {
    return fail(e);
  }
});
