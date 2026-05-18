import { prisma } from "@/lib/prisma";
import { ok, fail } from "@/lib/response";
import { getAuth, requireAdmin } from "@/lib/auth";
import { NotFoundError, ValidationError, parseId } from "@/lib/errors";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

// PUT /api/users/:id/roles - 给用户分配角色（全量替换，仅管理员）M-09
export const PUT = withApiLogger(async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const { userId } = getAuth(req);
    await requireAdmin(userId);
    const { id: idStr } = await params;
    const id = parseId(idStr);
    const { roleIds } = await req.json();

    if (!Array.isArray(roleIds)) throw new ValidationError("roleIds 必须为数组");

    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundError("用户");

    // 全量替换：先删后建
    await prisma.userRole.deleteMany({ where: { userId: id } });
    if (roleIds.length > 0) {
      await prisma.userRole.createMany({
        data: roleIds.map((roleId: number) => ({ userId: id, roleId: Number(roleId) })),
        skipDuplicates: true,
      });
    }

    const updated = await prisma.user.findUnique({
      where: { id },
      select: {
        id: true, name: true,
        userRoles: { include: { role: { select: { id: true, name: true, permissions: true, dataScope: true } } } },
      },
    });
    return ok(updated);
  } catch (e) {
    return fail(e);
  }
});
