import { prisma } from "@/lib/prisma";
import { ok, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { NotFoundError, ForbiddenError, parseId } from "@/lib/errors";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = prisma as any;

/**
 * DELETE /api/mindmaps/:id
 * 删除指定导图及其所有节点（级联删除）。
 * 仅允许删除自己的导图。
 */
export const DELETE = withApiLogger(async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const { userId } = getAuth(req);
    const { id: idStr } = await params;
    const mindMapId = parseId(idStr);

    // 鉴权：确认是自己的导图，且非默认导图
    const mm = await db.mindMap.findUnique({ where: { id: mindMapId }, select: { userId: true, isDefault: true } });
    if (!mm) throw new NotFoundError("导图");
    if (mm.userId !== userId) throw new ForbiddenError("无权删除此导图");
    if (mm.isDefault) throw new ForbiddenError("默认导图不允许删除");

    // 先删节点，再删导图（避免外键约束）
    await prisma.mindMapNode.deleteMany({ where: { mindMapId } as any });
    await db.mindMap.delete({ where: { id: mindMapId } });

    return ok({ id: mindMapId });
  } catch (e) {
    return fail(e);
  }
});
