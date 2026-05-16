/**
 * 同步数据库表/列注释脚本
 * 将 schema.prisma 中定义的注释以 MySQL COMMENT 形式写入数据库。
 * 使用方法：node scripts/sync-db-comments.js
 */

const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

// 表注释
const TABLE_COMMENTS = {
  departments:       "部门表，支持无限层级树形结构",
  roles:             "角色表，用于权限控制",
  user_roles:        "用户角色关联表（多对多）",
  users:             "用户表，包含认证信息、个人信息及组织层级关系",
  mind_map_nodes:    "思维导图节点表，支持无限层级树形结构",
  tasks:             "任务表，核心业务实体",
  notifications:     "消息通知表",
  todos:             "个人待办表",
  approval_requests: "审批申请表",
  task_assignees:    "任务指派人关联表（支持多指派人）",
  task_collaborators:"任务协作人关联表",
  task_feedback:     "任务反馈（时间轴日志）表",
  task_watches:      "任务关注（Watch）关联表",
  dingtalk_config:   "钉钉集成配置表（全局单条记录）",
};

// 列注释：{ 表名: { 列名: 注释 } }
const COLUMN_COMMENTS = {
  departments: {
    id:        "主键，自增 INT",
    name:      "部门名称",
    code:      "部门编码，可为空",
    parentId:  "上级部门 ID，根部门为 NULL",
    createdAt: "记录创建时间（北京时间）",
    updatedAt: "记录最后更新时间（北京时间）",
  },
  roles: {
    id:           "主键，自增 INT",
    name:         "角色名称",
    departmentId: "所属部门 ID，NULL 表示全局角色",
    permissions:  "操作权限 JSON: { task: [create,edit,delete,assign], user: [view,manage] }",
    dataScope:    "数据权限范围: SELF | DEPARTMENT | SUB_DEPT | ALL",
    createdAt:    "记录创建时间（北京时间）",
    updatedAt:    "记录最后更新时间（北京时间）",
  },
  user_roles: {
    userId: "用户 ID",
    roleId: "角色 ID",
  },
  users: {
    id:           "主键，自增 INT",
    name:         "姓名",
    employeeId:   "工号，全局唯一",
    gender:       "性别: male | female | other",
    position:     "岗位名称",
    email:        "登录邮箱，全局唯一",
    password:     "登录密码（bcrypt 哈希）",
    departmentId: "所属部门 ID",
    managerId:    "直属上级用户 ID，根用户为 NULL",
    createdAt:    "记录创建时间（北京时间）",
    updatedAt:    "记录最后更新时间（北京时间）",
  },
  mind_map_nodes: {
    id:        "主键，自增 INT",
    userId:    "所属用户 ID",
    parentId:  "父节点 ID，根节点为 NULL",
    title:     "节点标题",
    type:      "节点类型: root | quarter | month | custom",
    year:      "所属年份",
    order:     "节点在父节点下的排序序号",
    taskId:    "绑定的任务 ID（节点转任务后赋值）",
    posX:      "React Flow 画布 X 坐标",
    posY:      "React Flow 画布 Y 坐标",
    createdAt: "记录创建时间（北京时间）",
    updatedAt: "记录最后更新时间（北京时间）",
  },
  tasks: {
    id:             "主键，自增 INT",
    title:          "任务标题",
    description:    "任务描述（长文本）",
    priority:       "优先级: low | medium | high | urgent",
    status:         "状态: pending | in_progress | done",
    progress:       "进度百分比 0-100",
    startDate:      "计划开始时间（北京时间）",
    endDate:        "计划截止时间（北京时间）",
    creatorId:      "创建人用户 ID",
    assigneeId:     "负责人用户 ID，可为空",
    dingTalkEventId:"钉钉日程同步后的事件 ID",
    createdAt:      "记录创建时间（北京时间）",
    updatedAt:      "记录最后更新时间（北京时间）",
  },
  notifications: {
    id:        "主键，自增 INT",
    userId:    "接收通知的用户 ID",
    type:      "通知类型: task_assigned | approval_requested | approval_approved | approval_rejected",
    title:     "通知标题",
    content:   "通知正文",
    isRead:    "是否已读",
    relatedId: "关联的业务 ID（taskId 或 approvalId）",
    createdAt: "记录创建时间（北京时间）",
  },
  todos: {
    id:          "主键，自增 INT",
    userId:      "所属用户 ID",
    title:       "待办标题",
    description: "待办描述（长文本）",
    status:      "状态: PENDING | IN_PROGRESS | DONE",
    priority:    "优先级: LOW | MEDIUM | HIGH",
    dueDate:     "截止时间（北京时间）",
    createdAt:   "记录创建时间（北京时间）",
    updatedAt:   "记录最后更新时间（北京时间）",
  },
  approval_requests: {
    id:            "主键，自增 INT",
    taskId:        "关联任务 ID",
    requesterId:   "申请人用户 ID",
    approverId:    "审批人用户 ID",
    type:          "审批类型: TASK_COMPLETE | TASK_EXTEND | TASK_MODIFICATION_REQUEST",
    changeRequest: "申请修改内容 JSON: { field: newValue }",
    comment:       "审批意见",
    status:        "审批状态: PENDING | APPROVED | REJECTED",
    rejectReason:  "驳回原因",
    createdAt:     "记录创建时间（北京时间）",
    updatedAt:     "记录最后更新时间（北京时间）",
  },
  task_assignees: {
    id:           "主键，自增 INT",
    taskId:       "关联任务 ID",
    userId:       "被指派的用户 ID",
    acceptStatus: "接受状态: pending | accepted | modification_requested | rejected",
    createdAt:    "记录创建时间（北京时间）",
    updatedAt:    "记录最后更新时间（北京时间）",
  },
  task_collaborators: {
    id:        "主键，自增 INT",
    taskId:    "关联任务 ID",
    userId:    "协作人用户 ID",
    createdAt: "记录创建时间（北京时间）",
  },
  task_feedback: {
    id:        "主键，自增 INT",
    taskId:    "关联任务 ID",
    userId:    "提交反馈的用户 ID",
    content:   "反馈内容（长文本）",
    createdAt: "记录创建时间（北京时间）",
  },
  task_watches: {
    id:        "主键，自增 INT",
    taskId:    "关联任务 ID",
    userId:    "关注者用户 ID",
    createdAt: "关注时间（北京时间）",
  },
  dingtalk_config: {
    id:        "主键，自增 INT",
    appKey:    "钉钉应用 AppKey",
    appSecret: "钉钉应用 AppSecret",
    corpId:    "企业 CorpId",
    updatedAt: "记录最后更新时间（北京时间）",
  },
};

async function main() {
  const db = process.env.DATABASE_URL?.match(/\/([^/?]+)(\?|$)/)?.[1] ?? "mindmap_task";
  console.log(`\n📝 同步数据库注释（库: ${db}）\n`);

  // 查询各表实际列的数据类型（用于 MODIFY COLUMN 语句需要保留原类型）
  const columnMeta = await prisma.$queryRawUnsafe(`
    SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT, EXTRA
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = ?
  `, db);

  // 建立 { 表名: { 列名: 元信息 } } 索引
  const meta = {};
  for (const row of columnMeta) {
    const t = row.TABLE_NAME;
    const c = row.COLUMN_NAME;
    if (!meta[t]) meta[t] = {};
    meta[t][c] = row;
  }

  let tableOk = 0, colOk = 0, skip = 0;

  // 1. 写表注释
  for (const [table, comment] of Object.entries(TABLE_COMMENTS)) {
    try {
      await prisma.$executeRawUnsafe(
        `ALTER TABLE \`${table}\` COMMENT = '${comment.replace(/'/g, "''")}'`
      );
      console.log(`  ✓ 表 ${table}: ${comment}`);
      tableOk++;
    } catch (e) {
      console.warn(`  ⚠ 表 ${table} 跳过: ${e.message}`);
      skip++;
    }
  }

  // 2. 写列注释
  for (const [table, columns] of Object.entries(COLUMN_COMMENTS)) {
    for (const [col, comment] of Object.entries(columns)) {
      const colInfo = meta[table]?.[col];
      if (!colInfo) {
        console.warn(`  ⚠ 列 ${table}.${col} 不存在，跳过`);
        skip++;
        continue;
      }
      const colType  = colInfo.COLUMN_TYPE;
      const nullable = colInfo.IS_NULLABLE === "YES" ? "NULL" : "NOT NULL";
      // 函数型 DEFAULT（如 CURRENT_TIMESTAMP(3)）不加引号，字符串型才加引号
      let defaultVal = "";
      if (colInfo.COLUMN_DEFAULT != null) {
        const raw = String(colInfo.COLUMN_DEFAULT);
        const isFn = /^[A-Z_]+\(.*\)$/i.test(raw) || /^\d+(\.\d+)?$/.test(raw);
        defaultVal = isFn
          ? `DEFAULT ${raw}`
          : `DEFAULT '${raw.replace(/'/g, "''")}'`;
      }
      const extra = colInfo.EXTRA ? colInfo.EXTRA : "";
      try {
        const sql = `ALTER TABLE \`${table}\` MODIFY COLUMN \`${col}\` ${colType} ${nullable} ${defaultVal} ${extra} COMMENT '${comment.replace(/'/g, "''")}'`.trim();
        await prisma.$executeRawUnsafe(sql);
        colOk++;
      } catch (e) {
        console.warn(`  ⚠ 列 ${table}.${col} 跳过: ${e.message}`);
        skip++;
      }
    }
  }

  console.log(`\n✅ 完成：${tableOk} 张表注释、${colOk} 个列注释已更新，${skip} 项跳过\n`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
