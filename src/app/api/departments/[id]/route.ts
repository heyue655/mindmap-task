import { prisma } from "@/lib/prisma";
import { ok, noContent, fail } from "@/lib/response";
import { getAuth, requireAdmin } from "@/lib/auth";
import { ValidationError, NotFoundError, parseId } from "@/lib/errors";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

// PATCH /api/departments/:id - 更新部门（仅管理员） M-08-F-03
export const PATCH = withApiLogger(async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const { userId } = getAuth(req);
    await requireAdmin(userId);
    const { id: idStr } = await params;
    const id = parseId(idStr);
    const body = await req.json();
    const { name, parentId } = body;

    const dept = await prisma.department.findUnique({ where: { id } });
    if (!dept) throw new NotFoundError("部门");

    if (name !== undefined && !name.trim()) throw new ValidationError("部门名称不能为空");

    const updated = await prisma.department.update({
      where: { id },
      data: {
        ...(name !== undefined && { name: name.trim() }),
        // code 由系统自动生成，不允许通过 API 手动修改
        ...(parentId !== undefined && { parentId: parentId != null ? Number(parentId) : null }),
      },
      include: {
        parent: { select: { id: true, name: true } },
        _count: { select: { children: true, users: true } },
      },
    });
    return ok(updated);
  } catch (e) {
    return fail(e);
  }
});

// DELETE /api/departments/:id - 删除部门（仅管理员） M-08-F-04
export const DELETE = withApiLogger(async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const { userId } = getAuth(req);
    await requireAdmin(userId);
    const { id: idStr } = await params;
    const id = parseId(idStr);

    const dept = await prisma.department.findUnique({ where: { id } });
    if (!dept) throw new NotFoundError("部门");

    const [childCount, userCount] = await Promise.all([
      prisma.department.count({ where: { parentId: id } }),
      prisma.user.count({ where: { departmentId: id } }),
    ]);

    if (childCount > 0) throw new ValidationError("请先删除子部门");
    if (userCount > 0) throw new ValidationError("部门下还有用户，无法删除");

    await prisma.department.delete({ where: { id } });
    return noContent();
  } catch (e) {
    return fail(e);
  }
});
