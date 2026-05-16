# M-06 消息通知

> 模块编号: M-06 | 状态: ACTIVE | 创建: 2026-05-12

## 功能列表

| 编号        | 功能名称           | API                                      | 状态   |
|-------------|------------------|------------------------------------------|--------|
| M-06-F-01   | 获取通知列表       | GET  /api/notifications                  | ACTIVE |
| M-06-F-02   | 标记已读           | PATCH /api/notifications/read            | ACTIVE |
| M-06-F-03   | 通知中心页面       | /notifications                           | ACTIVE |
| M-06-F-04   | 侧边栏未读徽标     | Sidebar + polling                        | ACTIVE |
| M-06-F-05   | 关注任务           | POST/DELETE /api/tasks/:id/follow        | ACTIVE |
| M-06-F-06   | 我的关注列表       | GET /api/follows                         | ACTIVE |
| M-06-F-07   | 我的关注页面       | /follows                                 | ACTIVE |

## M-06-F-01 获取通知列表

**参数:** `?unread=true` 仅返回未读
**输出:** `{ notifications: Notification[], unreadCount: number }`
**规则:**
- 只返回当前登录用户的通知
- 按 createdAt DESC 排序，最多返回 50 条

## M-06-F-02 标记已读

**方法:** PATCH /api/notifications/read
**输入:** `{ ids?: number[] }` — 不传则全部标已读
**输出:** `{ message: "已标记为已读" }`

## M-06-F-03 通知中心页面

- 列出所有通知（含已读/未读区分）
- 未读条目背景蓝色高亮，左侧蓝色圆点指示器
- 「全部标为已读」按钮（有未读时出现）
- 单条「标已读」按钮
- 通知 type 显示中文标签

## M-06-F-04 侧边栏未读徽标

- MainLayout 内 `NotificationPoller` 每 30s 轮询一次
- 登录后立即执行首次轮询
- 未读数 > 0 时在侧边栏「消息通知」条目右侧显示红色角标
- 超过 99 显示 "99+"

## 通知触发点

| 触发操作                        | 接收人       | type                  |
|---------------------------------|--------------|-----------------------|
| 任务指派 (assigneeId 变更)      | 新 assignee  | task_assigned         |
| 加入协作人                      | 新协作人     | task_assigned         |
| 申请上级关注                    | manager      | watch_request         |
| 审批申请创建                    | approver     | approval_requested    |
| 审批通过/拒绝                   | requester    | approval_result       |

## M-06-F-05 关注任务

**POST /api/tasks/:id/follow** — 关注任务（upsert，幂等）
**DELETE /api/tasks/:id/follow** — 取消关注
**规则:** 任何登录用户均可关注任何任务

## M-06-F-06 我的关注列表

**GET /api/follows**
**输出:** Task[] 含 creator, assignee, node，以及 `watchId`, `watchedAt`
**排序:** 关注时间 DESC

## M-06-F-07 我的关注页面

- 展示所有关注的任务卡片（进度环、状态、优先级、截止日期、负责人）
- 逾期任务红色高亮 + "已逾期"标签
- 每条记录有「取消关注」按钮，点击即移除（无需确认）
- 空状态提示跳转通知中心添加关注

## 变更记录

| 日期 | 版本 | 变更内容 | 关联编号 |
|------|------|----------|----------|
| 2026-05-13 | v1.1 | 补充标准变更记录章节 | — |
| 2026-05-14 | v1.2 | `NotificationPoller` 新增 `GET /approvals?role=approver&status=PENDING` 轮询，驱动"我的待办"红点实时更新 | B-06-001 |
| 2026-05-12 | v1.0 | 初始版本，记录已实现功能；新增关注功能（TaskWatch / follow API / /follows 页面）；通知 type watch_request 与 task_assigned 分离 | — |
