import { prisma } from "@/lib/prisma";
import { ok, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

const taskSelect = {
  id: true, title: true, description: true, priority: true, status: true,
  progress: true, startDate: true, endDate: true, dingTalkEventId: true,
  createdAt: true, updatedAt: true,
  creator: { select: { id: true, name: true, employeeId: true } },
  assignee: { select: { id: true, name: true, employeeId: true } },
  assignees: { select: { userId: true, user: { select: { id: true, name: true, employeeId: true } } } },
  nodes: { select: { id: true, title: true, type: true }, take: 1 },
};

// GET /api/tasks - 获取我相关的任务 M-04
export const GET = withApiLogger(async (req: NextRequest) => {
  try {
    const { userId } = getAuth(req);
    const { searchParams } = new URL(req.url);
    const role = searchParams.get("role"); // created | assigned | all
    const status = searchParams.get("status");
    const priority = searchParams.get("priority");

    const where: any = {
      ...(status && { status }),
      ...(priority && { priority }),
    };

    if (role === "created") where.creatorId = userId;
    else if (role === "assigned") where.OR = [{ assigneeId: userId }, { assignees: { some: { userId } } }];
    else where.OR = [{ creatorId: userId }, { assigneeId: userId }, { assignees: { some: { userId } } }];

    const tasks = await prisma.task.findMany({
      where,
      select: taskSelect,
      orderBy: { createdAt: "desc" },
    });
    return ok(tasks);
  } catch (e) {
    return fail(e);
  }
});
