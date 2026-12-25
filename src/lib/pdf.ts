import PDFDocument from "pdfkit";
import type { CompanySettings, Customer, Invoice, InvoiceItem } from "@prisma/client";
import { formatDateInput } from "@/lib/dates";
import { amountInWords } from "@/lib/number-to-words";
import { decNum } from "@/services/pricing.service";

export type InvoicePdfData = Invoice & {
  customer: Customer;
  items: InvoiceItem[];
};

export type InvoicePdfLogo = { buffer: Buffer; contentType: string } | null;

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 28;
const USABLE = PAGE_WIDTH - MARGIN * 2; // 539.28

const INK = "#0f172a";
const MUTED = "#64748b";
const BORDER = "#94a3b8";
const LIGHT_LINE = "#cbd5e1";
const HEADER_BG = "#0f2742";
const SOFT_BG = "#f1f5f9";
const ZEBRA_BG = "#f8fafc";

function money(value: number): string {
  return value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function qtyText(value: number): string {
  return value.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 3 });
}

function displayDate(value: Date): string {
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(value);
}

function centerText(
  doc: PDFKit.PDFDocument,
  text: string,
  x: number,
  y: number,
  width: number,
  height: number,
  font = "Helvetica",
  size = 7.2,
  color = INK,
) {
  doc.font(font).fontSize(size).fillColor(color);
  const textHeight = doc.heightOfString(text, { width: width - 4 });
  doc.text(text, x + 2, y + Math.max(0, (height - textHeight) / 2), {
    width: width - 4,
    align: "center",
    lineBreak: true,
  });
}

function leftMiddleText(
  doc: PDFKit.PDFDocument,
  text: string,
  x: number,
  y: number,
  width: number,
  height: number,
  font = "Helvetica",
  size = 7.2,
  color = INK,
  align: "left" | "right" | "center" = "left",
) {
  doc.font(font).fontSize(size).fillColor(color);
  const textHeight = doc.heightOfString(text, { width: width - 6 });
  doc.text(text, x + 3, y + Math.max(0, (height - textHeight) / 2), {
    width: width - 6,
    align,
    lineBreak: true,
  });
}

/**
 * Generates the tax invoice PDF in the traditional Indian handwritten-bill
 * layout: business header, invoice/customer details, item table with HSN,
 * qty, rate, taxable amount and CGST/SGST/IGST columns, totals in words,
 * bank details, terms and authorised signatory.
 *
 * Works for DRAFT (watermarked) and CANCELLED (watermarked) invoices too.
 */
export async function buildInvoicePdf(
  invoice: InvoicePdfData,
  settings: CompanySettings,
  logo: InvoicePdfLogo = null,
): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    const doc = new PDFDocument({
      size: "A4",
      margin: 0,
      bufferPages: true,
      autoFirstPage: true,
      info: {
        Title: `Tax Invoice ${invoice.invoiceNumber ?? "DRAFT"}`,
        Author: settings.companyName,
        Subject: "Tax Invoice",
        Creator: "Sri Amman Traders ERP",
      },
    });
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const customer = invoice.customer;
    const isDraft = invoice.status === "DRAFT";
    const isCancelled = invoice.status === "CANCELLED";
    const invoiceNo = isDraft ? "DRAFT" : invoice.invoiceNumber ?? "—";
    const supplyLabel = invoice.supplyType === "INTER_STATE" ? "Inter-State (IGST)" : "Intra-State (CGST + SGST)";

    // ── Page header ────────────────────────────────────────────
    let y = 24;

    let logoDrawn = false;
    if (logo && (logo.contentType === "image/png" || logo.contentType === "image/jpeg")) {
      try {
        doc.image(logo.buffer, MARGIN, y, { fit: [48, 48] });
        logoDrawn = true;
      } catch {
        logoDrawn = false;
      }
    }

    doc.font("Helvetica-Bold").fontSize(19).fillColor(INK);
    doc.text((settings.companyName || "SRI AMMAN TRADERS").toUpperCase(), MARGIN, y, {
      width: USABLE,
      align: "center",
    });
    y = doc.y + 2;

    if (settings.legalName && settings.legalName.trim() && settings.legalName.trim().toLowerCase() !== (settings.companyName || "").trim().toLowerCase()) {
      doc.font("Helvetica").fontSize(8).fillColor(MUTED);
      doc.text(settings.legalName, MARGIN, y, { width: USABLE, align: "center" });
      y = doc.y + 1;
    }

    const addressLine = [settings.address, settings.city, settings.state, settings.pincode].filter(Boolean).join(", ");
    if (addressLine) {
      doc.font("Helvetica").fontSize(8).fillColor(INK);
      doc.text(addressLine, MARGIN, y, { width: USABLE, align: "center" });
      y = doc.y + 1;
    }

    const contactLine = [
      settings.phone ? `Ph: ${settings.phone}` : null,
      settings.email ? `Email: ${settings.email}` : null,
    ]
      .filter(Boolean)
      .join("  |  ");
    if (contactLine) {
      doc.font("Helvetica").fontSize(8).fillColor(INK);
      doc.text(contactLine, MARGIN, y, { width: USABLE, align: "center" });
      y = doc.y + 1;
    }

    const regLine = [
      settings.gstin ? `GSTIN: ${settings.gstin}` : null,
      settings.pan ? `PAN: ${settings.pan}` : null,
      settings.state ? `State: ${settings.state}${settings.stateCode ? ` (${settings.stateCode})` : ""}` : null,
    ]
      .filter(Boolean)
      .join("  |  ");
    if (regLine) {
      doc.font("Helvetica-Bold").fontSize(8.3).fillColor(INK);
      doc.text(regLine, MARGIN, y, { width: USABLE, align: "center" });
      y = doc.y + 1;
    }
    if (!logoDrawn) y = Math.max(y, 24);
    y += 6;

    // ── Title band ─────────────────────────────────────────────
    const bandHeight = 21;
    doc.rect(MARGIN, y, USABLE, bandHeight).fill(HEADER_BG);
    doc
      .font("Helvetica-Bold")
      .fontSize(10.5)
      .fillColor("#ffffff")
      .text("TAX INVOICE", MARGIN, y + 5.5, { width: USABLE, align: "center" });
    y += bandHeight + 8;

    // ── Bill To + Invoice details boxes ────────────────────────
    const gap = 8;
    const leftW = Math.round(USABLE * 0.54 * 100) / 100;
    const rightX = MARGIN + leftW + gap;
    const rightW = USABLE - leftW - gap;
    const boxPad = 6;

    type TextLine = { text: string; font: "Helvetica" | "Helvetica-Bold"; size: number; color: string; after: number };
    const billLines: TextLine[] = [
      { text: "BILL TO", font: "Helvetica-Bold", size: 7, color: MUTED, after: 3 },
      { text: customer.name, font: "Helvetica-Bold", size: 10.5, color: INK, after: 1 },
    ];
    if (customer.companyName && customer.companyName.trim() && customer.companyName !== customer.name) {
      billLines.push({ text: customer.companyName, font: "Helvetica", size: 8.3, color: INK, after: 1 });
    }
    if (customer.billingAddress) billLines.push({ text: customer.billingAddress, font: "Helvetica", size: 8, color: INK, after: 2 });
    if (customer.shippingAddress && customer.shippingAddress !== customer.billingAddress) {
      billLines.push({ text: `Ship To: ${customer.shippingAddress}`, font: "Helvetica", size: 8, color: INK, after: 2 });
    }
    billLines.push({
      text: `GSTIN: ${customer.gstin ?? "Unregistered"}`,
      font: "Helvetica-Bold",
      size: 8,
      color: INK,
      after: 1,
    });
    billLines.push({
      text: `State: ${customer.state ?? "—"}${customer.stateCode ? ` (Code ${customer.stateCode})` : ""}`,
      font: "Helvetica",
      size: 8,
      color: INK,
      after: 1,
    });
    const contact = [customer.phone ? `Ph: ${customer.phone}` : null, customer.email ? `Email: ${customer.email}` : null]
      .filter(Boolean)
      .join("  |  ");
    if (contact) billLines.push({ text: contact, font: "Helvetica", size: 8, color: INK, after: 0 });

    const measureLines = (lines: TextLine[], width: number) =>
      lines.reduce((total, line) => {
        doc.font(line.font).fontSize(line.size);
        return total + doc.heightOfString(line.text, { width, lineGap: 0.5 }) + line.after;
      }, 0);

    const billContentHeight = measureLines(billLines, leftW - boxPad * 2);

    const metaRows: Array<[string, string]> = [
      ["Invoice No.", invoiceNo],
      ["Invoice Date", displayDate(invoice.invoiceDate)],
    ];
    if (invoice.dueDate) metaRows.push(["Due Date", displayDate(invoice.dueDate)]);
    metaRows.push(["Place of Supply", invoice.placeOfSupply ?? customer.state ?? settings.state ?? "—"]);
    metaRows.push(["Supply Type", supplyLabel]);
    if (invoice.transportName) metaRows.push(["Transport", invoice.transportName]);
    if (invoice.vendorCode) metaRows.push(["Vendor Code", invoice.vendorCode]);
    metaRows.push(["Reverse Charge", "No"]);
    if (invoice.financialYear) metaRows.push(["Financial Year", invoice.financialYear]);

    const metaRowHeight = 13;
    const metaTitleHeight = 13;
    const rightContentHeight = metaTitleHeight + metaRows.length * metaRowHeight;
    const boxHeight = Math.max(86, billContentHeight + boxPad * 2, rightContentHeight + boxPad * 2);
    const boxTop = y;

    // Left box
    doc.rect(MARGIN, boxTop, leftW, boxHeight).lineWidth(0.8).strokeColor(BORDER).stroke();
    let lineY = boxTop + boxPad;
    for (const line of billLines) {
      doc.font(line.font).fontSize(line.size).fillColor(line.color);
      doc.text(line.text, MARGIN + boxPad, lineY, { width: leftW - boxPad * 2, lineGap: 0.5 });
      doc.font(line.font).fontSize(line.size);
      lineY += doc.heightOfString(line.text, { width: leftW - boxPad * 2, lineGap: 0.5 }) + line.after;
    }

    // Right box
    doc.rect(rightX, boxTop, rightW, boxHeight).lineWidth(0.8).strokeColor(BORDER).stroke();
    doc.rect(rightX, boxTop, rightW, metaTitleHeight).fill(SOFT_BG);
    doc.rect(rightX, boxTop, rightW, boxHeight).lineWidth(0.8).strokeColor(BORDER).stroke();
    doc
      .font("Helvetica-Bold")
      .fontSize(7)
      .fillColor(MUTED)
      .text("INVOICE DETAILS", rightX + boxPad, boxTop + 4, { width: rightW - boxPad * 2 });
    let metaY = boxTop + metaTitleHeight;
    const labelW = 74;
    for (const [label, value] of metaRows) {
      doc.font("Helvetica").fontSize(7.6).fillColor(MUTED);
      doc.text(label, rightX + boxPad, metaY + 2.5, { width: labelW, lineBreak: false });
      doc.font("Helvetica-Bold").fontSize(7.6).fillColor(INK);
      doc.text(value, rightX + boxPad + labelW, metaY + 2.5, {
        width: rightW - boxPad * 2 - labelW,
        align: "right",
        lineBreak: false,
        ellipsis: true,
      });
      metaY += metaRowHeight;
    }

    y = boxTop + boxHeight + 10;

    // ── Items table ────────────────────────────────────────────
    const colWidths = [18, USABLE - 392, 42, 40, 26, 52, 54, 28, 44, 44, 44];
    const headers = [
      ["#"],
      ["Description of Goods"],
      ["HSN/SAC"],
      ["Qty"],
      ["Unit"],
      ["Rate", "(Rs.)"],
      ["Taxable", "Amount"],
      ["GST", "%"],
      ["CGST", "Amount"],
      ["SGST", "Amount"],
      ["IGST", "Amount"],
    ];
    const tableHeaderHeight = 27;

    const drawTableHeader = () => {
      doc.rect(MARGIN, y, USABLE, tableHeaderHeight).fill(HEADER_BG);
      let cx = MARGIN;
      for (let i = 0; i < colWidths.length; i += 1) {
        const w = colWidths[i];
        doc.font("Helvetica-Bold").fontSize(6.8).fillColor("#ffffff");
        const lines = headers[i];
        const lineHeight = 8.2;
        const totalHeight = lines.length * lineHeight;
        let ty = y + (tableHeaderHeight - totalHeight) / 2 + 0.5;
        for (const line of lines) {
          doc.text(line, cx + 2, ty, { width: w - 4, align: "center", lineBreak: false });
          ty += lineHeight;
        }
        if (i > 0) {
          doc.moveTo(cx, y).lineTo(cx, y + tableHeaderHeight).lineWidth(0.4).strokeColor("#475569").stroke();
        }
        cx += w;
      }
      doc.rect(MARGIN, y, USABLE, tableHeaderHeight).lineWidth(0.8).strokeColor(HEADER_BG).stroke();
      y += tableHeaderHeight;
    };

    const drawContinuationHeader = () => {
      doc
        .font("Helvetica-Bold")
        .fontSize(9)
        .fillColor(INK)
        .text(`${(settings.companyName || "SRI AMMAN TRADERS").toUpperCase()} — TAX INVOICE`, MARGIN, 24, {
          width: USABLE * 0.7,
          align: "left",
        });
      doc
        .font("Helvetica")
        .fontSize(7.5)
        .fillColor(MUTED)
        .text(`Invoice No: ${invoiceNo}  |  Continued`, MARGIN, 24, { width: USABLE, align: "right" });
      y = 42;
      drawTableHeader();
    };

    drawTableHeader();

    const items = invoice.items;
    for (let index = 0; index < items.length; index += 1) {
      const item = items[index];
      const description = item.description;
      doc.font("Helvetica").fontSize(7.3);
      const descHeight = doc.heightOfString(description, { width: colWidths[1] - 6, lineGap: 0.5 });
      const rowHeight = Math.max(19, descHeight + 7);

      if (y + rowHeight > PAGE_HEIGHT - 58) {
        doc.addPage({ size: "A4", margin: 0 });
        drawContinuationHeader();
      }

      if (index % 2 === 1) {
        doc.rect(MARGIN, y, USABLE, rowHeight).fill(ZEBRA_BG);
      }

      const qty = decNum(item.quantity);
      const rate = decNum(item.unitPrice);
      const taxable = decNum(item.taxableAmount);
      const cgst = decNum(item.cgstAmount);
      const sgst = decNum(item.sgstAmount);
      const igst = decNum(item.igstAmount);
      const gstPct = decNum(item.gstPercentage);

      let cx = MARGIN;
      const cells: Array<{ text: string; align: "left" | "center" | "right"; font?: string; color?: string }> = [
        { text: String(index + 1), align: "center" },
        { text: description, align: "left" },
        { text: item.hsnCode || "-", align: "center" },
        { text: qtyText(qty), align: "right" },
        { text: item.unit, align: "center" },
        { text: money(rate), align: "right" },
        { text: money(taxable), align: "right" },
        { text: gstPct.toFixed(gstPct % 1 === 0 ? 0 : 2) + "%", align: "center" },
        { text: money(cgst), align: "right" },
        { text: money(sgst), align: "right" },
        { text: money(igst), align: "right" },
      ];

      for (let c = 0; c < cells.length; c += 1) {
        const w = colWidths[c];
        const cell = cells[c];
        if (c === 1) {
          doc.font(cell.font ?? "Helvetica").fontSize(7.3).fillColor(cell.color ?? INK);
          doc.text(cell.text, cx + 3, y + 3.5, { width: w - 6, lineGap: 0.5 });
        } else {
          leftMiddleText(doc, cell.text, cx, y, w, rowHeight, cell.font ?? "Helvetica", 7.3, cell.color ?? INK, cell.align);
        }
        cx += w;
      }

      doc.rect(MARGIN, y, USABLE, rowHeight).lineWidth(0.5).strokeColor(LIGHT_LINE).stroke();
      // redraw vertical separators lightly
      let sx = MARGIN;
      for (let c = 0; c < colWidths.length - 1; c += 1) {
        sx += colWidths[c];
        doc.moveTo(sx, y).lineTo(sx, y + rowHeight).lineWidth(0.35).strokeColor(LIGHT_LINE).stroke();
      }
      y += rowHeight;
    }

    // ── Totals, words, bank details & signature ────────────────
    const totalsBoxWidth = 228;
    const totalsBoxHeight = 100;
    const wordsBoxWidth = USABLE - totalsBoxWidth - 8;
    const closingBlockNeeded = 12 + totalsBoxHeight + 14 + 116;

    if (y + closingBlockNeeded > PAGE_HEIGHT - 46) {
      doc.addPage({ size: "A4", margin: 0 });
      drawContinuationHeader();
    }
    y += 10;

    // Amount in words box
    const wordsX = MARGIN;
    const totalX = MARGIN + USABLE - totalsBoxWidth;
    doc.rect(wordsX, y, wordsBoxWidth, totalsBoxHeight).lineWidth(0.8).strokeColor(BORDER).stroke();
    doc.rect(totalX, y, totalsBoxWidth, totalsBoxHeight).lineWidth(0.8).strokeColor(BORDER).stroke();

    doc
      .font("Helvetica-Bold")
      .fontSize(7)
      .fillColor(MUTED)
      .text("AMOUNT IN WORDS", wordsX + 7, y + 7, { width: wordsBoxWidth - 14 });
    const words = amountInWords(Math.round(decNum(invoice.grandTotal) * 100) / 100);
    doc.font("Helvetica-Bold").fontSize(9).fillColor(INK);
    doc.text(words, wordsX + 7, y + 19, { width: wordsBoxWidth - 14, lineGap: 1.5 });
    const paid = decNum(invoice.paidAmount);
    const outstanding = decNum(invoice.outstandingAmount);
    if (!isDraft && !isCancelled && paid > 0) {
      doc.font("Helvetica").fontSize(7.5).fillColor(MUTED);
      doc.text(
        `Amount received: Rs. ${money(paid)}   |   Balance due: Rs. ${money(outstanding)}`,
        wordsX + 7,
        y + totalsBoxHeight - 17,
        { width: wordsBoxWidth - 14, lineBreak: false },
      );
    } else if (isDraft) {
      doc.font("Helvetica").fontSize(7.5).fillColor(MUTED);
      doc.text("Draft preview — stock is not reserved and no invoice number is assigned until finalization.", wordsX + 7, y + totalsBoxHeight - 20, {
        width: wordsBoxWidth - 14,
      });
    }

    const totalRows: Array<[string, string, boolean]> = [
      ["Taxable Value", `Rs. ${money(decNum(invoice.taxableAmount))}`, false],
      ["CGST", `Rs. ${money(decNum(invoice.cgstAmount))}`, false],
      ["SGST", `Rs. ${money(decNum(invoice.sgstAmount))}`, false],
      ["IGST", `Rs. ${money(decNum(invoice.igstAmount))}`, false],
      ["Grand Total", `Rs. ${money(decNum(invoice.grandTotal))}`, true],
    ];
    let ty = y;
    for (let i = 0; i < totalRows.length; i += 1) {
      const [label, value, isGrand] = totalRows[i];
      const rowH = isGrand ? 24 : 17;
      if (isGrand) {
        doc.rect(totalX, ty, totalsBoxWidth, rowH).fill(HEADER_BG);
      }
      const color = isGrand ? "#ffffff" : INK;
      doc
        .font(isGrand ? "Helvetica-Bold" : "Helvetica")
        .fontSize(isGrand ? 8.8 : 8)
        .fillColor(color)
        .text(label, totalX + 8, ty + (isGrand ? 7.5 : 4.5), { width: 90, lineBreak: false });
      doc
        .font("Helvetica-Bold")
        .fontSize(isGrand ? 9 : 8)
        .fillColor(color)
        .text(value, totalX + 90, ty + (isGrand ? 7.5 : 4.5), { width: totalsBoxWidth - 98, align: "right", lineBreak: false });
      ty += rowH;
    }
    doc.rect(totalX, y, totalsBoxWidth, totalsBoxHeight).lineWidth(0.8).strokeColor(BORDER).stroke();

    y += totalsBoxHeight + 12;

    // Bank details + terms on the left, signature block on the right
    const signatureW = 178;
    const leftBlockW = USABLE - signatureW - 14;
    const sigX = MARGIN + USABLE - signatureW;
    let leftY = y;

    const bankParts = [
      settings.bankName ? `Bank: ${settings.bankName}` : null,
      settings.bankAccountNumber ? `A/c No: ${settings.bankAccountNumber}` : null,
      settings.bankIfsc ? `IFSC: ${settings.bankIfsc}` : null,
      settings.bankBranch ? `Branch: ${settings.bankBranch}` : null,
    ].filter(Boolean) as string[];
    if (bankParts.length > 0) {
      doc.font("Helvetica-Bold").fontSize(7).fillColor(MUTED).text("BANK DETAILS", MARGIN, leftY, { width: leftBlockW });
      leftY += 10;
      doc.font("Helvetica").fontSize(7.6).fillColor(INK).text(bankParts.join("   |   "), MARGIN, leftY, { width: leftBlockW, lineGap: 1 });
      leftY = doc.y + 7;
    }

    if (settings.termsAndConditions) {
      doc.font("Helvetica-Bold").fontSize(7).fillColor(MUTED).text("TERMS & CONDITIONS", MARGIN, leftY, { width: leftBlockW });
      leftY += 10;
      doc.font("Helvetica").fontSize(6.9).fillColor(MUTED).text(settings.termsAndConditions, MARGIN, leftY, {
        width: leftBlockW,
        lineGap: 1.5,
        height: 54,
        ellipsis: true,
      });
      leftY = doc.y + 6;
    }

    const jurisdiction = settings.city || settings.state || "";
    doc
      .font("Helvetica")
      .fontSize(6.8)
      .fillColor(MUTED)
      .text(
        `Subject to ${jurisdiction ? `${jurisdiction} ` : ""}jurisdiction.  E. & O.E.`,
        MARGIN,
        Math.max(leftY, y + 60),
        { width: leftBlockW },
      );

    // Signature block
    doc
      .font("Helvetica-Bold")
      .fontSize(8.5)
      .fillColor(INK)
      .text(`For ${(settings.companyName || "SRI AMMAN TRADERS").toUpperCase()}`, sigX, y, {
        width: signatureW,
        align: "right",
      });
    const signLineY = y + 46;
    doc.moveTo(sigX + 10, signLineY).lineTo(sigX + signatureW, signLineY).lineWidth(0.6).strokeColor(BORDER).stroke();
    doc
      .font("Helvetica")
      .fontSize(7.8)
      .fillColor(INK)
      .text("Authorised Signatory", sigX, signLineY + 4, { width: signatureW, align: "right" });
    if (settings.signatureName) {
      doc
        .font("Helvetica")
        .fontSize(7)
        .fillColor(MUTED)
        .text(settings.signatureName, sigX, signLineY + 14, { width: signatureW, align: "right" });
    }

    // ── Watermark + page footers on every buffered page ────────
    const pageRange = doc.bufferedPageRange();
    const totalPages = pageRange.count;
    for (let i = pageRange.start; i < pageRange.start + pageRange.count; i += 1) {
      doc.switchToPage(i);

      if (isDraft || isCancelled) {
        doc.save();
        doc.translate(PAGE_WIDTH / 2, PAGE_HEIGHT / 2);
        doc.rotate(-32);
        doc.font("Helvetica-Bold").fontSize(92).fillColor(isCancelled ? "#b91c1c" : "#475569").opacity(0.11);
        doc.text(isCancelled ? "CANCELLED" : "DRAFT", -240, -36, { width: 480, align: "center", lineBreak: false });
        doc.restore();
        doc.opacity(1);
      }

      const footerY = PAGE_HEIGHT - 28;
      doc.moveTo(MARGIN, footerY).lineTo(MARGIN + USABLE, footerY).lineWidth(0.5).strokeColor(LIGHT_LINE).stroke();
      doc
        .font("Helvetica")
        .fontSize(6.6)
        .fillColor(MUTED)
        .text("This is a computer-generated tax invoice.", MARGIN, footerY + 5, {
          width: USABLE * 0.6,
          align: "left",
          lineBreak: false,
        });
      doc
        .font("Helvetica")
        .fontSize(6.6)
        .fillColor(MUTED)
        .text(`Page ${i - pageRange.start + 1} of ${totalPages}`, MARGIN, footerY + 5, {
          width: USABLE,
          align: "right",
          lineBreak: false,
        });
    }

    doc.end();
  });
}

export function pdfFileName(invoice: Pick<Invoice, "invoiceNumber" | "status" | "invoiceDate">): string {
  if (invoice.invoiceNumber) return `${invoice.invoiceNumber.replace(/[^A-Za-z0-9-_]+/g, "-")}.pdf`;
  return `DRAFT-${formatDateInput(invoice.invoiceDate)}.pdf`;
}

// ─────────────────────────────────────────────────────────────
// Financial report PDF
// ─────────────────────────────────────────────────────────────

type ReportPdfInput = {
  from: string;
  to: string;
  pnl: {
    revenue: number;
    cgst: number;
    sgst: number;
    igst: number;
    gstCollected: number;
    totalSales: number;
    cogs: number;
    grossProfit: number;
    grossMarginPercent: number;
    expensesByCategory: Array<{ category: string; amount: number }>;
    totalExpenses: number;
    netProfit: number;
    netMarginPercent: number;
    collections: number;
    purchases: number;
    invoiceCount: number;
  };
  monthly: Array<{ label: string; revenue: number; collections: number; grossProfit: number | null; expenses?: number | null; netProfit?: number | null }>;
  receivablesTotal: number;
  gstSummary: Array<{ rate: number; taxableValue: number; cgst: number; sgst: number; igst: number; tax: number }>;
  topCustomers: Array<{ name: string; revenue: number; outstanding: number }>;
  topMaterials: Array<{ name: string; unit: string; quantity: number; revenue: number; profit: number }>;
  paymentsTotalByMethod: Array<{ method: string; amount: number }>;
};

function prettyDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, d)),
  );
}

export async function buildReportPdf(report: ReportPdfInput, companyName: string): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    const doc = new PDFDocument({
      size: "A4",
      margin: 0,
      bufferPages: true,
      info: {
        Title: `Financial Report ${report.from} to ${report.to}`,
        Author: companyName,
        Subject: "Financial Report",
        Creator: "Sri Amman Traders ERP",
      },
    });
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const bottom = PAGE_HEIGHT - 50;
    const periodLabel = `${prettyDate(report.from)} to ${prettyDate(report.to)}`;
    let y = 36;

    const drawContinuation = () => {
      doc.font("Helvetica-Bold").fontSize(9.5).fillColor(INK);
      doc.text((companyName || "SRI AMMAN TRADERS").toUpperCase(), MARGIN, 24, { width: USABLE * 0.65, lineBreak: false });
      doc.font("Helvetica").fontSize(7.5).fillColor(MUTED);
      doc.text(`Financial Report · ${periodLabel}`, MARGIN, 24, { width: USABLE, align: "right", lineBreak: false });
      doc.moveTo(MARGIN, 38).lineTo(MARGIN + USABLE, 38).lineWidth(0.6).strokeColor(LIGHT_LINE).stroke();
      y = 46;
    };

    const ensure = (needed: number) => {
      if (y + needed > bottom) {
        doc.addPage({ size: "A4", margin: 0 });
        drawContinuation();
      }
    };

    const sectionTitle = (title: string) => {
      ensure(30);
      y += 8;
      doc.rect(MARGIN, y, 3, 11).fill(HEADER_BG);
      doc.font("Helvetica-Bold").fontSize(10).fillColor(INK).text(title.toUpperCase(), MARGIN + 8, y + 1, { width: USABLE - 8 });
      y += 17;
    };

    type Col = { label: string; width: number; align?: "left" | "right" | "center" };
    const drawTableHeader = (cols: Col[], bg = HEADER_BG) => {
      const h = 20;
      doc.rect(MARGIN, y, USABLE, h).fill(bg);
      let cx = MARGIN;
      for (const col of cols) {
        doc.font("Helvetica-Bold").fontSize(7.2).fillColor("#ffffff");
        const align = col.align ?? "left";
        const pad = align === "right" ? 6 : 4;
        doc.text(col.label.toUpperCase(), cx + pad, y + 6.5, {
          width: col.width - pad - 4,
          align,
          lineBreak: false,
          ellipsis: true,
        });
        cx += col.width;
      }
      y += h;
    };

    const drawRow = (
      cols: Col[],
      values: Array<string | number>,
      opts: { bold?: boolean; money?: boolean[]; shade?: boolean; color?: string; height?: number } = {},
    ) => {
      const h = opts.height ?? 16;
      ensure(h);
      if (opts.shade) doc.rect(MARGIN, y, USABLE, h).fill(SOFT_BG);
      let cx = MARGIN;
      cols.forEach((col, i) => {
        const raw = values[i];
        const isNum = typeof raw === "number";
        const text = isNum && opts.money?.[i] ? money(raw) : String(raw ?? "");
        const align = isNum && opts.money?.[i] ? "right" : col.align ?? "left";
        doc
          .font(opts.bold ? "Helvetica-Bold" : "Helvetica")
          .fontSize(7.8)
          .fillColor(opts.color ?? INK);
        const pad = align === "right" ? 6 : 4;
        doc.text(text, cx + pad, y + 4.2, {
          width: col.width - pad - 4,
          align,
          lineBreak: false,
          ellipsis: true,
        });
        cx += col.width;
      });
      doc.moveTo(MARGIN, y + h).lineTo(MARGIN + USABLE, y + h).lineWidth(0.4).strokeColor(LIGHT_LINE).stroke();
      y += h;
    };

    // ── Header ────────────────────────────────────────────────
    doc.font("Helvetica-Bold").fontSize(17).fillColor(INK);
    doc.text((companyName || "SRI AMMAN TRADERS").toUpperCase(), MARGIN, y, { width: USABLE, align: "center" });
    y = doc.y + 3;
    doc.font("Helvetica-Bold").fontSize(10.5).fillColor("#b45309");
    doc.text("FINANCIAL REPORT", MARGIN, y, { width: USABLE, align: "center" });
    y = doc.y + 2;
    doc.font("Helvetica").fontSize(8).fillColor(MUTED);
    doc.text(`Period: ${periodLabel}   |   All amounts in Indian Rupees (INR)   |   Sales, GST, collections and profit are shown separately`, MARGIN, y, {
      width: USABLE,
      align: "center",
    });
    y = doc.y + 8;

    // ── KPI cards ─────────────────────────────────────────────
    const pnl = report.pnl;
    const cards: Array<{ label: string; value: string; tone?: "good" | "warn" | "plain"; hint: string }> = [
      { label: "Sales Revenue (excl. GST)", value: `Rs. ${money(pnl.revenue)}`, hint: `${pnl.invoiceCount} finalized invoice${pnl.invoiceCount === 1 ? "" : "s"}` },
      { label: "Collections (Receipts)", value: `Rs. ${money(pnl.collections)}`, hint: "Customer payments received" },
      { label: "Outstanding Receivables", value: `Rs. ${money(report.receivablesTotal)}`, hint: "As of report generation", tone: report.receivablesTotal > 0 ? "warn" : "plain" },
      { label: "GST Collected", value: `Rs. ${money(pnl.gstCollected)}`, hint: "CGST + SGST + IGST (liability)" },
      { label: "Cost of Goods Sold", value: `Rs. ${money(pnl.cogs)}`, hint: "Cost snapshot at finalization" },
      { label: "Gross Profit", value: `Rs. ${money(pnl.grossProfit)}`, hint: `Margin ${pnl.grossMarginPercent.toFixed(2)}%`, tone: "good" },
      { label: "Operating Expenses", value: `Rs. ${money(pnl.totalExpenses)}`, hint: "Recorded expenses in period" },
      { label: "Net Profit", value: `Rs. ${money(pnl.netProfit)}`, hint: `Margin ${pnl.netMarginPercent.toFixed(2)}%`, tone: "good" },
    ];
    const cardGap = 7;
    const cardW = (USABLE - cardGap * 3) / 4;
    const cardH = 44;
    for (let row = 0; row < 2; row += 1) {
      ensure(cardH + 8);
      for (let colIdx = 0; colIdx < 4; colIdx += 1) {
        const card = cards[row * 4 + colIdx];
        const x = MARGIN + colIdx * (cardW + cardGap);
        doc.rect(x, y, cardW, cardH).lineWidth(0.6).strokeColor(BORDER).stroke();
        doc.rect(x, y, cardW, 2.2).fill(card.tone === "warn" ? "#b45309" : row === 0 ? HEADER_BG : "#0f766e");
        doc.font("Helvetica").fontSize(6.4).fillColor(MUTED).text(card.label.toUpperCase(), x + 7, y + 8, { width: cardW - 14, lineBreak: false, ellipsis: true });
        doc.font("Helvetica-Bold").fontSize(10.5).fillColor(INK).text(card.value, x + 7, y + 18, { width: cardW - 14, lineBreak: false });
        doc.font("Helvetica").fontSize(6.2).fillColor(MUTED).text(card.hint, x + 7, y + 32.5, { width: cardW - 14, lineBreak: false, ellipsis: true });
      }
      y += cardH + 8;
    }

    // ── Profit & Loss ─────────────────────────────────────────
    sectionTitle("Profit & Loss Statement");
    const plCols: Col[] = [
      { label: "Particulars", width: Math.round(USABLE * 0.34) },
      { label: "Amount (Rs.)", width: Math.round(USABLE * 0.17), align: "right" },
      { label: "Basis / Notes", width: USABLE - Math.round(USABLE * 0.34) - Math.round(USABLE * 0.17) },
    ];
    const plRows: Array<{ label: string; value: number | string; note?: string; bold?: boolean; shade?: boolean }> = [
      { label: "Sales Revenue (excluding GST)", value: pnl.revenue, note: "Taxable value of finalized invoices", bold: true },
      { label: "CGST Collected", value: pnl.cgst, note: "Liability — not revenue" },
      { label: "SGST Collected", value: pnl.sgst, note: "Liability — not revenue" },
      { label: "IGST Collected", value: pnl.igst, note: "Liability — not revenue" },
      { label: "GST Collected (Total)", value: pnl.gstCollected, note: "Owed to government — not revenue", bold: true },
      { label: "Total Sales (including GST)", value: pnl.totalSales, note: "Revenue + GST collected", bold: true },
      { label: "Cost of Goods Sold", value: pnl.cogs, note: "Purchase cost snapshot at invoice finalization", bold: true },
      { label: "Gross Profit", value: pnl.grossProfit, note: "Sales revenue − COGS", bold: true, shade: true },
      { label: "Gross Margin %", value: `${pnl.grossMarginPercent.toFixed(2)}%`, note: "Gross profit ÷ sales revenue" },
      { label: "Operating Expenses", value: "", note: "By category" },
      ...pnl.expensesByCategory.map((e) => ({ label: `   ${e.category}`, value: e.amount as number | string, note: "" })),
      { label: "Total Operating Expenses", value: pnl.totalExpenses, note: "Excludes GST on sales", bold: true },
      { label: "Net Profit", value: pnl.netProfit, note: "Gross profit − operating expenses", bold: true, shade: true },
      { label: "Net Margin %", value: `${pnl.netMarginPercent.toFixed(2)}%`, note: "Net profit ÷ sales revenue" },
    ];
    ensure(24);
    drawTableHeader(plCols);
    plRows.forEach((r) => {
      drawRow(
        plCols,
        [r.label, typeof r.value === "number" ? r.value : r.value, r.note ?? ""],
        { bold: r.bold, money: [false, true, false], shade: r.shade },
      );
    });
    drawRow(plCols, ["Collections in period (customer receipts)", pnl.collections, "Cash / bank / UPI receipts incl. advances"], { money: [false, true, false] });
    drawRow(plCols, ["Purchases recorded in period", pnl.purchases, "Gross purchase value incl. input GST"], { money: [false, true, false] });

    // ── Monthly ───────────────────────────────────────────────
    if (report.monthly.length > 0) {
      sectionTitle("Monthly Performance");
      const mCols: Col[] = [
        { label: "Month", width: Math.round(USABLE * 0.14) },
        { label: "Revenue (excl. GST)", width: Math.round(USABLE * 0.172), align: "right" },
        { label: "Collections", width: Math.round(USABLE * 0.172), align: "right" },
        { label: "Gross Profit", width: Math.round(USABLE * 0.172), align: "right" },
        { label: "Expenses", width: Math.round(USABLE * 0.172), align: "right" },
        { label: "Net Profit", width: USABLE - Math.round(USABLE * 0.14) - Math.round(USABLE * 0.172) * 4, align: "right" },
      ];
      const drawMonthlyHeader = () => drawTableHeader(mCols);
      drawMonthlyHeader();
      report.monthly.forEach((m, idx) => {
        if (y + 16 > bottom) {
          doc.addPage({ size: "A4", margin: 0 });
          drawContinuation();
          drawMonthlyHeader();
        }
        drawRow(
          mCols,
          [
            m.label,
            m.revenue,
            m.collections,
            m.grossProfit ?? 0,
            m.expenses ?? 0,
            m.netProfit ?? 0,
          ],
          { money: [false, true, true, true, true, true], shade: idx % 2 === 1 },
        );
      });
    }

    // ── GST summary ───────────────────────────────────────────
    sectionTitle("GST Summary (Outward Supplies)");
    const gstCols: Col[] = [
      { label: "GST Rate", width: Math.round(USABLE * 0.12), align: "center" },
      { label: "Taxable Value", width: Math.round(USABLE * 0.2), align: "right" },
      { label: "CGST", width: Math.round(USABLE * 0.17), align: "right" },
      { label: "SGST", width: Math.round(USABLE * 0.17), align: "right" },
      { label: "IGST", width: Math.round(USABLE * 0.17), align: "right" },
      { label: "Total Tax", width: USABLE - Math.round(USABLE * 0.12) - Math.round(USABLE * 0.2) - Math.round(USABLE * 0.17) * 3, align: "right" },
    ];
    ensure(40);
    drawTableHeader(gstCols);
    if (report.gstSummary.length === 0) {
      drawRow(gstCols, ["—", "No taxable sales in this period", "", "", "", ""], {});
    } else {
      report.gstSummary.forEach((g, idx) => {
        drawRow(
          gstCols,
          [`${g.rate.toFixed(g.rate % 1 === 0 ? 0 : 2)}%`, g.taxableValue, g.cgst, g.sgst, g.igst, g.tax],
          { money: [false, true, true, true, true, true], shade: idx % 2 === 1 },
        );
      });
      const totals = report.gstSummary.reduce(
        (acc, g) => ({
          taxable: acc.taxable + g.taxableValue,
          cgst: acc.cgst + g.cgst,
          sgst: acc.sgst + g.sgst,
          igst: acc.igst + g.igst,
          tax: acc.tax + g.tax,
        }),
        { taxable: 0, cgst: 0, sgst: 0, igst: 0, tax: 0 },
      );
      drawRow(gstCols, ["Total", totals.taxable, totals.cgst, totals.sgst, totals.igst, totals.tax], {
        bold: true,
        money: [false, true, true, true, true, true],
        shade: true,
      });
    }

    // ── Top customers & materials ─────────────────────────────
    if (report.topCustomers.length > 0) {
      sectionTitle("Top Customers by Revenue");
      const cCols: Col[] = [
        { label: "Customer", width: Math.round(USABLE * 0.56) },
        { label: "Revenue (excl. GST)", width: Math.round(USABLE * 0.22), align: "right" },
        { label: "Outstanding (current)", width: USABLE - Math.round(USABLE * 0.56) - Math.round(USABLE * 0.22), align: "right" },
      ];
      ensure(40);
      drawTableHeader(cCols);
      report.topCustomers.forEach((c, idx) => {
        drawRow(cCols, [c.name, c.revenue, c.outstanding], { money: [false, true, true], shade: idx % 2 === 1 });
      });
    }

    if (report.topMaterials.length > 0) {
      sectionTitle("Top Materials by Revenue");
      const matCols: Col[] = [
        { label: "Material", width: Math.round(USABLE * 0.4) },
        { label: "Unit", width: Math.round(USABLE * 0.08), align: "center" },
        { label: "Quantity", width: Math.round(USABLE * 0.13), align: "right" },
        { label: "Revenue", width: Math.round(USABLE * 0.19), align: "right" },
        { label: "Gross Profit", width: USABLE - Math.round(USABLE * 0.4) - Math.round(USABLE * 0.08) - Math.round(USABLE * 0.13) - Math.round(USABLE * 0.19), align: "right" },
      ];
      ensure(40);
      drawTableHeader(matCols);
      report.topMaterials.forEach((m, idx) => {
        drawRow(matCols, [m.name, m.unit, m.quantity.toLocaleString("en-IN"), m.revenue, m.profit], {
          money: [false, false, false, true, true],
          shade: idx % 2 === 1,
        });
      });
    }

    if (report.paymentsTotalByMethod.length > 0) {
      sectionTitle("Collections by Payment Method");
      const payCols: Col[] = [
        { label: "Payment Method", width: Math.round(USABLE * 0.6) },
        { label: "Amount (Rs.)", width: Math.round(USABLE * 0.4), align: "right" },
      ];
      ensure(40);
      drawTableHeader(payCols);
      report.paymentsTotalByMethod.forEach((p, idx) => {
        drawRow(payCols, [p.method, p.amount], { money: [false, true], shade: idx % 2 === 1 });
      });
    }

    // ── Footnote + page footers ───────────────────────────────
    ensure(26);
    y += 10;
    doc
      .font("Helvetica")
      .fontSize(6.8)
      .fillColor(MUTED)
      .text(
        "Basis of preparation: revenue is recognised on finalized invoices (net of discounts, excluding GST). Cancelled invoices are excluded. COGS uses the purchase price snapshot captured at finalization. Collections reflect actual receipts in the period and may differ from revenue. Outstanding receivables are shown as of report generation.",
        MARGIN,
        y,
        { width: USABLE, lineGap: 1.5 },
      );

    const footerRange = doc.bufferedPageRange();
    const totalPages = footerRange.count;
    for (let i = footerRange.start; i < footerRange.start + footerRange.count; i += 1) {
      doc.switchToPage(i);
      const footerY = PAGE_HEIGHT - 28;
      doc.moveTo(MARGIN, footerY).lineTo(MARGIN + USABLE, footerY).lineWidth(0.5).strokeColor(LIGHT_LINE).stroke();
      doc.font("Helvetica").fontSize(6.6).fillColor(MUTED);
      doc.text(`${(companyName || "SRI AMMAN TRADERS").toUpperCase()} — Financial Report (${periodLabel})`, MARGIN, footerY + 5, {
        width: USABLE * 0.75,
        align: "left",
        lineBreak: false,
      });
      doc.text(`Page ${i - footerRange.start + 1} of ${totalPages}`, MARGIN, footerY + 5, {
        width: USABLE,
        align: "right",
        lineBreak: false,
      });
    }

    doc.end();
  });
}
