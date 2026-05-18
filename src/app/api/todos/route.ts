import { prisma } from "@/lib/prisma";
import { ok, created, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { ValidationError } from "@/lib/errors";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

// GET /api/todos - 个人待办清单 M-05-F-01
export const GET = withApiLogger(async (req: NextRequest) => {
  try {
    const { userId } = getAuth(req);
    const { searchParams } = new URL(req.url);
    const status = searchParams.get("status");

    const todos = await prisma.todo.findMany({
      where: {
        userId,
        ...(status && status !== "ALL" ? { status } : {}),
      },
      orderBy: { createdAt: "desc" },
    });

    return ok(todos);
  } catch (e) {
    return fail(e);
  }
});

// POST /api/todos - 新建个人待办 M-05-F-02
export const POST = withApiLogger(async (req: NextRequest) => {
  try {
    const { userId } = getAuth(req);
    const { title, description, priority = "MEDIUM", dueDate } = await req.json();

    if (!title?.trim()) throw new ValidationError("标题不能为空");

    const todo = await prisma.todo.create({
      data: {
        userId,
        title: title.trim(),
        description: description || null,
        priority,
        dueDate: dueDate ? new Date(dueDate) : null,
      },
    });

    return created(todo);
  } catch (e) {
    return fail(e);
  }
});
