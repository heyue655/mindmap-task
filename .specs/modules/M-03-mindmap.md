# M-03 思维导图

> 模块编号: M-03 | 状态: ACTIVE | 创建: 2026-05-12

## 功能列表

| 编号        | 功能名称             | API                                  | 状态   |
|-------------|--------------------|------------------------------------- |--------|
| M-03-F-01   | 获取思维导图         | GET  /api/mindmap?year=              | ACTIVE |
| M-03-F-02   | 新增子节点           | POST /api/mindmap/nodes              | ACTIVE |
| M-03-F-03   | 更新节点             | PATCH /api/mindmap/nodes/:id         | ACTIVE |
| M-03-F-04   | 节点转任务           | POST /api/mindmap/nodes/:id/convert  | ACTIVE |
| M-03-F-05   | 初始化年度节点       | POST /api/mindmap/init               | ACTIVE |
| M-03-F-06   | 节点折叠/展开        | 纯前端交互，无 API                    | ACTIVE |
| M-03-F-07   | 直接新建任务节点      | POST /api/mindmap/nodes → /convert   | ACTIVE |

## M-03-F-01 获取思维导图

**输入:** year（query param，默认当年）
**输出:** 200 → MindMapNode[]（平铺，含 task 关联对象）
**task 字段:** id, title, description, priority, status, progress, startDate, endDate, creatorId, assigneeId, creator{ id, name, employeeId }, assignee{ id, name, employeeId }
**规则:** 只返回当前用户的节点

## M-03-F-02 新增子节点

**输入:** parentId, title?, year?, attachments?: `{url,name,type}[]`
**输出:** 201 → MindMapNode
**规则:** title 与 attachments 二选一，至少填写一项；只能在 month/custom 类型节点下添加（不允许在 root/quarter 下）；attachments 以 JSON 字符串存入 `mind_map_nodes.attachments` 字段

## M-03-F-03 更新节点

**输入:** title?, posX?, posY?
**输出:** 200 → MindMapNode

## M-03-F-04 节点转任务

**输入:** priority?, startDate?, endDate?, description?, assigneeId?（单值，兼容旧调用）, assigneeIds?: number[]（多负责人，优先级高于 assigneeId）
**输出:** 200 → { node, task }
**规则:** 节点已关联任务时报错；description 存入 Task 表；assigneeIds 传入时用 `taskAssignee.createMany` 批量写入多负责人，同时将 task.assigneeId 设为第一位；均未传时默认指派给创建人自己（acceptStatus="accepted"），指派他人时 acceptStatus="pending" 并发送通知

## M-03-F-05 初始化年度节点

**输入:** year
**输出:** 201 → 创建的节点列表（root + 4 quarter + 12 month）
**规则:** 同年已有 root 节点时报错

## M-03-F-06 节点折叠/展开

**实现位置:** `MindMapCanvas.tsx`（折叠逻辑）、`MindMapNode.tsx`（切换按钮）
**交互:**
- 有子节点的节点右下角显示 `▼ / ▶` 切换按钮（`absolute bottom-0.5 right-0.5`）
- 点击切换按钮调用 `onToggleCollapse(nodeId)`，更新 `collapsedIds`（Set<string>）
- `computeHiddenIds` 递归收集所有后代节点 ID，应用 `hidden: true` 隐藏节点和关联边
**初始状态（年度模板）:**
- 首次加载时自动折叠除当月以外的所有月份节点（聚焦当月）
- `fitView` 聚焦当前季度节点 + 当月及其已展开子节点
- `isInitialLoadRef` 标志防止切换导图/年份时二次触发初始折叠
**性能设计:**
- `builtNodesRef`/`builtEdgesRef` 缓存布局结果，`collapsedIds` 变化时跳过重新布局，仅重新应用 hidden
- `collapsedIdsRef` 与 state 同步，供 drag 等非响应式回调读取

## M-03-F-07 直接新建任务节点

**实现位置:** `MindMapCanvas.tsx`（右键菜单 → `handleAddChildTask`）
**交互:** 右键月份/自定义节点 → 「新建任务节点」→ Modal 表单
**表单字段:** 标题（必填）、优先级（必填）、开始日期（默认今日）、截止日期（默认今日）、描述（可选）、负责人（UserPicker 多选）
**流程:**
1. `POST /api/mindmap/nodes`（parentId, title）→ 获取新节点 ID（`nodeRes.data.data?.id`）
2. `POST /api/mindmap/nodes/:id/convert`（priority, startDate, endDate, description, assigneeIds[]）
3. 两步均成功后关闭 Modal、触发画布刷新
**与「指派任务」区别:** 直接新建不需要先有普通节点，一步完成「建节点+转任务」

## 变更记录

| 日期       | 编号        | 变更内容                                                       | 原始需求                  |
|-----------|-------------|--------------------------------------------------------------|--------------------------|
| 2026-05-12 | M-03       | 初始创建                                                       | -                        |
| 2026-05-12 | M-03-F-01  | task select 增加 description, creatorId, assigneeId, creator  | 缺少字段导致编辑权限判断失效  |
| 2026-05-13 | T-03-002   | 导图页面默认选中第一个年度导图；刷新时通过 `sessionStorage(mindmap_selected_id)` 恢复上次打开的导图 | 用户需求 |
| 2026-05-13 | T-03-001   | org 模板第三级（depth≥2）及以下节点文字竖排；`MindMapNodeData` 新增 `verticalText` 字段；`buildOrgFlowData` 记录 `_depth` | 用户需求：竖排显示部门名称 |
| 2026-05-14 | B-03-001   | `MindMapCanvas` 新增 30s 定时静默刷新 + `visibilitychange` 切回前台刷新，解决被指派人节点创建后画布不更新问题 | Bug |
| 2026-05-14 | B-03-002   | `buildFlowData` 年度布局改为动态像素高度：`estimateNodeHeight()` 按内容估算节点高度，`yCursor` 累加定位，修复任务节点堆叠 | Bug |
| 2026-05-14 | T-03-003   | 新增子节点弹窗「上传图片」改为「上传附件」；支持多文件、图片预览、非图片显示文件名；`MindMapNode` 新增 `attachments` 字段（JSON），向后兼容旧 `imageUrl` 字段 | 用户需求 |
| 2026-05-15 | T-03-004   | 节点转任务（M-03-F-04）：未填写负责人时默认指派给创建人自己，指派给他人时仍发送通知 | 用户需求 |
| 2026-05-15 | T-03-005   | `DELETE /api/mindmaps/:id`：`isDefault=true` 导图返回 403，禁止删除系统默认导图；前端删除按钮对 isDefault 导图隐藏 | 用户需求 |
| 2026-05-15 | T-03-006   | `GET /api/mindmaps` 迁移2：自动扫描 `task.assigneeId=userId` 但无对应节点的任务，按日期派入对应月份节点（修复黄海宾问题） | Bug |
| 2026-05-15 | T-03-007   | 前端 `MindMapRecord` 类型增加 `isDefault?: boolean`，isDefault 导图隐藏删除按钮 | 用户需求 |
| 2026-05-15 | T-03-008   | `GanttChart` 增强：①人员视图（按负责人分组，👤 标题行+任务行）；②优先级过滤（全部/紧急/高/中/低 胶囊按钮）；③进度条对比度：改为右侧剩余部分白色遮罩，完成部分保持饱满色；④紧急/高优先级增强：行左边框3px+行底色+标签badge替换小圆点；任务条加 outline 边框 | 用户需求 |
| 2026-05-15 | T-03-009   | `MindMapNode` 有子节点时右下角新增折叠/展开切换按钮；`MindMapCanvas` 新增 `collapsedIds` state + `computeHiddenIds` 递归隐藏后代节点；年度模板首次加载自动折叠非当月节点，`fitView` 聚焦当月 | 用户需求 |
| 2026-05-15 | T-03-010   | 右键菜单新增「新建任务节点」选项；`MindMapCanvas` 新增 `addTaskForm` Modal（标题/优先级/日期/描述/负责人 UserPicker）；串行调用 POST /api/mindmap/nodes → POST /api/mindmap/nodes/:id/convert | 用户需求 |
| 2026-05-15 | B-03-003   | 折叠按钮位置从右下角改为节点右侧垂直居中，符号由 ▶/▼ 改为 +/−，视觉更直观 | 用户反馈 |
| 2026-05-15 | B-03-004   | 新建任务节点 & 转任务 Modal 负责人选人：改为从 `/users` 拉取全量用户（原从 `/users/:id/subordinates` 拉取，无下属时选人框不显示）；添加 `multiple={true}` 开启真正多选 | 用户反馈 |
| 2026-05-15 | B-03-005   | `DELETE /api/mindmap/nodes/:id`：若节点含 `taskId`，校验当前用户是否为任务创建人，非创建人返回 403；`MindMapCanvas.ctxDelete` 同步加前端前置检查，toast 提示「只有任务创建人才能删除该节点」，避免等待后端报错 | Bug：非创建人可通过右键菜单删除任务节点 |
| 2026-05-15 | B-03-006   | 右键菜单「删除节点」对任务节点统一改走 `DELETE /api/tasks/:id`，与抽屉删除逻辑一致；`MindMapCanvas` 新增 `pendingDeleteTask` state + `confirmDeleteTask` 函数 + ConfirmDialog（含已接受负责人姓名提示） | Bug：右键删除任务节点只删节点不删任务 |
| 2026-05-15 | B-03-007   | `ensureMonthNode` 四个副本全部补充 mini-migration（`updateMany mindMapId: null → mindMapId`）：`approvals/[id]/route.ts` 同时修复重复 `if (!root) {` 导致的大括号结构错误；`mindmaps/route.ts` 在 `$transaction` 内 `findFirst(root)` 前补充 `tx.mindMapNode.updateMany` | Bug：孤立节点回填逻辑不一致导致任务挂错月份 |
| 2026-05-18 | B-03-008   | `resolveParentNode`：查找被指派者已有同 taskId 父节点时，移除 `mindMapId` 过滤条件（一个用户对同一 taskId 至多一个节点，加 mindMapId 可能因事务隔离/边界条件意外返回 null，导致节点被挂到错误的月份节点下）；修正 node537（吕乐乐任务B-2节点）parentId 从 78（5月）更新为 534（任务B） | Bug：已有上级任务节点时，被指派者接受子任务节点后新节点挂到错误月份 |
