import { prisma } from "@/lib/prisma";
import { created, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { ValidationError, NotFoundError, ForbiddenError } from "@/lib/errors";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

// POST /api/mindmap/nodes - 新增子节点 M-03-F-02
export const POST = withApiLogger(async (req: NextRequest) => {
  try {
    const { userId } = getAuth(req);
    const body = await req.json();
    const { parentId: parentIdRaw, title, year } = body;

    // 标题和附件二选一：至少需要其中一个
    const hasTitle = !!title?.trim();
    const attachments: { url: string; name: string; type: string }[] = Array.isArray(body.attachments)
      ? body.attachments
      : [];
    const hasAttachments = attachments.length > 0;
    if (!hasTitle && !hasAttachments) throw new ValidationError("节点名称和附件至少填写一项");
    if (!parentIdRaw) throw new ValidationError("parentId 不能为空");

    const parentId = Number(parentIdRaw);
    const parent = await prisma.mindMapNode.findUnique({ where: { id: parentId } });
    if (!parent) throw new NotFoundError("父节点");
    if (parent.userId !== userId) throw new ForbiddenError("无权操作该节点");

    // quarter 节点永远不允许挂子节点
    if (parent.type === "quarter") throw new ValidationError("不能在季度节点下添加子节点");

    // root 节点：仅当导图为非年度模板（即 root 下没有 month/quarter 节点）时才允许
    if (parent.type === "root") {
      const hasYearlyChildren = await prisma.mindMapNode.findFirst({
        where: { parentId: parent.id, type: { in: ["month", "quarter"] } },
      });
      if (hasYearlyChildren) throw new ValidationError("年度计划根节点下不能直接添加子节点，请在月份节点下添加");
    }

    const nodeYear = year ?? parent.year;
    const lastNode = await prisma.mindMapNode.findFirst({
      where: { parentId },
      orderBy: { order: "desc" },
    });

    const node = await prisma.mindMapNode.create({
      data: {
        userId,
        parentId,
        title: (title?.trim()) || "",
        type: "custom",
        year: nodeYear,
        order: (lastNode?.order ?? -1) + 1,
        posX: 0,
        posY: 0,
        mindMapId: (parent as any).mindMapId ?? null,
        attachments: hasAttachments ? JSON.stringify(attachments) : null,
      },
    });
    return created(node);
  } catch (e) {
    return fail(e);
  }
});
