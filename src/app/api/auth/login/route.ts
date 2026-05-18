import { prisma } from "@/lib/prisma";
import { ok, fail } from "@/lib/response";
import { ValidationError, UnauthorizedError } from "@/lib/errors";
import { signToken } from "@/lib/jwt";
import { NextRequest } from "next/server";
import bcrypt from "bcryptjs";
import { withApiLogger } from "@/lib/withApiLogger"

const db = prisma as any;

const MONTHS   = ["1月","2月","3月","4月","5月","6月","7月","8月","9月","10月","11月","12月"];
const QUARTERS = ["Q1","Q2","Q3","Q4"];

/**
 * 若用户尚无任何导图，为其自动创建当年的默认年度导图（含骨架节点），
 * 并标记 isDefault=true，不允许删除。
 */
async function ensureDefaultMindMap(userId: number) {
  const existing = await db.mindMap.findFirst({ where: { userId } });
  if (existing) return; // 已有导图，无需创建

  const year = new Date().getFullYear();

  await prisma.$transaction(async (tx: any) => {
    const mm = await tx.mindMap.create({
      data: {
        userId,
        name: `${year}年度计划`,
        year,
        template: "yearly",
        isDefault: true,
      },
    });

    const root = await tx.mindMapNode.create({
      data: {
        userId, mindMapId: mm.id,
        parentId: null, title: `${year}年工作计划`,
        type: "root", year, order: 0, posX: 0, posY: 0,
      },
    });

    for (let i = 0; i < MONTHS.length; i++) {
      await tx.mindMapNode.create({
        data: {
          userId, mindMapId: mm.id,
          parentId: root.id, title: MONTHS[i],
          type: "month", year, order: i, posX: 0, posY: 0,
        },
      });
    }
    for (let i = 0; i < QUARTERS.length; i++) {
      await tx.mindMapNode.create({
        data: {
          userId, mindMapId: mm.id,
          parentId: root.id, title: QUARTERS[i],
          type: "quarter", year, order: i, posX: 0, posY: 0,
        },
      });
    }
  });
}

// POST /api/auth/login - M-01-F-02
export const POST = withApiLogger(async (req: NextRequest) => {
  try {
    const body = await req.json();
    const { email, password } = body;

    if (!email?.trim()) throw new ValidationError("邮箱不能为空");
    if (!password) throw new ValidationError("密码不能为空");

    const user = await prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
      include: {
        department: { select: { id: true, name: true } },
        userRoles: { include: { role: { select: { id: true, name: true, permissions: true, dataScope: true } } } },
      },
    });

    // 邮箱或密码错误统一返回同一错误，防止枚举
    if (!user) throw new UnauthorizedError("邮箱或密码错误");
    const valid = await bcrypt.compare(password, user.password);
    if (!valid) throw new UnauthorizedError("邮箱或密码错误");

    // 新用户首次登录：若无导图则自动创建默认年度导图
    await ensureDefaultMindMap(user.id);

    const { password: _, ...safeUser } = user;
    const token = signToken({ userId: user.id, email: user.email, name: user.name, employeeId: user.employeeId });
    return ok({ user: safeUser, token });
  } catch (e) {
    return fail(e);
  }
});
