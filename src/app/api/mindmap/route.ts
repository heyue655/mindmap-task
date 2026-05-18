import { prisma } from "@/lib/prisma";
import { ok, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

const taskInclude = {
  select: {
    id: true, title: true, description: true, priority: true, status: true,
    progress: true, startDate: true, endDate: true,
    creatorId: true, assigneeId: true,
    creator:  { select: { id: true, name: true, employeeId: true } },
    assignee: { select: { id: true, name: true, employeeId: true } },
    assignees: { select: { userId: true, acceptStatus: true, user: { select: { id: true, name: true, employeeId: true } } } },
    collaborators: { select: { user: { select: { id: true, name: true } } } },
  },
};

// GET /api/mindmap?mindMapId=X 或 ?year=2026 - 获取我的思维导图 M-03-F-01
export const GET = withApiLogger(async (req: NextRequest) => {
  try {
    const { userId } = getAuth(req);
    const { searchParams } = new URL(req.url);
    const mindMapIdParam = searchParams.get("mindMapId");
    const year = parseInt(searchParams.get("year") ?? String(new Date().getFullYear()));

    // mindMapId 优先；若提供则按导图查询，否则按 userId+year（向后兼容）
    const where = mindMapIdParam
      ? { userId, mindMapId: parseInt(mindMapIdParam) }
      : { userId, year };

    const nodes = await prisma.mindMapNode.findMany({
      where: where as any,
      include: { task: taskInclude },
      orderBy: [{ parentId: "asc" }, { order: "asc" }],
    });

    // 同时返回导图模板类型（仅 mindMapId 查询时有意义）
    let template = "yearly";
    if (mindMapIdParam) {
      const mm = await (prisma as any).mindMap.findUnique({
        where: { id: parseInt(mindMapIdParam) },
        select: { template: true },
      });
      template = mm?.template ?? "yearly";
    }

    return ok({ nodes, template });
  } catch (e) {
    return fail(e);
  }
});
