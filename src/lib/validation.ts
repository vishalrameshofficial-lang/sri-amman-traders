import { z } from "zod";
import { GSTIN_REGEX } from "@/lib/constants";
import { isValidDateInput } from "@/lib/dates";
import { PERMISSION_KEYS } from "@/lib/permissions";

// ── Reusable primitives ──────────────────────────────────────

export const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use the date format YYYY-MM-DD")
  .refine(isValidDateInput, "Enter a valid calendar date");

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const uuid = z.string().regex(UUID_REGEX, "Invalid identifier");

/**
 * Optional nullable text: omitted (undefined) = leave unchanged, empty string
 * or null = clear the field, otherwise the trimmed string.
 */
function optionalText(max: number) {
  return z.preprocess(
    (v) => (v === null || (typeof v === "string" && v.trim() === "") ? null : v),
    z.string().trim().max(max, `Must be at most ${max} characters`).nullable().optional(),
  );
}

function optionalEmail() {
  return z.preprocess(
    (v) => (v === null || (typeof v === "string" && v.trim() === "") ? null : v),
    z.string().trim().toLowerCase().email("Enter a valid email address").max(160).nullable().optional(),
  );
}

function optionalGstin() {
  return z.preprocess(
    (v) => (v === null || (typeof v === "string" && v.trim() === "") ? null : v),
    z
      .string()
      .trim()
      .toUpperCase()
      .regex(GSTIN_REGEX, "GSTIN must be 15 characters, e.g. 33ABCDE1234F1Z5")
      .nullable()
      .optional(),
  );
}

function optionalStateCode() {
  return z.preprocess(
    (v) => (v === null || (typeof v === "string" && v.trim() === "") ? null : v),
    z
      .string()
      .trim()
      .regex(/^\d{1,2}$/, "State code must be a 2-digit GST state code")
      .transform((v) => v.padStart(2, "0"))
      .nullable()
      .optional(),
  );
}

function optionalUuid() {
  return z.preprocess(
    (v) => (v === "" || v === null || v === undefined ? undefined : v),
    uuid.optional(),
  );
}

const money = z.coerce
  .number({ invalid_type_error: "Enter a valid amount" })
  .finite("Enter a valid amount")
  .min(0, "Amount cannot be negative")
  .max(9_999_999_999_999, "Amount is too large");

const positiveMoney = money.refine((v) => v > 0, "Amount must be greater than zero");

const nonNegInt = z.coerce.number().int().min(0).max(1_000_000_000);

function optionalCoercedNumber(min: number, max: number) {
  return z.preprocess(
    (v) => (v === "" || v === null || v === undefined ? undefined : v),
    z.coerce
      .number({ invalid_type_error: "Enter a valid number" })
      .finite("Enter a valid number")
      .min(min, `Must be at least ${min}`)
      .max(max, `Must be at most ${max}`)
      .optional(),
  );
}

export const passwordSchema = z
  .string()
  .min(10, "Password must be at least 10 characters long")
  .max(128, "Password must be at most 128 characters long")
  .regex(/[a-z]/, "Password must include a lowercase letter")
  .regex(/[A-Z]/, "Password must include an uppercase letter")
  .regex(/[0-9]/, "Password must include a number")
  .regex(/[^A-Za-z0-9]/, "Password must include a special character");

// ── Auth ─────────────────────────────────────────────────────

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address").max(255),
  password: z.string().min(1, "Enter your password").max(200),
});

// ── Customers & suppliers ────────────────────────────────────

export const customerSchema = z.object({
  name: z.string().trim().min(1, "Customer name is required").max(200),
  companyName: optionalText(200),
  phone: optionalText(40),
  email: optionalEmail(),
  gstin: optionalGstin(),
  billingAddress: optionalText(1500),
  shippingAddress: optionalText(1500),
  state: optionalText(100),
  stateCode: optionalStateCode(),
  creditLimit: z.preprocess((v) => (v === "" || v == null ? 0 : v), money),
  isActive: z.boolean().optional(),
});

export const customerUpdateSchema = customerSchema.partial();

export const supplierSchema = z.object({
  name: z.string().trim().min(1, "Supplier name is required").max(200),
  contactPerson: optionalText(160),
  phone: optionalText(40),
  email: optionalEmail(),
  gstin: optionalGstin(),
  address: optionalText(1500),
  state: optionalText(100),
  stateCode: optionalStateCode(),
  isActive: z.boolean().optional(),
});

export const supplierUpdateSchema = supplierSchema.partial();

// ── Materials & pricing ──────────────────────────────────────

export const materialCreateSchema = z
  .object({
    code: z.string().trim().min(1, "Material code is required").max(60).transform((v) => v.toUpperCase()),
    name: z.string().trim().min(1, "Material name is required").max(200),
    grade: optionalText(120),
    hsnCode: optionalText(20),
    unit: z.string().trim().min(1, "Unit is required").max(16).transform((v) => v.toUpperCase()),
    gstRate: z.preprocess((v) => (v === "" || v == null ? 18 : v), money.max(100, "GST rate must be between 0 and 100")),
    minimumStock: z.preprocess((v) => (v === "" || v == null ? 0 : v), money.max(1_000_000_000)),
    isActive: z.boolean().optional(),
    initialPurchasePrice: optionalCoercedNumber(0, 9_999_999_999),
    initialSellingPrice: optionalCoercedNumber(0, 9_999_999_999),
    initialEffectiveFrom: dateString.optional(),
  })
  .superRefine((data, ctx) => {
    const hasPurchase = data.initialPurchasePrice !== undefined;
    const hasSelling = data.initialSellingPrice !== undefined;
    if (hasPurchase !== hasSelling) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [hasPurchase ? "initialSellingPrice" : "initialPurchasePrice"],
        message: "Enter both purchase price and selling price to set an opening price.",
      });
    }
  });

export const materialUpdateSchema = z.object({
  code: z.string().trim().min(1).max(60).transform((v) => v.toUpperCase()).optional(),
  name: z.string().trim().min(1).max(200).optional(),
  grade: optionalText(120),
  hsnCode: optionalText(20),
  unit: z.string().trim().min(1).max(16).transform((v) => v.toUpperCase()).optional(),
  gstRate: optionalCoercedNumber(0, 100),
  minimumStock: optionalCoercedNumber(0, 1_000_000_000),
  isActive: z.boolean().optional(),
});

export const materialPriceSchema = z.object({
  purchasePrice: money,
  sellingPrice: money,
  effectiveFrom: dateString,
  reason: optionalText(500),
});

export const customerPriceSchema = z
  .object({
    materialId: uuid,
    agreedPrice: positiveMoney,
    validFrom: dateString.optional(),
    validUntil: z.preprocess(
      (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
      dateString.optional(),
    ),
  })
  .refine((v) => !v.validFrom || !v.validUntil || v.validUntil >= v.validFrom, {
    message: "Valid until must be on or after valid from",
    path: ["validUntil"],
  });

// ── Invoices ─────────────────────────────────────────────────

export const invoiceItemSchema = z.object({
  materialId: uuid,
  quantity: z.coerce
    .number({ invalid_type_error: "Enter a valid quantity" })
    .finite()
    .positive("Quantity must be greater than zero")
    .max(1_000_000_000, "Quantity is too large"),
  unitPrice: optionalCoercedNumber(0, 9_999_999_999),
  discount: z.preprocess((v) => (v === "" || v == null ? 0 : v), money),
  gstPercentage: optionalCoercedNumber(0, 100),
  description: optionalText(300),
});

export const invoiceSchema = z.object({
  customerId: uuid,
  invoiceDate: dateString,
  dueDate: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    dateString.optional(),
  ),
  transportName: optionalText(200),
  vendorCode: optionalText(60),
  placeOfSupply: optionalText(100),
  notes: optionalText(2000),
  items: z.array(invoiceItemSchema).min(1, "Add at least one item to the invoice").max(200),
});

export const invoiceCreateSchema = invoiceSchema.extend({
  finalize: z.boolean().optional().default(false),
});

export const invoiceListQuerySchema = z.object({
  status: z.enum(["ALL", "DRAFT", "FINALIZED", "PARTIALLY_PAID", "PAID", "CANCELLED"]).optional().default("ALL"),
  from: dateString.optional(),
  to: dateString.optional(),
});

// ── Payments ─────────────────────────────────────────────────

export const paymentAllocationSchema = z.object({
  invoiceId: uuid,
  amount: positiveMoney,
});

export const paymentSchema = z.object({
  partyType: z.enum(["CUSTOMER", "SUPPLIER"]),
  partyId: uuid,
  amount: positiveMoney,
  paymentMethod: z.enum(["CASH", "UPI", "BANK_TRANSFER", "CHEQUE", "CARD", "OTHER"]),
  transactionReference: optionalText(120),
  paymentDate: dateString,
  notes: optionalText(500),
  allocations: z.array(paymentAllocationSchema).max(200).optional(),
});

// ── Purchases ────────────────────────────────────────────────

export const purchaseItemSchema = z.object({
  materialId: uuid,
  quantity: z.coerce.number().finite().positive("Quantity must be greater than zero").max(1_000_000_000),
  unitCost: money,
  gstPercentage: optionalCoercedNumber(0, 100),
  description: optionalText(300),
});

export const purchaseSchema = z.object({
  supplierId: uuid,
  supplierInvoiceNumber: optionalText(80),
  purchaseDate: dateString,
  warehouseId: optionalUuid(),
  notes: optionalText(2000),
  items: z.array(purchaseItemSchema).min(1, "Add at least one item").max(200),
});

// ── Expenses ─────────────────────────────────────────────────

export const expenseSchema = z.object({
  expenseCategory: z.string().trim().min(1, "Category is required").max(80),
  description: z.string().trim().min(1, "Description is required").max(400),
  amount: positiveMoney,
  expenseDate: dateString,
  paymentMethod: z.enum(["CASH", "UPI", "BANK_TRANSFER", "CHEQUE", "CARD", "OTHER"]),
  receiptKey: optionalText(300),
  receiptName: optionalText(255),
});

// ── Inventory ────────────────────────────────────────────────

export const stockAdjustSchema = z.object({
  materialId: uuid,
  warehouseId: uuid,
  quantityDelta: z.coerce
    .number({ invalid_type_error: "Enter a valid quantity" })
    .finite()
    .refine((v) => v !== 0, "Adjustment quantity cannot be zero")
    .refine((v) => Math.abs(v) <= 1_000_000_000, "Quantity is too large"),
  reason: z.string().trim().min(3, "Enter a reason (at least 3 characters)").max(300),
});

export const warehouseSchema = z.object({
  name: z.string().trim().min(1, "Warehouse name is required").max(160),
  location: optionalText(255),
  isActive: z.boolean().optional(),
  isDefault: z.boolean().optional(),
});

export const warehouseUpdateSchema = warehouseSchema.partial();

// ── Employees ────────────────────────────────────────────────

const permissionsObject = z.object(
  PERMISSION_KEYS.reduce<Record<string, z.ZodOptional<z.ZodBoolean>>>((shape, key) => {
    shape[key] = z.boolean().optional();
    return shape;
  }, {}) as { [K in (typeof PERMISSION_KEYS)[number]]: z.ZodOptional<z.ZodBoolean> },
);

export const permissionsInputSchema = permissionsObject.strict();

export const employeeCreateSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(160),
  email: z.string().trim().toLowerCase().email("Enter a valid email address").max(255),
  password: passwordSchema,
  permissions: permissionsInputSchema.optional(),
});

export const employeeUpdateSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  email: z.string().trim().toLowerCase().email("Enter a valid email address").max(255).optional(),
  isActive: z.boolean().optional(),
  password: z.preprocess((v) => (v === "" || v == null ? undefined : v), passwordSchema.optional()),
  permissions: permissionsInputSchema.optional(),
});

// ── Company settings ─────────────────────────────────────────

export const settingsUpdateSchema = z.object({
  companyName: z.string().trim().min(1, "Company name is required").max(200),
  legalName: optionalText(200),
  gstin: optionalGstin(),
  pan: optionalText(20),
  phone: optionalText(40),
  email: optionalEmail(),
  address: optionalText(1500),
  city: optionalText(100),
  state: optionalText(100),
  stateCode: optionalStateCode(),
  pincode: optionalText(16),
  bankName: optionalText(160),
  bankAccountNumber: optionalText(40),
  bankIfsc: optionalText(20),
  bankBranch: optionalText(160),
  invoicePrefix: z
    .string()
    .trim()
    .min(1, "Invoice prefix is required")
    .max(12, "Prefix must be at most 12 characters")
    .regex(/^[A-Za-z0-9/-]+$/, "Prefix can contain letters, numbers, / and -")
    .transform((v) => v.toUpperCase()),
  fyStartMonth: z.coerce.number().int().min(1).max(12),
  defaultGstRate: z.preprocess((v) => (v === "" || v == null ? 18 : v), money.max(100)),
  gstRates: z.string().max(120),
  logoKey: optionalText(300),
  signatureName: optionalText(160),
  termsAndConditions: optionalText(2000),
});

export const gstRatesStringSchema = z
  .string()
  .trim()
  .transform((value) =>
    value
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean),
  )
  .refine((parts) => parts.length <= 12, "At most 12 GST rates are allowed")
  .refine((parts) => parts.every((p) => /^\d{1,3}(\.\d{1,2})?$/.test(p) && Number(p) >= 0 && Number(p) <= 100), "Each GST rate must be a number between 0 and 100")
  .transform((parts) => Array.from(new Set(parts.map((p) => String(Number(p))))).sort((a, b) => Number(a) - Number(b)).join(","));

// ── Misc ─────────────────────────────────────────────────────

export const reportQuerySchema = z.object({
  from: dateString.optional(),
  to: dateString.optional(),
  type: z.enum(["full", "invoices", "stock", "payments"]).optional().default("full"),
  format: z.enum(["xlsx", "pdf"]).optional().default("xlsx"),
});

export const auditQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(500).optional().default(200),
  entityType: z.string().trim().max(80).optional(),
  action: z.string().trim().max(80).optional(),
});

export const idParamSchema = z.object({ id: uuid });
