import ExcelJS from "exceljs";
import type { InvoiceSummaryDTO, PaymentDTO, ReportDataDTO, StockRowDTO } from "@/types";

const NAVY = "FF0F2742";
const SOFT = "FFF1F5F9";
const BORDER = "FFCBD5E1";
const MONEY_FMT = "#,##0.00";

type Column = { header: string; key: string; width: number; money?: boolean; integer?: boolean };

function styleHeaderRow(row: ExcelJS.Row) {
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10, name: "Calibri" };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } };
    cell.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
    cell.border = { bottom: { style: "thin", color: { argb: BORDER } } };
  });
  row.height = 22;
}

function addSheetTitle(ws: ExcelJS.Worksheet, company: string, title: string, subtitle: string, colCount: number) {
  ws.mergeCells(1, 1, 1, colCount);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = `${company} — ${title}`;
  titleCell.font = { bold: true, size: 15, color: { argb: NAVY }, name: "Calibri" };
  titleCell.alignment = { vertical: "middle" };
  ws.getRow(1).height = 26;

  ws.mergeCells(2, 1, 2, colCount);
  const subCell = ws.getCell(2, 1);
  subCell.value = subtitle;
  subCell.font = { italic: true, size: 9.5, color: { argb: "FF64748B" }, name: "Calibri" };
  ws.getRow(2).height = 18;
}

function addTable(
  ws: ExcelJS.Worksheet,
  startRow: number,
  columns: Column[],
  rows: Array<Record<string, string | number | null | undefined>>,
) {
  const headerRow = ws.getRow(startRow);
  columns.forEach((col, index) => {
    const cell = headerRow.getCell(index + 1);
    cell.value = col.header;
    ws.getColumn(index + 1).width = col.width;
  });
  styleHeaderRow(headerRow);

  rows.forEach((data, rowIndex) => {
    const row = ws.getRow(startRow + 1 + rowIndex);
    columns.forEach((col, colIndex) => {
      const cell = row.getCell(colIndex + 1);
      cell.value = data[col.key] ?? "";
      cell.font = { size: 10, name: "Calibri" };
      cell.border = { bottom: { style: "hair", color: { argb: BORDER } } };
      if (col.money) {
        cell.numFmt = MONEY_FMT;
        cell.alignment = { horizontal: "right" };
      } else if (col.integer) {
        cell.alignment = { horizontal: "right" };
      }
      if (rowIndex % 2 === 1) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } };
      }
    });
  });

  const lastRow = startRow + rows.length;
  if (rows.length > 0) {
    ws.autoFilter = { from: { row: startRow, column: 1 }, to: { row: lastRow, column: columns.length } };
    ws.views = [{ state: "frozen", ySplit: startRow }];
  }
  return lastRow;
}

async function workbookToBuffer(workbook: ExcelJS.Workbook): Promise<Buffer> {
  const data = await workbook.xlsx.writeBuffer();
  return Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
}

function invoiceColumns(): Column[] {
  return [
    { header: "Invoice No.", key: "invoiceNumber", width: 20 },
    { header: "Date", key: "invoiceDate", width: 12 },
    { header: "Customer", key: "customerName", width: 26 },
    { header: "GSTIN", key: "customerGstin", width: 18 },
    { header: "Status", key: "status", width: 15 },
    { header: "Supply", key: "supplyType", width: 13 },
    { header: "Taxable", key: "taxableAmount", width: 14, money: true },
    { header: "CGST", key: "cgstAmount", width: 12, money: true },
    { header: "SGST", key: "sgstAmount", width: 12, money: true },
    { header: "IGST", key: "igstAmount", width: 12, money: true },
    { header: "Grand Total", key: "grandTotal", width: 15, money: true },
    { header: "Paid", key: "paidAmount", width: 14, money: true },
    { header: "Outstanding", key: "outstandingAmount", width: 14, money: true },
  ];
}

function invoiceRows(invoices: InvoiceSummaryDTO[]) {
  return invoices.map((inv) => ({
    invoiceNumber: inv.invoiceNumber ?? "DRAFT",
    invoiceDate: inv.invoiceDate,
    customerName: inv.customerName,
    customerGstin: inv.customerGstin ?? "",
    status: inv.status,
    supplyType: inv.supplyType === "INTER_STATE" ? "Inter-State" : "Intra-State",
    taxableAmount: inv.taxableAmount,
    cgstAmount: inv.cgstAmount,
    sgstAmount: inv.sgstAmount,
    igstAmount: inv.igstAmount,
    grandTotal: inv.grandTotal,
    paidAmount: inv.paidAmount,
    outstandingAmount: inv.outstandingAmount,
  }));
}

function addInvoiceSheet(workbook: ExcelJS.Workbook, company: string, invoices: InvoiceSummaryDTO[], subtitle: string) {
  const ws = workbook.addWorksheet("Invoices");
  const cols = invoiceColumns();
  addSheetTitle(ws, company, "Invoice Register", subtitle, cols.length);
  const lastRow = addTable(ws, 4, cols, invoiceRows(invoices));

  const totalRow = ws.getRow(lastRow + 1);
  totalRow.getCell(1).value = "TOTAL";
  totalRow.getCell(1).font = { bold: true, size: 10 };
  cols.forEach((col, index) => {
    const cell = totalRow.getCell(index + 1);
    cell.border = { top: { style: "thin", color: { argb: NAVY } } };
    if (col.money) {
      const letter = String.fromCharCode(65 + index);
      cell.value = { formula: `SUM(${letter}${4 + 1}:${letter}${lastRow})` };
      cell.numFmt = MONEY_FMT;
      cell.font = { bold: true, size: 10 };
    }
  });
  return ws;
}

function addStockSheet(workbook: ExcelJS.Workbook, company: string, stockRows: StockRowDTO[], subtitle: string) {
  const ws = workbook.addWorksheet("Stock");
  const cols: Column[] = [
    { header: "Code", key: "code", width: 14 },
    { header: "Material", key: "name", width: 28 },
    { header: "Grade", key: "grade", width: 14 },
    { header: "Unit", key: "unit", width: 8 },
    { header: "Available Qty", key: "totalAvailable", width: 14 },
    { header: "Minimum Stock", key: "minimumStock", width: 14 },
    { header: "Status", key: "status", width: 12 },
    { header: "Warehouse Breakdown", key: "warehouses", width: 42 },
    { header: "Active", key: "active", width: 9 },
  ];
  addSheetTitle(ws, company, "Stock Summary", subtitle, cols.length);
  addTable(
    ws,
    4,
    cols,
    stockRows.map((row) => ({
      code: row.code,
      name: row.name,
      grade: row.grade ?? "",
      unit: row.unit,
      totalAvailable: row.totalAvailable,
      minimumStock: row.minimumStock,
      status: row.isLowStock ? "LOW STOCK" : "OK",
      warehouses: row.warehouses.filter((w) => w.available !== 0).map((w) => `${w.warehouseName}: ${w.available} ${row.unit}`).join("; "),
      active: row.isActive ? "Yes" : "No",
    })),
  );
  return ws;
}

function addExpensesSheet(workbook: ExcelJS.Workbook, company: string, report: ReportDataDTO) {
  const ws = workbook.addWorksheet("Expenses");
  const cols: Column[] = [
    { header: "Date", key: "expenseDate", width: 12 },
    { header: "Category", key: "expenseCategory", width: 24 },
    { header: "Description", key: "description", width: 40 },
    { header: "Payment Method", key: "paymentMethod", width: 16 },
    { header: "Amount", key: "amount", width: 14, money: true },
    { header: "Receipt", key: "receiptName", width: 24 },
    { header: "Recorded By", key: "createdByName", width: 18 },
  ];
  addSheetTitle(ws, company, "Expenses", `Period: ${report.from} to ${report.to}`, cols.length);
  const lastRow = addTable(
    ws,
    4,
    cols,
    report.expenseRows.map((e) => ({ ...e, receiptName: e.receiptName ?? "" })),
  );
  const totalRow = ws.getRow(lastRow + 1);
  totalRow.getCell(1).value = "TOTAL";
  totalRow.getCell(1).font = { bold: true };
  totalRow.getCell(5).value = { formula: `SUM(E5:E${Math.max(5, lastRow)})` };
  totalRow.getCell(5).numFmt = MONEY_FMT;
  totalRow.getCell(5).font = { bold: true };
  return ws;
}

function addPaymentsSheet(workbook: ExcelJS.Workbook, company: string, payments: PaymentDTO[], subtitle: string) {
  const ws = workbook.addWorksheet("Payments");
  const cols: Column[] = [
    { header: "Receipt No.", key: "receiptNumber", width: 20 },
    { header: "Date", key: "paymentDate", width: 12 },
    { header: "Party Type", key: "partyType", width: 11 },
    { header: "Party", key: "partyName", width: 28 },
    { header: "Method", key: "paymentMethod", width: 16 },
    { header: "Reference", key: "transactionReference", width: 20 },
    { header: "Amount", key: "amount", width: 14, money: true },
    { header: "Allocated To", key: "allocatedTo", width: 32 },
    { header: "Unallocated", key: "unallocatedAmount", width: 14, money: true },
    { header: "Recorded By", key: "createdByName", width: 18 },
  ];
  addSheetTitle(ws, company, "Payments", subtitle, cols.length);
  addTable(
    ws,
    4,
    cols,
    payments.map((p) => ({
      receiptNumber: p.receiptNumber,
      paymentDate: p.paymentDate,
      partyType: p.partyType === "CUSTOMER" ? "Customer" : "Supplier",
      partyName: p.partyName,
      paymentMethod: p.paymentMethod,
      transactionReference: p.transactionReference ?? "",
      amount: p.amount,
      allocatedTo: p.allocations.map((a) => `${a.invoiceNumber ?? "Invoice"}: ${a.amount.toFixed(2)}`).join("; "),
      unallocatedAmount: p.unallocatedAmount,
      createdByName: p.createdByName,
    })),
  );
  return ws;
}

export async function buildFullReportWorkbook(
  report: ReportDataDTO,
  companyName: string,
  stockRows: StockRowDTO[],
  payments: PaymentDTO[],
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = companyName;
  workbook.created = new Date();

  // Profit & Loss
  const pl = workbook.addWorksheet("Profit & Loss");
  addSheetTitle(pl, companyName, "Profit & Loss Statement", `Period: ${report.from} to ${report.to} (amounts in INR)`, 3);
  pl.getColumn(1).width = 40;
  pl.getColumn(2).width = 18;
  pl.getColumn(3).width = 50;

  const pnl = report.pnl;
  const rows: Array<[string, number | string | null, string | null]> = [
    ["Sales Revenue (excluding GST)", pnl.revenue, "Taxable value of finalized invoices"],
    ["CGST Collected", pnl.cgst, "Liability — not revenue"],
    ["SGST Collected", pnl.sgst, "Liability — not revenue"],
    ["IGST Collected", pnl.igst, "Liability — not revenue"],
    ["GST Collected (Total)", pnl.gstCollected, "Liability — not revenue"],
    ["Total Sales (incl. GST)", pnl.totalSales, null],
    ["Cost of Goods Sold", pnl.cogs, "Purchase cost snapshot at invoice finalization"],
    ["Gross Profit", pnl.grossProfit, "Sales Revenue − COGS"],
    ["Gross Margin %", pnl.grossMarginPercent, null],
    ["Operating Expenses", null, null],
  ];
  rows.forEach((r) => pl.addRow([r[0], r[1], r[2]]));
  for (const exp of pnl.expensesByCategory) {
    pl.addRow([`   ${exp.category}`, exp.amount, null]);
  }
  pl.addRow(["Total Operating Expenses", pnl.totalExpenses, "Does not include GST paid on sales"]);
  pl.addRow(["Net Profit", pnl.netProfit, "Gross Profit − Operating Expenses"]);
  pl.addRow(["Net Margin %", pnl.netMarginPercent, null]);
  pl.addRow([]);
  pl.addRow(["Collections (customer receipts in period)", pnl.collections, "Actual cash / bank / UPI collections; includes advances"]);
  pl.addRow(["Purchases (recorded in period)", pnl.purchases, "Gross purchase value including input GST"]);
  pl.addRow(["Finalized Invoices", pnl.invoiceCount, null]);
  pl.addRow(["Outstanding Receivables (as of now)", report.receivablesTotal, "All finalized invoices with balance due"]);

  for (let r = 4; r <= pl.rowCount; r += 1) {
    const row = pl.getRow(r);
    const label = String(row.getCell(1).value ?? "");
    const isBold = ["Sales Revenue (excluding GST)", "Cost of Goods Sold", "Gross Profit", "Total Sales (incl. GST)", "GST Collected (Total)", "Total Operating Expenses", "Net Profit"].includes(label);
    if (isBold) {
      row.getCell(1).font = { bold: true, size: 10 };
      row.getCell(2).font = { bold: true, size: 10 };
      row.eachCell((cell) => {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: SOFT } };
      });
    } else {
      row.getCell(1).font = { size: 10 };
      row.getCell(2).font = { size: 10 };
    }
    row.getCell(3).font = { size: 9, italic: true, color: { argb: "FF64748B" } };
    if (label.includes("Margin %")) row.getCell(2).numFmt = '0.00"%"';
    else if (typeof row.getCell(2).value === "number") row.getCell(2).numFmt = MONEY_FMT;
  }

  // GST Summary
  const gst = workbook.addWorksheet("GST Summary");
  const gstCols: Column[] = [
    { header: "GST Rate %", key: "rate", width: 12 },
    { header: "Taxable Value", key: "taxableValue", width: 16, money: true },
    { header: "CGST", key: "cgst", width: 14, money: true },
    { header: "SGST", key: "sgst", width: 14, money: true },
    { header: "IGST", key: "igst", width: 14, money: true },
    { header: "Total Tax", key: "tax", width: 14, money: true },
  ];
  addSheetTitle(gst, companyName, "GST Summary (Outward Supplies)", `Period: ${report.from} to ${report.to}`, gstCols.length);
  addTable(gst, 4, gstCols, report.gstSummary);

  // Monthly
  const monthly = workbook.addWorksheet("Monthly");
  const monthlyCols: Column[] = [
    { header: "Month", key: "label", width: 14 },
    { header: "Revenue (excl. GST)", key: "revenue", width: 18, money: true },
    { header: "Collections", key: "collections", width: 16, money: true },
    { header: "Gross Profit", key: "grossProfit", width: 16, money: true },
    { header: "Expenses", key: "expenses", width: 16, money: true },
    { header: "Net Profit", key: "netProfit", width: 16, money: true },
  ];
  addSheetTitle(monthly, companyName, "Monthly Performance", `Period: ${report.from} to ${report.to}`, monthlyCols.length);
  addTable(monthly, 4, monthlyCols, report.monthly as unknown as Array<Record<string, string | number | null | undefined>>);

  addInvoiceSheet(workbook, companyName, report.invoices, `Period: ${report.from} to ${report.to}`);
  addPaymentsSheet(workbook, companyName, payments, `Period: ${report.from} to ${report.to}`);
  addExpensesSheet(workbook, companyName, report);
  addStockSheet(workbook, companyName, stockRows, `As of ${report.to}`);

  // Top customers & materials
  const customers = workbook.addWorksheet("Top Customers");
  const custCols: Column[] = [
    { header: "Customer", key: "name", width: 32 },
    { header: "Revenue (excl. GST)", key: "revenue", width: 18, money: true },
    { header: "Outstanding (current)", key: "outstanding", width: 18, money: true },
  ];
  addSheetTitle(customers, companyName, "Top Customers", `Period: ${report.from} to ${report.to}`, custCols.length);
  addTable(customers, 4, custCols, report.topCustomers);

  const materials = workbook.addWorksheet("Top Materials");
  const matCols: Column[] = [
    { header: "Material", key: "name", width: 30 },
    { header: "Unit", key: "unit", width: 8 },
    { header: "Quantity Sold", key: "quantity", width: 14 },
    { header: "Revenue", key: "revenue", width: 16, money: true },
    { header: "Gross Profit", key: "profit", width: 16, money: true },
  ];
  addSheetTitle(materials, companyName, "Top Materials", `Period: ${report.from} to ${report.to}`, matCols.length);
  addTable(materials, 4, matCols, report.topMaterials);

  return workbookToBuffer(workbook);
}

export async function buildInvoicesWorkbook(invoices: InvoiceSummaryDTO[], companyName: string, subtitle: string): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  addInvoiceSheet(workbook, companyName, invoices, subtitle);
  return workbookToBuffer(workbook);
}

export async function buildStockWorkbook(stockRows: StockRowDTO[], companyName: string, subtitle: string): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  addStockSheet(workbook, companyName, stockRows, subtitle);
  return workbookToBuffer(workbook);
}

export async function buildPaymentsWorkbook(payments: PaymentDTO[], companyName: string, subtitle: string): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  addPaymentsSheet(workbook, companyName, payments, subtitle);
  return workbookToBuffer(workbook);
}
