import { prisma } from "@/lib/prisma";
import { ok, created, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { NotFoundError, ForbiddenError, ValidationError } from "@/lib/errors";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

// GET /api/approvals - 获取审批列表（我发起的 + 待我审批的）M-07
export const GET = withApiLogger(async (req: NextRequest) => {
  try {
    const { userId } = getAuth(req);
    const { searchParams } = new URL(req.url);
    const role = searchParams.get("role"); // requester | approver | all

    const where: any = {};
    if (role === "requester") where.requesterId = userId;
    else if (role === "approver") where.approverId = userId;
    else where.OR = [{ requesterId: userId }, { approverId: userId }];

    const status = searchParams.get("status"); // PENDING | APPROVED | REJECTED
    if (status) where.status = status;

    const approvals = await prisma.approvalRequest.findMany({
      where,
      include: {
        task: { select: { id: true, title: true, status: true } },
        requester: { select: { id: true, name: true, employeeId: true } },
        approver: { select: { id: true, name: true, employeeId: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    // changeRequest 为 Json 字段，直接透传给前端
    return ok(approvals);
  } catch (e) {
    return fail(e);
  }
});

// POST /api/approvals - 下级发起修改申请 M-07-F-01
export const POST = withApiLogger(async (req: NextRequest) => {
  try {
    const { userId } = getAuth(req);
    const body = await req.json();
    const { taskId: taskIdRaw, changeRequest, comment, reason } = body;

    if (!taskIdRaw) throw new ValidationError("taskId 不能为空");
    if (!changeRequest || Object.keys(changeRequest).length === 0)
      throw new ValidationError("请填写申请修改的内容");

    const taskId = Number(taskIdRaw);
    const task = await prisma.task.findUnique({
      where: { id: taskId },
      include: {
        creator: { select: { id: true } },
        assignees: { select: { userId: true } },
      },
    });
    if (!task) throw new NotFoundError("任务");
    const isAssignee = task.assigneeId === userId || task.assignees.some((a: any) => a.userId === userId);
    if (!isAssignee) throw new ForbiddenError("只有被指派人可发起修改申请");

    // 上级 = 任务创建人
    const approverId = task.creatorId;

    // 同一任务不能有重复 pending 申请
    const pending = await prisma.approvalRequest.findFirst({
      where: { taskId, requesterId: userId, status: "pending" },
    });
    if (pending) throw new ValidationError("该任务已有待处理的修改申请，请等待审批");

    const approval = await prisma.approvalRequest.create({
      data: {
        taskId,
        requesterId: userId,
        approverId,
        changeRequest,
        comment: comment ?? reason ?? null,
        status: "PENDING",
      },
      include: {
        task: { select: { id: true, title: true } },
        requester: { select: { id: true, name: true } },
      },
    });

    return created(approval);
  } catch (e) {
    return fail(e);
  }
});
