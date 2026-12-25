import { NextResponse } from "next/server";
import { withApi, requireApiUser, assertSameOrigin, getClientIp, ApiError } from "@/lib/api";
import { ALLOWED_UPLOAD_TYPES, MAX_UPLOAD_BYTES } from "@/lib/constants";
import { hasPermission } from "@/lib/permissions";
import { uploadPrivateFile, type StorageBucket } from "@/lib/storage";
import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";

const BUCKET_PARAM: Record<string, StorageBucket> = {
  receipts: "receipts",
  "company-assets": "company-assets",
};

function hasMagicBytes(buffer: Buffer, contentType: string): boolean {
  if (buffer.length < 12) return false;
  if (contentType === "application/pdf") return buffer.subarray(0, 5).toString("latin1") === "%PDF-";
  if (contentType === "image/png") {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    );
  }
  if (contentType === "image/jpeg") return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (contentType === "image/webp") {
    return buffer.subarray(0, 4).toString("latin1") === "RIFF" && buffer.subarray(8, 12).toString("latin1") === "WEBP";
  }
  return false;
}

export const POST = withApi(async (request) => {
  assertSameOrigin(request);
  const user = await requireApiUser();
  const bucketParam = new URL(request.url).searchParams.get("bucket") ?? "";
  const bucket = BUCKET_PARAM[bucketParam];
  if (!bucket) throw new ApiError(400, "Unknown upload bucket.");

  if (bucket === "company-assets") {
    if (user.role !== "OWNER") throw new ApiError(403, "Only the owner can upload company assets.");
  } else if (!hasPermission(user, "canManageExpenses")) {
    throw new ApiError(403, "You do not have permission to upload receipts.");
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new ApiError(400, "Upload must be sent as multipart form data.");
  }
  const entry = form.get("file");
  if (!entry || typeof entry === "string") throw new ApiError(422, "Choose a file to upload.");

  const file = entry as File;
  const maxBytes = MAX_UPLOAD_BYTES();
  if (file.size === 0) throw new ApiError(422, "The selected file is empty.");
  if (file.size > maxBytes) {
    throw new ApiError(413, `File is too large. Maximum allowed size is ${Math.round(maxBytes / (1024 * 1024))} MB.`);
  }
  const contentType = file.type.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!ALLOWED_UPLOAD_TYPES[contentType]) {
    throw new ApiError(415, "Unsupported file type. Upload a PDF, JPG, PNG or WEBP file.");
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  if (!hasMagicBytes(buffer, contentType)) {
    throw new ApiError(415, "The file content does not match its type. Upload a genuine PDF or image file.");
  }

  const stored = await uploadPrivateFile(bucket, {
    buffer,
    contentType,
    originalName: file.name,
  });

  await writeAudit(prisma, {
    userId: user.id,
    action: "FILE_UPLOADED",
    entityType: "File",
    entityId: stored.key,
    newValue: { bucket, size: stored.size, contentType, originalName: file.name.slice(0, 255) },
    ipAddress: getClientIp(request),
  });

  return NextResponse.json(
    {
      key: stored.key,
      size: stored.size,
      name: file.name.slice(0, 255),
      contentType,
    },
    { status: 201 },
  );
});
