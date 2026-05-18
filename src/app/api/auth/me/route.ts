import { prisma } from "@/lib/prisma";
import { ok, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { ValidationError } from "@/lib/errors";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

const userSelect = {
  id: true, name: true, employeeId: true, gender: true,
  position: true, email: true, createdAt: true,
  department: { select: { id: true, name: true } },
  manager: { select: { id: true, name: true, employeeId: true } },
  userRoles: {
    include: { role: { select: { id: true, name: true, permissions: true, dataScope: true } } },
  },
};

// GET /api/auth/me - M-01-F-03
export const GET = withApiLogger(async (req: NextRequest) => {
  try {
    const { userId } = getAuth(req);
    const user = await prisma.user.findUnique({ where: { id: userId }, select: userSelect });
    return ok(user);
  } catch (e) {
    return fail(e);
  }
});

// PATCH /api/auth/me - M-01-F-04
export const PATCH = withApiLogger(async (req: NextRequest) => {
  try {
    const { userId } = getAuth(req);
    const body = await req.json();
    const { name, gender, position } = body;

    if (name !== undefined && !name.trim()) throw new ValidationError("姓名不能为空");

    const user = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(name !== undefined && { name: name.trim() }),
        ...(gender !== undefined && { gender }),
        ...(position !== undefined && { position }),
      },
      select: userSelect,
    });
    return ok(user);
  } catch (e) {
    return fail(e);
  }
});
