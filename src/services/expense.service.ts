import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/lib/api";
import { writeAudit } from "@/lib/audit";
import { formatDateInput, parseDateInput } from "@/lib/dates";
import { hasPermission, type PermissionSet } from "@/lib/permissions";
import { expenseSchema } from "@/lib/validation";
import { decNum } from "@/services/pricing.service";
import type { ExpenseDTO } from "@/types";

type Actor = { id: string; role: "OWNER" | "EMPLOYEE"; permissions: PermissionSet };

const expenseInclude = { creator: { select: { name: true } } } satisfies Prisma.ExpenseInclude;
type ExpenseRow = Prisma.ExpenseGetPayload<{ include: typeof expenseInclude }>;

function mapExpense(row: ExpenseRow): ExpenseDTO {
  return {
    id: row.id,
    expenseCategory: row.expenseCategory,
    description: row.description,
    amount: decNum(row.amount),
    expenseDate: formatDateInput(row.expenseDate),
    paymentMethod: row.paymentMethod,
    receiptKey: row.receiptKey,
    receiptName: row.receiptName,
    createdByName: row.creator.name,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function createExpense(actor: Actor, rawInput: unknown, ipAddress?: string | null): Promise<ExpenseDTO> {
  if (!hasPermission(actor, "canManageExpenses")) {
    throw new ApiError(403, "You do not have permission to record expenses.");
  }
  const input = expenseSchema.parse(rawInput);
  const expenseDate = parseDateInput(input.expenseDate);
  const amount = new Prisma.Decimal(input.amount).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

  const row = await prisma.$transaction(async (tx) => {
    const created = await tx.expense.create({
      data: {
        expenseCategory: input.expenseCategory,
        description: input.description,
        amount,
        expenseDate,
        paymentMethod: input.paymentMethod,
        receiptKey: input.receiptKey ?? null,
        receiptName: input.receiptName ?? null,
        createdBy: actor.id,
      },
      include: expenseInclude,
    });
    await writeAudit(tx, {
      userId: actor.id,
      action: "EXPENSE_RECORDED",
      entityType: "Expense",
      entityId: created.id,
      newValue: {
        expenseCategory: created.expenseCategory,
        description: created.description,
        amount: amount.toFixed(2),
        expenseDate: input.expenseDate,
        paymentMethod: created.paymentMethod,
        receiptName: created.receiptName,
      },
      ipAddress: ipAddress ?? null,
    });
    return created;
  });
  return mapExpense(row);
}

export async function listExpenses(options: { from?: Date; to?: Date; limit?: number } = {}): Promise<ExpenseDTO[]> {
  const rows = await prisma.expense.findMany({
    where:
      options.from || options.to
        ? {
            expenseDate: {
              ...(options.from ? { gte: options.from } : {}),
              ...(options.to ? { lte: options.to } : {}),
            },
          }
        : undefined,
    include: expenseInclude,
    orderBy: [{ expenseDate: "desc" }, { createdAt: "desc" }],
    take: options.limit ?? 300,
  });
  return rows.map(mapExpense);
}

export async function deleteExpense(actor: Actor, id: string, ipAddress?: string | null): Promise<void> {
  if (!hasPermission(actor, "canManageExpenses")) {
    throw new ApiError(403, "You do not have permission to delete expenses.");
  }
  await prisma.$transaction(async (tx) => {
    const existing = await tx.expense.findUnique({ where: { id } });
    if (!existing) throw new ApiError(404, "Expense not found.");
    await tx.expense.delete({ where: { id } });
    await writeAudit(tx, {
      userId: actor.id,
      action: "EXPENSE_DELETED",
      entityType: "Expense",
      entityId: id,
      oldValue: {
        expenseCategory: existing.expenseCategory,
        description: existing.description,
        amount: existing.amount.toString(),
        expenseDate: formatDateInput(existing.expenseDate),
      },
      ipAddress: ipAddress ?? null,
    });
  });
}
