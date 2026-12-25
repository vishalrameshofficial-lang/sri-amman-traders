import { Prisma } from "@prisma/client";

/**
 * Atomically allocates the next document number for a prefix + financial year.
 * The INSERT ... ON CONFLICT DO UPDATE takes a row lock, so concurrent
 * finalizations always receive distinct, gap-free sequence values.
 */
export async function nextSequence(
  tx: Prisma.TransactionClient,
  prefix: string,
  financialYear: string,
): Promise<number> {
  const rows = await tx.$queryRaw<Array<{ current_value: number }>>(Prisma.sql`
    INSERT INTO invoice_sequences (prefix, financial_year, current_value, updated_at)
    VALUES (${prefix}, ${financialYear}, 1, NOW())
    ON CONFLICT (prefix, financial_year)
    DO UPDATE SET current_value = invoice_sequences.current_value + 1, updated_at = NOW()
    RETURNING current_value
  `);
  const value = rows[0]?.current_value;
  if (value === undefined || value === null) {
    throw new Error("Failed to allocate document sequence number.");
  }
  return Number(value);
}

export function formatDocumentNumber(prefix: string, financialYear: string, sequence: number): string {
  return `${prefix}/${financialYear}/${String(sequence).padStart(4, "0")}`;
}
