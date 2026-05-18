/**
 * logger.ts
 * 结构化日志工具，供所有 Route Handler 和关键业务逻辑调用。
 *
 * 日志格式：
 *   [YYYY-MM-DD HH:mm:ss.SSS] [req:xxxxxxxx] [LEVEL] [user:张三/EMP001] [METHOD /path] [Nms] [status:N] message params=...
 *
 * 使用示例：
 *   logger.info('← 请求完成', { reqId: 'a1b2c3d4', user: '张三/EMP001', method: 'POST', path: '/api/tasks', status: 201, dur: 44 });
 *   logger.info('任务创建成功', { reqId: 'a1b2c3d4', user: '张三/EMP001', method: 'POST', path: '/api/tasks' });
 */

export interface LogCtx {
  /** 请求唯一 ID（8位，用于追踪单次请求的完整日志链路） */
  reqId?: string;
  /** 操作人标识，格式 "姓名/工号"，未认证请求传 'anon' */
  user?: string;
  /** HTTP 方法，如 GET / POST */
  method?: string;
  /** 请求路径，如 /api/tasks */
  path?: string;
  /** 请求参数（query + body，敏感字段已掩码） */
  params?: unknown;
  /** 接口耗时（毫秒） */
  dur?: number;
  /** HTTP 响应状态码 */
  status?: number;
}

type Level = "INFO" | "WARN" | "ERROR";

/** 将 Date 格式化为北京时间字符串，精确到毫秒 */
function formatTime(d: Date): string {
  // 转北京时间（UTC+8）
  const bjOffset = 8 * 60 * 60 * 1000;
  const bj = new Date(d.getTime() + bjOffset);
  const [datePart, timePart] = bj.toISOString().split("T");
  const [hms] = timePart.split(".");
  const ms = String(d.getMilliseconds()).padStart(3, "0");
  return `${datePart} ${hms}.${ms}`;
}

function buildLine(level: Level, message: string, ctx: LogCtx = {}): string {
  const parts: string[] = [
    `[${formatTime(new Date())}]`,
    `[req:${ctx.reqId ?? "-"}]`,
    `[${level}]`,
    `[user:${ctx.user ?? "anon"}]`,
  ];
  if (ctx.method && ctx.path) parts.push(`[${ctx.method} ${ctx.path}]`);
  if (ctx.status !== undefined) parts.push(`[${ctx.status}]`);
  if (ctx.dur !== undefined) parts.push(`[${ctx.dur}ms]`);
  parts.push(message);
  if (ctx.params !== undefined) {
    try {
      parts.push(`params=${JSON.stringify(ctx.params)}`);
    } catch {
      parts.push("params=[unserializable]");
    }
  }
  return parts.join(" ");
}

export const logger = {
  info:  (msg: string, ctx: LogCtx = {}) => console.log(buildLine("INFO",  msg, ctx)),
  warn:  (msg: string, ctx: LogCtx = {}) => console.warn(buildLine("WARN",  msg, ctx)),
  error: (msg: string, ctx: LogCtx = {}) => console.error(buildLine("ERROR", msg, ctx)),
};
