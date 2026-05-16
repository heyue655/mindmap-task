import { prisma } from "@/lib/prisma";
import { ok, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { NotFoundError, parseId } from "@/lib/errors";
import { NextRequest } from "next/server";

// POST /api/tasks/:id/follow — 关注任务
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { userId } = getAuth(req);
    const { id: idStr } = await params;
    const taskId = parseId(idStr);

    const task = await prisma.task.findUnique({ where: { id: taskId } });
    if (!task) throw new NotFoundError("任务");

    await prisma.taskWatch.upsert({
      where: { taskId_userId: { taskId, userId } },
      update: {},
      create: { taskId, userId },
    });

    return ok({ message: "已关注" });
  } catch (e) { return fail(e); }
}

// DELETE /api/tasks/:id/follow — 取消关注
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { userId } = getAuth(req);
    const { id: idStr } = await params;
    const taskId = parseId(idStr);

    await prisma.taskWatch.deleteMany({ where: { taskId, userId } });

    return ok({ message: "已取消关注" });
  } catch (e) { return fail(e); }
}
