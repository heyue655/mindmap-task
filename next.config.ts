import type { NextConfig } from "next";

// allowedDevOrigins：开发模式下允许通过 IP 访问（Next.js 15+ 默认只允许 localhost）
// 用法：在 .env 中设置 ALLOWED_DEV_ORIGINS=192.168.1.100,10.0.0.5（逗号分隔多个 IP）
const allowedDevOrigins = (process.env.ALLOWED_DEV_ORIGINS ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const nextConfig: NextConfig = {
  // 关闭 Next.js 对 <img> 标签的 ESLint 警告影响构建（上传图片用原生 img 标签）
  // 允许 multipart 上传（Next.js 默认支持，此处明确保留 bodyParser 配置供参考）
  experimental: {},
  ...(allowedDevOrigins.length > 0 && { allowedDevOrigins }),
};

export default nextConfig;
