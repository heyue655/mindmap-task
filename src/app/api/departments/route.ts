import { prisma } from "@/lib/prisma";
import { ok, created, fail } from "@/lib/response";
import { getAuth, requireAdmin } from "@/lib/auth";
import { ValidationError, NotFoundError } from "@/lib/errors";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

/** 转义正则特殊字符（用于动态构建 pattern 匹配父编号前缀） */
function escapeRegex(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * 自动生成部门编号（层级路径规则）
 * - 根部门：D001、D002 …
 * - 子部门：{父编号}-001、{父编号}-002 …
 * 序号按同层同父已有编号的最大值 +1，不足 3 位补零。
 */
async function generateDeptCode(parentId: number | null): Promise<string> {
  if (parentId === null) {
    // 根部门：匹配 D\d{3+}（无横杠，即顶级）
    const roots = await prisma.department.findMany({
      where: { parentId: null, code: { not: null } },
      select: { code: true },
    });
    let max = 0;
    for (const r of roots) {
      const m = r.code?.match(/^D(\d{3,})$/);
      if (m) max = Math.max(max, parseInt(m[1]));
    }
    return `D${String(max + 1).padStart(3, "0")}`;
  }

  // 子部门：取父编号作为前缀
  const parent = await prisma.department.findUnique({
    where: { id: parentId },
    select: { code: true },
  });
  // 若父部门无编号（历史数据），用 D{id} 作降级前缀
  const prefix = parent?.code ?? `D${String(parentId).padStart(3, "0")}`;

  const siblings = await prisma.department.findMany({
    where: { parentId, code: { not: null } },
    select: { code: true },
  });
  const pattern = new RegExp(`^${escapeRegex(prefix)}-(\\d{3,})$`);
  let max = 0;
  for (const s of siblings) {
    const m = s.code?.match(pattern);
    if (m) max = Math.max(max, parseInt(m[1]));
  }
  return `${prefix}-${String(max + 1).padStart(3, "0")}`;
}

// GET /api/departments - 获取部门列表（平铺，含上级信息和计数） M-08-F-02
export const GET = withApiLogger(async (req: NextRequest) => {
  try {
    getAuth(req);
    const departments = await prisma.department.findMany({
      orderBy: { createdAt: "asc" },
      include: {
        parent: { select: { id: true, name: true } },
        _count: { select: { children: true, users: true } },
      },
    });
    return ok(departments);
  } catch (e) {
    return fail(e);
  }
});

// POST /api/departments - 创建部门（仅管理员） M-08-F-01
export const POST = withApiLogger(async (req: NextRequest) => {
  try {
    const { userId } = getAuth(req);
    await requireAdmin(userId);
    const body = await req.json();
    const { name, parentId } = body;

    if (!name?.trim()) throw new ValidationError("部门名称不能为空");

    const parsedParentId = parentId != null ? Number(parentId) : null;
    if (parsedParentId) {
      const parent = await prisma.department.findUnique({ where: { id: parsedParentId } });
      if (!parent) throw new NotFoundError("上级部门");
    }

    const code = await generateDeptCode(parsedParentId);

    const dept = await prisma.department.create({
      data: {
        name: name.trim(),
        code,
        parentId: parsedParentId,
      },
      include: {
        parent: { select: { id: true, name: true } },
        _count: { select: { children: true, users: true } },
      },
    });
    return created(dept);
  } catch (e) {
    return fail(e);
  }
});
