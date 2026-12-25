import { NextResponse } from "next/server";
import { withApi, requireApiUser, assertSameOrigin, parseBody, getClientIp } from "@/lib/api";
import { materialPriceSchema } from "@/lib/validation";
import { getMaterialDTO, redactMaterialDTO } from "@/services/materials.service";
import { updateMaterialPrice } from "@/services/pricing.service";

type Ctx = { params: Promise<{ id: string }> };

export const POST = withApi<Ctx>(async (request, { params }) => {
  assertSameOrigin(request);
  const { id } = await params;
  const user = await requireApiUser();
  const input = await parseBody(request, materialPriceSchema);
  await updateMaterialPrice(user, id, input, getClientIp(request));
  const material = await getMaterialDTO(id);
  return NextResponse.json({ material: redactMaterialDTO(user, material) }, { status: 201 });
});
