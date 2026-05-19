import { prisma } from "@/lib/prisma";
import { ok, fail } from "@/lib/response";
import { verifyShareToken } from "@/lib/shareToken";
import { ValidationError } from "@/lib/errors";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

/**
 * GET /api/share/gantt/[token]
 * 公开接口，无需认证。
 * 解析分享令牌 → 获取对应导图的任务列表，构造 GanttTask[] 返回。
 */
export const GET = withApiLogger(async (
  _req: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) => {
  try {
    const { token } = await params;

    // 验证分享令牌
    let mindMapId: number;
    try {
      const payload = verifyShareToken(token);
      mindMapId = payload.mindMapId;
    } catch {
      throw new ValidationError("分享链接无效或已损坏");
    }

    // 获取导图基本信息（年份）
    const mindMap = await (prisma as any).mindMap.findUnique({
      where: { id: mindMapId },
      select: { id: true, name: true, year: true, template: true },
    });
    if (!mindMap) throw new ValidationError("分享的导图不存在");

    // 获取该导图的所有任务节点
    const nodes = await prisma.mindMapNode.findMany({
      where: { mindMapId } as any,
      include: {
        task: {
          select: {
            id: true, title: true, priority: true, status: true,
            progress: true, startDate: true, endDate: true,
            assignee:      { select: { id: true, name: true } },
            assignees:     { select: { userId: true, acceptStatus: true, user: { select: { id: true, name: true } } } },
            collaborators: { select: { user: { select: { id: true, name: true } } } },
          },
        },
      },
      orderBy: [{ parentId: "asc" }, { order: "asc" }],
    });

    // 去重并构造 GanttTask[]（同 mindmap/page.tsx 的转换逻辑）
    const seen = new Set<number>();
    const tasks: object[] = [];
    for (const n of nodes) {
      const node = n as any;
      if (!node.taskId || !node.task || seen.has(node.taskId)) continue;
      seen.add(node.taskId);
      const t = node.task;
      tasks.push({
        id:       t.id,
        title:    t.title,
        status:   t.status,
        priority: t.priority ?? "medium",
        progress: t.progress ?? 0,
        startDate: t.startDate ? (t.startDate as Date).toISOString().slice(0, 10) : null,
        endDate:   t.endDate   ? (t.endDate   as Date).toISOString().slice(0, 10) : null,
        assigneeNames: (t.assignees?.length ?? 0) > 0
          ? t.assignees.map((a: any) => a.user?.name).filter(Boolean)
          : t.assignee ? [t.assignee.name] : [],
        collaboratorNames: (t.collaborators ?? []).map((c: any) => c.user?.name).filter(Boolean),
      });
    }

    return ok({
      mindMapName: mindMap.name,
      year:        mindMap.year,
      tasks,
    });
  } catch (e) {
    return fail(e);
  }
});
