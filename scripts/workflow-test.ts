/**
 * End-to-end workflow test against a real PostgreSQL database.
 *
 * WARNING: this script WIPES the target database (all application tables are
 * truncated) and creates throwaway test accounts and business records. Run it
 * only against a dedicated development/test database, never production.
 *
 * Usage: npm run test:workflow   (loads .env.local)
 */
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import ExcelJS from "exceljs";
import { ZodError } from "zod";
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/lib/api";
import { addDays, formatDateInput, getFinancialYear, todayDate } from "@/lib/dates";
import { permissionSetFor, type PermissionSet } from "@/lib/permissions";
import { createInitialOwner, OwnerSetupError } from "@/lib/owner-setup";
import {
  getDefaultWarehouse,
  getSettings,
  toSettingsDTO,
  updateSettings,
  createWarehouse,
  listWarehouses,
} from "@/services/settings.service";
import {
  createEmployee,
  listEmployees,
  updateEmployee,
} from "@/services/user.service";
import { createSupplier, listSuppliers, updateSupplier } from "@/services/suppliers.service";
import {
  createCustomer,
  getCustomerDetail,
  listCustomers,
  updateCustomer,
} from "@/services/customers.service";
import {
  createMaterial,
  getMaterialDTO,
  listMaterials,
  listPriceHistory,
  redactMaterialDTO,
  updateMaterial,
} from "@/services/materials.service";
import {
  addCustomerPrice,
  deleteCustomerPrice,
  updateMaterialPrice,
} from "@/services/pricing.service";
import { cancelPurchase, createPurchase, listPurchases } from "@/services/purchase.service";
import {
  adjustStock,
  listStockMovements,
  listStockRows,
} from "@/services/inventory.service";
import {
  cancelInvoice,
  createInvoice,
  deleteDraftInvoice,
  finalizeInvoice,
  getBillingCatalog,
  getInvoiceDTO,
  getInvoiceForPdf,
  listInvoices,
  updateDraftInvoice,
} from "@/services/billing.service";
import {
  listOutstandingInvoicesForCustomer,
  listPayments,
  recordPayment,
} from "@/services/payment.service";
import { createExpense, deleteExpense, listExpenses } from "@/services/expense.service";
import {
  defaultReportRange,
  getDashboardData,
  getProfitAndLoss,
  getReportData,
} from "@/services/reports.service";
import { buildFullReportWorkbook, buildInvoicesWorkbook, buildPaymentsWorkbook, buildStockWorkbook } from "@/lib/excel";
import { buildInvoicePdf, buildReportPdf, type InvoicePdfData } from "@/lib/pdf";
import { downloadPrivateFile, uploadPrivateFile } from "@/lib/storage";

type Actor = { id: string; role: "OWNER" | "EMPLOYEE"; permissions: PermissionSet };

let passed = 0;
let section = "";

function heading(title: string) {
  section = title;
  console.log(`\n── ${title} ──`);
}

function check(condition: unknown, label: string): void {
  if (!condition) {
    throw new Error(`[${section}] Assertion failed: ${label}`);
  }
  passed += 1;
  console.log(`  ✓ ${label}`);
}

function checkEqual<T>(actual: T, expected: T, label: string): void {
  if (actual !== expected) {
    throw new Error(`[${section}] ${label}: expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
  }
  passed += 1;
  console.log(`  ✓ ${label} (${JSON.stringify(actual)})`);
}

function checkClose(actual: number, expected: number, label: string): void {
  if (Math.abs(actual - expected) > 0.005) {
    throw new Error(`[${section}] ${label}: expected ${expected}, received ${actual}`);
  }
  passed += 1;
  console.log(`  ✓ ${label} (${actual})`);
}

async function expectApiError(fn: () => Promise<unknown>, status: number, label: string, messagePart?: RegExp): Promise<ApiError> {
  try {
    await fn();
  } catch (error) {
    if (error instanceof ZodError && status === 422) {
      passed += 1;
      console.log(`  ✓ ${label} → 422: ${error.issues[0]?.message ?? "Validation failed."}`);
      return new ApiError(422, error.issues[0]?.message ?? "Validation failed.");
    }
    if (!(error instanceof ApiError)) {
      throw new Error(`[${section}] ${label}: expected ApiError(${status}), got ${(error as Error)?.name}: ${(error as Error)?.message}`);
    }
    if (error.status !== status) {
      throw new Error(`[${section}] ${label}: expected status ${status}, got ${error.status} — ${error.message}`);
    }
    if (messagePart && !messagePart.test(error.message)) {
      throw new Error(`[${section}] ${label}: message ${JSON.stringify(error.message)} did not match ${messagePart}`);
    }
    passed += 1;
    console.log(`  ✓ ${label} → ${error.status}: ${error.message.slice(0, 90)}`);
    return error;
  }
  throw new Error(`[${section}] ${label}: expected ApiError(${status}) but call succeeded`);
}

async function expectThrow(fn: () => Promise<unknown>, nameOrPattern: string | RegExp, label: string): Promise<void> {
  try {
    await fn();
  } catch (error) {
    const err = error as Error;
    const ok = typeof nameOrPattern === "string" ? err.name === nameOrPattern : nameOrPattern.test(`${err.name}: ${err.message}`);
    if (!ok) {
      throw new Error(`[${section}] ${label}: unexpected error ${err.name}: ${err.message}`);
    }
    passed += 1;
    console.log(`  ✓ ${label} → ${err.name}`);
    return;
  }
  throw new Error(`[${section}] ${label}: expected an error but call succeeded`);
}

function stockOf(rows: Awaited<ReturnType<typeof listStockRows>>, materialId: string) {
  const row = rows.find((r) => r.materialId === materialId);
  if (!row) throw new Error(`Material ${materialId} missing from stock rows`);
  return row;
}

async function wipeDatabase() {
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      payment_allocations, payments, invoice_items, invoices, invoice_sequences,
      stock_movements, stock_balances, purchase_items, purchases, expenses,
      customer_prices, price_history, material_prices, materials,
      customers, suppliers, warehouses, company_settings, audit_logs, sessions,
      employee_permissions, users
    RESTART IDENTITY CASCADE
  `);
}

async function main() {
  const today = todayDate();
  const todayStr = formatDateInput(today);
  const futureDate = addDays(today, 10);
  const futureStr = formatDateInput(futureDate);
  const month = today.getUTCMonth() + 1;
  const year = today.getUTCFullYear();
  const nextFyStartYear = month >= 4 ? year + 1 : year;
  const nextFyDate = new Date(Date.UTC(nextFyStartYear, 3, 5));
  const nextFyStr = formatDateInput(nextFyDate);
  const nextFy = getFinancialYear(nextFyDate, 4);
  const artifactsDir = path.join(process.cwd(), "test-output");

  heading("0. Reset database, settings & default warehouse");
  await wipeDatabase();
  const settings = await getSettings();
  const fy = getFinancialYear(today, settings.fyStartMonth);
  const defaultWh = await getDefaultWarehouse();
  checkEqual(settings.companyName, "SRI AMMAN TRADERS", "default company name");
  checkEqual(defaultWh.name, "Main Warehouse", "default warehouse created");
  checkEqual(defaultWh.isDefault, true, "default warehouse flagged default");

  heading("1. Bootstrap owner (CLI-only, single owner)");
  const owner = await createInitialOwner({
    name: "Test Owner",
    email: "owner@test.local",
    password: "Owner#Password123",
  });
  checkEqual(owner.role, "OWNER", "owner role");
  const ownerActor: Actor = { id: owner.id, role: "OWNER", permissions: permissionSetFor("OWNER", null) };
  await expectThrow(
    () => createInitialOwner({ name: "Second Owner", email: "owner2@test.local", password: "Owner#Password456" }),
    "OwnerSetupError",
    "second owner creation is refused",
  );
  await expectThrow(
    () => createInitialOwner({ name: "Weak", email: "weak@test.local", password: "weak" }),
    "OwnerSetupError",
    "weak owner password rejected",
  );

  heading("2. Employees & permission defaults");
  const emp1 = await createEmployee(ownerActor, {
    name: "Billing Employee",
    email: "billing@test.local",
    password: "Employee#Pass123",
  });
  const emp1Actor: Actor = { id: emp1.id, role: "EMPLOYEE", permissions: emp1.permissions };
  checkEqual(emp1.permissions.canCreateInvoice, true, "employee default: create invoices");
  checkEqual(emp1.permissions.canViewMaterials, true, "employee default: view materials");
  checkEqual(emp1.permissions.canChangePrice, false, "employee default: change price denied");
  checkEqual(emp1.permissions.canChangeGst, false, "employee default: change GST denied");
  checkEqual(emp1.permissions.canManageCustomers, true, "employee default: manage customers");
  checkEqual(emp1.permissions.canRecordPayment, true, "employee default: record payments");
  checkEqual(emp1.permissions.canViewProfit, false, "employee default: view profit denied");
  checkEqual(emp1.permissions.canManageEmployees, false, "employee default: manage employees denied");

  const emp2 = await createEmployee(ownerActor, {
    name: "Floor Supervisor",
    email: "supervisor@test.local",
    password: "Supervisor#123",
    permissions: {
      canCreateInvoice: false,
      canRecordPayment: false,
      canManageCustomers: false,
      canManageInventory: true,
      canManageExpenses: true,
      canManagePurchases: true,
      canManageSuppliers: true,
    },
  });
  const emp2Actor: Actor = { id: emp2.id, role: "EMPLOYEE", permissions: emp2.permissions };
  checkEqual(emp2.permissions.canManageInventory, true, "supervisor granted inventory");
  checkEqual(emp2.permissions.canCreateInvoice, false, "supervisor invoice creation removed");

  const emp3 = await createEmployee(ownerActor, {
    name: "Reports Viewer",
    email: "reports@test.local",
    password: "Reports#Pass123",
    permissions: {
      canCreateInvoice: false,
      canRecordPayment: false,
      canManageCustomers: false,
      canViewProfit: true,
    },
  });
  const emp3Actor: Actor = { id: emp3.id, role: "EMPLOYEE", permissions: emp3.permissions };
  checkEqual(emp3.permissions.canViewProfit, true, "reports viewer can view profit");
  await expectThrow(
    () => createEmployee(ownerActor, { name: "Weak Pass", email: "weakpass@test.local", password: "weak" }),
    /ZodError/,
    "employee weak password rejected",
  );
  await expectApiError(
    () => createEmployee(emp1Actor, { name: "X", email: "x@test.local", password: "Valid#Pass1234" }),
    403,
    "employee without permission cannot create employees",
  );

  heading("3. Suppliers, customers & master data");
  const supplierLocal = await createSupplier(ownerActor, {
    name: "Local Steel Supplier",
    phone: "9876500001",
    gstin: "33AAAAA1111A1Z5",
    state: "Tamil Nadu",
  });
  checkEqual(supplierLocal.stateCode, "33", "supplier state code derived from state name");
  const supplierOut = await createSupplier(ownerActor, {
    name: "Gujarat Polymers",
    state: "Gujarat",
  });
  checkEqual(supplierOut.stateCode, "24", "out-of-state supplier code");

  const custA = await createCustomer(emp1Actor, {
    name: "Chennai Auto Parts",
    companyName: "Chennai Auto Parts Pvt Ltd",
    phone: "9876543210",
    email: "purchase@chennaiauto.example",
    gstin: "33BBBBB2222B1Z5",
    billingAddress: "12 Mount Road, Chennai",
    state: "Tamil Nadu",
    creditLimit: 500000,
  });
  checkEqual(custA.stateCode, "33", "customer A state code");
  const custB = await createCustomer(emp1Actor, {
    name: "Mumbai Industrial Works",
    gstin: "27CCCCC3333C1Z5",
    billingAddress: "Plot 5, MIDC, Pune",
    state: "Maharashtra",
    creditLimit: 2000,
  });
  checkEqual(custB.stateCode, "27", "customer B state code");
  await expectApiError(
    () => createCustomer(emp1Actor, { name: "Bad GSTIN Customer", gstin: "NOT-A-GSTIN" }),
    422,
    "invalid GSTIN rejected",
  );

  const mat1 = await createMaterial(ownerActor, {
    code: "ms-plate-5mm",
    name: "MS Plate 5mm",
    grade: "IS 2062 E250",
    hsnCode: "72085110",
    unit: "kg",
    gstRate: 18,
    minimumStock: 100,
    initialPurchasePrice: 100,
    initialSellingPrice: 125,
    initialEffectiveFrom: todayStr,
  });
  checkEqual(mat1.code, "MS-PLATE-5MM", "material code upper-cased");
  checkEqual(mat1.sellingPrice, 125, "opening selling price");
  checkEqual(mat1.purchasePrice, 100, "opening purchase price");

  const mat2 = await createMaterial(ownerActor, {
    code: "pp-granules",
    name: "PP Granules",
    grade: "Injection Moulding",
    hsnCode: "39021000",
    unit: "kg",
    gstRate: 5,
    minimumStock: 50,
    initialPurchasePrice: 80,
    initialSellingPrice: 100,
    initialEffectiveFrom: todayStr,
  });
  checkEqual(mat2.gstRate, 5, "material GST rate");

  heading("4. Pricing permissions, scheduling & customer-specific prices");
  await expectApiError(
    () => updateMaterialPrice(emp1Actor, mat1.id, { purchasePrice: 90, sellingPrice: 120, effectiveFrom: todayStr }, null),
    403,
    "employee cannot change material price",
  );
  await expectApiError(
    () => createMaterial(emp1Actor, { code: "X1", name: "X", unit: "KG", gstRate: 18, minimumStock: 0 }),
    403,
    "employee cannot create material",
  );
  await expectApiError(
    () => addCustomerPrice(emp1Actor, custA.id, { materialId: mat1.id, agreedPrice: 118 }, null),
    403,
    "employee cannot set customer price",
  );
  await expectApiError(
    () => updateMaterialPrice(ownerActor, mat1.id, { purchasePrice: 90, sellingPrice: 120, effectiveFrom: formatDateInput(addDays(today, -1)) }, null),
    422,
    "back-dated price rejected",
  );

  const custPrice = await addCustomerPrice(ownerActor, custA.id, {
    materialId: mat1.id,
    agreedPrice: 120,
    validFrom: todayStr,
    validUntil: formatDateInput(addDays(today, 30)),
  });
  check(Boolean(custPrice.id), "customer-specific price created");

  const catalogA = await getBillingCatalog(emp1Actor, custA.id, todayStr);
  const catA_mat1 = catalogA.find((m) => m.id === mat1.id);
  checkEqual(catA_mat1?.effectivePrice, 120, "catalog uses customer price for customer A");
  checkEqual(catA_mat1?.priceSource, "CUSTOMER", "catalog price source = CUSTOMER");
  const catalogB = await getBillingCatalog(emp1Actor, custB.id, todayStr);
  const catB_mat1 = catalogB.find((m) => m.id === mat1.id);
  checkEqual(catB_mat1?.effectivePrice, 125, "catalog uses list price for customer B");
  checkEqual(catB_mat1?.priceSource, "LIST", "catalog price source = LIST");
  checkEqual(catB_mat1?.stock, 0, "catalog stock is zero before purchases");

  const redacted = redactMaterialDTO(emp1Actor, await getMaterialDTO(mat1.id));
  checkEqual(redacted.purchasePrice, null, "purchase price hidden from employee without cost permission");
  checkEqual(redacted.sellingPrice, 125, "selling price visible with view-materials permission");
  const rawForOwner = await getMaterialDTO(mat1.id);
  checkEqual(rawForOwner.purchasePrice, 100, "owner sees purchase price");

  heading("5. Purchases, warehouses & stock");
  const wh2 = await createWarehouse(ownerActor, { name: "Depot Warehouse", location: "Ambattur" });
  await expectApiError(() => createWarehouse(emp1Actor, { name: "Unauthorised WH" }), 403, "employee cannot create warehouse");
  checkEqual((await listWarehouses()).length, 2, "two warehouses listed");

  const purchase1 = await createPurchase(emp2Actor, {
    supplierId: supplierLocal.id,
    supplierInvoiceNumber: "LSS/2026/001",
    purchaseDate: todayStr,
    items: [
      { materialId: mat1.id, quantity: 1000, unitCost: 100 },
      { materialId: mat2.id, quantity: 500, unitCost: 80 },
    ],
  });
  checkEqual(purchase1.purchaseNumber, `PUR/${fy}/0001`, "purchase number allocated");
  checkEqual(purchase1.supplyType, "INTRA_STATE", "local supplier purchase is intra-state");
  checkEqual(purchase1.taxableAmount, 140000, "purchase taxable value");
  checkEqual(purchase1.cgstAmount, 10000, "purchase CGST (9000 + 1000)");
  checkEqual(purchase1.sgstAmount, 10000, "purchase SGST");
  checkEqual(purchase1.igstAmount, 0, "purchase IGST is zero intra-state");
  checkEqual(purchase1.grandTotal, 160000, "purchase grand total");
  await expectApiError(
    () => createPurchase(emp1Actor, { supplierId: supplierLocal.id, purchaseDate: todayStr, items: [{ materialId: mat1.id, quantity: 1, unitCost: 100 }] }),
    403,
    "employee without purchase permission blocked",
  );

  const purchase2 = await createPurchase(ownerActor, {
    supplierId: supplierOut.id,
    purchaseDate: todayStr,
    warehouseId: wh2.id,
    notes: "Inter-state stock transfer for depot",
    items: [{ materialId: mat1.id, quantity: 200, unitCost: 102 }],
  });
  checkEqual(purchase2.supplyType, "INTER_STATE", "out-of-state supplier purchase is inter-state");
  checkEqual(purchase2.igstAmount, 3672, "inter-state purchase IGST (200 × 102 × 18%)");
  checkEqual(purchase2.grandTotal, 24072, "inter-state purchase grand total");
  checkEqual(purchase2.warehouseName, "Depot Warehouse", "purchase stored in selected warehouse");

  let stock = await listStockRows();
  const stockMat1 = stockOf(stock, mat1.id);
  checkEqual(stockMat1.totalAvailable, 1200, "material 1 total stock after purchases");
  checkEqual(stockMat1.warehouses.find((w) => w.warehouseId === defaultWh.id)?.available, 1000, "material 1 main warehouse stock");
  checkEqual(stockMat1.warehouses.find((w) => w.warehouseId === wh2.id)?.available, 200, "material 1 depot stock");
  checkEqual(stockOf(stock, mat2.id).totalAvailable, 500, "material 2 stock after purchase");

  heading("6. Billing permissions & draft invoices");
  await expectApiError(
    () => createInvoice(emp1Actor, { customerId: custA.id, invoiceDate: todayStr, items: [{ materialId: mat1.id, quantity: 10, unitPrice: 999 }] }),
    403,
    "employee cannot override unit price",
    /permission to override/,
  );
  await expectApiError(
    () => createInvoice(emp1Actor, { customerId: custA.id, invoiceDate: todayStr, items: [{ materialId: mat2.id, quantity: 1, gstPercentage: 12 }] }),
    403,
    "employee cannot override GST percentage",
    /permission to change GST/,
  );
  await expectApiError(
    () => createInvoice(ownerActor, { customerId: custA.id, invoiceDate: todayStr, items: [] }),
    422,
    "invoice requires at least one item",
  );

  const draft1 = await createInvoice(emp1Actor, {
    customerId: custA.id,
    invoiceDate: todayStr,
    dueDate: formatDateInput(addDays(today, 15)),
    transportName: "Own Vehicle TN-09-AB-1234",
    vendorCode: "VEND-001",
    items: [
      { materialId: mat1.id, quantity: 10 },
      { materialId: mat2.id, quantity: 3.5, discount: 10.05 },
    ],
  });
  checkEqual(draft1.status, "DRAFT", "new invoice is a draft");
  checkEqual(draft1.invoiceNumber, null, "draft has no invoice number");
  checkClose(draft1.taxableAmount, 1539.95, "draft taxable amount (customer price + discount)");
  checkClose(draft1.discountTotal, 10.05, "draft discount total");
  checkClose(draft1.cgstAmount, 116.5, "draft CGST");
  checkClose(draft1.sgstAmount, 116.5, "draft SGST");
  checkClose(draft1.igstAmount, 0, "draft IGST");
  checkClose(draft1.grandTotal, 1772.95, "draft grand total");
  checkEqual(draft1.outstandingAmount, 0, "draft carries no outstanding");
  checkEqual(draft1.supplyType, "INTRA_STATE", "customer A supply type intra-state");
  checkEqual(draft1.items[0].unitPrice, 120, "line 1 uses customer-specific price");
  checkEqual(draft1.items[0].priceOverridden, false, "customer price is not an override");
  checkEqual(draft1.items[1].taxableAmount, 339.95, "line 2 taxable after discount");
  checkEqual(draft1.items[1].cgstAmount, 8.5, "line 2 CGST rounding (half-up)");
  checkEqual(draft1.items[1].sgstAmount, 8.5, "line 2 SGST rounding");
  stock = await listStockRows();
  checkEqual(stockOf(stock, mat1.id).totalAvailable, 1200, "draft does not deduct stock");

  const updatedDraft = await updateDraftInvoice(emp1Actor, draft1.id, {
    customerId: custA.id,
    invoiceDate: todayStr,
    dueDate: formatDateInput(addDays(today, 15)),
    transportName: "Own Vehicle TN-09-AB-1234",
    vendorCode: "VEND-001",
    placeOfSupply: "Tamil Nadu",
    notes: "Delivered at buyer godown.",
    items: [
      { materialId: mat1.id, quantity: 10 },
      { materialId: mat2.id, quantity: 3.5, discount: 10.05 },
    ],
  });
  checkEqual(updatedDraft.notes, "Delivered at buyer godown.", "draft update persisted notes");
  checkClose(updatedDraft.grandTotal, 1772.95, "draft update recalculates totals");

  heading("7. Finalization is atomic & validates stock / credit limit");
  const stockFailDraft = await createInvoice(emp1Actor, {
    customerId: custA.id,
    invoiceDate: todayStr,
    items: [
      { materialId: mat2.id, quantity: 10 },
      { materialId: mat1.id, quantity: 1200 },
    ],
  });
  await expectApiError(
    () => finalizeInvoice(emp1Actor, stockFailDraft.id, "127.0.0.1"),
    409,
    "finalize with insufficient stock rejected",
    /Insufficient stock for MS Plate 5mm/,
  );
  checkEqual((await getInvoiceDTO(stockFailDraft.id)).status, "DRAFT", "failed finalization keeps draft status");
  stock = await listStockRows();
  checkEqual(stockOf(stock, mat2.id).totalAvailable, 500, "rollback restored first line's stock deduction");
  checkEqual((await prisma.invoiceSequence.findUnique({ where: { prefix_financialYear: { prefix: "SAT", financialYear: fy } } }))?.currentValue ?? 0, 0, "failed finalization does not consume a sequence number");
  await deleteDraftInvoice(emp1Actor, stockFailDraft.id);
  await expectThrow(() => getInvoiceDTO(stockFailDraft.id), /ApiError/, "deleted draft is gone");

  const creditDraft = await createInvoice(ownerActor, {
    customerId: custB.id,
    invoiceDate: todayStr,
    items: [{ materialId: mat1.id, quantity: 20 }],
  });
  checkClose(creditDraft.grandTotal, 2950, "customer B draft total before price revision");
  await expectApiError(
    () => finalizeInvoice(ownerActor, creditDraft.id),
    409,
    "credit limit enforced at finalization",
    /Credit limit exceeded/,
  );
  stock = await listStockRows();
  checkEqual(stockOf(stock, mat1.id).totalAvailable, 1200, "credit-limit failure leaves stock untouched");
  await deleteDraftInvoice(ownerActor, creditDraft.id);

  const invoice1 = await finalizeInvoice(emp1Actor, draft1.id, "127.0.0.1");
  checkEqual(invoice1.status, "FINALIZED", "invoice 1 finalized");
  checkEqual(invoice1.invoiceNumber, `SAT/${fy}/0001`, "invoice number uses prefix / FY / 0001");
  checkEqual(invoice1.financialYear, fy, "financial year stored");
  checkEqual(invoice1.supplyType, "INTRA_STATE", "invoice 1 intra-state");
  checkClose(invoice1.taxableAmount, 1539.95, "invoice 1 taxable");
  checkClose(invoice1.cgstAmount, 116.5, "invoice 1 CGST");
  checkClose(invoice1.sgstAmount, 116.5, "invoice 1 SGST");
  checkClose(invoice1.taxTotal, 233, "invoice 1 total tax");
  checkClose(invoice1.grandTotal, 1772.95, "invoice 1 grand total");
  checkClose(invoice1.outstandingAmount, 1772.95, "invoice 1 outstanding = grand total");
  checkClose(invoice1.paidAmount, 0, "invoice 1 paid = 0");
  check(Boolean(invoice1.finalizedAt), "finalizedAt timestamp set");
  checkEqual(invoice1.items.length, 2, "invoice 1 snapshots two lines");
  checkEqual(invoice1.items[0].description, "MS Plate 5mm (IS 2062 E250)", "snapshot description includes grade");
  checkEqual(invoice1.items[0].unitCost, 100, "line 1 cost snapshot captures purchase price");
  checkClose(invoice1.items[0].costAmount, 1000, "line 1 cost amount");
  checkEqual(invoice1.items[1].unitCost, 80, "line 2 cost snapshot");
  checkClose(invoice1.items[1].costAmount, 280, "line 2 cost amount (3.5 × 80)");
  checkEqual(invoice1.items[0].hsnCode, "72085110", "line 1 HSN snapshot");
  checkEqual(invoice1.createdByName, "Billing Employee", "creator recorded");

  stock = await listStockRows();
  checkEqual(stockOf(stock, mat1.id).totalAvailable, 1190, "stock deducted for material 1");
  checkEqual(stockOf(stock, mat1.id).warehouses.find((w) => w.warehouseId === defaultWh.id)?.available, 990, "stock deducted from default warehouse");
  checkClose(stockOf(stock, mat2.id).totalAvailable, 496.5, "stock deducted for material 2 (3.5 kg)");
  const saleMovements1 = (await listStockMovements({ materialId: mat1.id })).filter(
    (m) => m.referenceType === "INVOICE" && m.referenceId === invoice1.id,
  );
  checkEqual(saleMovements1.length, 1, "SALE_OUT movement written for material 1");
  checkEqual(saleMovements1[0].quantity, -10, "SALE_OUT movement is negative");
  checkEqual(saleMovements1[0].referenceNo, invoice1.invoiceNumber, "movement references invoice number");

  await expectApiError(() => finalizeInvoice(emp1Actor, invoice1.id), 409, "double finalization rejected");
  await expectApiError(
    () => updateDraftInvoice(emp1Actor, invoice1.id, { customerId: custA.id, invoiceDate: todayStr, items: [{ materialId: mat1.id, quantity: 1 }] }),
    409,
    "finalized invoice cannot be edited",
  );
  await expectApiError(() => deleteDraftInvoice(emp1Actor, invoice1.id), 409, "finalized invoice cannot be deleted");

  const custADetailAfterInv1 = await getCustomerDetail(custA.id);
  checkClose(custADetailAfterInv1.stats.outstanding, 1772.95, "customer A outstanding updated");
  checkClose(custADetailAfterInv1.stats.totalBusiness, 1772.95, "customer A total business updated");
  checkEqual(custADetailAfterInv1.stats.invoiceCount, 1, "customer A invoice count");

  heading("8. Price revisions never alter finalized invoices");
  await updateMaterialPrice(ownerActor, mat1.id, {
    purchasePrice: 105,
    sellingPrice: 135,
    effectiveFrom: todayStr,
    reason: "Same-day price revision",
  });
  const mat1AfterRevision = await getMaterialDTO(mat1.id);
  checkEqual(mat1AfterRevision.purchasePrice, 105, "revised purchase price effective today");
  checkEqual(mat1AfterRevision.sellingPrice, 135, "revised selling price effective today");
  const invoice1Reloaded = await getInvoiceDTO(invoice1.id);
  checkEqual(invoice1Reloaded.items[0].unitPrice, 120, "finalized invoice keeps original selling price snapshot");
  checkEqual(invoice1Reloaded.items[0].unitCost, 100, "finalized invoice keeps original cost snapshot");
  checkClose(invoice1Reloaded.grandTotal, 1772.95, "finalized invoice grand total unchanged after price revision");

  await updateMaterialPrice(ownerActor, mat1.id, {
    purchasePrice: 112,
    sellingPrice: 145,
    effectiveFrom: futureStr,
    reason: "Scheduled revision from next week",
  });
  const mat1Scheduled = await getMaterialDTO(mat1.id);
  checkEqual(mat1Scheduled.sellingPrice, 135, "current price unchanged when a future price is scheduled");
  checkEqual(mat1Scheduled.scheduledChange?.sellingPrice, 145, "future price scheduled");
  checkEqual(mat1Scheduled.scheduledChange?.effectiveFrom, futureStr, "scheduled effective date");
  await expectApiError(
    () => updateMaterialPrice(ownerActor, mat1.id, { purchasePrice: 108, sellingPrice: 138, effectiveFrom: formatDateInput(addDays(today, 5)) }, null),
    422,
    "cannot insert a revision before the latest scheduled one",
  );
  const catalogFuture = await getBillingCatalog(emp1Actor, custB.id, futureStr);
  checkEqual(catalogFuture.find((m) => m.id === mat1.id)?.effectivePrice, 145, "catalog on future date uses scheduled price");
  const history = await listPriceHistory(mat1.id);
  checkEqual(history.length, 3, "price history records opening, revision and schedule");
  checkEqual(history[0].effectiveFrom, futureStr, "latest price history row is the schedule");

  heading("9. Inter-state billing with authorised owner override & GST override");
  await updateCustomer(ownerActor, custB.id, { creditLimit: 100000 });
  const draft2 = await createInvoice(ownerActor, {
    customerId: custB.id,
    invoiceDate: todayStr,
    items: [{ materialId: mat1.id, quantity: 20, unitPrice: 130 }],
  });
  checkClose(draft2.taxableAmount, 2600, "owner price override applied on draft");
  checkClose(draft2.igstAmount, 468, "inter-state draft uses IGST");
  checkEqual(draft2.supplyType, "INTER_STATE", "customer B supply type inter-state");
  const invoice2 = await finalizeInvoice(ownerActor, draft2.id);
  checkEqual(invoice2.invoiceNumber, `SAT/${fy}/0002`, "invoice 2 sequence increments");
  checkClose(invoice2.grandTotal, 3068, "invoice 2 grand total");
  checkClose(invoice2.cgstAmount, 0, "invoice 2 CGST zero");
  checkClose(invoice2.sgstAmount, 0, "invoice 2 SGST zero");
  checkClose(invoice2.igstAmount, 468, "invoice 2 IGST (2600 × 18%)");
  checkEqual(invoice2.items[0].priceOverridden, true, "owner override flagged on snapshot");
  checkEqual(invoice2.items[0].unitCost, 105, "invoice 2 cost uses revised purchase price");
  checkClose(invoice2.items[0].costAmount, 2100, "invoice 2 cost amount (20 × 105)");

  const draft3 = await createInvoice(ownerActor, {
    customerId: custA.id,
    invoiceDate: todayStr,
    items: [{ materialId: mat2.id, quantity: 2, gstPercentage: 12 }],
  });
  checkEqual(draft3.items[0].gstOverridden, true, "GST override flagged on draft");
  checkClose(draft3.cgstAmount, 12, "override GST 12% → CGST 12");
  checkClose(draft3.sgstAmount, 12, "override GST 12% → SGST 12");
  checkClose(draft3.grandTotal, 224, "invoice 3 grand total");
  const invoice3 = await finalizeInvoice(ownerActor, draft3.id);
  checkEqual(invoice3.invoiceNumber, `SAT/${fy}/0003`, "invoice 3 sequence increments");
  checkClose(invoice3.grandTotal, 224, "invoice 3 persisted total");
  checkEqual(invoice3.items[0].unitCost, 80, "invoice 3 cost snapshot");
  stock = await listStockRows();
  checkClose(stockOf(stock, mat2.id).totalAvailable, 494.5, "material 2 stock after invoice 3");

  heading("10. Inventory adjustments");
  const adjIn = await adjustStock(emp2Actor, { materialId: mat2.id, warehouseId: defaultWh.id, quantityDelta: 10.5, reason: "Physical count surplus" });
  checkClose(adjIn.availableQuantity, 505, "positive stock adjustment applied");
  const adjOut = await adjustStock(emp2Actor, { materialId: mat2.id, warehouseId: defaultWh.id, quantityDelta: -7.5, reason: "Damaged bags written off" });
  checkClose(adjOut.availableQuantity, 497.5, "negative stock adjustment applied");
  await expectApiError(
    () => adjustStock(emp2Actor, { materialId: mat2.id, warehouseId: defaultWh.id, quantityDelta: -100000, reason: "Oversell test" }),
    409,
    "stock adjustment cannot take stock negative",
  );
  stock = await listStockRows();
  checkClose(stockOf(stock, mat2.id).totalAvailable, 497.5, "failed adjustment left stock unchanged");
  await expectApiError(
    () => adjustStock(emp1Actor, { materialId: mat2.id, warehouseId: defaultWh.id, quantityDelta: 1, reason: "No permission" }),
    403,
    "employee without inventory permission cannot adjust stock",
  );

  heading("11. Payments, FIFO allocation, advances & receipts");
  await expectApiError(
    () => recordPayment(emp2Actor, { partyType: "CUSTOMER", partyId: custA.id, amount: 100, paymentMethod: "CASH", paymentDate: todayStr }),
    403,
    "employee without payment permission blocked",
  );

  const pay1 = await recordPayment(emp1Actor, {
    partyType: "CUSTOMER",
    partyId: custA.id,
    amount: 1000,
    paymentMethod: "UPI",
    transactionReference: "UPI-778812",
    paymentDate: todayStr,
  });
  checkEqual(pay1.receiptNumber, `RCPT/${fy}/0001`, "receipt number allocated");
  checkEqual(pay1.allocations.length, 1, "FIFO auto-allocation created one allocation");
  checkEqual(pay1.allocations[0].invoiceId, invoice1.id, "FIFO allocates to oldest invoice first");
  checkClose(pay1.allocations[0].amount, 1000, "FIFO allocation amount");
  checkClose(pay1.unallocatedAmount, 0, "no unallocated amount on partial payment");
  let inv1 = await getInvoiceDTO(invoice1.id);
  checkEqual(inv1.status, "PARTIALLY_PAID", "invoice becomes partially paid");
  checkClose(inv1.paidAmount, 1000, "invoice paid amount updated");
  checkClose(inv1.outstandingAmount, 772.95, "invoice outstanding reduced");
  checkEqual(inv1.payments.length, 1, "invoice payment history populated");
  checkEqual(inv1.payments[0].receiptNumber, pay1.receiptNumber, "invoice payment shows receipt number");

  const pay2 = await recordPayment(emp1Actor, {
    partyType: "CUSTOMER",
    partyId: custA.id,
    amount: 900,
    paymentMethod: "BANK_TRANSFER",
    transactionReference: "NEFT-20261225-01",
    paymentDate: todayStr,
    allocations: [
      { invoiceId: invoice1.id, amount: 772.95 },
      { invoiceId: invoice3.id, amount: 127.05 },
    ],
  });
  checkEqual(pay2.receiptNumber, `RCPT/${fy}/0002`, "second receipt number");
  checkEqual(pay2.allocations.length, 2, "explicit allocations recorded");
  checkClose(pay2.unallocatedAmount, 0, "explicit allocations fully utilised");
  inv1 = await getInvoiceDTO(invoice1.id);
  checkEqual(inv1.status, "PAID", "invoice 1 fully paid");
  checkClose(inv1.outstandingAmount, 0, "paid invoice has zero outstanding");
  let inv3 = await getInvoiceDTO(invoice3.id);
  checkEqual(inv3.status, "PARTIALLY_PAID", "invoice 3 partially paid");
  checkClose(inv3.outstandingAmount, 96.95, "invoice 3 outstanding after allocation");

  await expectApiError(
    () => recordPayment(emp1Actor, {
      partyType: "CUSTOMER", partyId: custA.id, amount: 500, paymentMethod: "CASH", paymentDate: todayStr,
      allocations: [{ invoiceId: invoice3.id, amount: 200 }],
    }),
    422,
    "allocation above invoice outstanding rejected",
    /exceeds the outstanding/,
  );
  await expectApiError(
    () => recordPayment(emp1Actor, {
      partyType: "CUSTOMER", partyId: custA.id, amount: 500, paymentMethod: "CASH", paymentDate: todayStr,
      allocations: [{ invoiceId: invoice1.id, amount: 100 }, { invoiceId: invoice1.id, amount: 100 }],
    }),
    422,
    "duplicate invoice allocation rejected",
  );
  await expectApiError(
    () => recordPayment(emp1Actor, {
      partyType: "CUSTOMER", partyId: custA.id, amount: 50, paymentMethod: "CASH", paymentDate: todayStr,
      allocations: [{ invoiceId: invoice3.id, amount: 40 }, { invoiceId: invoice2.id, amount: 30 }],
    }),
    422,
    "allocation for another customer's invoice rejected",
  );
  await expectApiError(
    () => recordPayment(emp1Actor, {
      partyType: "CUSTOMER", partyId: custA.id, amount: 30, paymentMethod: "CASH", paymentDate: todayStr,
      allocations: [{ invoiceId: invoice3.id, amount: 40 }],
    }),
    422,
    "allocations exceeding payment amount rejected",
  );

  const pay3 = await recordPayment(emp1Actor, {
    partyType: "CUSTOMER",
    partyId: custA.id,
    amount: 500,
    paymentMethod: "CHEQUE",
    transactionReference: "CHQ-004512",
    paymentDate: todayStr,
    allocations: [{ invoiceId: invoice3.id, amount: 96.95 }],
  });
  checkEqual(pay3.receiptNumber, `RCPT/${fy}/0003`, "third receipt number");
  checkClose(pay3.unallocatedAmount, 403.05, "excess receipt kept as customer advance");
  inv3 = await getInvoiceDTO(invoice3.id);
  checkEqual(inv3.status, "PAID", "invoice 3 fully paid");
  checkClose(inv3.outstandingAmount, 0, "invoice 3 outstanding cleared");

  const pay4 = await recordPayment(emp1Actor, {
    partyType: "SUPPLIER",
    partyId: supplierLocal.id,
    amount: 50000,
    paymentMethod: "BANK_TRANSFER",
    transactionReference: "NEFT-SUP-88120",
    paymentDate: todayStr,
  });
  checkEqual(pay4.receiptNumber, `RCPT/${fy}/0004`, "supplier payment receipt number");
  checkEqual(pay4.partyName, "Local Steel Supplier", "supplier payment party name resolved");
  checkClose(pay4.unallocatedAmount, 50000, "supplier payment unallocated (not a customer advance)");
  await expectApiError(
    () => recordPayment(emp1Actor, {
      partyType: "SUPPLIER", partyId: supplierLocal.id, amount: 100, paymentMethod: "CASH", paymentDate: todayStr,
      allocations: [{ invoiceId: invoice1.id, amount: 100 }],
    }),
    422,
    "supplier payment cannot be allocated to sales invoices",
  );

  const paymentsAll = await listPayments();
  checkEqual(paymentsAll.length, 4, "four payments listed");
  const custADetailAfterPay = await getCustomerDetail(custA.id);
  checkClose(custADetailAfterPay.stats.outstanding, 0, "customer A outstanding cleared");
  checkClose(custADetailAfterPay.stats.advance, 403.05, "customer A advance tracked");
  checkClose(custADetailAfterPay.stats.netReceivable, -403.05, "customer A net receivable is negative (advance)");
  checkClose(custADetailAfterPay.stats.totalBusiness, 1996.95, "customer A total business = 1772.95 + 224");
  checkClose(custADetailAfterPay.stats.paidAmount, 1996.95, "customer A invoice paid total");
  const suppliersAfterPay = await listSuppliers();
  const supplierLocalRow = suppliersAfterPay.find((s) => s.id === supplierLocal.id);
  checkClose(supplierLocalRow?.totalPaid ?? 0, 50000, "supplier total paid updated");
  checkClose(supplierLocalRow?.totalPurchases ?? 0, 160000, "supplier total purchases (received only)");
  const outstandingB = await listOutstandingInvoicesForCustomer(custB.id);
  checkEqual(outstandingB.length, 1, "customer B has one outstanding invoice");
  checkClose(outstandingB[0].outstandingAmount, 3068, "customer B outstanding invoice balance");
  await updateSupplier(ownerActor, supplierLocal.id, { contactPerson: "Mr. Ramesh" });
  checkEqual((await listSuppliers()).find((s) => s.id === supplierLocal.id)?.contactPerson, "Mr. Ramesh", "supplier contact updated");

  heading("12. Expenses");
  const exp1 = await createExpense(emp2Actor, {
    expenseCategory: "Freight & Transport",
    description: "Transport to Chennai godown",
    amount: 250.5,
    expenseDate: todayStr,
    paymentMethod: "CASH",
  });
  const exp2 = await createExpense(emp2Actor, {
    expenseCategory: "Rent",
    description: "Warehouse rent",
    amount: 1000,
    expenseDate: todayStr,
    paymentMethod: "BANK_TRANSFER",
  });
  check(Boolean(exp1.id) && Boolean(exp2.id), "expenses recorded");
  await expectApiError(
    () => createExpense(emp1Actor, { expenseCategory: "Rent", description: "No permission", amount: 10, expenseDate: todayStr, paymentMethod: "CASH" }),
    403,
    "employee without expense permission blocked",
  );
  const expTemp = await createExpense(emp2Actor, { expenseCategory: "Miscellaneous", description: "Temporary", amount: 10, expenseDate: todayStr, paymentMethod: "CASH" });
  await deleteExpense(emp2Actor, expTemp.id);
  const expenses = await listExpenses();
  checkEqual(expenses.length, 2, "two expenses remain after deletion");
  checkClose(expenses.reduce((acc, e) => acc + e.amount, 0), 1250.5, "total operating expenses");

  heading("13. Financial reports, dashboard & exports");
  await expectApiError(() => getReportData(emp1Actor, today, today), 403, "employee without canViewProfit cannot load reports");
  const dashEmp = await getDashboardData(emp1Actor);
  checkEqual(dashEmp.grossProfitThisMonth, null, "employee dashboard hides gross profit");
  checkEqual(dashEmp.expensesThisMonth, null, "employee dashboard hides expenses");
  checkEqual(dashEmp.netProfitThisMonth, null, "employee dashboard hides net profit");
  checkEqual(dashEmp.revenueThisMonth, 4339.95, "employee dashboard still shows revenue");
  checkEqual(dashEmp.collectionsThisMonth, 2400, "dashboard collections this month");
  checkEqual(dashEmp.outstandingTotal, 3068, "dashboard outstanding receivables");
  checkEqual(dashEmp.invoicesThisMonth, 3, "dashboard finalized invoices this month");
  checkEqual(dashEmp.customerCount, 2, "dashboard active customer count");
  checkEqual(dashEmp.materialCount, 2, "dashboard active material count");
  checkEqual(dashEmp.lowStockCount, 0, "dashboard low stock count");
  checkEqual(dashEmp.monthlySeries.length, 6, "dashboard shows six-month series");

  const dashOwner = await getDashboardData(ownerActor);
  checkClose(dashOwner.grossProfitThisMonth ?? NaN, 799.95, "owner dashboard gross profit (4339.95 − 3540)");
  checkClose(dashOwner.expensesThisMonth ?? NaN, 1250.5, "owner dashboard expenses");
  checkClose(dashOwner.netProfitThisMonth ?? NaN, -450.55, "owner dashboard net profit");
  checkEqual(dashOwner.canViewProfit, true, "owner dashboard profit flag");

  const report = await getReportData(emp3Actor, today, today);
  const pnl = report.pnl;
  checkClose(pnl.revenue, 4339.95, "P&L revenue excludes GST");
  checkClose(pnl.cgst, 128.5, "P&L CGST collected");
  checkClose(pnl.sgst, 128.5, "P&L SGST collected");
  checkClose(pnl.igst, 468, "P&L IGST collected");
  checkClose(pnl.gstCollected, 725, "P&L GST collected total");
  checkClose(pnl.totalSales, 5064.95, "P&L total sales incl. GST");
  checkClose(pnl.cogs, 3540, "P&L cost of goods sold (1280 + 2100 + 160)");
  checkClose(pnl.grossProfit, 799.95, "P&L gross profit");
  checkClose(pnl.grossMarginPercent, 18.43, "P&L gross margin %");
  checkClose(pnl.totalExpenses, 1250.5, "P&L operating expenses");
  checkClose(pnl.netProfit, -450.55, "P&L net profit");
  checkClose(pnl.netMarginPercent, -10.38, "P&L net margin %");
  checkClose(pnl.collections, 2400, "P&L collections (separate from revenue)");
  checkClose(pnl.purchases, 184072, "P&L purchases in period");
  checkEqual(pnl.invoiceCount, 3, "P&L invoice count");
  check(pnl.expensesByCategory.length === 2, "expense categories grouped");
  checkClose(report.receivablesTotal, 3068, "report outstanding receivables");
  checkEqual(report.monthly.length, 1, "report monthly series for one-day range");
  checkClose(report.monthly[0].revenue, 4339.95, "monthly revenue");
  checkClose(report.monthly[0].collections, 2400, "monthly collections");
  checkClose(report.monthly[0].netProfit ?? NaN, -450.55, "monthly net profit");
  checkEqual(report.gstSummary.length, 3, "GST summary has 3 rate buckets");
  checkClose(report.gstSummary[0].rate, 5, "GST bucket 5% first");
  checkClose(report.gstSummary[0].taxableValue, 339.95, "5% taxable value");
  checkClose(report.gstSummary[0].tax, 17, "5% total tax");
  checkClose(report.gstSummary[1].rate, 12, "GST bucket 12%");
  checkClose(report.gstSummary[1].tax, 24, "12% total tax");
  checkClose(report.gstSummary[2].rate, 18, "GST bucket 18%");
  checkClose(report.gstSummary[2].taxableValue, 3800, "18% taxable value (1200 + 2600)");
  checkClose(report.gstSummary[2].cgst, 108, "18% CGST");
  checkClose(report.gstSummary[2].sgst, 108, "18% SGST");
  checkClose(report.gstSummary[2].igst, 468, "18% IGST");
  checkClose(report.gstSummary[2].tax, 684, "18% total tax");
  checkEqual(report.topCustomers[0].name, "Mumbai Industrial Works", "top customer by revenue");
  checkClose(report.topCustomers[0].revenue, 2600, "top customer revenue");
  checkClose(report.topCustomers[0].outstanding, 3068, "top customer outstanding");
  checkClose(report.topCustomers[1].revenue, 1739.95, "second customer revenue (customer A)");
  checkClose(report.topMaterials[0].revenue, 3800, "top material revenue");
  checkClose(report.topMaterials[0].profit, 700, "top material profit");
  checkClose(report.topMaterials[1].quantity, 5.5, "second material quantity (3.5 + 2)");
  checkClose(report.topMaterials[1].profit, 99.95, "second material profit");
  checkClose(report.paymentsTotalByMethod.find((p) => p.method === "Bank Transfer")?.amount ?? 0, 900, "collections by method: bank transfer");
  checkClose(report.paymentsTotalByMethod.find((p) => p.method === "UPI")?.amount ?? 0, 1000, "collections by method: UPI");
  checkClose(report.paymentsTotalByMethod.find((p) => p.method === "Cheque")?.amount ?? 0, 500, "collections by method: cheque");

  const reportDefault = await getProfitAndLoss(...Object.values(defaultReportRange()) as [Date, Date]);
  checkClose(reportDefault.revenue, 4339.95, "financial-year-to-date default report includes today's revenue");

  // Exports
  await mkdir(artifactsDir, { recursive: true });
  const invoiceForPdf = await getInvoiceForPdf(invoice1.id);
  if (!invoiceForPdf) throw new Error("Invoice for PDF missing");
  const invoicePdf = await buildInvoicePdf(invoiceForPdf as unknown as InvoicePdfData, await getSettings(), null);
  check(invoicePdf.subarray(0, 5).toString("latin1") === "%PDF-", "invoice PDF has %PDF header");
  check(invoicePdf.subarray(-32).toString("latin1").includes("%%EOF"), "invoice PDF has EOF marker");
  check(invoicePdf.length > 2500, `invoice PDF has substantial content (${invoicePdf.length} bytes)`);
  await writeFile(path.join(artifactsDir, "invoice-SAT-sample.pdf"), invoicePdf);

  const draftPdfInput = await createInvoice(emp1Actor, {
    customerId: custA.id, invoiceDate: todayStr, items: [{ materialId: mat2.id, quantity: 1 }],
  });
  const draftPdfInvoice = await getInvoiceForPdf(draftPdfInput.id);
  const draftPdf = await buildInvoicePdf(draftPdfInvoice as unknown as InvoicePdfData, await getSettings(), null);
  check(draftPdf.subarray(0, 5).toString("latin1") === "%PDF-", "draft invoice PDF generated");
  await writeFile(path.join(artifactsDir, "invoice-DRAFT-sample.pdf"), draftPdf);
  await deleteDraftInvoice(emp1Actor, draftPdfInput.id);

  const reportPdf = await buildReportPdf(report, settings.companyName);
  check(reportPdf.subarray(0, 5).toString("latin1") === "%PDF-", "financial report PDF generated");
  check(reportPdf.subarray(-32).toString("latin1").includes("%%EOF"), "financial report PDF has EOF marker");
  check(reportPdf.length > 6000, `report PDF has substantial content (${reportPdf.length} bytes)`);
  await writeFile(path.join(artifactsDir, "financial-report-sample.pdf"), reportPdf);

  const stockRows = await listStockRows({ includeInactive: true });
  const paymentsForExport = await listPayments({ from: today, to: today, limit: 5000 });
  const fullWorkbook = await buildFullReportWorkbook(report, settings.companyName, stockRows, paymentsForExport);
  check(fullWorkbook.subarray(0, 2).toString("latin1") === "PK", "Excel workbook is a valid zip container");
  check(fullWorkbook.length > 15000, `Excel workbook has substantial content (${fullWorkbook.length} bytes)`);
  const verifyWb = new ExcelJS.Workbook();
  await verifyWb.xlsx.load(fullWorkbook as unknown as ArrayBuffer);
  const sheetNames = verifyWb.worksheets.map((w) => w.name);
  for (const expectedSheet of ["Profit & Loss", "GST Summary", "Monthly", "Invoices", "Payments", "Expenses", "Stock", "Top Customers", "Top Materials"]) {
    check(sheetNames.includes(expectedSheet), `workbook contains sheet "${expectedSheet}"`);
  }
  const plSheet = verifyWb.getWorksheet("Profit & Loss");
  checkEqual(plSheet?.getCell("A3").value, "Sales Revenue (excluding GST)", "P&L sheet starts with revenue row");
  checkClose(Number(plSheet?.getCell("B3").value), 4339.95, "P&L sheet revenue value");
  await writeFile(path.join(artifactsDir, "financial-report-sample.xlsx"), fullWorkbook);

  const invoicesWb = await buildInvoicesWorkbook(report.invoices, settings.companyName, "Test export");
  const stockWb = await buildStockWorkbook(stockRows, settings.companyName, "Test stock export");
  const paymentsWb = await buildPaymentsWorkbook(paymentsForExport, settings.companyName, "Test payments export");
  check(invoicesWb.length > 4000, "invoices workbook generated");
  check(stockWb.length > 4000, "stock workbook generated");
  check(paymentsWb.length > 4000, "payments workbook generated");

  heading("14. Private file storage (local fallback)");
  const pngBuffer = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
  const stored = await uploadPrivateFile("receipts", { buffer: pngBuffer, contentType: "image/png", originalName: "receipt.png" });
  check(stored.key.startsWith("receipts/"), "uploaded receipt key is namespaced");
  const downloaded = await downloadPrivateFile(stored.key);
  check(downloaded.buffer.equals(pngBuffer), "downloaded receipt matches uploaded bytes");
  checkEqual(downloaded.contentType, "image/png", "downloaded receipt content type");
  await expectApiError(() => downloadPrivateFile("receipts/../../secrets.txt"), 400, "path traversal key rejected");
  await rm(path.join(process.cwd(), "storage", ...stored.key.split("/")), { force: true });

  heading("15. Invoice cancellation (owner-only) restores stock & releases allocations");
  await expectApiError(() => cancelInvoice(emp1Actor, invoice1.id), 403, "employee cannot cancel finalized invoice");
  await expectApiError(() => cancelInvoice(emp2Actor, invoice1.id), 403, "supervisor without owner role cannot cancel invoice");

  const cancelled = await cancelInvoice(ownerActor, invoice1.id);
  checkEqual(cancelled.status, "CANCELLED", "invoice 1 status is CANCELLED");
  checkEqual(cancelled.invoiceNumber, `SAT/${fy}/0001`, "cancelled invoice keeps its invoice number");
  checkClose(cancelled.paidAmount, 0, "cancelled invoice paid amount cleared");
  checkClose(cancelled.outstandingAmount, 0, "cancelled invoice outstanding cleared");
  check(Boolean(cancelled.cancelledAt), "cancelledAt timestamp recorded");
  checkEqual(cancelled.items[0].unitPrice, 120, "cancelled invoice keeps immutable item snapshot");
  checkEqual(cancelled.items.length, 2, "cancelled invoice keeps its item lines");

  stock = await listStockRows();
  checkEqual(stockOf(stock, mat1.id).totalAvailable, 1180, "cancelling invoice 1 restores material 1 stock (1170 + 10)");
  checkEqual(stockOf(stock, mat1.id).warehouses.find((w) => w.warehouseId === defaultWh.id)?.available, 980, "material 1 restored in original default warehouse");
  checkClose(stockOf(stock, mat2.id).totalAvailable, 501, "cancelling invoice 1 restores material 2 stock (497.5 + 3.5)");
  const returnMovements = (await listStockMovements({ materialId: mat1.id })).filter(
    (m) => m.movementType === "SALE_RETURN" && m.referenceId === invoice1.id,
  );
  checkEqual(returnMovements.length, 1, "SALE_RETURN movement written for restored material 1");
  checkEqual(returnMovements[0].quantity, 10, "SALE_RETURN movement is positive");
  checkEqual(returnMovements[0].referenceType, "INVOICE_CANCEL", "return movement references the cancellation");
  await expectApiError(() => cancelInvoice(ownerActor, invoice1.id), 409, "double cancellation rejected");
  const tempDraft = await createInvoice(emp1Actor, {
    customerId: custA.id,
    invoiceDate: todayStr,
    items: [{ materialId: mat2.id, quantity: 1 }],
  });
  await expectApiError(() => cancelInvoice(ownerActor, tempDraft.id), 409, "draft invoice cannot be cancelled (must be deleted)", /Draft invoices/);
  await deleteDraftInvoice(emp1Actor, tempDraft.id);

  const custADetailAfterCancel = await getCustomerDetail(custA.id);
  checkClose(custADetailAfterCancel.stats.outstanding, 0, "customer A outstanding after cancellation");
  checkClose(custADetailAfterCancel.stats.paidAmount, 224, "customer A paid amount only counts active invoice 3");
  checkClose(custADetailAfterCancel.stats.totalBusiness, 224, "customer A total business excludes cancelled invoice");
  checkEqual(custADetailAfterCancel.stats.invoiceCount, 1, "customer A invoice count excludes cancelled invoice");
  checkClose(custADetailAfterCancel.stats.advance, 2176, "released 1772.95 allocations become customer advance (403.05 + 1772.95)");
  checkClose(custADetailAfterCancel.stats.netReceivable, -2176, "customer A has net advance position");

  const inv3AfterCancel = await getInvoiceDTO(invoice3.id);
  checkEqual(inv3AfterCancel.status, "PAID", "invoice 3 remains PAID after invoice 1 cancellation");
  const inv2AfterCancel = await getInvoiceDTO(invoice2.id);
  checkEqual(inv2AfterCancel.status, "FINALIZED", "invoice 2 remains FINALIZED");
  checkClose(inv2AfterCancel.outstandingAmount, 3068, "invoice 2 outstanding unchanged");

  const reportAfterCancel = await getReportData(ownerActor, today, today);
  checkClose(reportAfterCancel.pnl.revenue, 2800, "revenue after cancellation excludes cancelled invoice (2600 + 200)");
  checkClose(reportAfterCancel.pnl.cogs, 2260, "COGS after cancellation (2100 + 160)");
  checkClose(reportAfterCancel.pnl.grossProfit, 540, "gross profit after cancellation");
  checkClose(reportAfterCancel.pnl.totalExpenses, 1250.5, "expenses unchanged after cancellation");
  checkClose(reportAfterCancel.pnl.netProfit, -710.5, "net profit after cancellation");
  checkClose(reportAfterCancel.pnl.cgst, 12, "CGST after cancellation");
  checkClose(reportAfterCancel.pnl.sgst, 12, "SGST after cancellation");
  checkClose(reportAfterCancel.pnl.igst, 468, "IGST after cancellation");
  checkClose(reportAfterCancel.pnl.gstCollected, 492, "GST collected after cancellation");
  checkEqual(reportAfterCancel.pnl.invoiceCount, 2, "invoice count after cancellation");
  checkClose(reportAfterCancel.pnl.collections, 2400, "collections unchanged by invoice cancellation (cash basis)");
  checkClose(reportAfterCancel.receivablesTotal, 3068, "receivables after cancellation only invoice 2");
  checkEqual(reportAfterCancel.topCustomers.length, 2, "top customers after cancellation");
  checkEqual(reportAfterCancel.topCustomers[0].name, "Mumbai Industrial Works", "top customer after cancellation");
  checkClose(reportAfterCancel.topCustomers[0].revenue, 2600, "top customer revenue after cancellation");
  checkEqual(reportAfterCancel.topMaterials.length, 2, "top materials after cancellation");
  checkClose(reportAfterCancel.topMaterials[0].revenue, 2600, "top material revenue after cancellation");
  checkClose(reportAfterCancel.topMaterials[0].profit, 500, "top material profit after cancellation");
  checkClose(reportAfterCancel.topMaterials[1].revenue, 200, "second material revenue after cancellation");

  const dashAfterCancel = await getDashboardData(ownerActor);
  checkClose(dashAfterCancel.revenueThisMonth, 2800, "dashboard revenue after cancellation");
  checkClose(dashAfterCancel.grossProfitThisMonth ?? NaN, 540, "dashboard gross profit after cancellation");
  checkClose(dashAfterCancel.netProfitThisMonth ?? NaN, -710.5, "dashboard net profit after cancellation");
  checkEqual(dashAfterCancel.invoicesThisMonth, 2, "dashboard invoice count after cancellation");
  checkClose(dashAfterCancel.outstandingTotal, 3068, "dashboard outstanding after cancellation");

  const cancelAudit = await prisma.auditLog.findFirst({
    where: { action: "INVOICE_CANCELLED", entityId: invoice1.id },
    orderBy: { createdAt: "desc" },
  });
  check(Boolean(cancelAudit), "INVOICE_CANCELLED audit log written");
  checkEqual(cancelAudit?.userId, owner.id, "cancellation audit attributed to owner");

  const cancelledPdf = await buildInvoicePdf(
    (await getInvoiceForPdf(invoice1.id)) as unknown as InvoicePdfData,
    await getSettings(),
    null,
  );
  check(cancelledPdf.subarray(0, 5).toString("latin1") === "%PDF-", "cancelled invoice PDF generates with watermark");
  await writeFile(path.join(artifactsDir, "invoice-CANCELLED-sample.pdf"), cancelledPdf);

  const postCancelReportPdf = await buildReportPdf(reportAfterCancel, settings.companyName);
  check(postCancelReportPdf.subarray(0, 5).toString("latin1") === "%PDF-", "post-cancellation report PDF generates");
  await writeFile(path.join(artifactsDir, "financial-report-post-cancel-sample.pdf"), postCancelReportPdf);

  heading("16. Settings validation & owner-only change");
  const settingsDto = toSettingsDTO(await getSettings());
  checkEqual(settingsDto.invoicePrefix, "SAT", "settings invoice prefix default");
  checkEqual(settingsDto.companyName, "SRI AMMAN TRADERS", "settings company name");
  check(settingsDto.gstRates.includes("18"), "settings expose GST rate options");
  await expectApiError(
    () => updateSettings(emp1Actor, { ...settingsDto, companyName: "Hacked Traders" }, "127.0.0.1"),
    403,
    "employee cannot edit company settings",
  );
  const updatedSettings = await updateSettings(
    ownerActor,
    {
      ...settingsDto,
      companyName: "SRI AMMAN TRADERS",
      gstin: "33AAAAA0000A1Z5",
      address: "No. 14, Industrial Estate Road",
      city: "Chennai",
      state: "Tamil Nadu",
      stateCode: "33",
      pincode: "600058",
      phone: "9876543210",
      email: "billing@sriamman.example",
      bankName: "State Bank of India",
      bankAccountNumber: "000011112222",
      bankIfsc: "SBIN0001234",
      bankBranch: "Guindy",
      termsAndConditions: "Payment due within 15 days.",
    },
    "127.0.0.1",
  );
  checkEqual(updatedSettings.gstin, "33AAAAA0000A1Z5", "owner updates company GSTIN");
  checkEqual(updatedSettings.termsAndConditions, "Payment due within 15 days.", "owner updates invoice terms");
  const settingsAudit = await prisma.auditLog.findFirst({ where: { action: "SETTINGS_UPDATED" }, orderBy: { createdAt: "desc" } });
  check(Boolean(settingsAudit), "settings update audited");

  heading("17. Employee lifecycle & deactivation guards");
  const updatedEmp2 = await updateEmployee(ownerActor, emp2.id, {
    isActive: false,
    permissions: emp2.permissions,
  });
  checkEqual(updatedEmp2.isActive, false, "owner deactivates employee");
  checkEqual(updatedEmp2.permissions.canManageInventory, true, "permissions retained on deactivation");
  const existingSession = await prisma.session.findFirst({ where: { userId: emp2.id } });
  check(existingSession === null, "deactivation removes existing sessions for that user");
  await expectApiError(
    () => updateEmployee(emp3Actor, emp1.id, { name: "Changed by reports viewer" }),
    403,
    "employee without canManageEmployees cannot edit employees",
  );
  await expectApiError(
    () => updateEmployee(emp1Actor, owner.id, { isActive: false }),
    403,
    "employee cannot modify the owner",
  );

  heading("18. Audit trail");
  const auditActions = new Set(
    (await prisma.auditLog.findMany({ select: { action: true } })).map((row) => row.action),
  );
  for (const expectedAction of [
    "OWNER_CREATED",
    "EMPLOYEE_CREATED",
    "CUSTOMER_CREATED",
    "SUPPLIER_CREATED",
    "MATERIAL_CREATED",
    "MATERIAL_PRICE_UPDATED",
    "MATERIAL_PRICE_SCHEDULED",
    "PURCHASE_RECORDED",
    "INVOICE_DRAFT_CREATED",
    "INVOICE_FINALIZED",
    "INVOICE_CANCELLED",
    "PAYMENT_RECORDED",
    "EXPENSE_RECORDED",
    "EXPENSE_DELETED",
    "STOCK_ADJUSTED",
    "SETTINGS_UPDATED",
    "EMPLOYEE_CREATED",
    "EMPLOYEE_DEACTIVATED",
  ]) {
    check(auditActions.has(expectedAction), `audit trail contains ${expectedAction}`);
  }
  const auditCount = await prisma.auditLog.count();
  check(auditCount > 20, `audit trail captured ${auditCount} entries`);

  console.log(`\n══════════════════════════════════════════════════════════`);
  if (artifactsDir) console.log(`Sample exports written to: ${artifactsDir}`);
  console.log(`ALL WORKFLOW CHECKS PASSED (${passed} assertions)`);
  console.log(`══════════════════════════════════════════════════════════\n`);
}

main()
  .catch((error: unknown) => {
    console.error(`\nWORKFLOW TEST FAILED in section "${section}":`);
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
