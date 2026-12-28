import { useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Languages,
  LogOut,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Search,
  Sun,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { ROLES } from '../data/architectureData';
import { DEFAULT_BRANDING, PharmacyBranding, resolveBrandName } from '../store/brandingStore';
import { Branch, ErpModuleId, Language, Organization, RoleId, Theme } from '../types/erp';

export interface HeaderAlertItem {
  id: string;
  severity: 'danger' | 'warning' | 'info';
  title: string;
  meta: string;
  targetModule?: ErpModuleId;
}

interface DesktopHeaderProps {
  language: Language;
  theme: Theme;
  sidebarCollapsed: boolean;
  isOnline: boolean;
  org: Organization;
  branding?: PharmacyBranding;
  branches: Branch[];
  activeBranchId: string;
  multiBranchEnabled: boolean;
  userFullName: string;
  activeRole: RoleId;
  activeModuleTitle: string;
  alerts: HeaderAlertItem[];
  onOpenCommandPalette: () => void;
  onNavigateModule: (mod: ErpModuleId) => void;
  onToggleSidebar: () => void;
  onChangeBranch: (branchId: string) => void;
  onToggleOnline: () => void;
  onToggleLanguage: () => void;
  onToggleTheme: () => void;
  onLogout: () => void;
}

export function DesktopHeader({
  language,
  theme,
  sidebarCollapsed,
  isOnline,
  org,
  branding,
  branches,
  activeBranchId,
  multiBranchEnabled,
  userFullName,
  activeRole,
  activeModuleTitle,
  alerts,
  onOpenCommandPalette,
  onNavigateModule,
  onToggleSidebar,
  onChangeBranch,
  onToggleOnline,
  onToggleLanguage,
  onToggleTheme,
  onLogout,
}: DesktopHeaderProps) {
  const [alertsOpen, setAlertsOpen] = useState(false);
  const isAr = language === 'ar';
  const roleLabel = ROLES.find((r) => r.id === activeRole)?.label[language] ?? activeRole;
  const CollapseIcon = isAr
    ? sidebarCollapsed
      ? PanelRightOpen
      : PanelRightClose
    : sidebarCollapsed
      ? PanelLeftOpen
      : PanelLeftClose;

  return (
    <header className="h-14 shrink-0 flex items-center justify-between gap-3 px-4 border-b border-[var(--border-hairline)] bg-[var(--surface)] relative z-30">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onToggleSidebar}
          aria-label={isAr ? 'طي أو توسيع القائمة' : 'Toggle sidebar'}
          className="h-9 w-9 shrink-0 flex items-center justify-center rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] cursor-pointer"
        >
          <CollapseIcon className="w-4 h-4" strokeWidth={1.75} />
        </button>

        <div className="flex items-center gap-2 text-sm min-w-0">
          <span className="hidden sm:inline font-medium text-[var(--text-secondary)] whitespace-nowrap truncate max-w-[200px]">
            {resolveBrandName(branding ?? DEFAULT_BRANDING, org, language)}
          </span>
          <span className="hidden sm:inline text-[var(--text-muted)]" aria-hidden="true">/</span>
          <span className="font-semibold text-[var(--text-primary)] whitespace-nowrap truncate">
            {activeModuleTitle}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onOpenCommandPalette}
          aria-label={isAr ? 'لوحة الأوامر السريعة (Ctrl+K)' : 'Open Command Palette (Ctrl+K)'}
          className="h-9 px-2.5 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-2 cursor-pointer whitespace-nowrap"
        >
          <Search className="w-3.5 h-3.5" />
          <span className="hidden md:inline">{isAr ? 'بحث وأوامر...' : 'Commands...'}</span>
          <kbd className="hidden xl:inline text-[10px] font-mono px-1 rounded border border-[var(--border-hairline)] text-[var(--text-muted)]" dir="ltr">
            Ctrl+K
          </kbd>
        </button>

        {multiBranchEnabled && branches.length > 0 && (
          <select
            value={activeBranchId}
            onChange={(e) => onChangeBranch(e.target.value)}
            aria-label={isAr ? 'اختيار الفرع' : 'Select branch'}
            className="hidden md:block h-9 px-2.5 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-medium text-[var(--text-primary)] cursor-pointer max-w-[190px]"
          >
            {branches.map((br) => (
              <option key={br.id} value={br.id}>
                {br.code} · {isAr ? br.nameAr : br.nameEn}
              </option>
            ))}
          </select>
        )}

        <div className="relative">
          <button
            type="button"
            onClick={() => setAlertsOpen((v) => !v)}
            aria-label={isAr ? 'التنبيهات التشغيلية' : 'Operational Alerts'}
            className="h-9 px-2.5 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex items-center gap-1.5 cursor-pointer"
          >
            <Bell className="w-4 h-4 text-[var(--text-secondary)]" />
            {alerts.length > 0 && (
              <span className="text-[11px] font-mono tabular-nums font-bold text-[#D97706] dark:text-[#F59E0B]">
                {alerts.length}
              </span>
            )}
          </button>

          {alertsOpen && (
            <div
              className="fixed sm:absolute top-14 sm:top-11 end-3 sm:end-0 w-[min(360px,calc(100vw-24px))] surface-panel rounded-lg shadow-xl overflow-hidden z-50"
              role="menu"
            >
              <div className="px-4 py-2.5 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex items-center justify-between text-xs font-semibold">
                <span>{isAr ? `مركز التنبيهات (${alerts.length})` : `Live Alerts (${alerts.length})`}</span>
                <button
                  type="button"
                  onClick={() => setAlertsOpen(false)}
                  className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {isAr ? 'إغلاق' : 'Close'}
                </button>
              </div>
              <div className="max-h-72 overflow-y-auto divide-y divide-[var(--border-hairline)]">
                {alerts.length === 0 ? (
                  <div className="p-5 text-center text-xs text-[var(--text-muted)]">
                    {isAr ? 'لا توجد تنبيهات تشغيلية حالياً.' : 'No active operational alerts.'}
                  </div>
                ) : (
                  alerts.map((al) => (
                    <button
                      key={al.id}
                      type="button"
                      onClick={() => {
                        if (al.targetModule) onNavigateModule(al.targetModule);
                        setAlertsOpen(false);
                      }}
                      className="w-full px-4 py-2.5 text-start flex items-start gap-2.5 hover:bg-[var(--surface-subtle)] cursor-pointer"
                    >
                      <AlertTriangle
                        className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${
                          al.severity === 'danger'
                            ? 'text-[#DC2626]'
                            : al.severity === 'warning'
                              ? 'text-[#D97706]'
                              : 'text-[var(--accent)]'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[var(--text-primary)]">{al.title}</div>
                        <div className="text-[11px] text-[var(--text-muted)] font-mono truncate" dir="ltr">{al.meta}</div>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleOnline}
          title={isAr ? 'تبديل حالة الاتصال لاختبار وضع العمل دون إنترنت' : 'Toggle connectivity to test offline mode'}
          className="h-9 px-2.5 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          {isOnline ? (
            <>
              <Wifi className="w-3.5 h-3.5 text-[#16A34A] dark:text-[#22C55E]" />
              <span className="hidden xl:inline">{isAr ? 'متصل' : 'Online'}</span>
            </>
          ) : (
            <>
              <WifiOff className="w-3.5 h-3.5 text-[#D97706] dark:text-[#F59E0B]" />
              <span className="hidden xl:inline">{isAr ? 'دون إنترنت' : 'Offline'}</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onToggleLanguage}
          className="h-9 px-2.5 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <Languages className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
          <span className="hidden sm:inline">{isAr ? 'English' : 'العربية'}</span>
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label="Toggle theme"
          className="h-9 w-9 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex items-center justify-center cursor-pointer"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        <div className="hidden sm:flex flex-col items-end px-2 leading-tight border-s border-[var(--border-hairline)]">
          <span className="text-xs font-semibold text-[var(--text-primary)] whitespace-nowrap">
            {userFullName}
          </span>
          <span className="text-[11px] text-[var(--text-muted)] whitespace-nowrap">
            {roleLabel}
          </span>
        </div>

        <button
          type="button"
          onClick={onLogout}
          title={isAr ? 'تسجيل الخروج' : 'Sign out'}
          aria-label={isAr ? 'تسجيل الخروج' : 'Sign out'}
          className="h-9 w-9 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] hover:text-[#DC2626] dark:hover:text-[#EF4444] flex items-center justify-center cursor-pointer"
        >
          <LogOut className="w-4 h-4" strokeWidth={1.75} />
        </button>
      </div>
    </header>
  );
}
