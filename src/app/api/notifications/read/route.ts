import { prisma } from "@/lib/prisma";
import { ok, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

// PATCH /api/notifications/read - 标记已读 M-06-F-02
export const PATCH = withApiLogger(async (req: NextRequest) => {
  try {
    const { userId } = getAuth(req);
    const body = await req.json().catch(() => ({}));
    const { ids } = body; // ids: number[] | undefined（不传则全部标已读）

    await prisma.notification.updateMany({
      where: {
        userId,
        isRead: false,
        ...(ids?.length && { id: { in: ids.map(Number) } }),
      },
      data: { isRead: true },
    });

    return ok({ message: "已标记为已读" });
  } catch (e) {
    return fail(e);
  }
});
