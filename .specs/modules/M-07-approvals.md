# M-07 任务修改审批

> 模块编号: M-07 | 状态: ACTIVE | 创建: 2026-05-12

## 背景

当任务被指派给负责人后，负责人（assignee）无法直接修改优先级和截止日期，需向任务创建人（上级）发起修改申请，由上级审批。审批通过后系统自动将变更应用到任务。

## 功能列表

| 编号        | 功能名称           | API                          | 状态   |
|-------------|------------------|------------------------------|--------|
| M-07-F-01   | 发起修改申请       | POST /api/approvals           | ACTIVE |
| M-07-F-02   | 审批（通过/拒绝）   | PATCH /api/approvals/:id      | ACTIVE |
| M-07-F-03   | 获取审批列表       | GET  /api/approvals           | ACTIVE |

## 数据模型

```prisma
model ApprovalRequest {
  id            Int      @id @default(autoincrement())
  taskId        Int
  requesterId   Int                          // 申请人（assignee）
  approverId    Int                          // 审批人（任务创建人）
  type          String   @default("CHANGE")
  status        String   @default("PENDING") // PENDING | APPROVED | REJECTED
  changeRequest Json?                        // 申请修改的字段和新值
  comment       String?                      // 申请原因 / 审批备注
  rejectReason  String?                      // 拒绝原因（REJECTED 时填写）
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt
  task          Task     @relation(...)
  requester     User     @relation("ApprovalRequester", ...)
  approver      User     @relation("ApprovalApprover", ...)
}
```

## M-07-F-01 发起修改申请

**权限:** 仅任务的 assignee（被指派人）
**输入:**
```json
{
  "taskId": 1,
  "changeRequest": { "priority": "HIGH", "endDate": "2026-06-01" },
  "comment": "需求变更，需要调整优先级"
}
```
**输出:** 201 → ApprovalRequest 对象（含 task、requester）
**规则:**
- 同一任务同一申请人不能同时存在多条 PENDING 申请
- approverId 自动设为任务创建人（creatorId）
- 创建后向审批人发送通知（type: `approval_requested`）

**支持的 changeRequest 字段:** `priority`, `endDate`（及 `title`, `description`, `startDate`, `progress`）

## M-07-F-02 审批（通过/拒绝）

**权限:** 仅审批人（approverId）
**输入:**
```json
{ "status": "APPROVED", "comment": "同意" }
// 或
{ "status": "REJECTED", "comment": "优先级已由产品定好，不能随意更改" }
```
**输出:** 200 → 更新后的 ApprovalRequest
**规则:**
- 已处理（非 PENDING）的申请不可重复审批
- APPROVED 时：自动将 `changeRequest` 中的字段应用到任务（`prisma.task.update`）
  - 日期字段（startDate / endDate）做 `new Date()` 转换，可传 null 清除
- 审批完成后向申请人发送通知（type: `approval_approved` / `approval_rejected`）

## M-07-F-03 获取审批列表

**Query params:**
- `role`: `requester`（我发起的）| `approver`（待我审批的）| `all`（默认，两者都包含）
- `status`: `PENDING` | `APPROVED` | `REJECTED`（可选过滤）

**输出:** 200 → ApprovalRequest[]（含 task{id,title,status}、requester、approver，按 createdAt desc）

## UI 交互说明

- **NodeDrawer（任务详情抽屉）**
  - 创建人（isCreator）：可直接编辑所有字段
  - 被指派人（isAssignee，非创建人）：
    - status、progress 可直接保存
    - priority、endDate 禁用输入，下方显示橙色"申请修改"面板
    - 申请修改面板：选择修改字段（priority / endDate）→ 填写原因 → 提交
- **审批页面（/approvals）**
  - Tab 切换：待我审批 / 我发起的
  - 支持按状态过滤（全部 / 待审批 / 已通过 / 已拒绝）
  - 操作：通过 / 拒绝（拒绝时需填写原因）

## 变更记录

| 日期       | 编号      | 变更内容                                                              | 原始需求                         |
|-----------|-----------|----------------------------------------------------------------------|----------------------------------|
| 2026-05-12 | M-07     | 初始创建                                                              | -                                |
| 2026-05-12 | M-07-F-01 | `reason` 字段重命名为 `comment`；`changeRequest` 改为可选（`Json?`）   | 字段名不统一，POST 必须传 reason   |
| 2026-05-12 | M-07-F-01 | 新增 `type` 字段（默认 `CHANGE`）                                     | 无类型区分                        |
| 2026-05-12 | M-07-F-02 | status 兼容旧版 `action: approved/rejected` 格式（`.toUpperCase()`）  | 前端旧代码发 lowercase action      |
| 2026-05-12 | M-07-F-02 | APPROVED 时 allowedFields 新增 `priority` 和 `endDate`               | 审批通过后优先级/截止日期未自动更新  |
| 2026-05-14 | B-07-001  | 审批列表/弹窗新增蓝色"申请原因"和橙色"申请修改内容"高亮块；已处理记录显示审批意见/驳回原因 | Bug |
