import { AuditLogEntry } from '../types/erp';

export type AuditStatusKind = 'success' | 'failed' | 'warning' | 'info';
export type AuditCategory = 'security' | 'sales' | 'inventory' | 'finance' | 'contracts' | 'admin' | 'system';

export interface AuditActionMeta {
  labelAr: string;
  labelEn: string;
  category: AuditCategory;
  status: AuditStatusKind;
}

const ACTION_MAP: Record<string, AuditActionMeta> = {
  LOGIN_SUCCESS: { labelAr: 'تسجيل دخول ناجح', labelEn: 'Successful Sign-In', category: 'security', status: 'success' },
  LOGIN_FAILED: { labelAr: 'محاولة دخول فاشلة', labelEn: 'Failed Sign-In Attempt', category: 'security', status: 'failed' },
  LOGOUT: { labelAr: 'تسجيل خروج', labelEn: 'Sign-Out', category: 'security', status: 'info' },
  PASSWORD_CHANGED: { labelAr: 'تغيير كلمة المرور', labelEn: 'Password Changed', category: 'security', status: 'warning' },
  SYSTEM_ADMIN_PROVISIONED: { labelAr: 'تهيئة مسؤول النظام', labelEn: 'System Admin Provisioned', category: 'security', status: 'warning' },
  INITIAL_ADMIN_SETUP_COMPLETED: { labelAr: 'إكمال إعداد حساب مدير النظام', labelEn: 'Initial Admin Setup Completed', category: 'security', status: 'success' },
  ADMIN_PASSWORD_CHANGED: { labelAr: 'تغيير كلمة مرور مدير النظام', labelEn: 'Admin Password Changed', category: 'security', status: 'warning' },
  ADMIN_PROFILE_UPDATED: { labelAr: 'تحديث بيانات مدير النظام', labelEn: 'Admin Profile Updated', category: 'security', status: 'info' },
  SECONDARY_ADMIN_CREATED: { labelAr: 'إنشاء مسؤول إضافي', labelEn: 'Secondary Admin Created', category: 'security', status: 'warning' },
  ADMIN_STATUS_CHANGED: { labelAr: 'تعديل حالة مسؤول النظام', labelEn: 'Admin Status Updated', category: 'security', status: 'warning' },
  BANK_ACCOUNT_CREATED: { labelAr: 'إضافة حساب بنكي / تطبيق دفع', labelEn: 'Bank Account Added', category: 'finance', status: 'success' },
  BANK_ACCOUNT_UPDATED: { labelAr: 'تعديل بيانات حساب بنكي / تطبيق دفع', labelEn: 'Bank Account Updated', category: 'finance', status: 'warning' },
  BANK_ACCOUNT_ACTIVATED: { labelAr: 'تفعيل حساب بنكي', labelEn: 'Bank Account Activated', category: 'finance', status: 'success' },
  BANK_ACCOUNT_DEACTIVATED: { labelAr: 'إيقاف / أرشفة حساب بنكي', labelEn: 'Bank Account Deactivated', category: 'finance', status: 'warning' },
  BANK_ACCOUNT_DELETED: { labelAr: 'حذف حساب بنكي نهائياً', labelEn: 'Bank Account Deleted', category: 'finance', status: 'failed' },
  PERIOD_AUDIT_EXPORTED: { labelAr: 'تصدير تقرير تدقيق مالي', labelEn: 'Period Audit Report Exported', category: 'finance', status: 'info' },
  USER_CREATED: { labelAr: 'إضافة حساب مستخدم', labelEn: 'User Account Created', category: 'admin', status: 'success' },
  EMPLOYEE_CREATED: { labelAr: 'إضافة سجل موظف', labelEn: 'Employee Record Created', category: 'admin', status: 'success' },
  ORG_CREATED: { labelAr: 'إضافة مؤسسة جديدة', labelEn: 'Organization Created', category: 'admin', status: 'success' },
  BRANCH_CREATED: { labelAr: 'إضافة فرع جديد', labelEn: 'Branch Created', category: 'admin', status: 'success' },
  BRANCH_MODE_CHANGED: { labelAr: 'تغيير وضع الفروع المتعددة', labelEn: 'Multi-Branch Mode Changed', category: 'system', status: 'warning' },
  SYSTEM_SEED: { labelAr: 'تهيئة البيانات الأساسية', labelEn: 'System Initialized', category: 'system', status: 'info' },
  ALL_DATA_WIPED: { labelAr: 'حذف جميع البيانات التشغيلية', labelEn: 'All Operational Data Wiped', category: 'security', status: 'warning' },

  PRODUCT_CREATED: { labelAr: 'إضافة دواء / مستحضر', labelEn: 'Medicine Added', category: 'inventory', status: 'success' },
  PRODUCT_UPDATED: { labelAr: 'تعديل بيانات دواء', labelEn: 'Medicine Updated', category: 'inventory', status: 'info' },
  PACKAGING_CONFIG_UPDATED: { labelAr: 'تعديل وحدات التعبئة والبيع', labelEn: 'Packaging Units Updated', category: 'inventory', status: 'warning' },
  PRODUCTS_IMPORTED: { labelAr: 'استيراد قائمة أدوية', labelEn: 'Medicines Imported', category: 'inventory', status: 'success' },
  STOCK_ADJUSTED: { labelAr: 'تسوية رصيد المخزون', labelEn: 'Stock Adjusted', category: 'inventory', status: 'warning' },
  BRANCH_TRANSFER: { labelAr: 'تحويل مخزون بين الفروع', labelEn: 'Branch Stock Transfer', category: 'inventory', status: 'info' },

  SALE_POSTED: { labelAr: 'إصدار فاتورة مبيعات صيدلانية', labelEn: 'Pharmacy Sale Posted', category: 'sales', status: 'success' },
  SALES_POSTED: { labelAr: 'إصدار فاتورة مبيعات صيدلانية', labelEn: 'Pharmacy Sale Posted', category: 'sales', status: 'success' },
  SALES_RETURNED: { labelAr: 'تسجيل مرتجع أدوية (مبيعات)', labelEn: 'Medicine Sales Return', category: 'sales', status: 'warning' },
  PRESCRIPTION_CREATED: { labelAr: 'تسجيل وصفة طبية', labelEn: 'Prescription Recorded', category: 'sales', status: 'success' },
  PURCHASE_POSTED: { labelAr: 'استلام فاتورة مشتريات دوائية', labelEn: 'Purchase Invoice Posted', category: 'sales', status: 'success' },
  PURCHASE_RETURNED: { labelAr: 'تسجيل مرتجع مشتريات دوائية', labelEn: 'Purchase Return Recorded', category: 'sales', status: 'warning' },

  CUSTOMER_CREATED: { labelAr: 'إضافة مريض / عميل', labelEn: 'Patient / Customer Added', category: 'admin', status: 'success' },
  CUSTOMER_PAYMENT_RECEIVED: { labelAr: 'تحصيل دفعة من مريض / عميل', labelEn: 'Customer Payment Received', category: 'finance', status: 'success' },
  SUPPLIER_CREATED: { labelAr: 'إضافة مورّد أدوية', labelEn: 'Medicine Supplier Added', category: 'admin', status: 'success' },
  SUPPLIER_PAYMENT_POSTED: { labelAr: 'سداد دفعة لمورّد أدوية', labelEn: 'Supplier Payment Posted', category: 'finance', status: 'success' },

  JOURNAL_POSTED: { labelAr: 'ترحيل قيد محاسبي', labelEn: 'Journal Entry Posted', category: 'finance', status: 'success' },
  JOURNAL_REVERSED: { labelAr: 'عكس قيد محاسبي', labelEn: 'Journal Entry Reversed', category: 'finance', status: 'warning' },
  GL_ACCOUNT_CREATED: { labelAr: 'إنشاء حساب في دليل الحسابات', labelEn: 'GL Account Created', category: 'finance', status: 'success' },
  EXPENSE_POSTED: { labelAr: 'تسجيل مصروف تشغيلي', labelEn: 'Expense Posted', category: 'finance', status: 'info' },
  TREASURY_TRANSFER: { labelAr: 'تحويل نقدي / بنكي', labelEn: 'Treasury Transfer', category: 'finance', status: 'info' },
  SHIFT_RECONCILED: { labelAr: 'إقفال ومطابقة وردية الخزنة', labelEn: 'Cash Vault Shift Reconciled', category: 'finance', status: 'success' },
  FX_RATE_UPDATED: { labelAr: 'تحديث سعر الصرف', labelEn: 'Exchange Rate Updated', category: 'finance', status: 'info' },
  BATCH_EXPIRY_UPDATED: { labelAr: 'تعديل تاريخ صلاحية تشغيلة', labelEn: 'Batch Expiry Date Updated', category: 'inventory', status: 'warning' },
  SUPPLIER_UPDATED: { labelAr: 'تعديل بيانات مورّد أدوية', labelEn: 'Supplier Updated', category: 'admin', status: 'info' },
  SUPPLIER_DEACTIVATED: { labelAr: 'إيقاف / أرشفة مورّد أدوية', labelEn: 'Supplier Deactivated', category: 'admin', status: 'warning' },
  SUPPLIER_DELETED: { labelAr: 'حذف مورّد أدوية (بدون حركات)', labelEn: 'Supplier Deleted', category: 'admin', status: 'warning' },
  CASH_VAULT_CREATED: { labelAr: 'إضافة خزنة نقدية جديدة', labelEn: 'Cash Vault Created', category: 'finance', status: 'success' },
  CASH_VAULT_UPDATED: { labelAr: 'تعديل بيانات خزنة نقدية', labelEn: 'Cash Vault Updated', category: 'finance', status: 'info' },
  CASH_VAULT_DEACTIVATED: { labelAr: 'إيقاف / أرشفة خزنة نقدية', labelEn: 'Cash Vault Deactivated', category: 'finance', status: 'warning' },
  CASH_VAULT_DELETED: { labelAr: 'حذف خزنة نقدية (بدون حركات)', labelEn: 'Cash Vault Deleted', category: 'finance', status: 'warning' },
  PURCHASE_BATCH_POSTED: { labelAr: 'إدخال مخزون / فاتورة مشتريات دوائية', labelEn: 'Stock Entry / Purchase Posted', category: 'sales', status: 'success' },

  CONTRACT_RULE_VERSION_ACTIVATED: { labelAr: 'تفعيل قواعد تعاقد طبي جديدة', labelEn: 'Contract Rule Version Activated', category: 'contracts', status: 'warning' },
  MEDICAL_CLAIMS_SUBMITTED: { labelAr: 'رفع دفعة مطالبات طبية', labelEn: 'Medical Claims Submitted', category: 'contracts', status: 'success' },
  MEDICAL_CLAIM_PAYMENT_POSTED: { labelAr: 'تحصيل سداد مطالبة طبية', labelEn: 'Medical Claim Payment Posted', category: 'contracts', status: 'success' },
  MEDICAL_CLAIM_REJECTED: { labelAr: 'رفض مطالبة طبية', labelEn: 'Medical Claim Rejected', category: 'contracts', status: 'warning' },
};

const MODULE_MAP: Record<string, { ar: string; en: string }> = {
  auth_session: { ar: 'الأمان والجلسات', en: 'Security & Sessions' },
  system_admin: { ar: 'إدارة النظام والأمان', en: 'System Administration' },
  system_features: { ar: 'إعدادات النظام', en: 'System Settings' },
  database: { ar: 'قاعدة البيانات', en: 'Database' },
  organization: { ar: 'المؤسسات', en: 'Organizations' },
  branch: { ar: 'الفروع', en: 'Branches' },
  employee: { ar: 'إدارة المستخدمين', en: 'User Management' },
  product: { ar: 'الأدوية والمستحضرات', en: 'Medicines & Products' },
  catalog: { ar: 'دليل الأدوية', en: 'Medicine Directory' },
  inventory_batch: { ar: 'إدارة المخزون والتشغيلات', en: 'Inventory & Batches' },
  branch_transfer: { ar: 'حركة المخزون والتحويلات', en: 'Stock Transfers' },
  sale_invoice: { ar: 'الفواتير الصيدلانية', en: 'Pharmacy Invoices' },
  sales_invoice: { ar: 'الفواتير الصيدلانية', en: 'Pharmacy Invoices' },
  sales_return: { ar: 'مرتجعات الأدوية', en: 'Medicine Returns' },
  prescription: { ar: 'الوصفات الطبية', en: 'Prescriptions' },
  purchase_invoice: { ar: 'المشتريات الدوائية', en: 'Pharmaceutical Purchases' },
  purchase_return: { ar: 'مرتجعات المشتريات', en: 'Purchase Returns' },
  customer: { ar: 'المرضى والعملاء', en: 'Patients & Customers' },
  supplier: { ar: 'مورّدو الأدوية', en: 'Medicine Suppliers' },
  account: { ar: 'المحاسبة والقيود', en: 'Accounting & GL' },
  journal_entry: { ar: 'القيود اليومية', en: 'Journal Entries' },
  bank: { ar: 'الحسابات البنكية', en: 'Bank Accounts' },
  cashbox: { ar: 'الخزن النقدية', en: 'Cash Vaults' },
  voucher: { ar: 'السندات المالية', en: 'Vouchers' },
  exchange_rate: { ar: 'أسعار الصرف', en: 'Exchange Rates' },
  medical_institution: { ar: 'المؤسسات المتعاقدة', en: 'Contract Institutions' },
  medical_contract_rule: { ar: 'قواعد التعاقدات الطبية', en: 'Contract Rules' },
  medical_claim: { ar: 'المطالبات الطبية', en: 'Medical Claims' },
  medical_claim_submission: { ar: 'كشوف المطالبات الطبية', en: 'Claim Submissions' },
};

export function getAuditActionMeta(action: string, summary = ''): AuditActionMeta {
  const known = ACTION_MAP[action.toUpperCase()];
  if (known) return known;
  const normalized = action.toLowerCase();
  const isFail = normalized.includes('fail') || normalized.includes('error') || summary.toLowerCase().includes('failed');
  const isWarn = normalized.includes('reject') || normalized.includes('delete') || normalized.includes('revoke') || normalized.includes('return');
  const humanEn = action
    .split('_')
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase())
    .join(' ');
  return {
    labelAr: humanEn || 'عملية نظام',
    labelEn: humanEn || 'System Event',
    category: 'system',
    status: isFail ? 'failed' : isWarn ? 'warning' : 'info',
  };
}

export function getAuditModuleLabel(resourceType: string, isAr: boolean): string {
  const entry = MODULE_MAP[resourceType.toLowerCase()];
  if (entry) return isAr ? entry.ar : entry.en;
  return resourceType.replace(/_/g, ' ');
}

export function getAuditStatusLabel(status: AuditStatusKind, isAr: boolean): string {
  switch (status) {
    case 'success':
      return isAr ? 'مكتمل' : 'Success';
    case 'failed':
      return isAr ? 'فشل' : 'Failed';
    case 'warning':
      return isAr ? 'يتطلب مراجعة' : 'Warning';
    case 'info':
    default:
      return isAr ? 'مسجل' : 'Recorded';
  }
}

export function formatAuditDateTime(iso: string): string {
  if (!iso) return '—';
  return iso.replace('T', ' ').slice(0, 19);
}

/**
 * Redacts potential secrets, tokens, passwords, or private key material before display or export.
 */
export function redactSensitiveAuditText(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/((?:password|passwd|pwd|secret|token|pin|api[_-]?key|private[_-]?key)\s*[:=]\s*)("[^"]*"|'[^']*'|\S+)/gi, '$1[REDACTED]')
    .replace(/TOMLIC1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[REDACTED_LICENSE]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]');
}

export interface AuditLogFilterCriteria {
  search: string;
  actor: string;
  action: string;
  module: string;
  dateFrom: string;
  dateTo: string;
}

export function filterAuditLogs(
  logs: AuditLogEntry[],
  criteria: AuditLogFilterCriteria,
): AuditLogEntry[] {
  const q = criteria.search.trim().toLowerCase();
  return logs.filter((entry) => {
    if (criteria.actor !== 'ALL' && entry.actor !== criteria.actor) return false;
    if (criteria.action !== 'ALL' && entry.action !== criteria.action) return false;
    if (criteria.module !== 'ALL' && entry.resourceType !== criteria.module) return false;
    const entryDay = entry.createdAt.slice(0, 10);
    if (criteria.dateFrom && entryDay < criteria.dateFrom) return false;
    if (criteria.dateTo && entryDay > criteria.dateTo) return false;
    if (q) {
      const meta = getAuditActionMeta(entry.action, entry.summary);
      const haystack = [
        entry.actor,
        entry.action,
        meta.labelAr,
        meta.labelEn,
        getAuditModuleLabel(entry.resourceType, true),
        getAuditModuleLabel(entry.resourceType, false),
        entry.resourceId,
        redactSensitiveAuditText(entry.summary),
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

export function paginateAuditLogs<T>(
  items: T[],
  page: number,
  pageSize: number,
): { items: T[]; totalPages: number; safePage: number } {
  const size = Math.max(1, pageSize);
  const totalPages = Math.max(1, Math.ceil(items.length / size));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * size;
  return {
    items: items.slice(start, start + size),
    totalPages,
    safePage,
  };
}
