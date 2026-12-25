import type { PaymentMethodValue } from "@/lib/constants";
import type { PermissionSet, Role } from "@/lib/permissions";

export type SupplyTypeDTO = "INTRA_STATE" | "INTER_STATE";
export type InvoiceStatusDTO = "DRAFT" | "FINALIZED" | "PARTIALLY_PAID" | "PAID" | "CANCELLED";

export interface CurrentUserDTO {
  id: string;
  name: string;
  email: string;
  role: Role;
  permissions: PermissionSet;
}

export interface SettingsDTO {
  companyName: string;
  legalName: string | null;
  gstin: string | null;
  pan: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  stateCode: string | null;
  pincode: string | null;
  bankName: string | null;
  bankAccountNumber: string | null;
  bankIfsc: string | null;
  bankBranch: string | null;
  invoicePrefix: string;
  fyStartMonth: number;
  defaultGstRate: number;
  gstRates: string;
  logoKey: string | null;
  signatureName: string | null;
  termsAndConditions: string | null;
}

export interface WarehouseDTO {
  id: string;
  name: string;
  location: string | null;
  isDefault: boolean;
  isActive: boolean;
}

export interface MaterialDTO {
  id: string;
  code: string;
  name: string;
  grade: string | null;
  hsnCode: string | null;
  unit: string;
  gstRate: number;
  minimumStock: number;
  isActive: boolean;
  purchasePrice: number | null;
  sellingPrice: number | null;
  priceEffectiveFrom: string | null;
  scheduledChange: { purchasePrice: number | null; sellingPrice: number; effectiveFrom: string } | null;
  stockTotal: number;
}

export interface PriceHistoryDTO {
  id: string;
  materialId: string;
  materialName: string;
  oldPurchasePrice: number | null;
  newPurchasePrice: number;
  oldSellingPrice: number | null;
  newSellingPrice: number;
  effectiveFrom: string;
  reason: string | null;
  changedByName: string;
  changedAt: string;
}

export interface CustomerDTO {
  id: string;
  name: string;
  companyName: string | null;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  billingAddress: string | null;
  shippingAddress: string | null;
  state: string | null;
  stateCode: string | null;
  creditLimit: number;
  isActive: boolean;
  createdAt: string;
  invoiceCount?: number;
  totalBusiness?: number;
  outstanding?: number;
  advance?: number;
}

export interface CustomerPriceDTO {
  id: string;
  customerId: string;
  materialId: string;
  materialName: string;
  materialCode: string;
  unit: string;
  agreedPrice: number;
  validFrom: string;
  validUntil: string | null;
  createdByName: string;
  createdAt: string;
}

export interface SupplierDTO {
  id: string;
  name: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  address: string | null;
  state: string | null;
  stateCode: string | null;
  isActive: boolean;
  createdAt: string;
  purchaseCount?: number;
  totalPurchases?: number;
  totalPaid?: number;
}

export interface InvoiceItemDTO {
  id: string;
  materialId: string;
  description: string;
  hsnCode: string | null;
  quantity: number;
  unit: string;
  unitPrice: number;
  discount: number;
  gstPercentage: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  lineTotal: number;
  unitCost: number;
  costAmount: number;
  priceOverridden: boolean;
  gstOverridden: boolean;
  sortOrder: number;
}

export interface InvoicePaymentDTO {
  id: string;
  receiptNumber: string;
  paymentDate: string;
  paymentMethod: PaymentMethodValue;
  amount: number;
  transactionReference: string | null;
}

export interface InvoiceSummaryDTO {
  id: string;
  invoiceNumber: string | null;
  financialYear: string | null;
  customerId: string;
  customerName: string;
  customerCompanyName: string | null;
  customerGstin: string | null;
  customerPhone: string | null;
  invoiceDate: string;
  dueDate: string | null;
  supplyType: SupplyTypeDTO;
  taxableAmount: number;
  discountTotal: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  taxTotal: number;
  grandTotal: number;
  paidAmount: number;
  outstandingAmount: number;
  status: InvoiceStatusDTO;
  createdBy: string;
  createdByName: string;
  finalizedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
}

export interface InvoiceDTO extends InvoiceSummaryDTO {
  transportName: string | null;
  vendorCode: string | null;
  placeOfSupply: string | null;
  notes: string | null;
  customerBillingAddress: string | null;
  customerShippingAddress: string | null;
  customerState: string | null;
  customerStateCode: string | null;
  customerEmail: string | null;
  items: InvoiceItemDTO[];
  payments: InvoicePaymentDTO[];
}

export interface SupplierOptionDTO {
  id: string;
  name: string;
  gstin: string | null;
  state: string | null;
  stateCode: string | null;
}

export interface CustomerOptionDTO {
  id: string;
  name: string;
  companyName: string | null;
  gstin: string | null;
  state: string | null;
  stateCode: string | null;
  creditLimit: number;
  outstanding: number;
}

export interface MaterialOptionDTO {
  id: string;
  code: string;
  name: string;
  grade: string | null;
  hsnCode: string | null;
  unit: string;
  gstRate: number;
  purchasePrice: number | null;
  sellingPrice: number | null;
  priceEffectiveFrom: string | null;
  hasCustomerPrice?: boolean;
  stock?: number;
}

export interface CatalogMaterialDTO extends MaterialOptionDTO {
  effectivePrice: number | null;
  priceSource: "CUSTOMER" | "LIST" | "NONE";
  stock: number;
  isActive: boolean;
}

export interface PaymentAllocationDTO {
  invoiceId: string;
  invoiceNumber: string | null;
  amount: number;
}

export interface PaymentDTO {
  id: string;
  receiptNumber: string;
  partyType: "CUSTOMER" | "SUPPLIER";
  partyId: string;
  partyName: string;
  amount: number;
  paymentMethod: PaymentMethodValue;
  transactionReference: string | null;
  paymentDate: string;
  notes: string | null;
  createdByName: string;
  createdAt: string;
  allocations: PaymentAllocationDTO[];
  unallocatedAmount: number;
}

export interface PurchaseItemDTO {
  id: string;
  materialId: string;
  description: string;
  hsnCode: string | null;
  quantity: number;
  unit: string;
  unitCost: number;
  gstPercentage: number;
  taxableAmount: number;
  taxAmount: number;
  lineTotal: number;
}

export interface PurchaseDTO {
  id: string;
  purchaseNumber: string;
  supplierId: string;
  supplierName: string;
  supplierInvoiceNumber: string | null;
  purchaseDate: string;
  warehouseId: string;
  warehouseName: string;
  supplyType: SupplyTypeDTO;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  taxTotal: number;
  grandTotal: number;
  status: "RECEIVED" | "CANCELLED";
  notes: string | null;
  createdByName: string;
  createdAt: string;
  items: PurchaseItemDTO[];
}

export interface ExpenseDTO {
  id: string;
  expenseCategory: string;
  description: string;
  amount: number;
  expenseDate: string;
  paymentMethod: PaymentMethodValue;
  receiptKey: string | null;
  receiptName: string | null;
  createdByName: string;
  createdAt: string;
}

export interface StockRowDTO {
  materialId: string;
  code: string;
  name: string;
  grade: string | null;
  unit: string;
  minimumStock: number;
  totalAvailable: number;
  isLowStock: boolean;
  isActive: boolean;
  warehouses: Array<{ warehouseId: string; warehouseName: string; available: number }>;
}

export interface StockMovementDTO {
  id: string;
  materialId: string;
  materialName: string;
  materialCode: string;
  warehouseName: string;
  movementType: string;
  quantity: number;
  unit: string;
  unitCost: number | null;
  referenceType: string | null;
  referenceId: string | null;
  referenceNo: string | null;
  notes: string | null;
  createdByName: string;
  createdAt: string;
}

export interface EmployeeDTO {
  id: string;
  name: string;
  email: string;
  role: Role;
  isActive: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  permissions: PermissionSet;
}

export interface AuditLogDTO {
  id: string;
  userId: string | null;
  userName: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  oldValue: unknown;
  newValue: unknown;
  createdAt: string;
}

export interface MonthlyPointDTO {
  month: string;
  label: string;
  revenue: number;
  collections: number;
  grossProfit: number | null;
  expenses?: number | null;
  netProfit?: number | null;
}

export interface DashboardDataDTO {
  canViewProfit: boolean;
  monthLabel: string;
  revenueThisMonth: number;
  collectionsThisMonth: number;
  invoicesThisMonth: number;
  outstandingTotal: number;
  grossProfitThisMonth: number | null;
  expensesThisMonth: number | null;
  netProfitThisMonth: number | null;
  customerCount: number;
  materialCount: number;
  lowStockCount: number;
  draftCount: number;
  monthlySeries: MonthlyPointDTO[];
  recentInvoices: InvoiceSummaryDTO[];
  lowStockItems: Array<{ id: string; code: string; name: string; unit: string; available: number; minimumStock: number }>;
}

export interface ProfitAndLossDTO {
  from: string;
  to: string;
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
}

export interface ReportDataDTO {
  from: string;
  to: string;
  pnl: ProfitAndLossDTO;
  monthly: MonthlyPointDTO[];
  receivablesTotal: number;
  gstSummary: Array<{ rate: number; taxableValue: number; cgst: number; sgst: number; igst: number; tax: number }>;
  topCustomers: Array<{ customerId: string; name: string; revenue: number; outstanding: number }>;
  topMaterials: Array<{ materialId: string; name: string; quantity: number; unit: string; revenue: number; profit: number }>;
  invoices: InvoiceSummaryDTO[];
  expenseRows: ExpenseDTO[];
  paymentsTotalByMethod: Array<{ method: string; amount: number }>;
}

export interface CustomerDetailDTO {
  customer: CustomerDTO;
  invoices: InvoiceSummaryDTO[];
  payments: PaymentDTO[];
  prices: CustomerPriceDTO[];
  stats: {
    totalBusiness: number;
    outstanding: number;
    advance: number;
    netReceivable: number;
    invoiceCount: number;
    paidAmount: number;
  };
}
