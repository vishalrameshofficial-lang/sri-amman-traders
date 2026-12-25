import { NextResponse } from "next/server";
import { withApi, requireApiUser, ApiError } from "@/lib/api";
import { hasPermission } from "@/lib/permissions";
import { downloadPrivateFile } from "@/lib/storage";

export const GET = withApi(async (request) => {
  const user = await requireApiUser();
  const url = new URL(request.url);
  const key = url.searchParams.get("key") ?? "";
  const download = url.searchParams.get("download") === "1";

  if (!key.startsWith("receipts/") && !key.startsWith("company-assets/") && !key.startsWith("invoices/")) {
    throw new ApiError(400, "Invalid file key.");
  }
  if (key.startsWith("receipts/")) {
    if (!hasPermission(user, "canManageExpenses") && !hasPermission(user, "canViewProfit")) {
      throw new ApiError(403, "You do not have permission to view receipts.");
    }
  } else if (key.startsWith("invoices/")) {
    if (
      !hasPermission(user, "canCreateInvoice") &&
      !hasPermission(user, "canViewProfit") &&
      !hasPermission(user, "canManageCustomers")
    ) {
      throw new ApiError(403, "You do not have permission to view this file.");
    }
  }

  const file = await downloadPrivateFile(key);
  const safeName = file.fileName.replace(/[^A-Za-z0-9._-]+/g, "_");

  return new NextResponse(new Uint8Array(file.buffer), {
    status: 200,
    headers: {
      "Content-Type": file.contentType,
      "Content-Length": String(file.buffer.length),
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${safeName}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
