import { prisma } from "@/lib/prisma";
import { ok, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

// GET /api/collaborations/badge — 返回当前用户未完成的协作任务数量
export const GET = withApiLogger(async (req: NextRequest) => {
  try {
    const { userId } = getAuth(req);

    const count = await prisma.taskCollaborator.count({
      where: {
        userId,
        task: {
          status: { not: "done" },
        },
      },
    });

    return ok({ pendingCount: count });
  } catch (e) {
    return fail(e);
  }
});
