import { isNativeTauriRuntime } from '../bridge/desktopBridge';
import { APP_VERSION } from '../store/updaterStore';
import { Language } from '../types/erp';

interface DesktopStatusBarProps {
  language: Language;
  isOnline: boolean;
  branchDbId: string;
  pendingSyncCount: number;
  lastSyncAt: string | null;
}

export function DesktopStatusBar({
  language,
  isOnline,
  branchDbId,
  pendingSyncCount,
  lastSyncAt,
}: DesktopStatusBarProps) {
  const isAr = language === 'ar';
  const isNative = isNativeTauriRuntime();

  return (
    <footer className="no-print h-7 shrink-0 flex items-center justify-between gap-4 px-3 border-t border-[var(--border-hairline)] bg-[var(--titlebar-bg)] text-[11px] text-[var(--text-secondary)] overflow-x-auto">
      <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
        <span className={isOnline ? 'text-[#16A34A] dark:text-[#22C55E] font-medium' : 'text-[#D97706] dark:text-[#F59E0B] font-medium'}>
          {isOnline ? (isAr ? 'متصل' : 'Online') : (isAr ? 'وضع دون إنترنت' : 'Offline Mode')}
        </span>
        <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
        <span>
          {isNative
            ? (isAr ? 'SQLite محلي (Tauri v2)' : 'Local SQLite (Tauri v2)')
            : (isAr ? 'معاينة ويب · مخزن محلي تجريبي' : 'Web Preview · Local Sandbox Store')}
        </span>
        <span className="hidden sm:inline text-[var(--text-muted)]" aria-hidden="true">·</span>
        <span className="hidden sm:inline font-mono text-[var(--text-muted)]" dir="ltr">
          {branchDbId}
        </span>
      </div>

      <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0 font-mono tabular-nums">
        <span>
          {isAr ? 'معلق:' : 'Pending:'} {pendingSyncCount}
        </span>
        <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
        <span>
          {isAr ? 'آخر مزامنة:' : 'Last Sync:'}{' '}
          {lastSyncAt ? lastSyncAt.slice(11, 19) : isAr ? 'لم تتم' : 'Never'}
        </span>
        <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
        <span>v{APP_VERSION}</span>
      </div>
    </footer>
  );
}
