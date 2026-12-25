export const PERMISSION_KEYS = [
  "canCreateInvoice",
  "canViewMaterials",
  "canChangePrice",
  "canChangeGst",
  "canManageCustomers",
  "canRecordPayment",
  "canViewProfit",
  "canManageInventory",
  "canManagePurchases",
  "canManageSuppliers",
  "canManageExpenses",
  "canManageEmployees",
] as const;

export type PermissionKey = (typeof PERMISSION_KEYS)[number];
export type PermissionSet = Record<PermissionKey, boolean>;
export type Role = "OWNER" | "EMPLOYEE";

export const EMPLOYEE_DEFAULT_PERMISSIONS: PermissionSet = {
  canCreateInvoice: true,
  canViewMaterials: true,
  canChangePrice: false,
  canChangeGst: false,
  canManageCustomers: true,
  canRecordPayment: true,
  canViewProfit: false,
  canManageInventory: false,
  canManagePurchases: false,
  canManageSuppliers: false,
  canManageExpenses: false,
  canManageEmployees: false,
};

export const ALL_PERMISSIONS: PermissionSet = PERMISSION_KEYS.reduce((acc, key) => {
  acc[key] = true;
  return acc;
}, {} as PermissionSet);

export type PermissionMeta = {
  key: PermissionKey;
  label: string;
  description: string;
  group: "Billing" | "Customers & Materials" | "Operations" | "Insights & Admin";
};

export const PERMISSION_META: PermissionMeta[] = [
  {
    key: "canCreateInvoice",
    label: "Create & finalize invoices",
    description: "Prepare draft bills and finalize tax invoices.",
    group: "Billing",
  },
  {
    key: "canChangePrice",
    label: "Manage prices & price overrides",
    description: "Edit material prices, customer prices and override rates on bills.",
    group: "Customers & Materials",
  },
  {
    key: "canChangeGst",
    label: "Change GST percentage",
    description: "Manually choose GST % on invoice lines instead of the material default.",
    group: "Billing",
  },
  {
    key: "canRecordPayment",
    label: "Record payments",
    description: "Record customer and supplier payments and allocate them to invoices.",
    group: "Billing",
  },
  {
    key: "canViewMaterials",
    label: "View materials catalogue",
    description: "See materials, prices and stock levels.",
    group: "Customers & Materials",
  },
  {
    key: "canManageCustomers",
    label: "Manage customers",
    description: "Add and edit customers and view their ledgers.",
    group: "Customers & Materials",
  },
  {
    key: "canManageSuppliers",
    label: "Manage suppliers",
    description: "Add and edit supplier records.",
    group: "Customers & Materials",
  },
  {
    key: "canManagePurchases",
    label: "Record purchases",
    description: "Record supplier purchases and cancel them when stock is available.",
    group: "Operations",
  },
  {
    key: "canManageInventory",
    label: "Adjust inventory",
    description: "Perform physical stock adjustments and view stock movements.",
    group: "Operations",
  },
  {
    key: "canManageExpenses",
    label: "Manage expenses",
    description: "Record and delete business expenses with receipts.",
    group: "Operations",
  },
  {
    key: "canViewProfit",
    label: "View profit & financial reports",
    description: "Access cost of goods, gross profit, net profit and full reports.",
    group: "Insights & Admin",
  },
  {
    key: "canManageEmployees",
    label: "Manage employees",
    description: "Create and update employee accounts (within the actor's own permissions).",
    group: "Insights & Admin",
  },
];

export function permissionSetFor(role: Role, stored?: Partial<PermissionSet> | null): PermissionSet {
  if (role === "OWNER") return { ...ALL_PERMISSIONS };
  const result = { ...EMPLOYEE_DEFAULT_PERMISSIONS };
  if (stored) {
    for (const key of PERMISSION_KEYS) {
      if (typeof stored[key] === "boolean") result[key] = stored[key] as boolean;
    }
  }
  return result;
}

export function hasPermission(
  user: { role: Role; permissions: PermissionSet },
  key: PermissionKey,
): boolean {
  return user.role === "OWNER" || user.permissions[key] === true;
}
