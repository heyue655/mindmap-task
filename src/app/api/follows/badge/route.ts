import { prisma } from "@/lib/prisma";
import { ok, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

// GET /api/follows/badge?readMap=<JSON>
// readMap: { [taskId: string]: ISO timestamp } — per-task last-read timestamp
// Returns { totalUnreadFeedback: number }
export const GET = withApiLogger(async (req: NextRequest) => {
  try {
    const { userId } = getAuth(req);
    const readMapParam = req.nextUrl.searchParams.get("readMap");
    const readMap: Record<string, string> = readMapParam ? JSON.parse(readMapParam) : {};

    const watches = await prisma.taskWatch.findMany({
      where: { userId },
      include: {
        task: {
          include: {
            feedback: {
              orderBy: { createdAt: "asc" },
            },
          },
        },
      },
    });

    let totalUnreadFeedback = 0;

    for (const w of watches) {
      const task = w.task;
      if (!task) continue;

      const lastRead = readMap[String(task.id)];
      const since = lastRead ? new Date(lastRead) : null;

      // Count feedback items newer than last-read timestamp (or all if never read)
      const unread = since
        ? task.feedback.filter((fb) => new Date(fb.createdAt) > since).length
        : task.feedback.length;

      totalUnreadFeedback += unread;
    }

    return ok({ totalUnreadFeedback });
  } catch (e) {
    return fail(e);
  }
});
