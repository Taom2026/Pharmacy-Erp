import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  Boxes,
  Building2,
  Clock,
  FileCheck2,
  FileText,
  GitBranch,
  Landmark,
  Layers,
  LayoutDashboard,
  PackageMinus,
  Pill,
  Receipt,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Truck,
  UserCog,
  Users,
  Wallet,
} from 'lucide-react';
import { canAccessAuditLog, canAccessModule } from '../store/permissions';
import { ErpModuleId, Language, PermissionId } from '../types/erp';
import { InventoryTabId } from './erp/CoreOpsViews';
import { SettingsSectionId } from './erp/SystemOpsViews';

interface DesktopSidebarProps {
  language: Language;
  collapsed: boolean;
  permissions: Set<PermissionId>;
  multiBranchEnabled: boolean;
  isSystemAdmin: boolean;
  activeModule: ErpModuleId;
  activeInventoryTab?: InventoryTabId;
  activeSettingsSection?: SettingsSectionId;
  pendingSyncCount: number;
  onSelectModule: (id: ErpModuleId) => void;
  onSelectInventoryTab?: (tab: InventoryTabId) => void;
  onSelectSettingsSection?: (section: SettingsSectionId) => void;
}

interface NavItem {
  key: string;
  moduleId: ErpModuleId;
  labelAr: string;
  labelEn: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  inventoryTab?: InventoryTabId;
  settingsSection?: SettingsSectionId;
  visible?: boolean;
}

interface NavGroup {
  key: string;
  labelAr?: string;
  labelEn?: string;
  items: NavItem[];
}

export function DesktopSidebar({
  language,
  collapsed,
  permissions,
  multiBranchEnabled,
  isSystemAdmin,
  activeModule,
  activeInventoryTab,
  activeSettingsSection,
  pendingSyncCount,
  onSelectModule,
  onSelectInventoryTab,
  onSelectSettingsSection,
}: DesktopSidebarProps) {
  const isAr = language === 'ar';
  const allow = (id: ErpModuleId) =>
    canAccessModule(id, permissions, { multiBranchEnabled, isSystemAdmin });
  const canManageUsers =
    isSystemAdmin || permissions.has('settings.users') || permissions.has('settings.roles');
  const canViewAudit = canAccessAuditLog(permissions, isSystemAdmin);

  const groups: NavGroup[] = [
    {
      key: 'main',
      items: [
        {
          key: 'dashboard',
          moduleId: 'dashboard',
          labelAr: 'لوحة التحكم',
          labelEn: 'Dashboard',
          icon: LayoutDashboard,
          visible: allow('dashboard'),
        },
      ],
    },
    {
      key: 'operations',
      labelAr: 'العمليات الصيدلانية',
      labelEn: 'Pharmacy Operations',
      items: [
        {
          key: 'sales_pos',
          moduleId: 'sales_pos',
          labelAr: 'نقطة البيع والمبيعات الصيدلانية',
          labelEn: 'POS & Pharmacy Sales',
          icon: Receipt,
          visible: allow('sales_pos'),
        },
        {
          key: 'purchasing',
          moduleId: 'purchasing',
          labelAr: 'المشتريات الدوائية',
          labelEn: 'Pharmaceutical Purchases',
          icon: ShoppingBag,
          visible: allow('purchasing'),
        },
        {
          key: 'prescriptions',
          moduleId: 'prescriptions',
          labelAr: 'الوصفات الطبية',
          labelEn: 'Prescriptions',
          icon: FileText,
          visible: allow('prescriptions'),
        },
      ],
    },
    {
      key: 'medicines',
      labelAr: 'الأدوية والمخزون',
      labelEn: 'Medicines & Inventory',
      items: [
        {
          key: 'products',
          moduleId: 'products',
          labelAr: 'دليل الأدوية والمستحضرات',
          labelEn: 'Medicines & Products',
          icon: Pill,
          visible: allow('products'),
        },
        {
          key: 'inv_overview',
          moduleId: 'inventory',
          inventoryTab: 'overview',
          labelAr: 'مخزون الأدوية',
          labelEn: 'Medicine Inventory',
          icon: Boxes,
          visible: allow('inventory'),
        },
        {
          key: 'inv_batches',
          moduleId: 'inventory',
          inventoryTab: 'batches',
          labelAr: 'إدارة التشغيلات',
          labelEn: 'Batch Management',
          icon: Layers,
          visible: allow('inventory'),
        },
        {
          key: 'inv_expiry_alerts',
          moduleId: 'inventory',
          inventoryTab: 'expiry_alerts',
          labelAr: 'تنبيه صلاحية الأدوية',
          labelEn: 'Medicine Expiry Alerts',
          icon: Clock,
          visible: allow('inventory'),
        },
        {
          key: 'inv_expired',
          moduleId: 'inventory',
          inventoryTab: 'expired',
          labelAr: 'الأدوية منتهية الصلاحية',
          labelEn: 'Expired Medicines',
          icon: AlertTriangle,
          visible: allow('inventory'),
        },
        {
          key: 'inv_low_stock',
          moduleId: 'inventory',
          inventoryTab: 'low_stock',
          labelAr: 'الأدوية منخفضة المخزون',
          labelEn: 'Low-Stock Medicines',
          icon: PackageMinus,
          visible: allow('inventory'),
        },
        {
          key: 'inv_movements',
          moduleId: 'inventory',
          inventoryTab: 'movements',
          labelAr: 'حركة المخزون',
          labelEn: 'Stock Movements',
          icon: ArrowLeftRight,
          visible: allow('inventory'),
        },
      ],
    },
    {
      key: 'partners',
      labelAr: 'المرضى والمورّدون',
      labelEn: 'Patients & Suppliers',
      items: [
        {
          key: 'customers',
          moduleId: 'customers',
          labelAr: 'المرضى والعملاء',
          labelEn: 'Patients & Customers',
          icon: Users,
          visible: allow('customers'),
        },
        {
          key: 'suppliers',
          moduleId: 'suppliers',
          labelAr: 'مورّدو الأدوية',
          labelEn: 'Medicine Suppliers',
          icon: Truck,
          visible: allow('suppliers'),
        },
      ],
    },
    {
      key: 'finance',
      labelAr: 'الحسابات والمالية',
      labelEn: 'Accounting & Finance',
      items: [
        {
          key: 'accounting',
          moduleId: 'accounting',
          labelAr: 'المحاسبة والقيود',
          labelEn: 'Accounting & GL',
          icon: BookOpen,
          visible: allow('accounting'),
        },
        {
          key: 'cashboxes',
          moduleId: 'cashboxes',
          labelAr: 'الخزن النقدية',
          labelEn: 'Cash Vaults',
          icon: Wallet,
          visible: allow('cashboxes'),
        },
        {
          key: 'banks',
          moduleId: 'banks',
          labelAr: 'الحسابات البنكية',
          labelEn: 'Bank Accounts',
          icon: Landmark,
          visible: allow('banks'),
        },
        {
          key: 'medical_claims',
          moduleId: 'medical_claims',
          labelAr: 'المطالبات الطبية',
          labelEn: 'Medical Claims',
          icon: FileCheck2,
          visible: allow('medical_claims'),
        },
      ],
    },
    {
      key: 'reports_org',
      labelAr: 'التقارير والفروع',
      labelEn: 'Reports & Organization',
      items: [
        {
          key: 'reports',
          moduleId: 'reports',
          labelAr: 'التقارير الصيدلانية',
          labelEn: 'Pharmacy Reports',
          icon: BarChart3,
          visible: allow('reports'),
        },
        {
          key: 'employees',
          moduleId: 'employees',
          labelAr: 'الموظفون',
          labelEn: 'Employees',
          icon: UserCog,
          visible: allow('employees'),
        },
        {
          key: 'organizations',
          moduleId: 'organizations',
          labelAr: 'المؤسسات',
          labelEn: 'Organizations',
          icon: Building2,
          visible: allow('organizations'),
        },
        {
          key: 'branches',
          moduleId: 'branches',
          labelAr: 'الفروع',
          labelEn: 'Branches',
          icon: GitBranch,
          visible: allow('branches'),
        },
      ],
    },
    {
      key: 'settings',
      labelAr: 'الإعدادات والأمان',
      labelEn: 'Settings & Security',
      items: [
        {
          key: 'settings_general',
          moduleId: 'settings',
          settingsSection: 'general',
          labelAr: 'إعدادات النظام',
          labelEn: 'System Settings',
          icon: Settings,
          visible: allow('settings'),
        },
        {
          key: 'settings_users',
          moduleId: 'settings',
          settingsSection: 'users',
          labelAr: 'إدارة المستخدمين والصلاحيات',
          labelEn: 'User Management',
          icon: Users,
          visible: allow('settings') && canManageUsers,
        },
        {
          key: 'settings_security',
          moduleId: 'settings',
          settingsSection: 'security',
          labelAr: 'الأمان ← سجل التدقيق',
          labelEn: 'Security → Audit Log',
          icon: ShieldCheck,
          visible: allow('settings') && canViewAudit,
        },
      ],
    },
  ];

  const handleClick = (item: NavItem) => {
    if (item.inventoryTab && onSelectInventoryTab) {
      onSelectInventoryTab(item.inventoryTab);
    }
    if (item.settingsSection && onSelectSettingsSection) {
      onSelectSettingsSection(item.settingsSection);
    }
    onSelectModule(item.moduleId);
  };

  const isItemActive = (item: NavItem) => {
    if (activeModule !== item.moduleId) return false;
    if (item.inventoryTab && activeInventoryTab) {
      return activeInventoryTab === item.inventoryTab;
    }
    if (item.settingsSection && activeSettingsSection) {
      return activeSettingsSection === item.settingsSection;
    }
    return true;
  };

  return (
    <aside
      className={`no-print shrink-0 flex flex-col border-e border-[var(--border-hairline)] bg-[var(--sidebar-bg)] transition-[width] duration-150 overflow-hidden ${
        collapsed ? 'w-16' : 'w-64'
      }`}
      aria-label={isAr ? 'القائمة الرئيسية' : 'Main Navigation'}
    >
      <div className="flex-1 overflow-y-auto py-3 px-2 space-y-4">
        {groups.map((group) => {
          const visibleItems = group.items.filter((i) => i.visible !== false);
          if (visibleItems.length === 0) return null;
          return (
            <div key={group.key} className="space-y-0.5">
              {!collapsed && group.labelAr && (
                <div className="px-2.5 pb-1 text-[10px] font-bold tracking-wide text-[var(--text-muted)] uppercase">
                  {isAr ? group.labelAr : group.labelEn}
                </div>
              )}
              <nav className="space-y-0.5">
                {visibleItems.map((item) => {
                  const Icon = item.icon;
                  const active = isItemActive(item);
                  const label = isAr ? item.labelAr : item.labelEn;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => handleClick(item)}
                      title={collapsed ? label : undefined}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-md text-[13px] transition-colors cursor-pointer whitespace-nowrap ${
                        collapsed ? 'justify-center' : 'justify-between'
                      } ${
                        active
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                          : 'text-[var(--text-secondary)] hover:bg-black/5 dark:hover:bg-white/5 hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                        {!collapsed && <span className="truncate">{label}</span>}
                      </span>
                      {!collapsed && item.key === 'settings_general' && pendingSyncCount > 0 && (
                        <span className="text-[11px] font-mono tabular-nums text-[#D97706] dark:text-[#F59E0B]">
                          {pendingSyncCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
