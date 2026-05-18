import { NextRequest, NextResponse } from "next/server";
import path from "path";
import fs from "fs/promises";
import { withApiLogger } from "@/lib/withApiLogger"

/**
 * GET /api/uploads/[...path]
 * 文件服务路由：从 UPLOAD_DIR 读取文件并返回。
 * 解耦 UPLOAD_DIR 与 public/ 目录，无论配置何处都能正确访问。
 */
export const GET = withApiLogger(async (
  _req: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) => {
  try {
    const { path: segments = [] } = await params;
    if (segments.length === 0) {
      return new NextResponse("Not Found", { status: 404 });
    }

    // 安全检查：禁止路径遍历
    for (const seg of segments) {
      if (seg.includes("..") || seg.includes("/") || seg.includes("\\")) {
        return new NextResponse("Forbidden", { status: 403 });
      }
    }

    // 构造绝对路径（UPLOAD_DIR/子目录/文件名）
    // getUploadDir("mindmap") 返回 UPLOAD_DIR/mindmap
    // 但这里我们取 UPLOAD_DIR 根，然后拼接 segments
    const base = process.env.UPLOAD_DIR ?? "./public/uploads";
    // path.resolve 统一处理分隔符并转为绝对路径
    const absBase = path.resolve(
      path.isAbsolute(base) ? base : path.join(process.cwd(), base)
    );

    const filePath = path.resolve(path.join(absBase, ...segments));

    // 再次确认文件在 absBase 下（防止拼接后逃逸）；统一用 path.resolve 后比较
    if (!filePath.startsWith(absBase + path.sep) && filePath !== absBase) {
      return new NextResponse("Forbidden", { status: 403 });
    }

    const buffer = await fs.readFile(filePath);

    // 推断 Content-Type
    const ext = path.extname(filePath).toLowerCase();
    const mimeMap: Record<string, string> = {
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".png": "image/png",
      ".gif": "image/gif",
      ".webp": "image/webp",
    };
    const contentType = mimeMap[ext] ?? "application/octet-stream";

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch {
    return new NextResponse("Not Found", { status: 404 });
  }
});
