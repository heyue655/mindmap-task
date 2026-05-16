# M-05 个人待办

> 模块编号: M-05 | 状态: ACTIVE | 创建: 2026-05-12

## 功能列表

| 编号        | 功能名称       | API                        | 状态   |
|-------------|--------------|----------------------------|--------|
| M-05-F-01   | 获取待办清单   | GET  /api/todos             | ACTIVE |
| M-05-F-02   | 新建待办       | POST /api/todos             | ACTIVE |
| M-05-F-03   | 更新待办       | PATCH /api/todos/:id        | ACTIVE |
| M-05-F-04   | 删除待办       | DELETE /api/todos/:id       | ACTIVE |

## 数据模型

```prisma
model Todo {
  id          Int       @id @default(autoincrement())
  userId      Int
  title       String
  description String?
  status      String    @default("PENDING")   // PENDING | IN_PROGRESS | DONE
  priority    String    @default("MEDIUM")    // LOW | MEDIUM | HIGH
  dueDate     DateTime?
  createdAt   DateTime  @default(now())
  updatedAt   DateTime  @updatedAt
  user        User      @relation(fields: [userId], references: [id])
}
```

## M-05-F-01 获取待办清单

**Query params:** `status` (PENDING | IN_PROGRESS | DONE | ALL，默认全部)
**输出:** 200 → Todo[]（按 createdAt desc）
**权限:** 仅返回当前用户自己的待办

## M-05-F-02 新建待办

**输入:** title (必填), description?, priority? (默认 MEDIUM), dueDate?
**输出:** 201 → Todo 对象
**规则:** userId 自动设为当前用户；title 为空时返回 400

## M-05-F-03 更新待办

**输入:** title?, description?, status?, priority?, dueDate?
**输出:** 200 → 更新后的 Todo 对象
**权限:** 仅待办所有者
**规则:** status 只允许 PENDING | IN_PROGRESS | DONE；dueDate 可传 null 清除

## M-05-F-04 删除待办

**输出:** 204
**权限:** 仅待办所有者

## 变更记录

| 日期       | 编号   | 变更内容                                                          | 原始需求                         |
|-----------|--------|------------------------------------------------------------------|----------------------------------|
| 2026-05-12 | M-05  | 初始创建；新增独立 Todo 模型（原用 Task 表充当待办，查询耦合度高）   | 待办与任务共用同一模型              |
| 2026-05-12 | M-05  | 新增 DELETE 接口（M-05-F-04）                                     | 无删除功能，已创建待办无法移除       |
