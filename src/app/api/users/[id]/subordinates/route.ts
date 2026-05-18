import { prisma } from "@/lib/prisma";
import { ok, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { NotFoundError, parseId } from "@/lib/errors";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

// 递归获取所有下属
async function getAllSubordinates(userId: number): Promise<any[]> {
  const directs = await prisma.user.findMany({
    where: { managerId: userId },
    select: {
      id: true, name: true, employeeId: true, position: true, gender: true,
      department: { select: { id: true, name: true } },
    },
  });
  const result: any[] = [];
  for (const u of directs) {
    const children = await getAllSubordinates(u.id);
    result.push({ ...u, subordinates: children });
  }
  return result;
}

// GET /api/users/:id/subordinates - 获取某用户的所有下属（树形）M-02
export const GET = withApiLogger(async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  try {
    getAuth(req);
    const { id: idStr } = await params;
    const id = parseId(idStr);
    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundError("用户");
    const subordinates = await getAllSubordinates(id);
    return ok(subordinates);
  } catch (e) {
    return fail(e);
  }
});
