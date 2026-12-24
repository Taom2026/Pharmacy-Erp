import {
  Activity,
  BarChart3,
  BookOpen,
  Boxes,
  Building2,
  ClipboardCheck,
  Database,
  FileSearch,
  FileText,
  GitBranch,
  Landmark,
  Layers,
  LayoutDashboard,
  Palette,
  Pill,
  Receipt,
  RefreshCw,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Truck,
  UserCog,
  Users,
  Wallet,
} from 'lucide-react';
import { ERP_MODULES } from '../data/architectureData';
import { Translations } from '../data/translations';
import { ErpModuleId, Language, Phase0SectionId, RoleId } from '../types/erp';

interface SidebarProps {
  t: Translations;
  language: Language;
  collapsed: boolean;
  activeRole: RoleId;
  activeView: { kind: 'phase0'; id: Phase0SectionId } | { kind: 'module'; id: ErpModuleId };
  onSelectPhase0: (id: Phase0SectionId) => void;
  onSelectModule: (id: ErpModuleId) => void;
}

const PHASE0_ITEMS: { id: Phase0SectionId; icon: React.ComponentType<{ className?: string; strokeWidth?: number }> }[] = [
  { id: 'overview', icon: Activity },
  { id: 'inspection', icon: FileSearch },
  { id: 'architecture', icon: Layers },
  { id: 'database', icon: Database },
  { id: 'isolation', icon: Building2 },
  { id: 'sync', icon: RefreshCw },
  { id: 'security', icon: ShieldCheck },
  { id: 'design_ci', icon: Palette },
  { id: 'roadmap', icon: ClipboardCheck },
];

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
  FileText,
  BookOpen,
  Wallet,
  Landmark,
  UserCog,
  BarChart3,
  ShieldCheck,
  Settings,
};

export function Sidebar({
  t,
  language,
  collapsed,
  activeRole,
  activeView,
  onSelectPhase0,
  onSelectModule,
}: SidebarProps) {
  const authorizedModules = ERP_MODULES.filter((m) => m.permissions[activeRole] !== 'None');
  const hiddenCount = ERP_MODULES.length - authorizedModules.length;

  return (
    <aside
      className={`shrink-0 flex flex-col border-e border-[var(--border-hairline)] bg-[var(--sidebar-bg)] transition-[width] duration-150 overflow-hidden ${
        collapsed ? 'w-16' : 'w-64'
      }`}
      aria-label={t.sidebar.phase0Group}
    >
      <div className="flex-1 overflow-y-auto py-3 px-2 space-y-5">
        {/* Phase 0 Architecture Documentation Navigation */}
        <div>
          {!collapsed && (
            <div className="px-2.5 pb-2 text-xs font-medium text-[var(--text-muted)] truncate">
              {t.sidebar.phase0Group}
            </div>
          )}
          <nav className="space-y-0.5">
            {PHASE0_ITEMS.map(({ id, icon: Icon }) => {
              const isActive = activeView.kind === 'phase0' && activeView.id === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectPhase0(id)}
                  title={collapsed ? t.sections[id].label : undefined}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-sm transition-colors cursor-pointer whitespace-nowrap ${
                    collapsed ? 'justify-center' : 'justify-start'
                  } ${
                    isActive
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                      : 'text-[var(--text-secondary)] hover:bg-black/5 dark:hover:bg-white/5 hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" strokeWidth={1.85} />
                  {!collapsed && <span className="truncate">{t.sections[id].label}</span>}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="border-t border-[var(--border-hairline)] mx-1" />

        {/* Live Permission-Aware ERP Module Navigation Preview */}
        <div>
          {!collapsed && (
            <div className="px-2.5 pb-2 space-y-0.5">
              <div className="text-xs font-medium text-[var(--text-muted)] truncate">
                {t.sidebar.erpModulesGroup}
              </div>
              <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                {authorizedModules.length} {t.sidebar.authorizedCount}
                <span className="mx-1.5" aria-hidden="true">·</span>
                {hiddenCount} {t.sidebar.hiddenByRole}
              </div>
            </div>
          )}
          <nav className="space-y-0.5">
            {authorizedModules.map((mod) => {
              const Icon = MODULE_ICONS[mod.iconName] ?? LayoutDashboard;
              const isActive = activeView.kind === 'module' && activeView.id === mod.id;
              return (
                <button
                  key={mod.id}
                  type="button"
                  onClick={() => onSelectModule(mod.id)}
                  title={collapsed ? mod.label[language] : undefined}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-md text-[13px] transition-colors cursor-pointer whitespace-nowrap ${
                    collapsed ? 'justify-center' : 'justify-between'
                  } ${
                    isActive
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                      : 'text-[var(--text-secondary)] hover:bg-black/5 dark:hover:bg-white/5 hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                    {!collapsed && <span className="truncate">{mod.label[language]}</span>}
                  </span>
                  {!collapsed && (
                    <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)] shrink-0">
                      P{mod.phase}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </div>
    </aside>
  );
}
