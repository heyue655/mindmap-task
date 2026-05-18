import { prisma } from "@/lib/prisma";
import { ok, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

// GET /api/notifications - 获取通知列表 M-06-F-01
export const GET = withApiLogger(async (req: NextRequest) => {
  try {
    const { userId } = getAuth(req);
    const { searchParams } = new URL(req.url);
    const unreadOnly = searchParams.get("unread") === "true";

    const notifications = await prisma.notification.findMany({
      where: {
        userId,
        ...(unreadOnly && { isRead: false }),
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    });

    // 对 task_assigned 通知附带 assignmentId，供前端调 accept/request-modification
    const taskAssignedNotifs = notifications.filter(
      (n) => n.type === "task_assigned" && n.relatedId,
    );
    const assignments = taskAssignedNotifs.length > 0
      ? await prisma.taskAssignee.findMany({
          where: {
            userId,
            taskId: { in: taskAssignedNotifs.map((n) => n.relatedId!) },
          },
          select: { id: true, taskId: true, acceptStatus: true },
        })
      : [];
    const assignmentByTask = Object.fromEntries(assignments.map((a) => [a.taskId, a]));

    const enriched = notifications.map((n) => {
      if (n.type === "task_assigned" && n.relatedId) {
        const a = assignmentByTask[n.relatedId];
        return { ...n, assignmentId: a?.id ?? null, acceptStatus: a?.acceptStatus ?? null };
      }
      return n;
    });

    const unreadCount = await prisma.notification.count({ where: { userId, isRead: false } });
    return ok({ notifications: enriched, unreadCount });
  } catch (e) {
    return fail(e);
  }
});

