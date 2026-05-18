import { prisma } from "@/lib/prisma";
import { ok, fail } from "@/lib/response";
import { getAuth, requireAdmin } from "@/lib/auth";
import { NotFoundError, ValidationError, parseId } from "@/lib/errors";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

// PATCH /api/users/:id/manager - 设置上级 M-02（仅管理员）
export const PATCH = withApiLogger(async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const { userId } = getAuth(req);
    await requireAdmin(userId);
    const { id: idStr } = await params;
    const id = parseId(idStr);
    const { managerId: managerIdRaw } = await req.json();
    const managerId = managerIdRaw != null ? Number(managerIdRaw) : null;

    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundError("用户");

    if (managerId !== null && managerId !== undefined) {
      if (managerId === id) throw new ValidationError("不能将自己设为上级");
      const manager = await prisma.user.findUnique({ where: { id: managerId } });
      if (!manager) throw new NotFoundError("上级用户");
    }

    const updated = await prisma.user.update({
      where: { id },
      data: { managerId: managerId ?? null },
      select: {
        id: true, name: true, employeeId: true,
        manager: { select: { id: true, name: true } },
      },
    });
    return ok(updated);
  } catch (e) {
    return fail(e);
  }
});
