/**
 * 文件上传配置
 * UPLOAD_DIR 通过 .env 设置，默认为 ./public/uploads
 * 上传的文件通过 Next.js 静态服务 /uploads/* 访问
 */
import path from "path";
import fs from "fs";

/** 图片存储根目录（绝对路径） */
export function getUploadDir(subDir = "mindmap"): string {
  const base = process.env.UPLOAD_DIR ?? "./public/uploads";
  const absBase = path.resolve(
    path.isAbsolute(base) ? base : path.join(process.cwd(), base)
  );
  const dir = path.join(absBase, subDir);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * 将磁盘绝对路径转换为可公开访问的 URL 路径。
 * 统一通过 /api/uploads/... 路由访问，与 UPLOAD_DIR 位置无关。
 */
export function toPublicUrl(absPath: string): string {
  const base = process.env.UPLOAD_DIR ?? "./public/uploads";
  const absBase = path.resolve(
    path.isAbsolute(base) ? base : path.join(process.cwd(), base)
  );
  const rel = path.relative(absBase, absPath);
  return "/api/uploads/" + rel.replace(/\\/g, "/");
}
