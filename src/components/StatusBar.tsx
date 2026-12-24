import { Translations } from '../data/translations';

interface StatusBarProps {
  t: Translations;
}

export function StatusBar({ t }: StatusBarProps) {
  return (
    <footer
      className="h-7 shrink-0 flex items-center justify-between gap-4 px-3 border-t border-[var(--border-hairline)] bg-[var(--titlebar-bg)] text-[11px] text-[var(--text-secondary)] overflow-x-auto"
      aria-label="Application status bar"
    >
      <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
        <span className="font-medium text-[var(--text-primary)]">{t.statusBar.phase}</span>
        <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
        <span>{t.statusBar.runtime}</span>
      </div>
      <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0 font-mono tabular-nums">
        <span>{t.statusBar.database}</span>
        <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
        <span>{t.statusBar.direction}</span>
        <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
        <span>{t.statusBar.spec}</span>
      </div>
    </footer>
  );
}
