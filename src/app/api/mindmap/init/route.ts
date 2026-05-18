import { prisma } from "@/lib/prisma";
import { ok, fail } from "@/lib/response";
import { getAuth } from "@/lib/auth";
import { ValidationError } from "@/lib/errors";
import { NextRequest } from "next/server";
import { withApiLogger } from "@/lib/withApiLogger"

// 12 个月份（order 0-11）+ 4 个季度（order 0-3，独立编号）
// 季度与月份的映射：Q_i 对应 month.order ∈ [i*3, i*3+2]
const MONTHS = [
  "1月","2月","3月","4月","5月","6月",
  "7月","8月","9月","10月","11月","12月",
];
const QUARTERS = ["Q1","Q2","Q3","Q4"];

// POST /api/mindmap/init
export const POST = withApiLogger(async (req: NextRequest) => {
  try {
    const { userId } = getAuth(req);
    const body = await req.json();
    const year = body.year ?? new Date().getFullYear();

    if (typeof year !== "number" || year < 2000 || year > 2100)
      throw new ValidationError("年份无效");

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.mindMapNode.findFirst({ where: { userId, year, type: "root" } });
      if (existing) {
        const nodes = await tx.mindMapNode.findMany({ where: { userId, year } });
        return { created: false, nodes };
      }

      const root = await tx.mindMapNode.create({
        data: { userId, parentId: null, title: `${year}年工作计划`, type: "root", year, order: 0, posX: 0, posY: 0 },
      });

      const nodes: any[] = [root];

      // 12 个月份，order 0-11
      for (let i = 0; i < MONTHS.length; i++) {
        nodes.push(await tx.mindMapNode.create({
          data: { userId, parentId: root.id, title: MONTHS[i], type: "month", year, order: i, posX: 0, posY: 0 },
        }));
      }

      // 4 个季度，order 0-3（独立编号，不与月份 order 冲突）
      for (let i = 0; i < QUARTERS.length; i++) {
        nodes.push(await tx.mindMapNode.create({
          data: { userId, parentId: root.id, title: QUARTERS[i], type: "quarter", year, order: i, posX: 0, posY: 0 },
        }));
      }

      return { created: true, nodes };
    });

    return ok({ message: result.created ? "初始化成功" : "已存在，直接返回", nodes: result.nodes });
  } catch (e) {
    return fail(e);
  }
});
