import { prisma } from "@/lib/prisma";
import { ok, fail } from "@/lib/response";
import { getAuth, requireAdmin } from "@/lib/auth";
import { ValidationError, NotFoundError, ForbiddenError, parseId } from "@/lib/errors";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

// PATCH /api/users/:id - 更新用户信息 M-02
// 仅允许：管理员 或 用户本人（本人只能改 name/position/gender，不能改 departmentId/managerId）
export const PATCH = withApiLogger(async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const { userId } = getAuth(req);
    const { id: idStr } = await params;
    const id = parseId(idStr);
    const body = await req.json();
    const { name, position, gender, departmentId, managerId } = body;

    const isSelf = userId === id;

    // 非本人操作需要管理员权限
    if (!isSelf) await requireAdmin(userId);

    // 本人不得修改 departmentId / managerId（只有管理员可以）
    if (isSelf && (departmentId !== undefined || managerId !== undefined)) {
      throw new ForbiddenError("只有管理员可以修改所属部门和上级");
    }

    const existing = await prisma.user.findUnique({ where: { id } });
    if (!existing) throw new NotFoundError("用户");

    if (name !== undefined && !name?.trim()) throw new ValidationError("姓名不能为空");

    const parsedDeptId = departmentId !== undefined
      ? (departmentId != null ? Number(departmentId) : null)
      : undefined;
    const parsedManagerId = managerId !== undefined
      ? (managerId != null ? Number(managerId) : null)
      : undefined;

    if (parsedDeptId != null) {
      const dept = await prisma.department.findUnique({ where: { id: parsedDeptId } });
      if (!dept) throw new NotFoundError("部门");
    }
    if (parsedManagerId != null) {
      if (parsedManagerId === id) throw new ValidationError("不能将自己设为上级");
      const mgr = await prisma.user.findUnique({ where: { id: parsedManagerId } });
      if (!mgr) throw new NotFoundError("上级用户");
    }

    const updated = await prisma.user.update({
      where: { id },
      data: {
        ...(name !== undefined && { name: name.trim() }),
        ...(position !== undefined && { position: position ?? null }),
        ...(gender !== undefined && { gender: gender ?? null }),
        ...(parsedDeptId !== undefined && { departmentId: parsedDeptId }),
        ...(parsedManagerId !== undefined && { managerId: parsedManagerId }),
      },
      select: {
        id: true, name: true, employeeId: true, position: true, gender: true,
        email: true, managerId: true,
        department: { select: { id: true, name: true } },
        manager: { select: { id: true, name: true } },
        userRoles: { select: { role: { select: { id: true, name: true } } } },
      },
    });
    return ok(updated);
  } catch (e) {
    return fail(e);
  }
});
