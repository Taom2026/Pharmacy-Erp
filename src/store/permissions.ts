import { ErpModuleId, PermissionId, RoleId } from '../types/erp';

export interface PermissionDefinition {
  id: PermissionId;
  group: string;
  groupLabelAr: string;
  groupLabelEn: string;
  labelAr: string;
  labelEn: string;
}

export const PERMISSION_CATALOG: PermissionDefinition[] = [
  // Dashboard
  { id: 'dashboard.view', group: 'dashboard', groupLabelAr: 'لوحة التحكم', groupLabelEn: 'Dashboard', labelAr: 'عرض لوحة التحكم', labelEn: 'View dashboard' },

  // Products (Medicines & Products)
  { id: 'products.view', group: 'products', groupLabelAr: 'الأدوية والمستحضرات', groupLabelEn: 'Medicines & Products', labelAr: 'عرض الأدوية والمستحضرات', labelEn: 'View medicines & products' },
  { id: 'products.add', group: 'products', groupLabelAr: 'الأدوية والمستحضرات', groupLabelEn: 'Medicines & Products', labelAr: 'إضافة أدوية ومستحضرات', labelEn: 'Add medicines & products' },
  { id: 'products.edit', group: 'products', groupLabelAr: 'الأدوية والمستحضرات', groupLabelEn: 'Medicines & Products', labelAr: 'تعديل الأدوية والمستحضرات', labelEn: 'Edit medicines & products' },
  { id: 'products.delete', group: 'products', groupLabelAr: 'الأدوية والمستحضرات', groupLabelEn: 'Medicines & Products', labelAr: 'حذف الأدوية والمستحضرات', labelEn: 'Delete medicines & products' },
  { id: 'products.view_cost', group: 'products', groupLabelAr: 'الأدوية والمستحضرات', groupLabelEn: 'Medicines & Products', labelAr: 'عرض أسعار الشراء والتكلفة', labelEn: 'View purchase prices' },
  { id: 'products.edit_price', group: 'products', groupLabelAr: 'الأدوية والمستحضرات', groupLabelEn: 'Medicines & Products', labelAr: 'تعديل أسعار البيع', labelEn: 'Change selling prices' },

  // Inventory
  { id: 'inventory.view', group: 'inventory', groupLabelAr: 'المخزون', groupLabelEn: 'Inventory', labelAr: 'عرض المخزون', labelEn: 'View inventory' },
  { id: 'inventory.add', group: 'inventory', groupLabelAr: 'المخزون', groupLabelEn: 'Inventory', labelAr: 'إضافة رصيد مخزني', labelEn: 'Add stock' },
  { id: 'inventory.adjust', group: 'inventory', groupLabelAr: 'المخزون', groupLabelEn: 'Inventory', labelAr: 'تسوية المخزون', labelEn: 'Adjust stock' },
  { id: 'inventory.transfer', group: 'inventory', groupLabelAr: 'المخزون', groupLabelEn: 'Inventory', labelAr: 'تحويل بين الفروع', labelEn: 'Transfer stock' },
  { id: 'inventory.view_valuation', group: 'inventory', groupLabelAr: 'إدارة المخزون', groupLabelEn: 'Inventory Management', labelAr: 'عرض تقييم المخزون', labelEn: 'View stock valuation' },
  { id: 'inventory.edit_expiry', group: 'inventory', groupLabelAr: 'إدارة المخزون', groupLabelEn: 'Inventory Management', labelAr: 'تعديل تاريخ صلاحية التشغيلة', labelEn: 'Edit batch expiry date' },

  // Purchases
  { id: 'purchases.view', group: 'purchases', groupLabelAr: 'المشتريات', groupLabelEn: 'Purchases', labelAr: 'عرض المشتريات', labelEn: 'View purchases' },
  { id: 'purchases.create', group: 'purchases', groupLabelAr: 'المشتريات', groupLabelEn: 'Purchases', labelAr: 'إنشاء أوامر شراء', labelEn: 'Create purchase orders' },
  { id: 'purchases.approve', group: 'purchases', groupLabelAr: 'المشتريات', groupLabelEn: 'Purchases', labelAr: 'اعتماد المشتريات', labelEn: 'Approve purchases' },
  { id: 'purchases.edit', group: 'purchases', groupLabelAr: 'المشتريات', groupLabelEn: 'Purchases', labelAr: 'تعديل المشتريات', labelEn: 'Edit purchases' },
  { id: 'purchases.cancel', group: 'purchases', groupLabelAr: 'المشتريات', groupLabelEn: 'Purchases', labelAr: 'إلغاء أو إرجاع المشتريات', labelEn: 'Cancel/return purchases' },

  // Sales & POS
  { id: 'sales.pos_access', group: 'sales', groupLabelAr: 'المبيعات ونقطة البيع', groupLabelEn: 'Sales & POS', labelAr: 'الوصول لنقطة البيع', labelEn: 'Access POS' },
  { id: 'sales.create', group: 'sales', groupLabelAr: 'المبيعات ونقطة البيع', groupLabelEn: 'Sales & POS', labelAr: 'إنشاء فواتير بيع', labelEn: 'Create sales' },
  { id: 'sales.discount', group: 'sales', groupLabelAr: 'المبيعات ونقطة البيع', groupLabelEn: 'Sales & POS', labelAr: 'تطبيق الخصومات', labelEn: 'Apply discounts' },
  { id: 'sales.cancel', group: 'sales', groupLabelAr: 'المبيعات ونقطة البيع', groupLabelEn: 'Sales & POS', labelAr: 'إلغاء الفواتير', labelEn: 'Cancel sales' },
  { id: 'sales.return', group: 'sales', groupLabelAr: 'المبيعات ونقطة البيع', groupLabelEn: 'Sales & POS', labelAr: 'تنفيذ المرتجعات', labelEn: 'Process returns' },
  { id: 'sales.view_reports', group: 'sales', groupLabelAr: 'المبيعات ونقطة البيع', groupLabelEn: 'Sales & POS', labelAr: 'عرض تقارير المبيعات', labelEn: 'View sales reports' },

  // Customers
  { id: 'customers.view', group: 'customers', groupLabelAr: 'العملاء', groupLabelEn: 'Customers', labelAr: 'عرض العملاء', labelEn: 'View customers' },
  { id: 'customers.create', group: 'customers', groupLabelAr: 'العملاء', groupLabelEn: 'Customers', labelAr: 'إضافة عملاء', labelEn: 'Create customers' },
  { id: 'customers.edit', group: 'customers', groupLabelAr: 'العملاء', groupLabelEn: 'Customers', labelAr: 'تعديل العملاء', labelEn: 'Edit customers' },

  // Suppliers
  { id: 'suppliers.view', group: 'suppliers', groupLabelAr: 'مورّدو الأدوية', groupLabelEn: 'Medicine Suppliers', labelAr: 'عرض الموردين', labelEn: 'View suppliers' },
  { id: 'suppliers.create', group: 'suppliers', groupLabelAr: 'مورّدو الأدوية', groupLabelEn: 'Medicine Suppliers', labelAr: 'إضافة موردين', labelEn: 'Add suppliers' },
  { id: 'suppliers.edit', group: 'suppliers', groupLabelAr: 'مورّدو الأدوية', groupLabelEn: 'Medicine Suppliers', labelAr: 'تعديل الموردين', labelEn: 'Edit suppliers' },
  { id: 'suppliers.delete', group: 'suppliers', groupLabelAr: 'مورّدو الأدوية', groupLabelEn: 'Medicine Suppliers', labelAr: 'حذف أو إيقاف الموردين', labelEn: 'Delete or deactivate suppliers' },

  // Prescriptions
  { id: 'prescriptions.view', group: 'prescriptions', groupLabelAr: 'الوصفات الطبية', groupLabelEn: 'Prescriptions', labelAr: 'عرض الوصفات', labelEn: 'View prescriptions' },
  { id: 'prescriptions.dispense', group: 'prescriptions', groupLabelAr: 'الوصفات الطبية', groupLabelEn: 'Prescriptions', labelAr: 'صرف الوصفات الطبية', labelEn: 'Dispense prescriptions' },

  // Accounting
  { id: 'accounting.view', group: 'accounting', groupLabelAr: 'المحاسبة والقيود', groupLabelEn: 'Accounting', labelAr: 'عرض الحسابات والقيود', labelEn: 'View accounts' },
  { id: 'accounting.create_journal', group: 'accounting', groupLabelAr: 'المحاسبة والقيود', groupLabelEn: 'Accounting', labelAr: 'إنشاء قيود يومية', labelEn: 'Create journal entries' },
  { id: 'accounting.edit_journal', group: 'accounting', groupLabelAr: 'المحاسبة والقيود', groupLabelEn: 'Accounting', labelAr: 'تعديل أو عكس القيود', labelEn: 'Edit/reverse entries' },
  { id: 'accounting.view_statements', group: 'accounting', groupLabelAr: 'المحاسبة والقيود', groupLabelEn: 'Accounting', labelAr: 'عرض القوائم المالية', labelEn: 'View financial statements' },

  // Cash Vaults & Banks
  { id: 'cashboxes.view', group: 'cashboxes', groupLabelAr: 'الخزن النقدية', groupLabelEn: 'Cash Vaults', labelAr: 'عرض أرصدة الخزن', labelEn: 'View cash vault balances' },
  { id: 'cashboxes.transact', group: 'cashboxes', groupLabelAr: 'الخزن النقدية', groupLabelEn: 'Cash Vaults', labelAr: 'تسجيل حركات الخزنة', labelEn: 'Record cash vault transactions' },
  { id: 'cashboxes.settle', group: 'cashboxes', groupLabelAr: 'الخزن النقدية', groupLabelEn: 'Cash Vaults', labelAr: 'إقفال وتسوية الورديات', labelEn: 'Manage shift settlements' },
  { id: 'cashboxes.manage', group: 'cashboxes', groupLabelAr: 'الخزن النقدية', groupLabelEn: 'Cash Vaults', labelAr: 'إنشاء وتعديل الخزن النقدية', labelEn: 'Create & manage cash vaults' },

  { id: 'banks.view', group: 'banks', groupLabelAr: 'الحسابات البنكية', groupLabelEn: 'Bank Accounts', labelAr: 'عرض أرصدة البنوك', labelEn: 'View bank balances' },
  { id: 'banks.transact', group: 'banks', groupLabelAr: 'الحسابات البنكية', groupLabelEn: 'Bank Accounts', labelAr: 'تسجيل حركات بنكية', labelEn: 'Record bank transactions' },
  { id: 'banks.settle', group: 'banks', groupLabelAr: 'الحسابات البنكية', groupLabelEn: 'Bank Accounts', labelAr: 'إدارة التسويات البنكية', labelEn: 'Manage bank settlements' },
  { id: 'banks.edit', group: 'banks', groupLabelAr: 'الحسابات البنكية', groupLabelEn: 'Bank Accounts', labelAr: 'تعديل الحسابات البنكية وتطبيقات الدفع', labelEn: 'Edit bank accounts & payment apps' },
  { id: 'banks.deactivate', group: 'banks', groupLabelAr: 'الحسابات البنكية', groupLabelEn: 'Bank Accounts', labelAr: 'إيقاف أو أرشفة الحسابات البنكية', labelEn: 'Deactivate/archive bank accounts' },
  { id: 'banks.delete', group: 'banks', groupLabelAr: 'الحسابات البنكية', groupLabelEn: 'Bank Accounts', labelAr: 'حذف الحسابات البنكية غير المرتبطة بحركات', labelEn: 'Delete unlinked bank accounts' },

  // Employees & Reports
  { id: 'employees.view', group: 'employees', groupLabelAr: 'الموظفون', groupLabelEn: 'Employees', labelAr: 'عرض الموظفين', labelEn: 'View employees' },
  { id: 'employees.manage', group: 'employees', groupLabelAr: 'الموظفون', groupLabelEn: 'Employees', labelAr: 'إدارة الموظفين', labelEn: 'Manage employees' },

  { id: 'reports.view', group: 'reports', groupLabelAr: 'التقارير', groupLabelEn: 'Reports', labelAr: 'عرض التقارير التشغيلية', labelEn: 'View reports' },
  { id: 'reports.export', group: 'reports', groupLabelAr: 'التقارير', groupLabelEn: 'Reports', labelAr: 'تصدير التقارير', labelEn: 'Export reports' },
  { id: 'reports.view_financial', group: 'reports', groupLabelAr: 'التقارير', groupLabelEn: 'Reports', labelAr: 'الوصول للتقارير المالية', labelEn: 'Access financial reports' },
  { id: 'reports.audit_period', group: 'reports', groupLabelAr: 'التقارير', groupLabelEn: 'Reports', labelAr: 'التدقيق الشهري والسنوي للمبيعات والمشتريات', labelEn: 'Perform monthly & annual sales/purchases audits' },
  { id: 'reports.view_employee_tx', group: 'reports', groupLabelAr: 'التقارير', groupLabelEn: 'Reports', labelAr: 'عرض تفاصيل معاملات الموظفين', labelEn: 'View detailed employee transactions' },

  // Branches, Settings & Security
  { id: 'branches.manage', group: 'branches', groupLabelAr: 'الفروع', groupLabelEn: 'Branches', labelAr: 'إدارة الفروع', labelEn: 'Manage branches' },
  { id: 'settings.manage', group: 'settings', groupLabelAr: 'الإعدادات والأمان', groupLabelEn: 'Settings & Security', labelAr: 'إدارة إعدادات النظام', labelEn: 'Manage system settings' },
  { id: 'settings.users', group: 'settings', groupLabelAr: 'الإعدادات والأمان', groupLabelEn: 'Settings & Security', labelAr: 'إدارة المستخدمين', labelEn: 'Manage users' },
  { id: 'settings.roles', group: 'settings', groupLabelAr: 'الإعدادات والأمان', groupLabelEn: 'Settings & Security', labelAr: 'إدارة الأدوار والصلاحيات', labelEn: 'Manage roles & permissions' },
  { id: 'settings.modules', group: 'settings', groupLabelAr: 'الإعدادات والأمان', groupLabelEn: 'Settings & Security', labelAr: 'تفعيل الوحدات الاختيارية', labelEn: 'Configure optional modules' },
  { id: 'security.audit_log', group: 'settings', groupLabelAr: 'الإعدادات والأمان', groupLabelEn: 'Settings & Security', labelAr: 'عرض سجل التدقيق الأمني', labelEn: 'View security audit log' },

  // Medical Contracts & Institutions
  { id: 'contracts.view', group: 'contracts', groupLabelAr: 'التعاقدات الطبية والمطالبات', groupLabelEn: 'Medical Contracts & Claims', labelAr: 'عرض التعاقدات والمؤسسات', labelEn: 'View contracts & institutions' },
  { id: 'contracts.create', group: 'contracts', groupLabelAr: 'التعاقدات الطبية والمطالبات', groupLabelEn: 'Medical Contracts & Claims', labelAr: 'إضافة مؤسسات طبية جديدة', labelEn: 'Create contract institutions' },
  { id: 'contracts.edit', group: 'contracts', groupLabelAr: 'التعاقدات الطبية والمطالبات', groupLabelEn: 'Medical Contracts & Claims', labelAr: 'تعديل بيانات المؤسسات والعقود', labelEn: 'Edit contract institutions' },
  { id: 'contracts.manage_rules', group: 'contracts', groupLabelAr: 'التعاقدات الطبية والمطالبات', groupLabelEn: 'Medical Contracts & Claims', labelAr: 'إدارة نسب وسقوف التغطية وإصداراتها', labelEn: 'Manage contract rules & versions' },
  { id: 'contracts.invoice', group: 'contracts', groupLabelAr: 'التعاقدات الطبية والمطالبات', groupLabelEn: 'Medical Contracts & Claims', labelAr: 'إصدار فواتير التعاقد الطبي في الكاشير', labelEn: 'Issue medical contract invoices' },
  { id: 'contracts.override', group: 'contracts', groupLabelAr: 'التعاقدات الطبية والمطالبات', groupLabelEn: 'Medical Contracts & Claims', labelAr: 'تجاوز نسب التحمل يدوياً (بمبرر موثق)', labelEn: 'Override co-payment percentages' },
  { id: 'contracts.submit_claims', group: 'contracts', groupLabelAr: 'التعاقدات الطبية والمطالبات', groupLabelEn: 'Medical Contracts & Claims', labelAr: 'رفع المطالبات الشهرية للمؤسسات', labelEn: 'Submit monthly claim batches' },
  { id: 'contracts.record_payments', group: 'contracts', groupLabelAr: 'التعاقدات الطبية والمطالبات', groupLabelEn: 'Medical Contracts & Claims', labelAr: 'تسجيل دفعات وسداد المؤسسات والرفض', labelEn: 'Record payments & claim rejections' },
  { id: 'contracts.view_ledger', group: 'contracts', groupLabelAr: 'التعاقدات الطبية والمطالبات', groupLabelEn: 'Medical Contracts & Claims', labelAr: 'عرض دفتر ذمم المؤسسات وكشوف الحساب', labelEn: 'View institution ledger & statements' },
  { id: 'contracts.export_reports', group: 'contracts', groupLabelAr: 'التعاقدات الطبية والمطالبات', groupLabelEn: 'Medical Contracts & Claims', labelAr: 'تصدير تقارير وكشوف المطالبات', labelEn: 'Export claim reports & statements' },
];

export const ALL_PERMISSIONS: PermissionId[] = PERMISSION_CATALOG.map((p) => p.id);

export const ROLE_DEFAULT_PERMISSIONS: Record<RoleId, PermissionId[]> = {
  owner: [...ALL_PERMISSIONS],
  chain_admin: [...ALL_PERMISSIONS],
  branch_manager: [
    'dashboard.view',
    'products.view', 'products.add', 'products.edit', 'products.view_cost', 'products.edit_price',
    'inventory.view', 'inventory.add', 'inventory.adjust', 'inventory.transfer', 'inventory.view_valuation', 'inventory.edit_expiry',
    'purchases.view', 'purchases.create', 'purchases.approve', 'purchases.edit',
    'sales.pos_access', 'sales.create', 'sales.discount', 'sales.return', 'sales.view_reports',
    'customers.view', 'customers.create', 'customers.edit',
    'suppliers.view', 'suppliers.create', 'suppliers.edit',
    'prescriptions.view', 'prescriptions.dispense',
    'cashboxes.view', 'cashboxes.transact', 'cashboxes.settle',
    'employees.view',
    'reports.view', 'reports.export', 'reports.audit_period', 'reports.view_employee_tx',
    'contracts.view', 'contracts.invoice', 'contracts.submit_claims', 'contracts.view_ledger', 'contracts.export_reports',
  ],
  pharmacist: [
    'dashboard.view',
    'products.view',
    'inventory.view',
    'sales.pos_access', 'sales.create', 'sales.return',
    'customers.view', 'customers.create',
    'prescriptions.view', 'prescriptions.dispense',
    'cashboxes.view', 'cashboxes.transact',
    'contracts.view', 'contracts.invoice',
  ],
  cashier: [
    'dashboard.view',
    'products.view',
    'sales.pos_access', 'sales.create',
    'customers.view', 'customers.create',
    'cashboxes.view', 'cashboxes.transact',
    'contracts.view', 'contracts.invoice',
  ],
  accountant: [
    'dashboard.view',
    'products.view', 'products.view_cost',
    'inventory.view', 'inventory.view_valuation',
    'purchases.view',
    'sales.view_reports',
    'customers.view', 'suppliers.view',
    'accounting.view', 'accounting.create_journal', 'accounting.edit_journal', 'accounting.view_statements',
    'cashboxes.view', 'cashboxes.transact', 'cashboxes.settle',
    'banks.view', 'banks.transact', 'banks.settle', 'banks.edit', 'banks.deactivate',
    'reports.view', 'reports.export', 'reports.view_financial', 'reports.audit_period', 'reports.view_employee_tx',
    'contracts.view', 'contracts.submit_claims', 'contracts.record_payments', 'contracts.view_ledger', 'contracts.export_reports',
  ],
  inventory_manager: [
    'dashboard.view',
    'products.view', 'products.add', 'products.edit', 'products.view_cost',
    'inventory.view', 'inventory.add', 'inventory.adjust', 'inventory.transfer', 'inventory.view_valuation', 'inventory.edit_expiry',
    'purchases.view', 'purchases.create', 'purchases.edit',
    'suppliers.view', 'suppliers.create', 'suppliers.edit',
    'reports.view',
  ],
  auditor: [
    'dashboard.view',
    'products.view', 'products.view_cost',
    'inventory.view', 'inventory.view_valuation',
    'purchases.view',
    'sales.view_reports',
    'customers.view', 'suppliers.view',
    'accounting.view', 'accounting.view_statements',
    'cashboxes.view', 'banks.view',
    'employees.view',
    'reports.view', 'reports.export', 'reports.view_financial', 'reports.audit_period', 'reports.view_employee_tx',
    'security.audit_log',
    'contracts.view', 'contracts.view_ledger', 'contracts.export_reports',
  ],
};

export function resolveEffectivePermissions(
  roleId: RoleId,
  customPermissions?: PermissionId[],
  isSystemAdmin = false,
): Set<PermissionId> {
  if (isSystemAdmin) {
    return new Set(ALL_PERMISSIONS);
  }
  if (Array.isArray(customPermissions)) {
    const validSet = new Set<PermissionId>(ALL_PERMISSIONS);
    return new Set(customPermissions.filter((p) => validSet.has(p)));
  }
  return new Set(ROLE_DEFAULT_PERMISSIONS[roleId] ?? []);
}

export function hasPermission(
  permissions: Set<PermissionId>,
  required: PermissionId,
  isSystemAdmin = false,
): boolean {
  if (isSystemAdmin) return true;
  return permissions.has(required);
}

export function canAccessModule(
  moduleId: ErpModuleId,
  permissions: Set<PermissionId>,
  options: {
    multiBranchEnabled: boolean;
    isSystemAdmin?: boolean;
  },
): boolean {
  const isAdmin = Boolean(options.isSystemAdmin);

  // Audit Log is removed from main navigation (lives strictly under Settings -> Security -> Audit Log)
  if (moduleId === 'audit_logs') return false;
  // Organizations management is part of optional multi-branch / admin settings
  if (moduleId === 'organizations') return isAdmin && options.multiBranchEnabled;
  // Branches appear ONLY when Multi-Branch Mode is enabled AND permitted
  if (moduleId === 'branches') {
    return options.multiBranchEnabled && (isAdmin || permissions.has('branches.manage'));
  }

  if (isAdmin) return true;

  switch (moduleId) {
    case 'dashboard':
      return permissions.has('dashboard.view');
    case 'products':
      return permissions.has('products.view');
    case 'inventory':
      return permissions.has('inventory.view');
    case 'purchasing':
      return permissions.has('purchases.view');
    case 'sales_pos':
      return permissions.has('sales.pos_access') || permissions.has('sales.create');
    case 'customers':
      return permissions.has('customers.view');
    case 'suppliers':
      return permissions.has('suppliers.view');
    case 'prescriptions':
      return permissions.has('prescriptions.view') || permissions.has('prescriptions.dispense');
    case 'accounting':
      return permissions.has('accounting.view');
    case 'cashboxes':
      return permissions.has('cashboxes.view');
    case 'banks':
      return permissions.has('banks.view');
    case 'employees':
      return permissions.has('employees.view') || permissions.has('employees.manage');
    case 'medical_claims':
      return (
        permissions.has('contracts.view_ledger') ||
        permissions.has('contracts.submit_claims') ||
        permissions.has('contracts.record_payments') ||
        permissions.has('contracts.export_reports')
      );
    case 'reports':
      return permissions.has('reports.view') || permissions.has('reports.view_financial');
    case 'settings':
      return (
        permissions.has('settings.manage') ||
        permissions.has('settings.users') ||
        permissions.has('settings.roles') ||
        permissions.has('settings.modules') ||
        permissions.has('security.audit_log') ||
        permissions.has('contracts.view') ||
        permissions.has('contracts.manage_rules')
      );
    default:
      return false;
  }
}

export function canAccessAuditLog(
  permissions: Set<PermissionId>,
  isSystemAdmin = false,
): boolean {
  return isSystemAdmin || permissions.has('security.audit_log');
}
