import { NextRequest } from "next/server";
import { verifyToken, extractToken, type JwtPayload } from "./jwt";
import { UnauthorizedError, ForbiddenError } from "./errors";
import { prisma } from "./prisma";

export function getAuth(req: NextRequest): JwtPayload {
  const token = extractToken(req.headers.get("authorization"));
  if (!token) throw new UnauthorizedError();
  try {
    const payload = verifyToken(token);
    // Guard against old JWT tokens that carried a string userId (pre-INT-migration).
    // A string userId would cause a PrismaClientValidationError (500) downstream.
    if (typeof payload.userId !== "number") throw new Error("stale_token");
    return payload;
  } catch {
    throw new UnauthorizedError();
  }
}

/**
 * 校验当前用户是否为管理员（拥有 dataScope = "ALL" 的角色）。
 * 非管理员直接抛出 ForbiddenError。
 */
export async function requireAdmin(userId: number): Promise<void> {
  const userRoles = await prisma.userRole.findMany({
    where: { userId },
    include: { role: { select: { dataScope: true } } },
  });
  const isAdmin = userRoles.some((ur) => ur.role.dataScope === "ALL");
  if (!isAdmin) throw new ForbiddenError("需要管理员权限");
}
