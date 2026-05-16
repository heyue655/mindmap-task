# M-02 用户层级体系

> 模块编号: M-02 | 状态: ACTIVE | 创建: 2026-05-12

## 功能列表

| 编号        | 功能名称         | API                          | 状态   |
|-------------|----------------|------------------------------|--------|
| M-02-F-01   | 获取用户列表     | GET  /api/users              | ACTIVE |
| M-02-F-02   | 更新用户信息     | PATCH /api/users/:id         | ACTIVE |
| M-02-F-03   | 获取下属树       | GET  /api/users/:id/subordinates | ACTIVE |
| M-02-F-04   | 设置直属上级     | PATCH /api/users/:id/manager | ACTIVE |
| M-02-F-05   | 分配角色         | POST  /api/users/:id/roles   | ACTIVE |

## M-02-F-01 获取用户列表

**输入:** departmentId?（query param，按部门过滤）
**输出:** 200 → User[]，每项含 department, manager, userRoles
**规则:** 需要 Bearer Token

## M-02-F-02 更新用户信息

**输入:** name?, position?, gender?, departmentId?, managerId?
**输出:** 200 → 更新后 User 对象（含 department, manager, userRoles）
**规则:** 只能由管理员或本人操作；managerId 不能为自身

## M-02-F-03 获取下属树

**输出:** 递归下属结构 `{ id, name, subordinates: [...] }`

## M-02-F-04 设置直属上级

**输入:** managerId
**输出:** 200 → 更新后 User 对象

## M-02-F-05 分配角色

**输入:** roleIds: number[]（全量替换）
**输出:** 200

## 变更记录

| 日期       | 编号        | 变更内容                                         | 原始需求      |
|-----------|-------------|------------------------------------------------|-------------|
| 2026-05-12 | M-02       | 初始创建                                         | -           |
| 2026-05-12 | M-02-F-01  | GET 返回增加 userRoles 字段                       | 角色列显示 -  |
| 2026-05-12 | M-02-F-02  | 新增 PATCH /api/users/:id，支持编辑部门/上级/岗位   | 无编辑功能    |
