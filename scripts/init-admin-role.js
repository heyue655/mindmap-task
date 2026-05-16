/**
 * 初始化管理员角色并分配给「管理员」账号（employeeId=ADMIN001, id=1）
 */
const { PrismaClient } = require("@prisma/client");
const p = new PrismaClient();

async function main() {
  // 1. 创建管理员角色（若已存在则跳过）
  let role = await p.role.findFirst({ where: { dataScope: "ALL" } });
  if (role) {
    console.log(`管理员角色已存在：[${role.id}] ${role.name}，跳过创建。`);
  } else {
    role = await p.role.create({
      data: { name: "系统管理员", dataScope: "ALL" },
    });
    console.log(`✅ 创建角色：[${role.id}] ${role.name}（dataScope=ALL）`);
  }

  // 2. 将角色分配给 管理员 账号（id=1）
  const adminUser = await p.user.findFirst({ where: { employeeId: "ADMIN001" } });
  if (!adminUser) {
    console.error("❌ 未找到 employeeId=ADMIN001 的用户");
    return;
  }

  const existing = await p.userRole.findFirst({
    where: { userId: adminUser.id, roleId: role.id },
  });
  if (existing) {
    console.log(`用户「${adminUser.name}」已拥有该角色，无需重复分配。`);
  } else {
    await p.userRole.create({ data: { userId: adminUser.id, roleId: role.id } });
    console.log(`✅ 已将「系统管理员」角色分配给用户「${adminUser.name}」（id=${adminUser.id}）`);
  }

  console.log("\n完成。现在「管理员」账号可以执行所有需要 requireAdmin 的操作。");
}

main().catch(console.error).finally(() => p.$disconnect());
