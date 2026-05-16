/**
 * 按层级路径规则重新生成所有部门编号
 * 规则：根部门 D001/D002，子部门 D001-001，三级 D001-001-001，序号 3 位补零
 * 执行：node scripts/recode-departments.js
 */
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

async function main() {
  const depts = await prisma.department.findMany({
    orderBy: [{ parentId: "asc" }, { createdAt: "asc" }],
    select: { id: true, name: true, code: true, parentId: true },
  });

  console.log(`共 ${depts.length} 个部门，开始重新生成编号...\n`);

  // 按父节点分组
  const childrenMap = {};
  for (const d of depts) {
    const key = d.parentId ?? "root";
    if (!childrenMap[key]) childrenMap[key] = [];
    childrenMap[key].push(d);
  }

  const updates = []; // { id, oldCode, newCode, name }

  // BFS 逐层生成编号
  function assignCodes(parentKey, parentCode) {
    const children = childrenMap[parentKey] ?? [];
    children.forEach((dept, idx) => {
      const seq = String(idx + 1).padStart(3, "0");
      const newCode = parentCode ? `${parentCode}-${seq}` : `D${seq}`;
      updates.push({ id: dept.id, name: dept.name, oldCode: dept.code, newCode });
      assignCodes(dept.id, newCode);
    });
  }

  assignCodes("root", null);

  // 打印预览
  console.log("变更预览：");
  console.log("─".repeat(60));
  for (const u of updates) {
    const changed = u.oldCode !== u.newCode ? " ← 变更" : "";
    console.log(`  [${u.id}] ${u.name.padEnd(16)} ${(u.oldCode ?? "(无)").padEnd(16)} → ${u.newCode}${changed}`);
  }
  console.log("─".repeat(60));

  // 批量更新
  let updated = 0;
  for (const u of updates) {
    if (u.oldCode !== u.newCode) {
      await prisma.department.update({ where: { id: u.id }, data: { code: u.newCode } });
      updated++;
    }
  }

  console.log(`\n✅ 完成：共更新 ${updated} 条记录，${updates.length - updated} 条无需变更。`);
}

main().catch(console.error).finally(() => prisma.$disconnect());
