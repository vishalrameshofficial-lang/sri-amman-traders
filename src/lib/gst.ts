import Decimal from "decimal.js";

export type SupplyType = "INTRA_STATE" | "INTER_STATE";

export const Dec = (value: Decimal.Value): Decimal => new Decimal(value);

export function round2(value: Decimal): Decimal {
  return value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function round3(value: Decimal): Decimal {
  return value.toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
}

export function roundMoney(value: Decimal.Value): number {
  return round2(new Decimal(value)).toNumber();
}

export function roundQty(value: Decimal.Value): number {
  return round3(new Decimal(value)).toNumber();
}

function num(value: Decimal): number {
  return value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
}

export interface LineInput {
  quantity: Decimal.Value;
  unitPrice: Decimal.Value;
  discount?: Decimal.Value;
  gstPercentage: Decimal.Value;
}

export interface ComputedLine {
  quantity: number;
  unitPrice: number;
  discount: number;
  gstPercentage: number;
  grossAmount: number;
  taxableAmount: number;
  taxAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  lineTotal: number;
}

export interface ComputedTotals {
  grossAmount: number;
  discountTotal: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  taxTotal: number;
  grandTotal: number;
}

/**
 * GST line calculation. Works identically in the browser (live preview) and on
 * the server (authoritative save). Rounding is half-up to paise at every step:
 *   gross   = round2(qty × unitPrice)
 *   taxable = round2(gross − discount)
 *   tax     = round2(taxable × gst% / 100)
 *   intra-state: CGST = round2(tax / 2), SGST = tax − CGST (paise always balance)
 *   inter-state: IGST = tax
 */
export function computeLine(input: LineInput, supplyType: SupplyType): ComputedLine {
  const quantity = round3(new Decimal(input.quantity));
  const unitPrice = round2(new Decimal(input.unitPrice));
  const discount = round2(new Decimal(input.discount ?? 0));
  const gstPercentage = new Decimal(input.gstPercentage).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  if (quantity.lte(0)) throw new Error("Quantity must be greater than zero.");
  if (unitPrice.lt(0)) throw new Error("Rate cannot be negative.");
  if (discount.lt(0)) throw new Error("Discount cannot be negative.");
  if (gstPercentage.lt(0) || gstPercentage.gt(100)) throw new Error("GST percentage must be between 0 and 100.");

  const gross = round2(quantity.times(unitPrice));
  if (discount.gt(gross)) throw new Error("Discount cannot exceed the line amount.");
  const taxable = round2(gross.minus(discount));
  const tax = round2(taxable.times(gstPercentage).div(100));

  let cgst = new Decimal(0);
  let sgst = new Decimal(0);
  let igst = new Decimal(0);
  if (supplyType === "INTRA_STATE") {
    cgst = round2(tax.div(2));
    sgst = tax.minus(cgst);
  } else {
    igst = tax;
  }
  const lineTotal = round2(taxable.plus(tax));

  return {
    quantity: quantity.toNumber(),
    unitPrice: unitPrice.toNumber(),
    discount: discount.toNumber(),
    gstPercentage: gstPercentage.toNumber(),
    grossAmount: num(gross),
    taxableAmount: num(taxable),
    taxAmount: num(tax),
    cgstAmount: num(cgst),
    sgstAmount: num(sgst),
    igstAmount: num(igst),
    lineTotal: num(lineTotal),
  };
}

export function computeTotals(lines: Array<Pick<ComputedLine, "discount" | "taxableAmount" | "cgstAmount" | "sgstAmount" | "igstAmount" | "taxAmount" | "lineTotal" | "grossAmount">>): ComputedTotals {
  const sum = (pick: (line: (typeof lines)[number]) => number) =>
    lines.reduce((acc, line) => acc.plus(pick(line)), new Decimal(0));
  const gross = round2(sum((l) => l.grossAmount));
  const discount = round2(sum((l) => l.discount));
  const taxable = round2(sum((l) => l.taxableAmount));
  const cgst = round2(sum((l) => l.cgstAmount));
  const sgst = round2(sum((l) => l.sgstAmount));
  const igst = round2(sum((l) => l.igstAmount));
  const tax = round2(cgst.plus(sgst).plus(igst));
  const grand = round2(taxable.plus(tax));
  return {
    grossAmount: num(gross),
    discountTotal: num(discount),
    taxableAmount: num(taxable),
    cgstAmount: num(cgst),
    sgstAmount: num(sgst),
    igstAmount: num(igst),
    taxTotal: num(tax),
    grandTotal: num(grand),
  };
}

export function computeLineNumbers(input: LineInput, supplyType: SupplyType): ComputedLine {
  return computeLine(input, supplyType);
}
