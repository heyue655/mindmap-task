import { prisma } from "@/lib/prisma";
import { created, fail } from "@/lib/response";
import { ValidationError, ConflictError } from "@/lib/errors";
import { signToken } from "@/lib/jwt";
import { NextRequest } from "next/server";
import bcrypt from "bcryptjs";
import { withApiLogger } from "@/lib/withApiLogger"

// POST /api/auth/register - M-01-F-01
export const POST = withApiLogger(async (req: NextRequest) => {
  try {
    const body = await req.json();
    const { name, employeeId, gender, position, email, password, departmentId, managerId } = body;

    if (!name?.trim()) throw new ValidationError("姓名不能为空");
    if (!employeeId?.trim()) throw new ValidationError("工号不能为空");
    if (!email?.trim()) throw new ValidationError("邮箱不能为空");
    if (!password || password.length < 6) throw new ValidationError("密码不能少于6位");

    // 检查唯一性
    const [existEmail, existEmpId] = await Promise.all([
      prisma.user.findUnique({ where: { email } }),
      prisma.user.findUnique({ where: { employeeId } }),
    ]);
    if (existEmail) throw new ConflictError("该邮箱已被注册");
    if (existEmpId) throw new ConflictError("该工号已存在");

    const parsedDeptId = departmentId != null ? Number(departmentId) : null;
    const parsedManagerId = managerId != null ? Number(managerId) : null;
    if (parsedDeptId) {
      const dept = await prisma.department.findUnique({ where: { id: parsedDeptId } });
      if (!dept) throw new ValidationError("所选部门不存在");
    }
    if (parsedManagerId) {
      const mgr = await prisma.user.findUnique({ where: { id: parsedManagerId } });
      if (!mgr) throw new ValidationError("所选上级不存在");
    }

    const hashed = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: {
        name: name.trim(),
        employeeId: employeeId.trim(),
        gender: gender ?? null,
        position: position ?? null,
        email: email.trim().toLowerCase(),
        password: hashed,
        departmentId: parsedDeptId,
        managerId: parsedManagerId,
      },
      select: {
        id: true, name: true, employeeId: true, gender: true,
        position: true, email: true, departmentId: true, createdAt: true,
      },
    });

    const token = signToken({ userId: user.id, email: user.email, name: user.name, employeeId: user.employeeId });
    return created({ user, token });
  } catch (e) {
    return fail(e);
  }
});
