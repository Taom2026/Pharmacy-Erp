import { Minus, Square, Copy, X } from 'lucide-react';
import { Translations } from '../data/translations';
import { PharmacyBranding, SYSTEM_BRAND } from '../store/brandingStore';
import { BrandLogo } from './BrandLogo';

interface TitleBarProps {
  t: Translations;
  branding?: PharmacyBranding;
  brandTitle?: string;
  isMaximized: boolean;
  onMinimize: () => void;
  onToggleMaximize: () => void;
  onClose: () => void;
}

export function PharmacyEmblem() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect
        x="2"
        y="2"
        width="20"
        height="20"
        rx="5"
        className="fill-[var(--accent)]"
      />
      <path
        d="M12 6.5V17.5M6.5 12H17.5"
        stroke="white"
        strokeWidth="2.5"
        strokeLinecap="round"
        className="dark:stroke-[#0B1117]"
      />
    </svg>
  );
}

export function TitleBar({
  t,
  branding,
  brandTitle,
  isMaximized,
  onMinimize,
  onToggleMaximize,
  onClose,
}: TitleBarProps) {
  const orgTitle = brandTitle?.trim();
  const showOrgTitle = Boolean(orgTitle && orgTitle !== SYSTEM_BRAND.name);
  return (
    <div
      className="no-print h-9 shrink-0 select-none flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--titlebar-bg)] text-[var(--text-primary)]"
      role="banner"
    >
      <div className="flex items-center gap-2.5 px-3 min-w-0">
        {branding ? (
          <BrandLogo branding={branding} size="xs" alt={orgTitle || SYSTEM_BRAND.name} />
        ) : (
          <PharmacyEmblem />
        )}
        <span className="text-xs font-bold whitespace-nowrap" dir="ltr">
          {SYSTEM_BRAND.name}
        </span>
        {showOrgTitle && (
          <>
            <span className="text-xs text-[var(--text-muted)]" aria-hidden="true">
              ·
            </span>
            <span className="text-xs font-medium text-[var(--text-primary)] whitespace-nowrap truncate">
              {orgTitle}
            </span>
          </>
        )}
        <span className="hidden sm:inline text-xs text-[var(--text-muted)]" aria-hidden="true">
          ·
        </span>
        <span className="hidden sm:inline text-xs text-[var(--text-secondary)] whitespace-nowrap truncate">
          {t.phaseTag}
        </span>
      </div>

      <div className="flex items-center h-full shrink-0" dir="ltr">
        <button
          type="button"
          onClick={onMinimize}
          title={t.windowControls.minimize}
          aria-label={t.windowControls.minimize}
          className="h-full w-11 flex items-center justify-center text-[var(--text-secondary)] hover:bg-black/8 dark:hover:bg-white/10 transition-colors cursor-pointer"
        >
          <Minus className="w-3.5 h-3.5" strokeWidth={1.75} />
        </button>
        <button
          type="button"
          onClick={onToggleMaximize}
          title={isMaximized ? t.windowControls.restore : t.windowControls.maximize}
          aria-label={isMaximized ? t.windowControls.restore : t.windowControls.maximize}
          className="h-full w-11 flex items-center justify-center text-[var(--text-secondary)] hover:bg-black/8 dark:hover:bg-white/10 transition-colors cursor-pointer"
        >
          {isMaximized ? (
            <Copy className="w-3 h-3" strokeWidth={1.75} />
          ) : (
            <Square className="w-3 h-3" strokeWidth={1.75} />
          )}
        </button>
        <button
          type="button"
          onClick={onClose}
          title={t.windowControls.close}
          aria-label={t.windowControls.close}
          className="h-full w-11 flex items-center justify-center text-[var(--text-secondary)] hover:bg-[#DC2626] hover:text-white transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" strokeWidth={1.75} />
        </button>
      </div>
    </div>
  );
}
