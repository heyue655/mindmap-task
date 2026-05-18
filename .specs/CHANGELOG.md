# 变更日志

---

## [2026-05-18] T-规范-001 规范 1-4 API 日志 — 全量路由应用 withApiLogger

### 新增
- T-规范-001 新建 `src/lib/logger.ts`：结构化日志工具，输出格式 `[时间(ms)][tid:N][LEVEL][user:N][METHOD /path] 消息`，敏感字段自动掩码
- T-规范-001 新建 `src/lib/withApiLogger.ts`：HOF 包装器，包裹 Route Handler 自动记录请求进入/完成/异常日志（含耗时）
- T-规范-001 对全部 45 个 Route Handler 文件应用 `withApiLogger`：将 `export async function METHOD(...)` 变换为 `export const METHOD = withApiLogger(async (...) => {...})`
  - 覆盖文件：approvals、auth、collaborations、departments、follows、mindmap、mindmaps、notifications、roles、tasks、todos、upload、uploads、users 下所有路由

### 构建
- `npm run build` 验证：TypeScript 零错误，全部 45 条 API 路由正常注册

---

## [2026-05-18] B-03-009 删除节点后子任务 Task 记录未清理

### 修复
- B-03-009 `DELETE /api/mindmap/nodes/:id`：在完成节点树递归删除和被指派者节点级联删除、空结构节点裁剪之后，新增 `prisma.task.deleteMany({ id: { in: collectedTaskIds } })` 删除所有涉及的 Task 记录（级联删 TaskAssignee/ApprovalRequest 等）。修复：删除含子任务的结构节点（如普通节点 A 下含任务节点 A2）后，节点均已清除但 Task 记录孤悬在 tasks 表的问题。

---

## [2026-05-18] B-04-016 修复任务删除未递归清理子任务节点和孤立记录

### 修复
- B-04-016 `DELETE /api/tasks/:id` 重写删除逻辑：
  - 新增 `collectDescendantTaskIds`：从创建人的任务节点出发 DFS，穿越无 taskId 结构节点，递归收集所有后代子任务 ID
  - 新增 `deleteNodeTree`：递归删除节点及其所有子节点，含存在性检查（防止父子 taskId 同批删除时重复操作报错）
  - 新增 `pruneEmptyStructural`：向上裁剪因节点删除而空置的 custom 结构节点
  - 删除流程：收集全量 taskId → 对每个 taskId 查全用户节点 → 递归删除节点树并记录父节点 → 裁剪空结构节点 → 批量删子任务 → 删本任务
  - 修复原实现仅 `deleteMany({ taskId: id })` 导致的问题：子任务节点（taskId≠id）残留、无 taskId 结构节点变浮游、子任务 Task/TaskAssignee 记录不清理

### 数据库
- 手动清理旧 Bug 遗留的浮游节点：ids 533、535、536、537、539、540、541、542、543、544、545、546、547、548（均为 parentId=null 的游离节点）
- 手动清理孤立任务记录：tasks 75（任务B-1）、76（任务B-2）、77（任务B-3）、78（任务-4）、79（任务5-1）及其关联 TaskAssignee 记录

---

## [2026-05-18] B-03-008 修复接受子任务时节点挂到错误月份

### 修复
- B-03-008 `src/lib/mindmap-utils.ts` — `resolveParentNode` 内查找被指派者已有同 taskId 父节点时，移除 `mindMapId` 条件过滤：一个用户对同一 taskId 至多持有一个节点（`accept/route` 的顶层去重检查保证），加 `mindMapId` 可能因事务隔离级别或边界条件意外返回 null，触发递归 fallback 导致任务节点被挂到当月月份节点（错误）而非已有的父任务节点下
- B-03-008 数据修正：node537（吕乐乐任务B-2节点）parentId 从 78（5月）更新为 534（任务B节点），order 从 22 更新为 1

---

## [2026-05-18] B-04-013/014/015 修复 resolveParentNode 三个 Bug

### 修复
- B-04-013 `src/lib/mindmap-utils.ts` — Issue 1：纯结构节点（无 taskId 的 custom 父节点）不再直接跳过，改为递归找 grandParent 后在被指派者树中按 title 查找/新建同名结构节点，确保多层结构完整复现于被指派者导图
- B-04-014 `src/lib/mindmap-utils.ts` — Issue 3：
  - `resolveParentNode` 月份分支改用 `parentNode.year` / `parentNode.order+1`（创建人节点实际所在月份节点的位置），不再依赖调用方传入的任务日期参数
  - 新增导出函数 `getSourceYearMonth(sourceNodeId)`：在事务外向上遍历祖先链，找到月份节点返回 `{year, month}`
  - `POST /api/tasks/assignments/:id/accept` 优先调用 `getSourceYearMonth` 取正确年月初始化骨架（fallback 到任务日期）
- B-04-015 `src/app/api/mindmap/nodes/[id]/route.ts` — Issue 2（新）：
  - `deleteSubtreeOnly` 新增 `findUnique` 存在性检查，节点已被删除时直接跳过，防止父子 taskId 同批删除时重复操作抛出 Prisma `Record to delete does not exist`（500）
  - 新增 `pruneEmptyStructural` 函数：向上递归裁剪无子节点的空余 custom 结构节点
  - 级联删除循环中记录 `parentsToCheck`，级联完成后对所有被删节点的父节点调用 `pruneEmptyStructural`

---

## [2026-05-18] B-04-012 修复创建人删除节点后被指派者孤立任务节点无法清理

### 修复
- B-04-012 `DELETE /api/mindmap/nodes/:id` 重写删除逻辑：
  - 新增 `collectedTaskIds` 集合，`deleteNodeAndChildren` 在递归删除创建人子树时同时收集所有涉及的 `taskId`
  - 新增 `deleteSubtreeOnly` 辅助函数（纯删除，无收集），用于后续级联步骤
  - 主节点删除完毕后，遍历 `collectedTaskIds`，查找其他用户导图中持有同 `taskId` 的节点，逐一调用 `deleteSubtreeOnly` 删除其节点及子树
  - 解决问题：上级（任务创建人）删除含子任务的节点后，下级的孤立任务节点无法被自行删除（`ForbiddenError`），同时也无法被系统清理的双重问题

---

## [2026-05-18] T-04-018 优化任务指派节点位置定位 + 拖动权限控制

### 新增
- T-04-018 `TaskAssignee` 新增 `sourceNodeId Int?` 字段，记录指派者在其导图中对应的源节点 ID
- T-04-018 新增 `src/lib/mindmap-utils.ts`：提取 `ensureYearlyMindMap` 和 `resolveParentNode` 两个共享工具函数
  - `resolveParentNode`：递归向上追溯指派者节点的父链，在被指派者导图中找到或自动创建对应的父节点，保持层级结构一致
  - `ensureYearlyMindMap`：找/建年度导图骨架（root + 12月 + 4季度），原各处重复实现统一复用

### 变更
- T-04-018 `POST /api/tasks/assign`：指派者节点 ID（新建节点或已有节点）写入所有 `TaskAssignee.sourceNodeId`
- T-04-018 `POST /api/mindmap/nodes/:id/convert`：`taskAssignee.createMany` 时所有记录均写入 `sourceNodeId: node.id`
- T-04-018 `POST /api/tasks/assignments/:id/accept`：接受任务时改用 `resolveParentNode` 定位父节点（原始逻辑：直接挂月份节点）；自动沿上级节点父链找到被指派者导图中匹配的祖先节点，若中间节点缺失则自动创建（标题取 task.title）
- T-04-018 `PATCH /api/mindmap/nodes/:id`：当 `parentId` 变更且节点绑定了任务时，自动级联更新所有已接受被指派者的对应节点 `parentId`，保持被指派者导图与创建人导图层级结构同步
- T-04-018 `MindMapCanvas.tsx onNodeDragStop`：拖动前校验，若节点绑定任务且当前用户非任务创建人，则拒绝拖动并提示"只有任务创建人可以调整此节点的位置"

### 数据库
- task_assignees 表新增 `source_node_id INT NULL` 列（指派者源节点 ID）

---

## [2026-05-15] B-03-007 修复 ensureMonthNode 全部四处副本缺少 mini-migration

### 修复
- B-03-007 `approvals/[id]/route.ts` 的 `ensureMonthNode` 存在两处问题：（1）重复的 `if (!root) {` 导致大括号结构错误；（2）缺少孤立节点回填的 mini-migration。已完全修正：删除重复判断，补充 `updateMany({ mindMapId: null } → mindMapId)` 在 findFirst 之前执行
- B-03-007 `mindmaps/route.ts` 的 `ensureMonthNode` 在 `$transaction` 内缺少 mini-migration；已在 `findFirst(root)` 之前补充 `tx.mindMapNode.updateMany({ mindMapId: null } → mindMapId)`
- 至此，四个 `ensureMonthNode` 副本（`assignees/route.ts`、`accept/route.ts`、`approvals/[id]/route.ts`、`mindmaps/route.ts`）均已包含 mini-migration，可防止孤立节点重复骨架导致任务挂错月份

---

## [2026-05-15] B-03-006 / B-04-011 统一任务删除逻辑，新增已接受负责人提示

### 修复 & 变更
- B-03-006 右键菜单「删除节点」对任务节点原走 `DELETE /api/mindmap/nodes/:id`，与抽屉的 `DELETE /api/tasks/:id` 路径分裂，导致只删节点不删任务；现统一改为 `DELETE /api/tasks/:id`
- B-04-011 `DELETE /api/tasks/:id`：将 `mindMapNode.updateMany({taskId: null})` 改为 `mindMapNode.deleteMany({taskId: id})`，确保删除任务时同时删除所有关联节点（包括被指派人的节点）
- `GET /api/tasks/:id` `taskSelect.assignees` 补充 `acceptStatus: true` 字段

### 新增确认逻辑（三处统一）
- 创建人删除任务前，若存在 `acceptStatus=accepted` 的负责人，弹出 ConfirmDialog：「此任务已被「xx、yy」接受，此操作会同时删除他们的任务节点，确认删除吗？」
- 无已接受负责人时，显示标准确认：「确认删除任务「xxx」？此操作不可撤销。」
- 三处（`MindMapCanvas` 右键菜单、`NodeDrawer/TaskEditPanel` 抽屉、`TaskDetailDrawer` 抽屉）行为完全一致
- 删除按钮去除旧的双击变色确认机制，统一改为 `ConfirmDialog`

---

## [2026-05-15] B-03-005 修复非创建人可通过右键菜单删除任务节点

### 修复
- B-03-005 根本原因：`DELETE /api/mindmap/nodes/:id` 仅校验 `node.userId`（节点归属），未校验任务创建权限，导致被指派人可删除任务节点（节点消失但 Task 记录保留）
- 后端 `DELETE /api/mindmap/nodes/:id`：节点有 `taskId` 时查询 Task，若 `task.creatorId !== userId` 则抛 `ForbiddenError("只有任务创建人才能删除该节点")`
- 前端 `MindMapCanvas.ctxDelete`：对任务节点（`node.task` 存在）比较 `task.creatorId` 与当前用户 id，不匹配则立即 `toast.error` 并 return，不弹确认框

---

## [2026-05-15] B-04-010 修复 creatorId 类型隐患（Number 强转）

### 修复
- B-04-010 `NodeDrawer`（`TaskEditPanel`）+ `TaskDetailDrawer` 中全部 6 处 `creatorId === currentUser.id` 比较改为 `Number(task.creatorId) === Number(currentUser.id)`，消除 API 返回值为字符串、store 中为数字时 `===` 严格比较失效导致权限判断错误的隐患

---

## [2026-05-15] 非创建人删除任务给出明确提示

### 修复
- B-04-010 `NodeDrawer`（`TaskEditPanel`）删除按钮：`handleDelete` 加前端权限前置判断，非创建人点击时弹出 `toast.error("您无权删除该任务，请联系「xxx」删除")`，同时 `catch` 块补充 `toast.error` 而非静默吞错
- B-04-010 `TaskDetailDrawer` 删除按钮虽已对非创建人隐藏，`catch` 块同步补充错误提示（引入 `toast` import）

---

## [2026-05-15] 修复任务节点未同步到被指派人导图

### 修复
- B-04-008 `POST /api/tasks/:id/assignees`（修改负责人）：对新增负责人立即调用 `ensureMonthNode` 并建 `MindMapNode`，解决 `acceptStatus` 直接置为 `"accepted"` 导致 accept 接口无法触发且迁移2查不到的三重失效问题
- B-04-009 `GET /api/mindmaps` 迁移2扩展：原仅查 `task.assigneeId=userId`，现同时扫描 `TaskAssignee` 表中 `acceptStatus=accepted` 但无节点的任务，两路合并去重后统一补建节点，作为保底安全网

---

## [2026-05-15] 甘特图双击编辑任务

### 新增
- T-04-017 甘特图任务行支持双击打开 `TaskDetailDrawer` 进行编辑；关闭后自动调用 `fetchStats()` 刷新甘特数据
  - `GanttChart.tsx`：新增 `onTaskDoubleClick?: (taskId: number) => void` prop；任务行加 `onDoubleClick`、hover 蓝底、铅笔图标提示
  - `mindmap/page.tsx`：引入 `TaskDetailDrawer`，添加 `ganttEditTaskId` state，传 `onTaskDoubleClick={setGanttEditTaskId}`，条件渲染抽屉

---

## [2026-05-15] 任务标题/描述内联编辑 + isOverdue 修复 + 删除外键修复

### 新增
- T-04-016 `TaskDetailDrawer` 标题/描述支持内联编辑（canEdit 时显示 input/textarea，失焦防抖自动保存，PATCH 包含 `title` 字段）；saveState 指示器升级为 SVG 旋转圆圈（animate-spin）

### 修复
- B-04-006 isOverdue 判断改为日期字符串比较（`endDate.slice(0,10) < today.toISOString().slice(0,10)`），修复截止当天北京时间上午被误判为逾期的问题；统一修复 6 处：`TaskDetailDrawer`、`MindMapNode`、`GanttChart`、`collaborations/page`、`follows/page`、`mindmap/page`
- B-04-007 `DELETE /api/tasks/:id` 删除前先 `mindMapNode.updateMany({ taskId: null })` 解除外键引用，修复 `MindMapNode.taskId` 无 `onDelete Cascade` 导致的外键约束错误

---

## [2026-05-15] 折叠视口保持 + 初始聚焦优化

### 变更
- T-03-011 折叠/展开节点后**不再自动调整视口**（移除 `CollapseFitView` 组件及 `collapseFitTrigger` state），保持用户当前缩放位置不变
- T-03-011 页面初始加载聚焦策略：年度模板下按优先级递归扫描当月任务节点（urgent → high → medium → low），聚焦第一个未完成任务；无未完成任务则聚焦最后一个任务；无任何任务则聚焦当月节点；`fitView` 限制 `minZoom=0.75, maxZoom=1.0`（zoom 单位为倍数，1.0=100% 自然像素尺寸）确保文字可读

---

## [2026-05-15] 修复折叠/展开初始化 ReferenceError

### 修复
- B-03-005 `MindMapCanvas.tsx` rawNodes effect 中 `effectiveCollapsed` 变量在 `let` 声明之前被使用（TDZ ReferenceError），导致每次数据加载后 effect 崩溃、节点无法渲染；将变量声明与初始折叠逻辑整体移至 `buildFlowData` 调用之前修复

---

## [2026-05-15] 折叠按钮样式优化 + 负责人多选修复

### 修复
- B-03-003 折叠/展开切换按钮：位置从节点右下角（`bottom-0.5 right-0.5`）改为节点右侧垂直居中（`top-1/2 -translate-y-1/2 right: -22px`）；符号由三角箭头 `▶/▼` 改为 `+/−`，圆形外观，视觉更直观
- B-03-004 新建任务节点 & 转任务 Modal 负责人选人：①改从 `GET /users` 拉取全量用户（原用 `/users/:id/subordinates` 仅下属，无下属时选人框完全不显示）；②两处 `UserPicker` 均添加 `multiple={true}` 真正开启多选（原默认 `multiple=false` 为单选模式）

---

## [2026-05-15] 节点折叠展开 + 直接新建任务节点 + 转任务多负责人

### 新增
- T-03-009 **节点折叠/展开**：`MindMapNode` 有子节点时右下角显示 `▼/▶` 切换按钮（`onMouseDown stopPropagation` 防拖拽冲突）；`MindMapCanvas` 新增 `collapsedIds`（Set<string>）state，`computeHiddenIds` 递归收集后代节点 ID 并应用 `hidden: true`；年度模板首次加载自动折叠除当月外的月份节点，`fitView` 聚焦当月及其已展开子节点；`builtNodesRef`/`builtEdgesRef` 缓存布局结果，折叠状态变化时跳过重新布局
- T-03-010 **直接新建任务节点**：右键月份/自定义节点菜单新增「新建任务节点」选项；弹出 `addTaskForm` Modal（标题/优先级/开始日期/截止日期/描述/UserPicker 多选负责人）；串行调用 `POST /api/mindmap/nodes` 建节点再 `POST /api/mindmap/nodes/:id/convert` 转任务，两步均成功后关闭 Modal 并刷新画布
- T-04-015 **转任务多负责人**：`POST /api/mindmap/nodes/:id/convert` 兼容 `assigneeIds[]`（优先）和旧 `assigneeId` 单值；使用 `(prisma as any).taskAssignee.createMany` 批量写入多负责人（DLL 锁规避）；`task.assigneeId` 设为第一位；`MindMapCanvas.tsx` `handleConvert` 及 `handleAddChildTask` 均传递 `assigneeIds`

---

## [2026-05-15] 甘特图格线对齐修复

### 修复
- B-03-001 甘特图日/周/月视图中，高/紧急优先级任务行格线与表头不对齐：根因为 `border-l-[3px]` 放在外层 flex 容器上，导致整行右移 3px；将 `rowBorderClass` 移至内部 sticky 名称列 div，chart 区域起始位置恢复与表头一致

---

## [2026-05-15] 甘特图功能增强

### 新增
- T-03-008 甘特图人员视图：新增「任务视图 / 人员视图」维度切换；人员视图按负责人分组，每人有标题行 + 子任务行
- T-03-008 甘特图优先级过滤：工具栏新增「全部 / 紧急 / 高 / 中 / 低」胶囊过滤器

### 变更
- T-03-008 甘特图进度条对比度：改用右侧剩余部分白色遮罩（opacity 0.45），完成部分保持饱满颜色，对比度更清晰
- T-03-008 甘特图紧急/高优先级增强：行左侧 3px 彩色边框 + 行底色浅色渲染 + 任务名加色 + 左列「紧急/高」badge 替代原小圆点 + 任务条 outline 边框

---

## [2026-05-15] NodeDrawer 负责人 UI 重构为 tag 多选

### 变更
- T-04-014 `NodeDrawer` 负责人渲染块替换为 tag 多选 UI（与 `TaskDetailDrawer`、协作人控件一致）：移除旧 `assigneeEditing` toggle 模式，改为 inline tag 输入；调用 `POST /api/tasks/:id/assignees` 全量替换；支持键盘方向键导航、Enter 选中、× 删除

---

## [2026-05-15] 任务抽屉负责人多选

### 新增
- T-04-012 新增 `POST /api/tasks/:id/assignees` 接口（仅创建人可操作）：全量替换负责人列表；同步 `task.assigneeId` = 第一位负责人（无则 null）；向新增负责人发送通知
- T-04-013 `TaskDetailDrawer` 负责人组件升级为与协作人一致的 tag 输入多选 UI：支持搜索姓名/工号、键盘导航（方向键/Enter/Backspace 删除末项）、点击 × 移除单人；仅任务创建人可编辑；meta badges 行同步展示所有负责人；`canEdit` 权限覆盖 `task.assignees` 多负责人场景

---

## [2026-05-15] 默认导图保护 + 直接指派任务节点自动同步

### 新增
- T-03-005 `DELETE /api/mindmaps/:id`：新增 `isDefault` 保护，默认导图不允许删除（返回 403 ForbiddenError）
- T-03-006 `GET /api/mindmaps`：新增直接指派任务节点自动同步逻辑（迁移2）——扫描 `task.assigneeId=userId` 且用户无对应 `MindMapNode` 的任务，按任务截止日/开始日/创建日确定年月，自动在对应年度导图月份节点下补建节点（修复"黄海宾问题"）
- T-03-007 前端 `mindmap/page.tsx`：`MindMapRecord` 类型新增 `isDefault?: boolean`，`isDefault=true` 的导图隐藏删除按钮

### 数据库
- `mind_maps` 表 `is_default` 字段已于上一迭代加入（`isDefault Boolean @default(false)`），本次无新增字段

---

## [2026-05-15] 转任务默认负责人、跨级指派、催办功能重构

### 变更
- T-03-004 节点转任务：未填写负责人时，默认将创建人自己设为负责人
- T-04-010 `POST /api/tasks/:id/assign` 移除"仅限下属"限制，改为任意用户均可被指派（仍需创建人操作）
- T-04-011 催办接口重构：权限扩展为创建人/负责人/协作人均可催办；通知对象改为除自己外的所有相关人（创建人+负责人+所有协作人）；新增"负责人是自己且无协作人则禁止催办"规则；前端在思维导图右键菜单和 NodeDrawer 底部均新增「催办」按钮

---

## [2026-05-14] 部门编号自动生成

### 变更
- T-08-001 部门编号（`code`）改为系统自动生成，不再允许用户手动填写或修改。生成规则：层级路径编码，根部门 `D001`/`D002`，子部门 `D001-001`/`D001-002`，依此类推，序号不足 3 位补零。前端新建表单移除编号输入框；编辑表单将编号改为只读展示。

---

## [2026-05-14] 新增子节点改为上传附件

### 新增
- T-03-003 新增子节点弹窗：将「上传图片」升级为「上传附件」，与任务反馈逻辑保持一致；支持多文件上传，图片附件显示缩略图（可点击全屏预览），非图片附件显示文件名 chip；上传调用 `POST /api/upload/attachment` 接口（返回 `{url,name,type}`），提交时以 `attachments` JSON 数组写入数据库

### 数据库
- `mind_map_nodes` 表新增 `attachments` 字段（TEXT，可空），存储 JSON 格式附件数组 `[{url,name,type}]`
- 保留 `imageUrl` 字段向后兼容，节点卡片渲染时优先读取 `attachments`，若为空则回退到 `imageUrl`

---

## [2026-05-14] 待办列表倒序 + 新增表单日期默认今日

### 优化
- T-05-003 待办页（`todos/page.tsx`）：列表项（待办 + 审批）统一按 `createdAt` 倒序排列，最新创建的记录显示在最前面
- T-03-002 新建表单日期字段全面默认当前日期：`todos/page.tsx` 新增待办 `dueDate`、`mindmap/page.tsx` 指派任务 `startDate`/`endDate`、`MindMapCanvas.tsx` 节点转任务 `startDate`/`endDate`、`AssignFromNodeModal.tsx` 节点无原始日期时 `startDate`/`endDate` 均默认填入今日日期（`dayjs().format("YYYY-MM-DD")`）

---

## [2026-05-14] 待办页审批卡片 & 拒绝弹窗 UI 优化

### 优化
- T-05-001 待办页审批卡片：修改内容从纯文字行内展示升级为橙色高亮块（橙底 + monospace value chip），与审批管理页 `ChangeRequestBlock` 风格一致；申请原因新增蓝色高亮块展示；卡片圆角升级为 `rounded-2xl`，操作按钮改为垂直排列的 `<Button>` 组件（绿色通过 / 红色拒绝）
- T-05-002 待办页拒绝弹窗：从自定义 overlay div 迁移至 `<Modal>` 组件；增加红色警示横幅（含感叹号图标 + 任务名）；弹窗内展示申请原因（蓝色高亮）和申请修改内容（橙色高亮），让审批人一目了然；驳回原因 textarea 样式对齐项目规范；取消/确认按钮改用 `<Button>` 组件，确认按钮展示 loading 状态

### 修复
- B-05-001 待办页拒绝操作将驳回原因误传到 `comment` 字段，导致原始申请原因被覆盖；修正为 `rejectReason` 字段，与审批页接口规范一致

---

## [2026-05-14] 申请修改 & 审批界面 UI 全面优化

### 优化
- T-06-001 `ModificationModal`（通知页「申请修改任务」弹窗）：从自定义 overlay div 迁移至 `<Modal>` 组件；标题输入改用 `<Input>` 组件；日期/优先级/描述/申请原因字段统一使用 `selectClassName`、`textareaClassName` 样式，与项目 UI 设计语言一致；错误提示从纯文字升级为带图标的红色信息块；取消/提交按钮改用 `<Button>` 组件，提交后触发 `toast.success` 反馈；表单增加"修改内容"与"申请信息"两个分区标题分隔线，视觉层次更清晰
- T-07-003 审批管理页（`approvals/page.tsx`）：页头增加图标装饰；Tab 圆角从 `rounded-md` 统一为 `rounded-lg`；审批卡片升级为 `rounded-2xl` + `hover:shadow-md` 动效；元信息行改为带图标的行内布局；「去审批」按钮改为品牌橙色；「通过」按钮改为绿色以区分语义；驳回原因 textarea 聚焦环与项目规范对齐；空状态增加图标插图；加载状态增加橙色 spinner

---

## [2026-05-14] 审批页 UI 修复 + 拒绝流程优化

### 修复
- B-07-001 `PATCH /api/approvals/:id` 覆写了 `comment` 字段（原始申请原因），导致卡片列表的「申请原因」高亮块展示审批人意见而非申请人原因；改为仅更新 `rejectReason`，`comment` 字段不再修改，始终保留原始申请原因
- B-07-002 审批卡片「申请原因」/「申请修改内容」高亮块条件逻辑错误：`rejectReason ?? comment` 导致已处理记录双重显示；现严格分离——`comment` 显示申请原因，`rejectReason` 显示审批结果

### 优化
- T-07-001 拒绝申请弹窗独立化：原通过/拒绝共用单一弹窗 → 点击「拒绝」进入专属红色警示弹窗，包含警示图标、任务名、申请原因/修改内容只读展示、必填驳回原因 textarea，「确认拒绝」按钮在驳回原因为空时禁用
- T-07-002 审批卡片高亮样式升级：圆角统一为 `rounded-xl`，申请原因/修改内容/审批结果三块视觉层次更清晰

---

## [2026-05-14] 弹窗 UI 统一优化

### 优化
- T-04-010 「申请修改任务」折叠面板 → 独立 Modal 弹窗：触发改为右侧「申请修改」按钮，弹窗内使用 `<Modal>` 统一容器、`rounded-xl` 表单控件、蓝色提交按钮，与审批页弹窗风格一致
- T-04-011 图片预览 Modal 样式统一：NodeDrawer 与 TaskDetailDrawer 两处图片预览遮罩增加 `backdrop-blur-sm`，关闭按钮由 `✕` 文字替换为 SVG 图标圆形按钮，圆角由 `rounded-lg` 升级为 `rounded-xl`

---

## [2026-05-14] NodeDrawer 附件上传 UI 修复

### 修复
- B-04-005 `NodeDrawer.tsx` 的 `TaskEditPanel` 图片预览 modal 放置位置错误（置于 `NodeDrawer` return 末尾而非 `TaskEditPanel` return 内），导致 TypeScript 编译错误（`previewUrl`/`setPreviewUrl` 作用域不可达）；已将 `TaskEditPanel` return 改为 fragment 包裹，把 modal 移入正确位置，编译错误清零

---

## [2026-05-14] 反馈多负责人权限修复 + 附件上传

### 修复
- B-04-004 `POST /api/tasks/:id/feedback` 权限校验只检查 `task.assigneeId`，未查 `TaskAssignee` 表，导致多负责人中非主指派人无法提交反馈；前端 `canFeedback` 同样遗漏 `task.assignees`；两处均已修复

### 新增
- T-04-009 反馈附件上传：新建 `POST /api/upload/attachment`（最大 20MB，保留原文件名，存入 `feedback/` 子目录）；`task_feedback` 表新增 `attachments TEXT?` 列（JSON 数组 `{url,name,type}`）；前端反馈表单加附件按钮，已上传图片显示缩略图（hover 删除），非图片显示文件名；时间线展示附件——图片点击全屏预览，文件显示文件名链接

### 数据库
- `task_feedback` 表新增 `attachments TEXT NULL` 字段（附件列表 JSON）

---

## [2026-05-14] 审批页高亮 + 被指派人节点 mindMapId 修复

### 修复
- B-07-001 `GET /api/approvals` 已透传 `changeRequest`/`comment`/`rejectReason`；审批页新增蓝色"申请原因"、橙色"申请修改内容"高亮块，审批弹窗同步展示；已处理记录展示审批意见/驳回原因
- B-04-003 `ensureMonthNode`（accept/route.ts + approvals/[id]/route.ts）和 `ensureCreatorMonthNode`（assign/route.ts）创建节点时均写入正确的 `mindMapId`（查找或创建年度 MindMap 记录），修复节点存入 DB 但画布不显示的问题

---

## [2026-05-14] 思维导图节点堆叠布局修复

### 修复
- B-03-002 `buildFlowData` 年度布局从固定行高（`Y_GAP=100`）改为动态像素高度：新增 `estimateNodeHeight()` 按节点内容（任务信息/指派中 badge/负责人行）估算卡片高度，`yCursor` 累加像素坐标，彻底消除任务节点堆叠

---

## [2026-05-14] 三项 Bug 修复：指派中徽章 / 待办红点实时 / 指派节点关联

### 修复
- B-04-001 `GET /api/mindmap` taskInclude 补充 `assignees.acceptStatus`；`MindMapNode` 新增"⏳ 指派中"黄色徽章（有 pending assignee 时显示）
- B-06-001 `NotificationPoller` 新增 `GET /approvals?role=approver&status=PENDING` 轮询，"我的待办"红点不再需要手动触发
- B-04-002 `POST /api/tasks/assign` 支持可选 `sourceNodeId`，指派时优先关联原有节点而非新建；`AssignFromNodeModal` 传递 `sourceNodeId`
- B-03-001 `MindMapCanvas` 新增 30s 定时静默刷新 + `visibilitychange` 切回前台静默刷新

---

## [2026-05-13] 思维导图节点右键"指派任务"

### 新增
- T-03-003 / T-04-008 右键菜单新增「指派任务」项（`!isSystemNode` 节点可见）；
  新建 `AssignFromNodeModal` 组件：普通节点时显示空白表单，任务节点时带入现有任务信息可编辑；
  提交后调用 `POST /api/tasks/assign`，被指派人收到通知并进入接受流程

---

## [2026-05-13] 导图默认选中与刷新保持逻辑

### 变更
- T-03-002 进入思维导图页面时，首次（无缓存）默认选中第一个年度导图（`template=yearly`），无年度导图则取列表第一个；刷新页面时通过 `sessionStorage` 恢复上次打开的导图；切换、新建、删除导图时同步更新 `sessionStorage`

---

## [2026-05-13] org 模板第三级节点文字竖排

### 变更
- T-03-001 org 组织架构模板：第三级（depth≥2）及以下节点标题改为竖排显示（`writing-mode: vertical-rl`），节点宽度收窄为 `min-w-[36px]`

---

## [2026-05-13] 安全审计修复

### 修复
- B-04-001 `GET /api/tasks/:id` IDOR：任意已登录用户可读取所有任务，补充 creator/assignee/watcher/collaborator 权限校验
- B-04-002 `GET /api/tasks/:id/feedback` getAuth 结果未捕获，无权限校验，补充 creator/assignee/collaborator 限制
- B-04-003 `GET /api/tasks/:id/collaborators` 同上，补充相同权限校验
- B-02-001 `PATCH /api/users/:id` 任意用户可改任意用户资料，改为：本人可改 name/position/gender，改 dept/manager 需管理员
- B-02-002 `PATCH /api/users/:id/manager` 无管理员校验，已补充 `requireAdmin`
- B-09-001 `PUT /api/users/:id/roles` 任意用户可自我提权，已补充 `requireAdmin`（严重）
- B-08-001 `POST /api/departments`、`PATCH/DELETE /api/departments/:id` 无管理员校验，已补充 `requireAdmin`
- B-09-002 `POST /api/roles`、`PATCH/DELETE /api/roles/:id` 无管理员校验，已补充 `requireAdmin`
- B-03-001 `DELETE /api/mindmaps/:id` `fail()` 传入普通对象而非 AppError，改为 `NotFoundError` / `ForbiddenError`

### 新增
- `src/lib/auth.ts` 新增 `requireAdmin(userId)` 辅助函数，通过 `dataScope === "ALL"` 判定管理员身份
