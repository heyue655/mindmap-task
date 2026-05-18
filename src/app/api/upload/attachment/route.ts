import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { fail } from "@/lib/response";
import { getUploadDir, toPublicUrl } from "@/lib/upload";
import path from "path";
import fs from "fs/promises";
import { randomUUID } from "crypto";
import { withApiLogger } from "@/lib/withApiLogger"

/** 单文件最大尺寸：20 MB */
const MAX_SIZE = 20 * 1024 * 1024;

/**
 * POST /api/upload/attachment
 * multipart/form-data，字段名 file
 * 保持原始文件名（存储时加 UUID 前缀防冲突，name 返回原始文件名）
 * 返回 { url, name, type }
 */
export const POST = withApiLogger(async (req: NextRequest) => {
  try {
    getAuth(req);

    const formData = await req.formData();
    const file = formData.get("file");

    if (!file || typeof file === "string") {
      return NextResponse.json({ success: false, message: "未收到文件" }, { status: 400 });
    }

    const blob = file as File;

    if (blob.size > MAX_SIZE) {
      return NextResponse.json({ success: false, message: "文件不能超过 20 MB" }, { status: 400 });
    }

    // 保留原始文件名，用 UUID 前缀防止冲突
    const originalName = blob.name || "attachment";
    const safeOriginal = originalName.replace(/[/\\?%*:|"<>]/g, "_");
    const filename = `${randomUUID()}_${safeOriginal}`;

    const uploadDir = getUploadDir("feedback");
    const destPath = path.join(uploadDir, filename);

    const buffer = Buffer.from(await blob.arrayBuffer());
    await fs.writeFile(destPath, buffer);

    const url = toPublicUrl(destPath);
    return NextResponse.json(
      { success: true, data: { url, name: originalName, type: blob.type } },
      { status: 201 }
    );
  } catch (e) {
    return fail(e);
  }
});
