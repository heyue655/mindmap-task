import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function createPrismaClient() {
  const client = new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

  // 军规：数据库时间存北京时间（Asia/Shanghai，UTC+8）
  // 通过中间件在每次查询前确保 MySQL 会话时区为 +08:00，
  // 覆盖 @default(now()) / CURRENT_TIMESTAMP 均以北京时间写入
  client.$use(async (params, next) => {
    // 仅在非原始查询时注入时区，避免递归
    if (params.action !== "executeRaw" && params.action !== "queryRaw") {
      await client.$executeRaw`SET time_zone = '+08:00'`;
    }
    return next(params);
  });

  return client;
}

export const prisma =
  globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
