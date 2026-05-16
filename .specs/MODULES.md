# 项目模块总索引

> 项目: 思维导图任务管理系统 (mindmap-task)
> 版本: 0.1.0
> 最后更新: 2026-05-12

## 编号规则

| 层级   | 格式               | 示例              |
|--------|-------------------|-------------------|
| 模块   | `M-XX`            | `M-01`            |
| 功能   | `M-XX-F-YY`       | `M-01-F-01`       |
| 子任务 | `M-XX-F-YY-T-ZZ`  | `M-01-F-01-T-01`  |

## 模块列表

| 编号  | 模块名称     | 规范文件                                    | 状态   |
|-------|------------|---------------------------------------------|--------|
| M-01  | 用户与认证   | `.specs/modules/M-01-auth.md`               | ACTIVE |
| M-02  | 用户层级体系 | `.specs/modules/M-02-hierarchy.md`          | ACTIVE |
| M-03  | 思维导图     | `.specs/modules/M-03-mindmap.md`            | ACTIVE |
| M-04  | 任务管理     | `.specs/modules/M-04-task.md`               | ACTIVE |
| M-05  | 待办模块     | `.specs/modules/M-05-todo.md`               | DRAFT  |
| M-06  | 消息通知     | `.specs/modules/M-06-notification.md`       | DRAFT  |
| M-07  | 审批流程     | `.specs/modules/M-07-approval.md`           | DRAFT  |
| M-08  | 部门管理     | `.specs/modules/M-08-department.md`         | ACTIVE |
| M-09  | 权限管理     | `.specs/modules/M-09-permission.md`         | DRAFT  |
| M-10  | 钉钉集成     | `.specs/modules/M-10-dingtalk.md`           | DRAFT  |

## 变更记录规则

- 需求变更时在对应模块文件末尾追加记录，**不删改原内容**
- 格式: `| 日期 | 编号 | 变更内容 | 原始需求 |`
