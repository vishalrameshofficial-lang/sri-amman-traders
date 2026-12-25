import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { ApiError } from "@/lib/api";
import { ALLOWED_UPLOAD_TYPES } from "@/lib/constants";

export type StorageBucket = "receipts" | "company-assets" | "invoices";

const EXT_TO_MIME: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

function bucketName(bucket: StorageBucket): string {
  if (bucket === "receipts") return process.env.SUPABASE_STORAGE_BUCKET_RECEIPTS || "receipts";
  if (bucket === "invoices") return process.env.SUPABASE_STORAGE_BUCKET_INVOICES || "invoices";
  return process.env.SUPABASE_STORAGE_BUCKET_ASSETS || "company-assets";
}

function supabaseConfig(): { url: string; key: string } | null {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/+$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) return null;
  return { url, key };
}

function localRoot(): string {
  return process.env.STORAGE_DIR || path.join(process.cwd(), "storage");
}

function assertSafePath(relativePath: string): string[] {
  const parts = relativePath.split("/").filter((p) => p.length > 0 && p !== ".");
  if (parts.length === 0 || parts.some((p) => p === ".." || p.includes("\\") || p.includes("\0"))) {
    throw new ApiError(400, "Invalid file key.");
  }
  return parts;
}

function parseKey(key: string): { bucket: StorageBucket; path: string } {
  const parts = assertSafePath(key);
  const bucket = parts[0] as StorageBucket;
  if (!["receipts", "company-assets", "invoices"].includes(bucket) || parts.length < 2) {
    throw new ApiError(400, "Invalid file key.");
  }
  return { bucket, path: parts.slice(1).join("/") };
}

function mimeFromPath(filePath: string): string {
  const ext = filePath.split(".").pop()?.toLowerCase() ?? "";
  return EXT_TO_MIME[ext] ?? "application/octet-stream";
}

const ensuredBuckets = new Set<string>();
const globalBuckets = globalThis as unknown as { __satEnsuredBuckets?: Set<string> };
const bucketCache = (globalBuckets.__satEnsuredBuckets ??= ensuredBuckets);

async function ensureBucket(config: { url: string; key: string }, bucket: string): Promise<void> {
  if (bucketCache.has(bucket)) return;
  try {
    const response = await fetch(`${config.url}/storage/v1/bucket`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.key}`,
        apikey: config.key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ id: bucket, name: bucket, public: false }),
    });
    if (response.ok || response.status === 409) {
      bucketCache.add(bucket);
      return;
    }
    const text = await response.text().catch(() => "");
    // Bucket may already exist (Supabase returns 400 with "already exists" in some versions).
    if (/already exists|duplicate/i.test(text)) {
      bucketCache.add(bucket);
      return;
    }
  } catch {
    // Fall through — the upload itself will surface a clear error.
  }
}

/**
 * Uploads a file to private storage. Uses Supabase Storage when
 * SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY are configured; otherwise stores it
 * under the server-local `storage/` directory (outside `public/`).
 */
export async function uploadPrivateFile(
  bucket: StorageBucket,
  file: { buffer: Buffer; contentType: string; originalName?: string | null },
): Promise<{ key: string; size: number }> {
  const ext = ALLOWED_UPLOAD_TYPES[file.contentType];
  if (!ext) {
    throw new ApiError(415, "Unsupported file type. Upload a PDF, JPG, PNG or WEBP file.");
  }
  const now = new Date();
  const folder = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const storedName = `${randomUUID()}.${ext}`;
  const relativePath = `${folder}/${storedName}`;
  const bucketKey = bucketName(bucket);
  const key = `${bucket}/${relativePath}`;

  const config = supabaseConfig();
  if (config) {
    await ensureBucket(config, bucketKey);
    const response = await fetch(`${config.url}/storage/v1/object/${bucketKey}/${relativePath}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.key}`,
        apikey: config.key,
        "Content-Type": file.contentType,
        "x-upsert": "false",
      },
      body: new Uint8Array(file.buffer),
    });
    if (!response.ok) {
      const text = await response.text().catch(() => "");
      console.error("[storage] Supabase upload failed:", response.status, text);
      throw new ApiError(502, `File storage failed (${response.status}). Check the Supabase Storage bucket configuration.`);
    }
    return { key, size: file.buffer.length };
  }

  const target = path.join(localRoot(), bucket, ...relativePath.split("/"));
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, file.buffer);
  return { key, size: file.buffer.length };
}

export async function downloadPrivateFile(key: string): Promise<{ buffer: Buffer; contentType: string; fileName: string }> {
  const { bucket, path: relativePath } = parseKey(key);
  const fileName = relativePath.split("/").pop() ?? "file";
  const contentType = mimeFromPath(relativePath);

  const config = supabaseConfig();
  if (config) {
    const bucketKey = bucketName(bucket);
    const response = await fetch(`${config.url}/storage/v1/object/authenticated/${bucketKey}/${relativePath}`, {
      headers: { Authorization: `Bearer ${config.key}`, apikey: config.key },
    });
    if (!response.ok) {
      if (response.status === 404) throw new ApiError(404, "File not found.");
      throw new ApiError(502, "Unable to fetch the file from storage.");
    }
    const arrayBuffer = await response.arrayBuffer();
    return { buffer: Buffer.from(arrayBuffer), contentType, fileName };
  }

  const target = path.join(localRoot(), bucket, ...relativePath.split("/"));
  try {
    const buffer = await readFile(target);
    return { buffer, contentType, fileName };
  } catch {
    throw new ApiError(404, "File not found.");
  }
}

export function fileApiUrl(key: string): string {
  return `/api/files?key=${encodeURIComponent(key)}`;
}
