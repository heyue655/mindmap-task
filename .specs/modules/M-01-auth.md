# M-01 用户与认证

> 模块编号: M-01 | 状态: DRAFT | 创建: 2026-05-06

## 功能列表

| 编号        | 功能名称     | API                  | 状态  |
|-------------|------------|----------------------|-------|
| M-01-F-01   | 用户注册     | POST /api/auth/register | DRAFT |
| M-01-F-02   | 用户登录     | POST /api/auth/login    | DRAFT |
| M-01-F-03   | 获取当前用户 | GET  /api/auth/me       | DRAFT |
| M-01-F-04   | 更新个人信息 | PATCH /api/auth/me      | DRAFT |

## M-01-F-01 用户注册

**输入:** name, employeeId(工号), gender?, position?, email, password, departmentId?, managerId?
**输出:** 201 → { user, token }
**规则:** email/employeeId 唯一；密码 bcrypt hash 存储；managerId 若指定必须存在

## M-01-F-02 用户登录

**输入:** email, password
**输出:** 200 → { user, token }；凭证错误 → 401

## M-01-F-03 获取当前用户

**输入:** Bearer Token
**输出:** { id, name, employeeId, gender, position, email, department, roles }

## M-01-F-04 更新个人信息

**输入:** name?, gender?, position?（不可改 email/employeeId）
**输出:** 更新后的 user 对象

## 变更记录

| 日期       | 编号        | 变更内容                              | 原始需求         |
|-----------|-------------|-------------------------------------|-----------------|
| 2026-05-06 | M-01       | 初始创建                              | -               |
| 2026-05-12 | M-01-F-01  | 注册接口新增 managerId 字段            | 无 managerId    |
