import {
  BarChart3,
  BookOpen,
  Boxes,
  Building2,
  FileCheck2,
  FileText,
  GitBranch,
  Landmark,
  LayoutDashboard,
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
import { ERP_MODULES } from '../data/architectureData';
import { canAccessModule } from '../store/permissions';
import { ErpModuleId, Language, PermissionId } from '../types/erp';

interface DesktopSidebarProps {
  language: Language;
  collapsed: boolean;
  permissions: Set<PermissionId>;
  multiBranchEnabled: boolean;
  isSystemAdmin: boolean;
  activeModule: ErpModuleId;
  pendingSyncCount: number;
  onSelectModule: (id: ErpModuleId) => void;
}

const MODULE_ICONS: Record<string, React.ComponentType<{ className?: string; strokeWidth?: number }>> = {
  LayoutDashboard,
  Building2,
  GitBranch,
  Pill,
  Boxes,
  ShoppingBag,
  Receipt,
  Users,
  Truck,
  FileCheck2,
  FileText,
  BookOpen,
  Wallet,
  Landmark,
  UserCog,
  BarChart3,
  ShieldCheck,
  Settings,
};

export function DesktopSidebar({
  language,
  collapsed,
  permissions,
  multiBranchEnabled,
  isSystemAdmin,
  activeModule,
  pendingSyncCount,
  onSelectModule,
}: DesktopSidebarProps) {
  const authorizedModules = ERP_MODULES.filter((m) =>
    canAccessModule(m.id, permissions, { multiBranchEnabled, isSystemAdmin }),
  );
  const isAr = language === 'ar';

  return (
    <aside
      className={`no-print shrink-0 flex flex-col border-e border-[var(--border-hairline)] bg-[var(--sidebar-bg)] transition-[width] duration-150 overflow-hidden ${
        collapsed ? 'w-16' : 'w-60'
      }`}
      aria-label={isAr ? 'القائمة الرئيسية' : 'Main Navigation'}
    >
      <div className="flex-1 overflow-y-auto py-3 px-2 space-y-0.5">
        {!collapsed && (
          <div className="px-2.5 pb-2 text-[11px] font-medium text-[var(--text-muted)]">
            {isAr ? 'الوحدات المصرح بها' : 'Authorized Modules'} · {authorizedModules.length}
          </div>
        )}
        <nav className="space-y-0.5">
          {authorizedModules.map((mod) => {
            const Icon = MODULE_ICONS[mod.iconName] ?? LayoutDashboard;
            const isActive = activeModule === mod.id;
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => onSelectModule(mod.id)}
                title={collapsed ? mod.label[language] : undefined}
                className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-sm transition-colors cursor-pointer whitespace-nowrap ${
                  collapsed ? 'justify-center' : 'justify-between'
                } ${
                  isActive
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                    : 'text-[var(--text-secondary)] hover:bg-black/5 dark:hover:bg-white/5 hover:text-[var(--text-primary)]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" strokeWidth={1.8} />
                  {!collapsed && <span className="truncate">{mod.label[language]}</span>}
                </span>
                {!collapsed && mod.id === 'settings' && pendingSyncCount > 0 && (
                  <span className="text-[11px] font-mono tabular-nums text-[#D97706] dark:text-[#F59E0B]">
                    {pendingSyncCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>
    </aside>
  );
}
