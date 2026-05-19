import { prisma } from "@/lib/prisma";
import { ok, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { generateShareToken } from "@/lib/shareToken";
import { ValidationError, NotFoundError, ForbiddenError, parseId } from "@/lib/errors";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

/**
 * POST /api/share/gantt/generate
 * 需要认证。为指定导图生成甘特图分享令牌（永不过期）。
 * 请求体：{ mindMapId: number }
 * 响应：{ token: string }
 */
export const POST = withApiLogger(async (req: NextRequest) => {
  try {
    const { userId } = getAuth(req);
    const body = await req.json();
    const mindMapId = parseId(String(body?.mindMapId ?? ""));

    // 校验导图归属
    const mindMap = await (prisma as any).mindMap.findUnique({
      where: { id: mindMapId },
      select: { id: true, userId: true },
    });
    if (!mindMap) throw new NotFoundError("导图不存在");
    if (mindMap.userId !== userId) throw new ForbiddenError("无权分享此导图");

    const token = generateShareToken(mindMapId);
    return ok({ token });
  } catch (e) {
    return fail(e);
  }
});
