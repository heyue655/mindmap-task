import { prisma } from "@/lib/prisma";
import { ok, noContent, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { NotFoundError, ForbiddenError, ValidationError, parseId } from "@/lib/errors";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

// PATCH /api/todos/:id - 更新个人待办 M-05-F-03
export const PATCH = withApiLogger(async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const { userId } = getAuth(req);
    const { id: idStr } = await params;
    const id = parseId(idStr);
    const { status, priority, title, description, dueDate } = await req.json();

    const todo = await prisma.todo.findUnique({ where: { id } });
    if (!todo) throw new NotFoundError("待办");
    if (todo.userId !== userId) throw new ForbiddenError("无权操作");

    const validStatus = ["PENDING", "IN_PROGRESS", "DONE"];
    if (status !== undefined && !validStatus.includes(status))
      throw new ValidationError("无效的状态值");

    const updated = await prisma.todo.update({
      where: { id },
      data: {
        ...(status !== undefined && { status }),
        ...(priority !== undefined && { priority }),
        ...(title !== undefined && { title: title.trim() }),
        ...(description !== undefined && { description }),
        ...(dueDate !== undefined && { dueDate: dueDate ? new Date(dueDate) : null }),
      },
    });

    return ok(updated);
  } catch (e) {
    return fail(e);
  }
});

// DELETE /api/todos/:id - 删除个人待办 M-05-F-04
export const DELETE = withApiLogger(async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const { userId } = getAuth(req);
    const { id: idStr } = await params;
    const id = parseId(idStr);

    const todo = await prisma.todo.findUnique({ where: { id } });
    if (!todo) throw new NotFoundError("待办");
    if (todo.userId !== userId) throw new ForbiddenError("无权操作");

    await prisma.todo.delete({ where: { id } });
    return noContent();
  } catch (e) {
    return fail(e);
  }
});
