# M-04 任务管理

> 模块编号: M-04 | 状态: ACTIVE | 创建: 2026-05-12

## 功能列表

| 编号        | 功能名称           | API                                    | 状态   |
|-------------|------------------|-----------------------------------------|--------|
| M-04-F-01   | 创建任务           | POST /api/tasks                        | ACTIVE |
| M-04-F-02   | 获取任务详情       | GET  /api/tasks/:id                    | ACTIVE |
| M-04-F-03   | 更新任务           | PATCH /api/tasks/:id                   | ACTIVE |
| M-04-F-04   | 删除任务           | DELETE /api/tasks/:id                  | ACTIVE |
| M-04-F-05   | 管理协作人         | GET/POST /api/tasks/:id/collaborators  | ACTIVE |
| M-04-F-06   | 申请上级关注       | POST /api/tasks/:id/watch              | ACTIVE |
| M-04-F-07   | 任务反馈           | GET/POST /api/tasks/:id/feedback       | ACTIVE |

## M-04-F-01 创建任务

**输入:** title, description?, priority?, assigneeId?, startDate?, endDate?
**输出:** 201 → Task 对象
**规则:** creatorId 自动设为当前用户

## M-04-F-02 获取任务详情

**输出:** Task 含 creator, assignee, node
**权限:** 仅需登录

## M-04-F-03 更新任务

**输入:** title?, description?, priority?, status?, progress?, startDate?, endDate?, assigneeId?
**输出:** 200 → Task 对象
**权限:** 创建人 OR 负责人（assignee）
**规则:**
- progress 变更时：> 0 且当前状态为 pending → 自动改为 in_progress（前端联动）；= 100 → 自动改为 done（前端联动）
- status 改为 done 时：progress 自动改为 100（前端联动）
- assigneeId 变更时：向新负责人发送通知

## M-04-F-04 删除任务

**权限:** 仅创建人
**输出:** 204
**规则:** 删除前先将关联 `MindMapNode.taskId` 置为 null（无 onDelete Cascade，需手动解引用），再删除 Task；`TaskAssignee`、`TaskCollaborator`、`ApprovalRequest` 均有 Cascade，DB 自动清理

## M-04-F-05 管理协作人

**GET 输出:** TaskCollaborator[]，含 user{ id, name, employeeId }
**POST 输入:** userIds: number[]（全量替换）
**POST 输出:** 200 → 更新后的 TaskCollaborator[]
**规则:** 新增协作人时发送通知

## M-04-F-06 申请上级关注

**输出:** 向当前用户的 manager 发送通知
**规则:** 当前用户无上级时返回提示

## M-04-F-07 任务反馈

**GET 输出:** TaskFeedback[]（按 createdAt asc），含 user{ id, name, employeeId }
**POST 输入:** content: string
**POST 输出:** 201 → TaskFeedback 对象
**权限:** 创建人、负责人（含多指派人 TaskAssignee 表）、协作人均可提交
**展示:** 时间线形式，显示作者、角色标签（负责人/创建人）、时间、内容、附件（图片缩略图/文件名）
**附件:** 通过 `POST /api/upload/attachment` 上传，存储路径 `feedback/`，保留原文件名；反馈记录 `attachments` 字段（JSON 数组 `{url,name,type}`）

## 变更记录

| 日期       | 编号        | 变更内容                                              | 原始需求               |
|-----------|-------------|-----------------------------------------------------|----------------------|
| 2026-05-12 | M-04       | 初始创建                                              | -                    |
| 2026-05-12 | M-04-F-03  | 权限改为创建人 OR 负责人（原仅创建人）                    | 负责人无法更新进度       |
| 2026-05-12 | M-04-F-03  | 新增 description 字段支持编辑                          | 描述字段只读            |
| 2026-05-12 | M-04-F-03  | 前端联动：progress↔status 双向同步                     | 进度和状态独立不联动      |
| 2026-05-12 | M-04-F-05  | 协作人列表默认显示当前部门成员，支持搜索全公司            | 协作人列表显示全公司      |
| 2026-05-12 | M-04-F-07  | 新增任务反馈功能（TaskFeedback 模型 + API + 时间线 UI）  | 无反馈功能              |
| 2026-05-13 | T-04-008   | 思维导图节点右键新增「指派任务」：新建 `AssignFromNodeModal`，普通节点空白表单，任务节点预填信息，提交复用 `POST /api/tasks/assign` 通知接受流程 | 用户需求 |
| 2026-05-14 | B-04-001   | `GET /api/mindmap` taskInclude 补充 `assignees.acceptStatus` 字段；`MindMapNode` 新增"⏳ 指派中"徽章（有 pending assignee 时显示） | Bug |
| 2026-05-14 | B-04-002   | `POST /api/tasks/assign` 新增可选 `sourceNodeId` 参数；若提供则更新原节点 `taskId`，否则新建节点；`AssignFromNodeModal` 传递 `sourceNodeId: node.id` | Bug |
| 2026-05-14 | B-04-003   | `ensureMonthNode`/`ensureCreatorMonthNode` 在 accept/approvals/assign 三处均查找或创建年度 MindMap 并写入 `mindMapId`，修复节点存库但画布不可见问题 | Bug |
| 2026-05-14 | B-04-004   | `POST /api/tasks/:id/feedback` 权限校验增加 `TaskAssignee` 表查询，修复多负责人中非 `task.assigneeId` 的负责人无法提交反馈的问题；前端 `canFeedback` 同步加入 `task.assignees` 判断 | Bug |
| 2026-05-14 | T-04-009   | 反馈支持附件上传：新建 `POST /api/upload/attachment`（20MB 限制，保留原文件名）；`TaskFeedback` 新增 `attachments TEXT?` 字段（JSON 数组）；前端反馈表单加附件按钮，时间线展示图片缩略图+点击预览/文件名链接 | 新功能 |
| 2026-05-15 | T-04-010   | 移除 `POST /api/tasks/:id/assign` 的下属限制，改为仅校验被指派人存在即可，支持跨级/任意用户指派 | 用户需求 |
| 2026-05-15 | T-04-011   | 催办（`POST /api/tasks/:id/urge`）重构：权限改为创建人/负责人/协作人均可催办；通知对象改为除自己外所有相关人（创建人+负责人+协作人）；新增禁止催办规则（负责人是自己且无协作人）；前端：思维导图节点右键菜单加「催办」入口，NodeDrawer 底部加「催办」按钮 | 用户需求 |
| 2026-05-15 | B-04-005   | `GET /api/mindmaps` 迁移2：历史 `task.assigneeId=userId` 直接指派流程未调用 `ensureMonthNode`，导致被指派人导图缺失任务节点；现于 GET 列表时自动扫描并补建节点 | Bug |
| 2026-05-15 | T-04-012   | 新增 `POST /api/tasks/:id/assignees`：全量替换负责人（仅创建人），同步 `task.assigneeId`，通知新增人员 | 用户需求 |
| 2026-05-15 | T-04-013   | `TaskDetailDrawer` 负责人升级为 tag 多选 UI（与协作人一致）：搜索/键盘导航/× 删除；仅创建人可编辑；meta badges 同步多负责人展示 | 用户需求 |
| 2026-05-15 | T-04-016   | `TaskDetailDrawer` 标题/描述改为内联编辑（canEdit 时显示 input/textarea，防抖自动保存，PATCH 包含 title）；saveState 升级为 SVG 旋转圆圈 | 用户需求 |
| 2026-05-15 | B-04-006   | isOverdue 判断改为日期字符串比较，修复截止当天被误判为逾期；6处统一修复 | Bug |
| 2026-05-15 | B-04-007   | DELETE /api/tasks/:id 先解除 MindMapNode.taskId 外键引用再删 Task，修复无 Cascade 导致的外键错误 | Bug |
| 2026-05-15 | T-04-017   | 甘特图任务行支持双击打开 TaskDetailDrawer 编辑；GanttChart 新增 onTaskDoubleClick prop；mindmap/page.tsx 引入 TaskDetailDrawer，关闭后刷新甘特数据 | 用户需求 |
| 2026-05-15 | B-04-008   | `POST /api/tasks/:id/assignees` 修改负责人后立即为新增负责人建 MindMapNode，修复 acceptStatus 直接 accepted 导致节点永远不出现的三重失效问题 | Bug |
| 2026-05-15 | B-04-009   | `GET /api/mindmaps` 迁移2扩展：新增扫描 TaskAssignee 表（acceptStatus=accepted 无节点），两路合并去重补建，作为保底安全网 | Bug |
| 2026-05-15 | B-04-010   | `NodeDrawer`（`TaskEditPanel`）及 `TaskDetailDrawer` 全部 `creatorId === currentUser.id` 比较改为 `Number(task.creatorId) === Number(currentUser.id)`，防止 API 返回字符串与 store 中数字类型不一致导致权限判断失效（共 6 处） | Bug |
| 2026-05-15 | B-04-011   | `DELETE /api/tasks/:id` 改为 `mindMapNode.deleteMany` 确保删除所有关联节点；三处删除入口统一为 `DELETE /api/tasks/:id` + ConfirmDialog，创建人删除前若有已接受负责人则显示包含姓名的警告提示 | Bug |
