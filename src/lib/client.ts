/** Browser-side fetch helpers: same-origin credentials, JSON parsing, clean error messages. */

type ApiRequestOptions = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
};

async function parseError(response: Response): Promise<string> {
  try {
    const text = await response.text();
    if (!text) return `Request failed (${response.status}).`;
    const data: unknown = JSON.parse(text);
    if (data && typeof data === "object" && "error" in data && typeof data.error === "string") {
      return data.error;
    }
  } catch {
    // ignore parse failures and fall through
  }
  return `Request failed (${response.status}).`;
}

export async function apiRequest<T>(url: string, options: ApiRequestOptions = {}): Promise<T> {
  const { method = "GET", body } = options;
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("Network error. Check your connection and try again.");
  }
  if (!response.ok) {
    throw new Error(await parseError(response));
  }
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  if (!text) return undefined as T;
  return JSON.parse(text) as T;
}

export type UploadedFile = {
  key: string;
  name: string;
  size: number;
  contentType: string;
};

export async function uploadFile(bucket: "receipts" | "company-assets", file: File): Promise<UploadedFile> {
  const form = new FormData();
  form.append("file", file);
  let response: Response;
  try {
    response = await fetch(`/api/uploads?bucket=${bucket}`, {
      method: "POST",
      body: form,
      credentials: "same-origin",
    });
  } catch {
    throw new Error("Network error while uploading. Check your connection and try again.");
  }
  if (!response.ok) {
    throw new Error(await parseError(response));
  }
  return (await response.json()) as UploadedFile;
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return "Something went wrong. Please try again.";
}
