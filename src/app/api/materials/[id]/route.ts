import { NextResponse } from "next/server";
import {
  withApi,
  requireApiUser,
  assertSameOrigin,
  readJsonBody,
  getClientIp,
} from "@/lib/api";
import { redactMaterialDTO, updateMaterial } from "@/services/materials.service";

type Ctx = { params: Promise<{ id: string }> };

export const PUT = withApi<Ctx>(async (request, { params }) => {
  assertSameOrigin(request);
  const { id } = await params;
  const user = await requireApiUser();
  const body = await readJsonBody(request);
  const material = await updateMaterial(user, id, body, getClientIp(request));
  return NextResponse.json({ material: redactMaterialDTO(user, material) });
});
