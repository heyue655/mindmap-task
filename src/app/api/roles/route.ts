import { prisma } from "@/lib/prisma";
import { ok, created, fail } from "@/lib/response";
import { getAuth, requireAdmin } from "@/lib/auth";
import { ValidationError } from "@/lib/errors";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

// GET /api/roles - 获取角色列表 M-09
export const GET = withApiLogger(async (req: NextRequest) => {
  try {
    getAuth(req);
    const { searchParams } = new URL(req.url);
    const departmentIdParam = searchParams.get("departmentId");
    const departmentId = departmentIdParam ? parseInt(departmentIdParam) : null;
    const roles = await prisma.role.findMany({
      where: departmentId ? { departmentId } : undefined,
      include: { department: { select: { id: true, name: true } } },
      orderBy: { createdAt: "asc" },
    });
    return ok(roles);
  } catch (e) {
    return fail(e);
  }
});

// POST /api/roles - 创建角色（仅管理员） M-09
export const POST = withApiLogger(async (req: NextRequest) => {
  try {
    const { userId } = getAuth(req);
    await requireAdmin(userId);
    const body = await req.json();
    const { name, departmentId, permissions, dataScope } = body;

    if (!name?.trim()) throw new ValidationError("角色名称不能为空");

    const validScopes = ["SELF", "DEPARTMENT", "SUB_DEPT", "ALL"];
    if (dataScope && !validScopes.includes(dataScope))
      throw new ValidationError("数据权限范围无效");

    const role = await prisma.role.create({
      data: {
        name: name.trim(),
        departmentId: departmentId != null ? Number(departmentId) : null,
        permissions: permissions ?? {},
        dataScope: dataScope ?? "SELF",
      },
      include: { department: { select: { id: true, name: true } } },
    });
    return created(role);
  } catch (e) {
    return fail(e);
  }
});
