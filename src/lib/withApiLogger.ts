/**
 * withApiLogger.ts
 * 高阶函数（HOF），包裹 Next.js Route Handler，自动完成：
 *   - 请求进入日志（method / path / user / 请求参数）
 *   - 请求完成日志（status / 耗时）
 *   - 请求异常日志（error / 耗时）
 *
 * 使用方式（每个 Route Handler 文件）：
 *   import { withApiLogger } from "@/lib/withApiLogger"
 *
 *   export const GET = withApiLogger(async (req, ctx) => { ... })
 *   export const POST = withApiLogger(async (req, ctx) => { ... })
 *
 * 说明：
 *   - 每个请求生成唯一 8 位 reqId，贯穿进入/完成/异常三条日志，便于过滤追踪
 *   - 用户标识从 JWT 中解析，格式 "姓名/工号"，未认证请求显示 "anon"
 *   - 敏感字段（password / token / secret 等）自动掩码为 "***"
 *   - multipart/form-data 请求体不解析（避免消耗流），仅记录 query 参数
 */

import { NextRequest } from "next/server";
import { logger } from "./logger";
import { extractToken, verifyToken } from "./jwt";

/** 需要掩码的敏感字段名（小写匹配） */
const SENSITIVE = new Set(["password", "token", "secret", "authorization", "access_token", "refresh_token"]);

function maskParams(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    out[k] = SENSITIVE.has(k.toLowerCase()) ? "***" : v;
  }
  return out;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handler = (req: NextRequest, ctx: any) => Promise<Response>;

export function withApiLogger(handler: Handler): Handler {
  return async (req: NextRequest, ctx: unknown): Promise<Response> => {
    const start  = Date.now();
    const url    = new URL(req.url);
    const method = req.method;
    const path   = url.pathname;

    // ── 生成请求唯一 ID（8位，用于日志追踪）────────────────────────────────
    const reqId = crypto.randomUUID().slice(0, 8);

    // ── 解析用户标识（失败时静默降级为 "anon"）──────────────────────────────
    let user = "anon";
    try {
      const token = extractToken(req.headers.get("authorization"));
      if (token) {
        const payload = verifyToken(token);
        const name       = payload.name       ?? String(payload.userId);
        const employeeId = payload.employeeId ?? payload.email;
        user = `${name}/${employeeId}`;
      }
    } catch { /* 未登录或 token 无效，不抛出 */ }

    // ── 收集请求参数（query + JSON body，敏感字段掩码）──────────────────────
    const queryParams = Object.fromEntries(url.searchParams);
    let bodyParams: Record<string, unknown> = {};
    try {
      const ct = req.headers.get("content-type") ?? "";
      if (["POST", "PUT", "PATCH"].includes(method) && ct.includes("application/json")) {
        bodyParams = await req.clone().json();
      }
    } catch { /* body 解析失败（空 body / 非 JSON），忽略 */ }

    const params = maskParams({ ...queryParams, ...bodyParams });
    const paramsLog = Object.keys(params).length > 0 ? params : undefined;

    logger.info("→ 请求进入", { reqId, user, method, path, params: paramsLog });

    // ── 执行 Handler ─────────────────────────────────────────────────────────
    let response: Response;
    try {
      response = await handler(req, ctx);
    } catch (e) {
      const dur = Date.now() - start;
      logger.error(`← 请求异常: ${String(e)}`, { reqId, user, method, path, dur });
      throw e;
    }

    const dur = Date.now() - start;
    logger.info("← 请求完成", { reqId, user, method, path, status: response.status, dur });

    return response;
  };
}
