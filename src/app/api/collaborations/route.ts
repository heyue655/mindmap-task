import { prisma } from "@/lib/prisma";
import { ok, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

// GET /api/collaborations — 返回当前用户作为协作人的所有任务
export const GET = withApiLogger(async (req: NextRequest) => {
  try {
    const { userId } = getAuth(req);

    const collabs = await prisma.taskCollaborator.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      include: {
        task: {
          select: {
            id: true,
            title: true,
            description: true,
            priority: true,
            status: true,
            progress: true,
            startDate: true,
            endDate: true,
            createdAt: true,
            creator:  { select: { id: true, name: true, employeeId: true } },
            assignee: { select: { id: true, name: true, employeeId: true } },
            nodes:    { select: { id: true, title: true }, take: 1 },
          },
        },
      },
    });

    const data = collabs.map((c) => ({
      collabId:  c.id,
      joinedAt:  c.createdAt,
      ...c.task,
    }));

    return ok(data);
  } catch (e) {
    return fail(e);
  }
});
