import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { fail } from "@/lib/response";
import { getUploadDir, toPublicUrl } from "@/lib/upload";
import path from "path";
import fs from "fs/promises";
import { randomUUID } from "crypto";
import { withApiLogger } from "@/lib/withApiLogger"

/** 允许的 MIME 类型 */
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"];
/** 单文件最大尺寸：5 MB */
const MAX_SIZE = 5 * 1024 * 1024;

/**
 * POST /api/upload/image
 * multipart/form-data，字段名 file
 * 返回 { url: "/uploads/mindmap/xxx.jpg" }
 */
export const POST = withApiLogger(async (req: NextRequest) => {
  try {
    getAuth(req); // 鉴权，未登录直接抛出

    const formData = await req.formData();
    const file = formData.get("file");

    if (!file || typeof file === "string") {
      return NextResponse.json({ success: false, message: "未收到文件" }, { status: 400 });
    }

    const blob = file as File;

    if (!ALLOWED_TYPES.includes(blob.type)) {
      return NextResponse.json({ success: false, message: "只支持 JPG / PNG / GIF / WebP 格式" }, { status: 400 });
    }

    if (blob.size > MAX_SIZE) {
      return NextResponse.json({ success: false, message: "图片不能超过 5 MB" }, { status: 400 });
    }

    // 生成唯一文件名，保留原始扩展名
    const ext = blob.name.includes(".") ? blob.name.split(".").pop()!.toLowerCase() : "jpg";
    const filename = `${randomUUID()}.${ext}`;

    const uploadDir = getUploadDir("mindmap");
    const destPath = path.join(uploadDir, filename);

    const buffer = Buffer.from(await blob.arrayBuffer());
    await fs.writeFile(destPath, buffer);

    const url = toPublicUrl(destPath);
    return NextResponse.json({ success: true, data: { url } }, { status: 201 });
  } catch (e) {
    return fail(e);
  }
});
