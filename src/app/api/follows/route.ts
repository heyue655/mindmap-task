import { prisma } from "@/lib/prisma";
import { ok, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

// GET /api/follows?readMap=<JSON> — 获取当前用户关注的任务列表
// readMap: { [taskId]: ISO timestamp } 用于计算每条任务的未读反馈数
export const GET = withApiLogger(async (req: NextRequest) => {
  try {
    const { userId } = getAuth(req);
    const readMapParam = req.nextUrl.searchParams.get("readMap");
    const readMap: Record<string, string> = readMapParam ? JSON.parse(readMapParam) : {};

    const watches = await prisma.taskWatch.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      include: {
        task: {
          include: {
            creator:  { select: { id: true, name: true, employeeId: true } },
            assignee: { select: { id: true, name: true, employeeId: true } },
            nodes:    { select: { id: true, title: true }, take: 1 },
            feedback: { select: { createdAt: true } },
          },
        },
      },
    });

    return ok(watches.map((w) => {
      const task = w.task;
      const lastRead = readMap[String(task.id)];
      const since = lastRead ? new Date(lastRead) : null;
      const unreadFeedbackCount = since
        ? task.feedback.filter((fb) => new Date(fb.createdAt) > since).length
        : task.feedback.length;

      // 不把 feedback 原始数组暴露给前端（只需计数）
      const { feedback: _fb, ...taskFields } = task as any;
      return { watchId: w.id, watchedAt: w.createdAt, unreadFeedbackCount, ...taskFields };
    }));
  } catch (e) { return fail(e); }
});
