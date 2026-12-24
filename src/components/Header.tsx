import { Languages, Moon, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, Sun } from 'lucide-react';
import { ROLES } from '../data/architectureData';
import { Translations } from '../data/translations';
import { Language, RoleId, Theme } from '../types/erp';

interface HeaderProps {
  t: Translations;
  language: Language;
  theme: Theme;
  sidebarCollapsed: boolean;
  activeRole: RoleId;
  breadcrumbCurrent: string;
  onToggleSidebar: () => void;
  onChangeRole: (role: RoleId) => void;
  onToggleLanguage: () => void;
  onToggleTheme: () => void;
}

export function Header({
  t,
  language,
  theme,
  sidebarCollapsed,
  activeRole,
  breadcrumbCurrent,
  onToggleSidebar,
  onChangeRole,
  onToggleLanguage,
  onToggleTheme,
}: HeaderProps) {
  const isRtl = language === 'ar';
  const CollapseIcon = isRtl
    ? sidebarCollapsed
      ? PanelRightOpen
      : PanelRightClose
    : sidebarCollapsed
      ? PanelLeftOpen
      : PanelLeftClose;

  return (
    <header className="h-14 shrink-0 flex items-center justify-between gap-4 px-4 border-b border-[var(--border-hairline)] bg-[var(--surface)]">
      {/* Left / Start: Sidebar toggle + Breadcrumb */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onToggleSidebar}
          aria-label={sidebarCollapsed ? t.header.expandSidebar : t.header.collapseSidebar}
          title={sidebarCollapsed ? t.header.expandSidebar : t.header.collapseSidebar}
          className="h-9 w-9 shrink-0 flex items-center justify-center rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer"
        >
          <CollapseIcon className="w-4 h-4" strokeWidth={1.75} />
        </button>

        <nav className="flex items-center gap-2 text-sm min-w-0" aria-label="Breadcrumb">
          <span className="hidden md:inline text-[var(--text-muted)] whitespace-nowrap truncate max-w-[200px]">
            {t.header.orgName}
          </span>
          <span className="hidden md:inline text-[var(--text-muted)]" aria-hidden="true">
            /
          </span>
          <span className="font-semibold text-[var(--text-primary)] whitespace-nowrap truncate">
            {breadcrumbCurrent}
          </span>
        </nav>
      </div>

      {/* Right / End: Role Perspective Selector, Language, Theme */}
      <div className="flex items-center gap-2 shrink-0">
        <label className="hidden sm:flex items-center gap-2 text-xs text-[var(--text-muted)] whitespace-nowrap">
          <span>{t.header.rolePreview}</span>
          <select
            value={activeRole}
            onChange={(e) => onChangeRole(e.target.value as RoleId)}
            aria-label={t.header.rolePreview}
            className="h-9 px-2.5 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-medium text-[var(--text-primary)] cursor-pointer focus:outline-none focus:border-[var(--accent)]"
          >
            {ROLES.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label[language]}
              </option>
            ))}
          </select>
        </label>

        <button
          type="button"
          onClick={onToggleLanguage}
          className="h-9 px-3 shrink-0 flex items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors whitespace-nowrap cursor-pointer"
        >
          <Languages className="w-3.5 h-3.5 text-[var(--text-secondary)]" strokeWidth={1.75} />
          <span>{t.header.languageToggle}</span>
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? t.header.themeLight : t.header.themeDark}
          title={theme === 'dark' ? t.header.themeLight : t.header.themeDark}
          className="h-9 px-3 shrink-0 flex items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors whitespace-nowrap cursor-pointer"
        >
          {theme === 'dark' ? (
            <Sun className="w-3.5 h-3.5 text-[var(--text-secondary)]" strokeWidth={1.75} />
          ) : (
            <Moon className="w-3.5 h-3.5 text-[var(--text-secondary)]" strokeWidth={1.75} />
          )}
          <span className="hidden lg:inline">
            {theme === 'dark' ? t.header.themeLight : t.header.themeDark}
          </span>
        </button>
      </div>
    </header>
  );
}
