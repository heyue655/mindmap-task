const { PrismaClient } = require("@prisma/client");
const p = new PrismaClient();

async function main() {
  const [users, roles, userRoles] = await Promise.all([
    p.user.findMany({ select: { id: true, name: true, employeeId: true } }),
    p.role.findMany({ select: { id: true, name: true, dataScope: true } }),
    p.userRole.findMany({
      include: {
        user: { select: { id: true, name: true } },
        role: { select: { id: true, name: true, dataScope: true } },
      },
    }),
  ]);

  console.log("=== 所有用户 ===");
  console.log(JSON.stringify(users, null, 2));
  console.log("\n=== 所有角色 ===");
  console.log(JSON.stringify(roles, null, 2));
  console.log("\n=== 用户-角色关联 ===");
  console.log(JSON.stringify(userRoles, null, 2));

  const adminUsers = userRoles.filter(ur => ur.role.dataScope === "ALL");
  console.log("\n=== 拥有 ALL 权限（管理员）的用户 ===");
  if (adminUsers.length === 0) {
    console.log("【无】没有任何用户拥有 dataScope=ALL 的角色");
  } else {
    adminUsers.forEach(ur => console.log(`  用户: ${ur.user.name}  角色: ${ur.role.name}`));
  }
}

main().catch(console.error).finally(() => p.$disconnect());
