import { prisma } from "@/lib/prisma";
import { ok, noContent, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { ValidationError, NotFoundError, ForbiddenError, parseId } from "@/lib/errors";
import { NextRequest } from "next/server";

// PATCH /api/mindmap/nodes/:id - 编辑节点 M-03-F-03
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { userId } = getAuth(req);
    const { id: idStr } = await params;
    const id = parseId(idStr);
    const body = await req.json();
    const { title, posX, posY, parentId, order } = body;

    const node = await prisma.mindMapNode.findUnique({ where: { id } });
    if (!node) throw new NotFoundError("节点");
    if (node.userId !== userId) throw new ForbiddenError();

    if (title !== undefined && !title.trim()) throw new ValidationError("节点名称不能为空");
    // root/quarter/month 固定节点标题不可改
    if (title !== undefined && ["root", "quarter", "month"].includes(node.type))
      throw new ValidationError("系统节点标题不可修改");

    // 校验 parentId 变更
    if (parentId !== undefined) {
      // 系统节点不可移动
      if (["root", "quarter", "month"].includes(node.type))
        throw new ValidationError("系统节点不可移动");
      // 新父节点必须存在且属于同一用户
      const newParent = await prisma.mindMapNode.findUnique({ where: { id: parentId } });
      if (!newParent) throw new NotFoundError("目标节点");
      if (newParent.userId !== userId) throw new ForbiddenError();
      // 不允许挂到 root / quarter 节点下
      if (["root", "quarter"].includes(newParent.type))
        throw new ValidationError("不可移动到根节点或季度节点下");
      // 防止成环：新父节点不能是自己或自己的子孙
      async function isDescendant(ancestorId: number, targetId: number): Promise<boolean> {
        if (ancestorId === targetId) return true;
        const children = await prisma.mindMapNode.findMany({ where: { parentId: ancestorId } });
        for (const c of children) {
          if (await isDescendant(c.id, targetId)) return true;
        }
        return false;
      }
      if (await isDescendant(id, parentId))
        throw new ValidationError("不可将节点移动到自身的子孙节点下");
    }

    const updated = await prisma.mindMapNode.update({
      where: { id },
      data: {
        ...(title    !== undefined && { title: title.trim() }),
        ...(posX     !== undefined && { posX }),
        ...(posY     !== undefined && { posY }),
        ...(parentId !== undefined && { parentId }),
        ...(order    !== undefined && { order }),
      },
    });
    return ok(updated);
  } catch (e) {
    return fail(e);
  }
}

// DELETE /api/mindmap/nodes/:id - 删除节点 M-03-F-03
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { userId } = getAuth(req);
    const { id: idStr } = await params;
    const id = parseId(idStr);

    const node = await prisma.mindMapNode.findUnique({ where: { id } });
    if (!node) throw new NotFoundError("节点");
    if (node.userId !== userId) throw new ForbiddenError();
    if (["root", "quarter", "month"].includes(node.type))
      throw new ValidationError("系统节点不可删除");

    // 任务节点：仅任务创建人可删除
    if (node.taskId) {
      const task = await prisma.task.findUnique({ where: { id: node.taskId }, select: { creatorId: true } });
      if (task && task.creatorId !== userId) throw new ForbiddenError("只有任务创建人才能删除该节点");
    }

    // 递归删除子节点
    async function deleteNodeAndChildren(nodeId: number) {
      const children = await prisma.mindMapNode.findMany({ where: { parentId: nodeId } });
      for (const child of children) await deleteNodeAndChildren(child.id);
      await prisma.mindMapNode.delete({ where: { id: nodeId } });
    }
    await deleteNodeAndChildren(id);
    return noContent();
  } catch (e) {
    return fail(e);
  }
}
