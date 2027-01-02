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
  | 'medical_claims'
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
  | 'inventory.edit_expiry'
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
  | 'suppliers.delete'
  | 'prescriptions.view'
  | 'prescriptions.dispense'
  | 'accounting.view'
  | 'accounting.create_journal'
  | 'accounting.edit_journal'
  | 'accounting.view_statements'
  | 'cashboxes.view'
  | 'cashboxes.transact'
  | 'cashboxes.settle'
  | 'cashboxes.manage'
  | 'banks.view'
  | 'banks.transact'
  | 'banks.settle'
  | 'banks.edit'
  | 'banks.deactivate'
  | 'banks.delete'
  | 'employees.view'
  | 'employees.manage'
  | 'reports.view'
  | 'reports.export'
  | 'reports.view_financial'
  | 'reports.audit_period'
  | 'reports.view_employee_tx'
  | 'branches.manage'
  | 'settings.manage'
  | 'settings.users'
  | 'settings.roles'
  | 'settings.modules'
  | 'security.audit_log'
  | 'contracts.view'
  | 'contracts.create'
  | 'contracts.edit'
  | 'contracts.manage_rules'
  | 'contracts.invoice'
  | 'contracts.override'
  | 'contracts.submit_claims'
  | 'contracts.record_payments'
  | 'contracts.view_ledger'
  | 'contracts.export_reports';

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

export interface PackagingUnitConfig {
  /** Stable identifier within the product (e.g. 'unit-carton', 'unit-strip', 'unit-tablet'). */
  id?: string;
  /** Primary/English display name (e.g. 'Carton', 'Strip', 'Tablet'). */
  name: string;
  /** Optional Arabic display name (e.g. 'كرتونة', 'شريط', 'حبة'). */
  nameAr?: string;
  /** How many of the next smaller packaging unit are inside 1 of this unit (>= 1). Smallest = 1. */
  containsCount?: number;
  /** Total count of the smallest base stock-tracking unit inside 1 of this unit (derived). */
  multiplier: number;
  /** Optional unique barcode assigned directly to this packaging unit. */
  barcode: string;
  /** Purchase cost per 1 of this packaging unit in integer minor units (piasters). */
  purchasePriceMinor?: number;
  /** Selling price per 1 of this packaging unit in integer minor units (piasters). */
  salePriceMinor: number;
  /** True when the administrator manually overrode the purchase price. */
  purchasePriceOverridden?: boolean;
  /** True when the administrator manually overrode the selling price. */
  salePriceOverridden?: boolean;
  /** Whether this unit is available for selection in POS sales (defaults to true). */
  isSellable?: boolean;
  /** Whether this unit is available for selection in purchasing (defaults to true). */
  isPurchasable?: boolean;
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
  /** Optional alternative, outer-pack, or unit barcodes mapped to the same product. */
  altBarcodes?: string[];
  /** Optional internal pharmacy lookup code. */
  internalCode?: string;
  /** Optional smallest stock-tracking unit name (e.g. 'Tablet', 'حبة'). */
  baseUnitName?: string;
  /** Optional default unit ID used in purchasing forms. */
  defaultPurchaseUnitId?: string;
  /** Optional default unit ID used in POS sales. */
  defaultSaleUnitId?: string;
  /** Optional package/selling units ordered largest -> smallest, with dedicated barcodes and prices. */
  packageUnits?: PackagingUnitConfig[];
  /** Optional dosage strength or concentration (e.g. 500mg). */
  dosageStrength?: string;
  /** Optional dosage form (e.g. Tablet, Syrup, Injection). */
  dosageForm?: string;
  /** Optional package size description (e.g. 20 Tablets / Box). */
  packageSize?: string;
  /** Optional manufacturer name. */
  manufacturer?: string;
  /** Optional additional clinical/storage notes. */
  notes?: string;
  salePriceMinor: number;
  costPriceMinor: number;
  reorderLevel: number;
  requiresRx: boolean;
  version: number;
}

export interface ExpiryDateChangeRecord {
  id: string;
  orgId: string;
  branchId: string;
  batchId: string;
  productId: string;
  productName: string;
  lotNumber: string;
  previousExpiryDate: string;
  newExpiryDate: string;
  reason: string;
  changedBy: string;
  changedAt: string;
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
  /** Optional immutable history of expiry date corrections for this batch. */
  expiryHistory?: ExpiryDateChangeRecord[];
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
  /** Optional packaging unit metadata captured at transaction time (qtyDelta is always base units). */
  unitName?: string;
  unitQty?: number;
  conversionFactor?: number;
}

export interface Supplier {
  id: string;
  orgId: string;
  name: string;
  phone: string;
  creditDays: number;
  balanceMinor: number;
  contactPerson?: string;
  address?: string;
  email?: string;
  taxNo?: string;
  notes?: string;
  /** Defaults to true when omitted for backward compatibility. */
  isActive?: boolean;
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
  paymentMethod: 'cash' | 'bank' | 'credit';
  journalEntryId: string;
  createdAt: string;
  /** Optional metadata added by the redesigned multi-item stock-entry workflow. */
  purchaseGroupId?: string;
  batchId?: string;
  supplierInvoiceNo?: string;
  purchaseDate?: string;
  referenceNo?: string;
  discountMinor?: number;
  additionalCostsMinor?: number;
  paidAmountMinor?: number;
  remainingBalanceMinor?: number;
  sellingPriceMinor?: number;
  bankId?: string | null;
  cashboxId?: string | null;
  notes?: string;
  createdBy?: string;
  idempotencyKey?: string;
  /** Original purchase packaging unit snapshot (qty & unitCostMinor remain normalized to base unit). */
  unitId?: string;
  unitName?: string;
  purchaseUnitQty?: number;
  purchaseUnitCostMinor?: number;
  conversionFactor?: number;
}

export interface SaleInvoiceLine {
  productId: string;
  productName: string;
  batchId: string;
  lotNumber: string;
  /** Deducted quantity in the medicine's smallest base stock-tracking unit. */
  qty: number;
  /** Unit price per base unit (for legacy compatibility). */
  unitPriceMinor: number;
  /** Batch cost per base unit. */
  unitCostMinor: number;
  lineTotalMinor: number;
  /** Original packaging unit snapshot captured at sale time. */
  unitId?: string;
  unitName?: string;
  unitQty?: number;
  conversionFactor?: number;
  unitSalePriceMinor?: number;
}

export type InvoicePaymentMethod = 'cash' | 'bank' | 'credit';
export type InvoicePaymentStatus = 'posted' | 'reversed' | 'cancelled';

export interface InvoicePaymentEntry {
  id: string;
  invoiceId: string;
  orgId: string;
  branchId: string;
  paymentMethod: InvoicePaymentMethod;
  /** Nullable for non-bank methods (cash / credit). References BankAccount.id. */
  bankId: string | null;
  bankNameSnapshot?: string | null;
  amountMinor: number;
  currency: 'SDG';
  referenceNo?: string | null;
  paymentDate: string;
  createdBy: string;
  status: InvoicePaymentStatus;
}

export interface SaleInvoice {
  id: string;
  orgId: string;
  branchId: string;
  receiptNo: string;
  customerId: string | null;
  customerName: string;
  paymentMethod: InvoicePaymentMethod;
  /** Nullable FK to BankAccount.id when paid via single bank payment. */
  bankId?: string | null;
  bankReferenceNo?: string | null;
  /** Structured payment entries supporting cash, single bank, mixed, and multi-bank payments. */
  payments?: InvoicePaymentEntry[];
  invoiceType?: 'cash' | 'medical_contract';
  subtotalMinor?: number;
  discountMinor?: number;
  currency: 'SDG';
  totalMinor: number;
  lines: SaleInvoiceLine[];
  journalEntryId: string;
  contractSnapshot?: ContractInvoiceSnapshot;
  /** Optional customer-facing invoice note entered in POS More Options. */
  notes?: string;
  /** Optional internal staff transaction note (not printed on customer receipt). */
  internalNote?: string;
  createdBy: string;
  createdAt: string;
}

export type BeneficiaryType = 'employee' | 'relative_first_degree';
export type RuleBeneficiaryScope = 'any' | BeneficiaryType;
export type MedicalContractStatus = 'active' | 'inactive' | 'expired' | 'suspended';
export type MedicalClaimStatus =
  | 'not_submitted'
  | 'submitted'
  | 'partially_paid'
  | 'fully_paid'
  | 'rejected'
  | 'cancelled';

export interface MedicalInstitution {
  id: string;
  orgId: string;
  code: string;
  nameAr: string;
  nameEn: string;
  contractNumber: string;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  status: MedicalContractStatus;
  eligibleCategories: string[];
  allowCustomerDiscounts: boolean;
  requiresBeneficiaryCode: boolean;
  requiresBeneficiaryName: boolean;
  requiresBeneficiaryType: boolean;
  requiresRelationship: boolean;
  requiresPrescriptionNo: boolean;
  claimsCycleDays: number;
  claimsContact?: string;
  notes?: string;
  attachmentNote?: string;
  receivableGlCode: string; // defaults to '1120'
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface MedicalContractRule {
  id: string;
  orgId: string;
  institutionId: string;
  version: number;
  nameAr: string;
  nameEn: string;
  beneficiaryScope: RuleBeneficiaryScope;
  /** Basis points 0..10000 (e.g., 2500 = 25.00%) */
  patientRateBps: number;
  /** Basis points 0..10000 (e.g., 7500 = 75.00%) */
  institutionRateBps: number;
  /** Null means unlimited coverage ceiling. Minor units (100 = 1.00 SDG). */
  coverageLimitMinor: number | null;
  /** Optional cap on contractual patient contribution (excluding excess). */
  maxPatientContributionMinor: number | null;
  /** When true, amounts above coverageLimitMinor are paid 100% by patient in cash. */
  excessPaidByPatient: boolean;
  /** Allow customer/invoice discounts before applying contract split. */
  allowCustomerDiscounts: boolean;
  /** Optional product category filter; empty array = all categories eligible. */
  eligibleProductCategories: string[];
  effectiveFrom: string; // YYYY-MM-DD
  effectiveTo: string | null; // YYYY-MM-DD or null for open-ended
  isActive: boolean;
  supersedesRuleId?: string | null;
  createdBy: string;
  createdAt: string;
}

export interface ContractInvoiceSnapshot {
  institutionId: string;
  institutionCode: string;
  institutionNameAr: string;
  institutionNameEn: string;
  contractNumber: string;
  ruleId: string;
  ruleVersion: number;
  beneficiaryCode: string;
  beneficiaryName: string;
  beneficiaryType: BeneficiaryType;
  relationship: 'same_person' | 'first_degree_relative' | null;
  /** Deprecated — kept optional only for reading historical finalized snapshots. */
  prescriptionNo?: string;
  originalSubtotalMinor: number;
  appliedDiscountMinor: number;
  eligibleInvoiceMinor: number;
  coverageLimitMinor: number | null;
  coveredAmountMinor: number;
  excessAmountMinor: number;
  appliedPatientRateBps: number;
  appliedInstitutionRateBps: number;
  contractualPatientMinor: number;
  excessPatientMinor: number;
  patientContributionMinor: number;
  institutionContributionMinor: number;
  actualPatientPaymentMinor: number;
  patientPaymentMethod: 'cash' | 'bank' | 'credit';
  remainingPatientBalanceMinor: number;
  overridden: boolean;
  overrideReason?: string;
  overrideBy?: string;
  status: 'finalized' | 'returned' | 'cancelled';
  finalizedAt: string;
  finalizedBy: string;
}

export interface MedicalClaim {
  id: string;
  orgId: string;
  branchId: string;
  claimNumber: string;
  invoiceId: string;
  receiptNo: string;
  invoiceDate: string; // YYYY-MM-DD
  institutionId: string;
  institutionNameSnapshotAr: string;
  institutionNameSnapshotEn: string;
  contractNumberSnapshot: string;
  ruleId: string;
  ruleVersion: number;
  beneficiaryCode: string;
  beneficiaryName: string;
  beneficiaryType: BeneficiaryType;
  /** Deprecated — kept optional only for reading historical claims. */
  prescriptionNo?: string;
  invoiceTotalMinor: number;
  patientShareMinor: number;
  institutionShareMinor: number;
  paidAmountMinor: number;
  rejectedAmountMinor: number;
  remainingBalanceMinor: number;
  status: MedicalClaimStatus;
  submissionId: string | null;
  submissionRefNo: string | null;
  submittedAt: string | null;
  rejectionReason: string | null;
  reclassifiedToAccountCode?: string | null;
  journalEntryId: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface MedicalClaimSubmission {
  id: string;
  orgId: string;
  branchId: string;
  institutionId: string;
  institutionNameSnapshot: string;
  referenceNo: string;
  periodStart: string; // YYYY-MM-DD
  periodEnd: string;   // YYYY-MM-DD
  claimIds: string[];
  invoiceCount: number;
  totalClaimedMinor: number;
  notes?: string;
  submittedBy: string;
  submittedAt: string;
}

export interface MedicalClaimPayment {
  id: string;
  orgId: string;
  branchId: string;
  receiptNo: string;
  institutionId: string;
  claimId: string;
  amountMinor: number;
  paymentMethod: 'cash' | 'bank';
  /** Nullable FK to BankAccount.id when paid via "بنكي". */
  bankId?: string | null;
  referenceNo?: string;
  notes?: string;
  journalEntryId: string;
  recordedBy: string;
  recordedAt: string;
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
  /** Marks the primary Main Cash Vault ("الخزنة الرئيسية") for this org/branch. */
  isPrimary?: boolean;
  description?: string;
  /** Defaults to true when omitted for backward compatibility. */
  isActive?: boolean;
  createdAt?: string;
  createdBy?: string;
}

export type BankPaymentAppType = 'bank' | 'bankak' | 'ocash' | 'custom';

export interface BankAccount {
  id: string;
  orgId: string;
  bankName: string;
  accountNumber: string;
  /** Optional registered account holder name. */
  accountHolderName?: string;
  /** Optional payment application type (Bankak, O-Cash, regular bank, or custom app). */
  paymentAppType?: BankPaymentAppType;
  /** Optional account description or usage note. */
  description?: string;
  currency: 'SDG' | 'USD' | 'SAR';
  glAccountId: string;
  /** Defaults to true when omitted for backward compatibility with existing records. */
  isActive?: boolean;
  updatedAt?: string;
  updatedBy?: string;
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
  /** Original purchase packaging unit snapshot retained for audit clarity. */
  unitName?: string;
  unitQty?: number;
  conversionFactor?: number;
}

export interface PaymentVoucher {
  id: string;
  orgId: string;
  branchId: string;
  voucherNo: string;
  type: 'customer_receipt' | 'supplier_payment' | 'cash_to_bank' | 'bank_to_cash' | 'expense';
  counterpartyName: string;
  paymentMethod: 'cash' | 'bank';
  /** Nullable FK to BankAccount.id when paid via bank transfer / payment app. */
  bankId?: string | null;
  referenceNo?: string | null;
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
  medicalInstitutions?: MedicalInstitution[];
  medicalContractRules?: MedicalContractRule[];
  medicalClaims?: MedicalClaim[];
  medicalClaimSubmissions?: MedicalClaimSubmission[];
  medicalClaimPayments?: MedicalClaimPayment[];
  expiryEditHistory?: ExpiryDateChangeRecord[];
  lastSyncAt: string | null;
  receiptSeq: number;
  journalSeq: number;
  purchaseSeq: number;
  claimSeq?: number;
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
