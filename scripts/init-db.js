const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');

const dropOrder = [
  'mind_map_nodes',
  'approval_requests',
  'notifications',
  'user_roles',
  'tasks',
  'users',
  'roles',
  'departments',
  'dingtalk_config',
];

const tables = [
  `CREATE TABLE IF NOT EXISTS departments (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    parentId INT NULL,
    createdAt DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    updatedAt DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    FOREIGN KEY (parentId) REFERENCES departments(id)
  )`,
  `CREATE TABLE IF NOT EXISTS roles (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    departmentId INT NULL,
    permissions JSON NOT NULL,
    dataScope VARCHAR(20) NOT NULL DEFAULT 'SELF',
    createdAt DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    updatedAt DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    FOREIGN KEY (departmentId) REFERENCES departments(id)
  )`,
  `CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    employeeId VARCHAR(50) NOT NULL UNIQUE,
    gender VARCHAR(10) NULL,
    position VARCHAR(100) NULL,
    email VARCHAR(200) NOT NULL UNIQUE,
    password VARCHAR(200) NOT NULL,
    departmentId INT NULL,
    managerId INT NULL,
    createdAt DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    updatedAt DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    FOREIGN KEY (departmentId) REFERENCES departments(id),
    FOREIGN KEY (managerId) REFERENCES users(id)
  )`,
  `CREATE TABLE IF NOT EXISTS user_roles (
    userId INT NOT NULL,
    roleId INT NOT NULL,
    PRIMARY KEY (userId, roleId),
    FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (roleId) REFERENCES roles(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS tasks (
    id INT AUTO_INCREMENT PRIMARY KEY,
    title VARCHAR(200) NOT NULL,
    description TEXT NULL,
    priority VARCHAR(20) NOT NULL DEFAULT 'medium',
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    progress INT NOT NULL DEFAULT 0,
    startDate DATETIME(3) NULL,
    endDate DATETIME(3) NULL,
    creatorId INT NOT NULL,
    assigneeId INT NULL,
    dingTalkEventId VARCHAR(200) NULL,
    createdAt DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    updatedAt DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    FOREIGN KEY (creatorId) REFERENCES users(id),
    FOREIGN KEY (assigneeId) REFERENCES users(id)
  )`,
  `CREATE TABLE IF NOT EXISTS mind_map_nodes (
    id INT AUTO_INCREMENT PRIMARY KEY,
    userId INT NOT NULL,
    parentId INT NULL,
    title VARCHAR(200) NOT NULL,
    type VARCHAR(20) NOT NULL DEFAULT 'custom',
    year INT NOT NULL,
    \`order\` INT NOT NULL DEFAULT 0,
    taskId INT NULL UNIQUE,
    posX FLOAT NOT NULL DEFAULT 0,
    posY FLOAT NOT NULL DEFAULT 0,
    createdAt DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    updatedAt DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (parentId) REFERENCES mind_map_nodes(id),
    FOREIGN KEY (taskId) REFERENCES tasks(id)
  )`,
  `CREATE TABLE IF NOT EXISTS notifications (
    id INT AUTO_INCREMENT PRIMARY KEY,
    userId INT NOT NULL,
    type VARCHAR(50) NOT NULL,
    title VARCHAR(200) NOT NULL,
    content TEXT NOT NULL,
    isRead TINYINT(1) NOT NULL DEFAULT 0,
    relatedId INT NULL,
    createdAt DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS approval_requests (
    id INT AUTO_INCREMENT PRIMARY KEY,
    taskId INT NOT NULL,
    requesterId INT NOT NULL,
    approverId INT NOT NULL,
    changeRequest JSON NOT NULL,
    reason TEXT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    rejectReason TEXT NULL,
    createdAt DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
    updatedAt DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    FOREIGN KEY (taskId) REFERENCES tasks(id) ON DELETE CASCADE,
    FOREIGN KEY (requesterId) REFERENCES users(id),
    FOREIGN KEY (approverId) REFERENCES users(id)
  )`,
  `CREATE TABLE IF NOT EXISTS dingtalk_config (
    id INT AUTO_INCREMENT PRIMARY KEY,
    appKey VARCHAR(200) NOT NULL,
    appSecret VARCHAR(200) NOT NULL,
    corpId VARCHAR(200) NOT NULL,
    updatedAt DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
  )`,
];

async function run() {
  const conn = await mysql.createConnection({
    host: '116.62.129.218',
    port: 3598,
    user: 'root',
    password: 'Qq111854',
    database: 'mindmap_task',
  });

  // Disable FK checks for clean drop
  await conn.execute('SET FOREIGN_KEY_CHECKS = 0');
  for (const table of dropOrder) {
    try {
      await conn.execute(`DROP TABLE IF EXISTS ${table}`);
      console.log(`✓ dropped ${table}`);
    } catch (e) {
      console.error(`✗ drop ${table}: ${e.message}`);
    }
  }
  await conn.execute('SET FOREIGN_KEY_CHECKS = 1');

  // Create tables
  for (const sql of tables) {
    const name = sql.match(/CREATE TABLE IF NOT EXISTS (\w+)/)[1];
    try {
      await conn.execute(sql);
      console.log(`✓ created ${name}`);
    } catch (e) {
      console.error(`✗ create ${name}: ${e.message}`);
    }
  }

  // Create admin account
  const hashed = await bcrypt.hash('Admin@123456', 10);
  try {
    await conn.execute(
      `INSERT INTO users (name, employeeId, email, password, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, NOW(3), NOW(3))`,
      ['管理员', 'ADMIN001', 'admin@system.com', hashed]
    );
    console.log('✓ admin account created');
  } catch (e) {
    console.error(`✗ admin account: ${e.message}`);
  }

  await conn.end();
  console.log('Done');
}

run();
