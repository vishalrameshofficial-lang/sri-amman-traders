/**
 * Idempotent seed.
 *
 * Creates only the safe baseline needed for the app to function: the company
 * settings row (with configurable defaults) and a default warehouse. It does
 * NOT invent materials, prices, customers, suppliers, invoices or expenses —
 * real business data must be entered by the owner.
 */
import { Prisma, PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const settings = await prisma.companySettings.upsert({
    where: { id: "default" },
    update: {},
    create: {
      id: "default",
      companyName: process.env.COMPANY_NAME ?? "SRI AMMAN TRADERS",
      legalName: process.env.COMPANY_LEGAL_NAME ?? "Sri Amman Traders",
      state: process.env.DEFAULT_STATE ?? "Tamil Nadu",
      stateCode: process.env.DEFAULT_STATE_CODE ?? "33",
      invoicePrefix: (process.env.INVOICE_PREFIX ?? "SAT").toUpperCase(),
      fyStartMonth: Number(process.env.INVOICE_FINANCIAL_YEAR_START_MONTH ?? 4) || 4,
      defaultGstRate: new Prisma.Decimal(18),
      gstRates: "0,5,12,18,28",
    },
  });

  const defaultWarehouse = await prisma.warehouse.findFirst({ where: { isDefault: true } });
  if (!defaultWarehouse) {
    const first = await prisma.warehouse.findFirst({ orderBy: { createdAt: "asc" } });
    if (first) {
      await prisma.warehouse.update({ where: { id: first.id }, data: { isDefault: true, isActive: true } });
    } else {
      await prisma.warehouse.create({
        data: { name: "Main Warehouse", location: null, isDefault: true, isActive: true },
      });
    }
  }

  console.log(`Seed complete. Company: ${settings.companyName}. Default warehouse ready. No demo business data was created.`);
}

main()
  .catch((error) => {
    console.error("Seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
