export type Language = 'ar' | 'en';
export type Theme = 'light' | 'dark';

export type RoleId =
  | 'owner'
  | 'chain_admin'
  | 'branch_manager'
  | 'pharmacist'
  | 'cashier'
  | 'accountant'
  | 'inventory_manager'
  | 'auditor';

export type AccessLevel =
  | 'Full'
  | 'Manage'
  | 'Approve'
  | 'Create'
  | 'Edit'
  | 'Post'
  | 'Dispense'
  | 'Sell'
  | 'Own Shift'
  | 'Shift'
  | 'Stock'
  | 'Branch'
  | 'Org'
  | 'Payroll'
  | 'Financial'
  | 'Finance'
  | 'Inventory'
  | 'Rx'
  | 'Read'
  | 'Prefs'
  | 'None';

export type ErpModuleId =
  | 'dashboard'
  | 'organizations'
  | 'branches'
  | 'products'
  | 'inventory'
  | 'purchasing'
  | 'sales_pos'
  | 'customers'
  | 'suppliers'
  | 'prescriptions'
  | 'accounting'
  | 'cashboxes'
  | 'banks'
  | 'employees'
  | 'reports'
  | 'audit_logs'
  | 'settings';

export type Phase0SectionId =
  | 'overview'
  | 'inspection'
  | 'architecture'
  | 'database'
  | 'isolation'
  | 'sync'
  | 'security'
  | 'design_ci'
  | 'roadmap';

export interface BilingualText {
  ar: string;
  en: string;
}

export interface RoleDefinition {
  id: RoleId;
  label: BilingualText;
  summary: BilingualText;
}

export interface ErpModuleDefinition {
  id: ErpModuleId;
  label: BilingualText;
  phase: number;
  iconName: string;
  permissions: Record<RoleId, AccessLevel>;
}

export interface Organization {
  id: string;
  nameAr: string;
  nameEn: string;
  defaultCurrency: 'SDG' | 'USD';
  licenseTier: 'monthly' | 'annual' | 'lifetime';
  maxBranches: number;
  maxUsers: number;
  createdAt: string;
}

export interface Branch {
  id: string;
  orgId: string;
  code: string;
  nameAr: string;
  nameEn: string;
  city: string;
  branchDbId: string;
  timezone: string;
  isActive: boolean;
}

export type PermissionId =
  | 'dashboard.view'
  | 'products.view'
  | 'products.add'
  | 'products.edit'
  | 'products.delete'
  | 'products.view_cost'
  | 'products.edit_price'
  | 'inventory.view'
  | 'inventory.add'
  | 'inventory.adjust'
  | 'inventory.transfer'
  | 'inventory.view_valuation'
  | 'purchases.view'
  | 'purchases.create'
  | 'purchases.approve'
  | 'purchases.edit'
  | 'purchases.cancel'
  | 'sales.pos_access'
  | 'sales.create'
  | 'sales.discount'
  | 'sales.cancel'
  | 'sales.return'
  | 'sales.view_reports'
  | 'customers.view'
  | 'customers.create'
  | 'customers.edit'
  | 'suppliers.view'
  | 'suppliers.create'
  | 'suppliers.edit'
  | 'prescriptions.view'
  | 'prescriptions.dispense'
  | 'accounting.view'
  | 'accounting.create_journal'
  | 'accounting.edit_journal'
  | 'accounting.view_statements'
  | 'cashboxes.view'
  | 'cashboxes.transact'
  | 'cashboxes.settle'
  | 'banks.view'
  | 'banks.transact'
  | 'banks.settle'
  | 'employees.view'
  | 'employees.manage'
  | 'reports.view'
  | 'reports.export'
  | 'reports.view_financial'
  | 'branches.manage'
  | 'settings.manage'
  | 'settings.users'
  | 'settings.roles'
  | 'settings.modules'
  | 'security.audit_log';

export interface SystemFeatures {
  /** When false (default), the ERP operates in Single Pharmacy Mode with branch selectors hidden. */
  multiBranchEnabled: boolean;
  /** Default internal location ID assigned to transactions in Single Pharmacy Mode. */
  defaultLocationId: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface Employee {
  id: string;
  orgId: string;
  branchId: string;
  username: string;
  fullName: string;
  jobTitle?: string;
  roleId: RoleId;
  phone: string;
  isActive: boolean;
  /** Legacy SHA-256 hash retained only for backward compatibility with existing records. */
  pinHash?: string;
  /** Strong PBKDF2-SHA256 password hash + per-user random salt. */
  passwordHashHex?: string;
  saltHex?: string;
  passwordIterations?: number;
  mustChangePassword?: boolean;
  /** When set, overrides role default permissions (explicit allow/deny list). */
  customPermissions?: PermissionId[];
  /** Optional assigned branch/location restriction when Multi-Branch Mode is active. */
  assignedLocationId?: string | null;
  lastLoginAt?: string | null;
}

export interface Product {
  id: string;
  orgId: string;
  sku: string;
  tradeNameAr: string;
  tradeNameEn: string;
  genericName: string;
  category: string;
  unit: string;
  barcode: string;
  salePriceMinor: number;
  costPriceMinor: number;
  reorderLevel: number;
  requiresRx: boolean;
  version: number;
}

export interface InventoryBatch {
  id: string;
  orgId: string;
  branchId: string;
  productId: string;
  warehouse: string;
  lotNumber: string;
  expiryDate: string; // YYYY-MM-DD
  qty: number;
  unitCostMinor: number;
}

export interface StockMovement {
  id: string;
  orgId: string;
  branchId: string;
  batchId: string;
  productId: string;
  type: 'opening' | 'purchase' | 'sale' | 'return_in' | 'return_out' | 'adjustment' | 'transfer_out' | 'transfer_in';
  qtyDelta: number;
  refDoc: string;
  note: string;
  createdBy: string;
  createdAt: string;
}

export interface Supplier {
  id: string;
  orgId: string;
  name: string;
  phone: string;
  creditDays: number;
  balanceMinor: number;
}

export interface Customer {
  id: string;
  orgId: string;
  fullName: string;
  phone: string;
  insuranceProvider: string;
  creditLimitMinor: number;
  balanceMinor: number;
}

export interface Prescription {
  id: string;
  orgId: string;
  branchId: string;
  rxNo: string;
  patientName: string;
  doctorName: string;
  productId: string;
  qty: number;
  dosageNote: string;
  status: 'pending' | 'dispensed';
  createdAt: string;
}

export interface PurchaseInvoice {
  id: string;
  orgId: string;
  branchId: string;
  invoiceNo: string;
  supplierId: string;
  productId: string;
  lotNumber: string;
  expiryDate: string;
  qty: number;
  unitCostMinor: number;
  totalMinor: number;
  paymentMethod: 'cash' | 'credit';
  journalEntryId: string;
  createdAt: string;
}

export interface SaleInvoiceLine {
  productId: string;
  productName: string;
  batchId: string;
  lotNumber: string;
  qty: number;
  unitPriceMinor: number;
  unitCostMinor: number;
  lineTotalMinor: number;
}

export interface SaleInvoice {
  id: string;
  orgId: string;
  branchId: string;
  receiptNo: string;
  customerId: string | null;
  customerName: string;
  paymentMethod: 'cash' | 'bank' | 'credit';
  currency: 'SDG';
  totalMinor: number;
  lines: SaleInvoiceLine[];
  journalEntryId: string;
  createdBy: string;
  createdAt: string;
}

export interface Account {
  id: string;
  orgId: string;
  code: string;
  nameAr: string;
  nameEn: string;
  type: 'asset' | 'liability' | 'equity' | 'revenue' | 'expense';
}

export interface JournalLine {
  accountId: string;
  debitMinor: number;
  creditMinor: number;
}

export interface JournalEntry {
  id: string;
  orgId: string;
  branchId: string;
  entryNo: string;
  date: string;
  description: string;
  sourceType: 'opening' | 'sale' | 'purchase' | 'cash' | 'bank' | 'manual' | 'reversal';
  sourceId: string | null;
  status: 'posted' | 'reversed';
  reversedById?: string;
  lines: JournalLine[];
  createdBy: string;
  createdAt: string;
}

export interface Cashbox {
  id: string;
  orgId: string;
  branchId: string;
  nameAr: string;
  nameEn: string;
  glAccountId: string;
  isShiftOpen: boolean;
  shiftOpenedAt: string | null;
}

export interface BankAccount {
  id: string;
  orgId: string;
  bankName: string;
  accountNumber: string;
  currency: 'SDG' | 'USD' | 'SAR';
  glAccountId: string;
}

export interface AuditLogEntry {
  id: string;
  orgId: string;
  branchId: string;
  actor: string;
  action: string;
  resourceType: string;
  resourceId: string;
  summary: string;
  prevHash: string;
  entryHash: string;
  createdAt: string;
}

export interface SyncOutboxEvent {
  eventId: string;
  idempotencyKey: string;
  orgId: string;
  branchId: string;
  eventType: string;
  summary: string;
  status: 'pending' | 'synced' | 'retry_wait' | 'conflict';
  attempts: number;
  createdAt: string;
}

export interface SalesReturn {
  id: string;
  orgId: string;
  branchId: string;
  returnNo: string;
  originalInvoiceId: string;
  originalReceiptNo: string;
  refundTotalMinor: number;
  reason: string;
  journalEntryId: string;
  createdBy: string;
  createdAt: string;
}

export interface BranchTransfer {
  id: string;
  orgId: string;
  transferNo: string;
  fromBranchId: string;
  toBranchId: string;
  productId: string;
  lotNumber: string;
  qty: number;
  createdBy: string;
  createdAt: string;
}

export interface ExchangeRate {
  currency: 'USD' | 'SAR';
  rateToSdg: number; // e.g. 2550 SDG per 1 USD
  updatedAt: string;
}

export interface CashShiftRecord {
  id: string;
  orgId: string;
  branchId: string;
  cashboxId: string;
  expectedMinor: number;
  countedMinor: number;
  varianceMinor: number;
  closedBy: string;
  closedAt: string;
}

export interface PurchaseReturn {
  id: string;
  orgId: string;
  branchId: string;
  returnNo: string;
  originalPurchaseId: string;
  originalInvoiceNo: string;
  supplierId: string;
  productId: string;
  lotNumber: string;
  qty: number;
  refundTotalMinor: number;
  reason: string;
  journalEntryId: string;
  createdBy: string;
  createdAt: string;
}

export interface PaymentVoucher {
  id: string;
  orgId: string;
  branchId: string;
  voucherNo: string;
  type: 'customer_receipt' | 'supplier_payment' | 'cash_to_bank' | 'bank_to_cash' | 'expense';
  counterpartyName: string;
  paymentMethod: 'cash' | 'bank';
  amountMinor: number;
  description: string;
  journalEntryId: string;
  createdBy: string;
  createdAt: string;
}

export interface ErpState {
  schemaVersion: number;
  features?: SystemFeatures;
  organizations: Organization[];
  branches: Branch[];
  employees: Employee[];
  products: Product[];
  batches: InventoryBatch[];
  movements: StockMovement[];
  suppliers: Supplier[];
  customers: Customer[];
  prescriptions: Prescription[];
  purchases: PurchaseInvoice[];
  purchaseReturns?: PurchaseReturn[];
  sales: SaleInvoice[];
  salesReturns?: SalesReturn[];
  branchTransfers?: BranchTransfer[];
  exchangeRates?: ExchangeRate[];
  shiftHistory?: CashShiftRecord[];
  vouchers?: PaymentVoucher[];
  accounts: Account[];
  journals: JournalEntry[];
  cashboxes: Cashbox[];
  banks: BankAccount[];
  auditLogs: AuditLogEntry[];
  outbox: SyncOutboxEvent[];
  lastSyncAt: string | null;
  receiptSeq: number;
  journalSeq: number;
  purchaseSeq: number;
}

// Phase 0 Architecture Documentation Types (preserved for docs viewer inside Settings)
export interface TableColumn {
  name: string;
  type: string;
  constraints: string;
  note: BilingualText;
}

export interface DatabaseDomain {
  id: string;
  order: number;
  name: BilingualText;
  tables: string[];
  summary: BilingualText;
  keyRules: BilingualText;
  sampleTable: string;
  columns: TableColumn[];
  indexes: string[];
}

export interface InspectionItem {
  id: string;
  item: BilingualText;
  result: BilingualText;
  status: 'nominal' | 'warning' | 'action';
  statusLabel: BilingualText;
}

export interface PhaseItem {
  phase: number;
  title: BilingualText;
  scope: BilingualText;
  status: 'ready_for_approval' | 'blocked' | 'planned';
}

export interface ChecklistItem {
  id: string;
  label: BilingualText;
  artifact: string;
  checked: boolean;
}

export interface SyncSimulationEvent {
  eventId: string;
  idempotencyKey: string;
  type: 'sale.posted' | 'stock.adjusted' | 'journal.posted' | 'price.updated';
  label: BilingualText;
  amountOrQty: string;
  status: 'pending' | 'inflight' | 'synced' | 'retry_wait' | 'conflict';
  attempts: number;
  note: BilingualText;
  createdAt: string;
}
