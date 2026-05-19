/**
 * shareToken.ts
 * 甘特图分享令牌工具。
 *
 * 使用独立的 SHARE_SECRET 密钥（与登录 JWT 隔离），永不过期。
 * token 仅携带 mindMapId，不含用户身份，访客无需登录即可使用。
 *
 * 生成：generateShareToken(mindMapId) → JWT string
 * 验证：verifyShareToken(token)        → { mindMapId: number }
 */

import jwt from "jsonwebtoken";

const SHARE_SECRET = process.env.SHARE_SECRET ?? process.env.JWT_SECRET!;

export interface SharePayload {
  mindMapId: number;
}

/**
 * 生成甘特图分享令牌（永不过期）。
 */
export function generateShareToken(mindMapId: number): string {
  return jwt.sign({ mindMapId } satisfies SharePayload, SHARE_SECRET);
  // 不传 expiresIn → 永不过期
}

/**
 * 验证并解析分享令牌。
 * 令牌无效时抛出错误（由调用方处理）。
 */
export function verifyShareToken(token: string): SharePayload {
  return jwt.verify(token, SHARE_SECRET) as SharePayload;
}
