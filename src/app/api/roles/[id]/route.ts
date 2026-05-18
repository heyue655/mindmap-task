import { prisma } from "@/lib/prisma";
import { ok, noContent, fail } from "@/lib/response";
import { getAuth, requireAdmin } from "@/lib/auth";
import { NotFoundError, ValidationError, parseId } from "@/lib/errors";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

// PATCH /api/roles/:id - 更新角色（仅管理员） M-09
export const PATCH = withApiLogger(async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const { userId } = getAuth(req);
    await requireAdmin(userId);
    const { id: idStr } = await params;
    const id = parseId(idStr);
    const body = await req.json();
    const { name, permissions, dataScope } = body;

    const role = await prisma.role.findUnique({ where: { id } });
    if (!role) throw new NotFoundError("角色");

    if (name !== undefined && !name.trim()) throw new ValidationError("角色名称不能为空");

    const updated = await prisma.role.update({
      where: { id },
      data: {
        ...(name !== undefined && { name: name.trim() }),
        ...(permissions !== undefined && { permissions }),
        ...(dataScope !== undefined && { dataScope }),
      },
      include: { department: { select: { id: true, name: true } } },
    });
    return ok(updated);
  } catch (e) {
    return fail(e);
  }
});

// DELETE /api/roles/:id - 删除角色（仅管理员） M-09
export const DELETE = withApiLogger(async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const { userId } = getAuth(req);
    await requireAdmin(userId);
    const { id: idStr } = await params;
    const id = parseId(idStr);
    const role = await prisma.role.findUnique({ where: { id } });
    if (!role) throw new NotFoundError("角色");

    await prisma.role.delete({ where: { id } });
    return noContent();
  } catch (e) {
    return fail(e);
  }
});
