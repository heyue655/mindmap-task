# AGENTS.md — 项目 Agent 入职手册

> 本文件由 OpenCode 自动生成，供所有 AI 编程助手（agent）在每次对话时自动加载。
> 项目强制规范详见 `RULES.md`（已通过 `opencode.json` 自动加载，无需重复引用）。

---

## 一、项目概述

**思维导图任务管理系统** — 企业级全栈 Web 应用。

| 技术 | 版本/说明 |
|------|----------|
| 框架 | Next.js 16，App Router |
| 语言 | TypeScript 5，strict 模式 |
| 数据库 | MySQL + Prisma 5.22 ORM |
| 认证 | JWT（Bearer token，7天有效期） |
| 状态管理 | Zustand 5 |
| 样式 | Tailwind CSS v4 |
| 思维导图 | @xyflow/react（React Flow v12） |
| HTTP 客户端 | Axios（前端）|

---

## 二、常用命令

```bash
# 开发
npm run dev           # 启动开发服务器（--webpack 模式）

# 构建 & 生产
npm run build
npm run start

# 代码检查
npm run lint          # ESLint v9 flat config（next/core-web-vitals + typescript）

# 数据库
npm run db:comments   # 同步 prisma /// 注释 → MySQL COMMENT 字段
npx prisma db push    # 推送 schema 变更到数据库（开发环境）
npx prisma generate   # 重新生成 Prisma Client

# 无测试框架（项目当前不含单元测试）
```

> **注意**：Next.js 15+ 中 `params` 是 Promise，路由处理函数里必须 `await params` 才能访问字段。

---

## 三、项目目录结构

```
src/
├── app/
│   ├── (auth)/           # 登录、注册页
│   ├── (main)/           # 需认证的页面（layout 含 Sidebar + AuthProvider + Toast）
│   │   ├── mindmap/      # 思维导图主页面
│   │   ├── todos/        # 个人待办
│   │   ├── approvals/    # 审批
│   │   ├── notifications/
│   │   └── admin/        # 部门、用户管理
│   └── api/              # Route Handlers（服务端 API）
│       ├── auth/         # login/ register/ me/
│       ├── mindmaps/     # MindMap CRUD + [id]/
│       ├── mindmap/      # 节点级操作 nodes/ init/ convert
│       ├── tasks/        # [id]/ assign/ feedback/ watch/ follow/ urge/
│       ├── upload/image/ # 图片上传
│       └── uploads/      # 上传文件静态服务
├── components/
│   ├── mindmap/          # MindMapCanvas / MindMapNode / NodeDrawer / GanttChart / BracketNode
│   ├── task/             # TaskDetailDrawer
│   ├── ui/               # Button / Input / Modal / ConfirmDialog / Toast / Badge / UserPicker
│   └── layout/           # Sidebar / AuthProvider
├── lib/
│   ├── prisma.ts         # PrismaClient 单例（含北京时间中间件）
│   ├── auth.ts           # getAuth(req) — JWT 鉴权
│   ├── response.ts       # ok / created / noContent / fail
│   ├── errors.ts         # AppError 体系 + parseId()
│   ├── jwt.ts            # signToken / verifyToken / extractToken
│   ├── api.ts            # Axios 实例（Bearer 注入 + 401 重定向）
│   └── upload.ts         # 文件路径工具
├── store/
│   ├── auth.ts           # 用户认证状态（localStorage 持久化）
│   ├── toast.ts          # toast.success / toast.error / toast.info
│   └── notification.ts   # 通知 badge 计数
└── types/                # （类型与模块共置，此目录暂空）
```

---

## 四、API 开发规范

### 路由模板

```ts
import { getAuth } from "@/lib/auth"
import { ok, created, fail } from "@/lib/response"
import { NotFoundError, ValidationError, parseId } from "@/lib/errors"
import { prisma } from "@/lib/prisma"

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { userId } = getAuth(req)           // 鉴权放第一行
    const { id } = await params               // Next.js 15+ params 是 Promise
    const numId = parseId(id)                 // 非正整数自动抛 ValidationError
    const record = await prisma.xxx.findUnique({ where: { id: numId, userId } })
    if (!record) throw new NotFoundError("资源不存在")
    return ok(record)
  } catch (e) {
    return fail(e)                            // AppError → 对应 HTTP 状态码；其他 → 500
  }
}
```

### 错误体系

| 类 | 状态码 | code |
|----|--------|------|
| `ValidationError` | 400 | `VALIDATION_ERROR` |
| `UnauthorizedError` | 401 | `UNAUTHORIZED` |
| `ForbiddenError` | 403 | `FORBIDDEN` |
| `NotFoundError` | 404 | `NOT_FOUND` |
| `ConflictError` | 409 | `CONFLICT` |

### 响应格式

```ts
ok(data)        // 200 { data }
created(data)   // 201 { data }
noContent()     // 204
fail(error)     // { error: { code, message } }
```

---

## 五、前端开发规范

### 接口调用

```ts
import api from "@/lib/api"
// api 实例自动注入 Bearer token，401 自动跳登录
const res = await api.get("/mindmaps")
```

### 弹窗 & 提示（**禁止原生弹窗**）

```tsx
// 危险/确认操作
import ConfirmDialog from "@/components/ui/ConfirmDialog"
<ConfirmDialog
  open={open} title="确认删除" message="此操作不可撤销"
  confirmText="删除" danger onConfirm={handleDelete} onCancel={() => setOpen(false)}
/>

// 轻提示
import { toast } from "@/store/toast"
toast.success("保存成功")
toast.error("操作失败")
toast.info("提示信息")
```

### 路由参数（Next.js 15+）

```ts
// params 必须 await
const { id } = await params
```

### 图片 & 上传

- 图片上传：`POST /api/upload/image`，返回 `{ url: "/api/uploads/..." }`
- 上传目录通过 `.env` 的 `UPLOAD_DIR` 配置（可指向 `public/` 之外）
- 使用原生 `<img>` 标签渲染，不用 `next/image`

---

## 六、数据库规范要点

- 主键：INT 自增（`@id @default(autoincrement())`）
- 时间：存北京时间；`TZ=Asia/Shanghai` + Prisma 中间件双重保障
- 注释：每个 model / field 必须有 `///` 注释，改完 schema 后执行 `npm run db:comments`
- 查询：涉及资源操作必须附带 `userId` 条件防横向越权

---

## 七、思维导图模块要点

- 模板类型：`yearly`（年度，含 Q1-Q4 + 12月）/ `blank` / `org`（组织架构）/ `project`
- `GET /api/mindmap?mindMapId=X` 返回 `{ nodes, template }`（非数组）
- 判断年度导图：`rawNodes.some(n => n.type === 'quarter' || n.type === 'month')`
- `MindMapNode` 的 Handle 位置由 `data.layoutDirection`（`"TB"` 或 `"LR"`）控制
- `org` 模板使用 `buildOrgFlowData` 函数（上下树形，`smoothstep` 边）

---

## 八、模块规格文档

详细功能规格见 `.specs/modules/`：

| 文件 | 模块 | 状态 |
|------|------|------|
| `M-01-auth.md` | 用户与认证 | ACTIVE |
| `M-02-hierarchy.md` | 用户层级体系 | ACTIVE |
| `M-03-mindmap.md` | 思维导图 | ACTIVE |
| `M-04-task.md` | 任务管理 | ACTIVE |
| `M-05-todo.md` | 个人待办 | DRAFT |
| `M-06-notification.md` | 消息通知 | DRAFT |
| `M-07-approvals.md` | 审批流程 | DRAFT |
| `M-08-department.md` | 部门管理 | ACTIVE |

> SDD 编写规范、模块/任务/Bug 编号规则、需求变更 & 迭代日志格式，统一见 `RULES.md` 第五章（文档规范）。
