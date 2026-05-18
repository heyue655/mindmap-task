import { prisma } from "@/lib/prisma";
import { ok, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { ValidationError, NotFoundError, ForbiddenError, parseId } from "@/lib/errors";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

// POST /api/mindmap/nodes/:id/convert - 节点转任务 M-03-F-04
// 支持 assigneeIds: number[] 多负责人指派（向后兼容单 assigneeId）
export const POST = withApiLogger(async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  try {
    const { userId } = getAuth(req);
    const { id: idStr } = await params;
    const id = parseId(idStr);
    const body = await req.json();
    const { priority, startDate, endDate, description, assigneeId: assigneeIdRaw, assigneeIds: assigneeIdsRaw } = body;

    const node = await prisma.mindMapNode.findUnique({ where: { id } });
    if (!node) throw new NotFoundError("节点");
    if (node.userId !== userId) throw new ForbiddenError();
    if (node.taskId) throw new ValidationError("该节点已关联任务");

    // 兼容 assigneeIds（数组）和 assigneeId（单值）；均未填则默认指派给创建人自己
    const rawIds: number[] = Array.isArray(assigneeIdsRaw) && assigneeIdsRaw.length > 0
      ? assigneeIdsRaw.map(Number)
      : assigneeIdRaw != null ? [Number(assigneeIdRaw)] : [];
    const allAssigneeIds = rawIds.length > 0 ? rawIds : [userId];
    const primaryAssigneeId = allAssigneeIds[0];

    // 验证所有被指派用户是否存在
    const assigneeUsers = await prisma.user.findMany({ where: { id: { in: allAssigneeIds } } });
    if (assigneeUsers.length !== allAssigneeIds.length) throw new NotFoundError("部分被指派用户不存在");

    const task = await prisma.task.create({
      data: {
        title: node.title,
        description: description ?? null,
        priority: priority ?? "medium",
        status: "pending",
        progress: 0,
        startDate: startDate ? new Date(startDate) : null,
        endDate: endDate ? new Date(endDate) : null,
        creatorId: userId,
        assigneeId: primaryAssigneeId,
      },
    });

    // 创建多负责人记录（TaskAssignee）
    // sourceNodeId = 当前被转换的节点 ID，供被指派者接受时定位父节点
    await (prisma as any).taskAssignee.createMany({
      data: allAssigneeIds.map((uid: number) => ({
        taskId: task.id,
        userId: uid,
        acceptStatus: uid === userId ? "accepted" : "pending",
        sourceNodeId: node.id,
      })),
      skipDuplicates: true,
    });

    // 将节点绑定到任务
    await prisma.mindMapNode.update({ where: { id }, data: { taskId: task.id } });

    // 向所有非创建人负责人发送通知
    for (const uid of allAssigneeIds.filter((aid: number) => aid !== userId)) {
      await prisma.notification.create({
        data: {
          userId: uid,
          type: "task_assigned",
          title: "您有一个新任务",
          content: `${task.title} 已被指派给您`,
          relatedId: task.id,
        },
      });
    }

    return ok({ node: { ...node, taskId: task.id }, task });
  } catch (e) {
    return fail(e);
  }
});
