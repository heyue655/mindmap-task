import { prisma } from "@/lib/prisma";
import { ok, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

// 递归获取所有下属（多层）
async function getAllSubordinates(userId: number): Promise<any[]> {
  const directs = await prisma.user.findMany({
    where: { managerId: userId },
    select: {
      id: true, name: true, employeeId: true, position: true, gender: true,
      department: { select: { id: true, name: true } },
      manager: { select: { id: true, name: true } },
      userRoles: { select: { role: { select: { id: true, name: true } } } },
    },
  });
  const result: any[] = [];
  for (const u of directs) {
    const children = await getAllSubordinates(u.id);
    result.push({ ...u, subordinates: children });
  }
  return result;
}

// GET /api/users - 获取用户列表 M-02
export const GET = withApiLogger(async (req: NextRequest) => {
  try {
    getAuth(req);
    const { searchParams } = new URL(req.url);
    const departmentIdParam = searchParams.get("departmentId");
    const departmentId = departmentIdParam ? parseInt(departmentIdParam) : null;
    const users = await prisma.user.findMany({
      where: departmentId ? { departmentId } : undefined,
      select: {
        id: true, name: true, employeeId: true, position: true, gender: true,
        email: true, managerId: true,
        department: { select: { id: true, name: true } },
        manager: { select: { id: true, name: true } },
        userRoles: { select: { role: { select: { id: true, name: true } } } },
      },
      orderBy: { createdAt: "asc" },
    });
    return ok(users);
  } catch (e) {
    return fail(e);
  }
});
