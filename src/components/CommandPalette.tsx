import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Command,
  Languages,
  LogOut,
  Moon,
  Pill,
  Receipt,
  Search,
  Sun,
  Truck,
  Users,
  Wifi,
} from 'lucide-react';
import { formatMoneyMinor } from '../bridge/desktopBridge';
import { ERP_MODULES } from '../data/architectureData';
import { canAccessModule } from '../store/permissions';
import { ErpModuleId, ErpState, Language, PermissionId, RoleId, Theme } from '../types/erp';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  state: ErpState;
  orgId: string;
  language: Language;
  theme: Theme;
  isOnline: boolean;
  roleId: RoleId;
  permissions: Set<PermissionId>;
  multiBranchEnabled: boolean;
  isSystemAdmin: boolean;
  onNavigate: (mod: ErpModuleId) => void;
  onToggleLanguage: () => void;
  onToggleTheme: () => void;
  onToggleOnline: () => void;
  onOpenDocs: () => void;
  onLogout: () => void;
}

interface PaletteItem {
  id: string;
  group: string;
  title: string;
  subtitle: string;
  icon: 'module' | 'action' | 'product' | 'customer' | 'supplier' | 'receipt';
  onSelect: () => void;
}

export function CommandPalette({
  open,
  onClose,
  state,
  orgId,
  language,
  theme,
  isOnline,
  roleId,
  permissions,
  multiBranchEnabled,
  isSystemAdmin,
  onNavigate,
  onToggleLanguage,
  onToggleTheme,
  onToggleOnline,
  onOpenDocs,
  onLogout,
}: CommandPaletteProps) {
  const isAr = language === 'ar';
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  const authorizedModules = useMemo(
    () =>
      ERP_MODULES.filter((m) =>
        canAccessModule(m.id, permissions, { multiBranchEnabled, isSystemAdmin }),
      ),
    [permissions, multiBranchEnabled, isSystemAdmin]
  );

  const canAccess = (mod: ErpModuleId) => authorizedModules.some((m) => m.id === mod);

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();
    const list: PaletteItem[] = [];

    // Modules
    for (const m of authorizedModules) {
      list.push({
        id: `mod-${m.id}`,
        group: isAr ? 'الوحدات المصرح بها' : 'Authorized Modules',
        title: m.label[language],
        subtitle: m.id,
        icon: 'module',
        onSelect: () => {
          onNavigate(m.id);
          onClose();
        },
      });
    }

    // Quick desktop actions
    const actions: PaletteItem[] = [
      {
        id: 'act-lang',
        group: isAr ? 'إجراءات سريعة' : 'Quick Actions',
        title: isAr ? 'التبديل إلى اللغة الإنجليزية (LTR)' : 'Switch to Arabic (RTL)',
        subtitle: 'Ctrl+Shift+L',
        icon: 'action',
        onSelect: () => { onToggleLanguage(); onClose(); },
      },
      {
        id: 'act-theme',
        group: isAr ? 'إجراءات سريعة' : 'Quick Actions',
        title: theme === 'dark' ? (isAr ? 'تفعيل الوضع الفاتح' : 'Switch to Light Theme') : (isAr ? 'تفعيل الوضع الداكن' : 'Switch to Dark Theme'),
        subtitle: 'Ctrl+Shift+D',
        icon: 'action',
        onSelect: () => { onToggleTheme(); onClose(); },
      },
      ...(import.meta.env.DEV
        ? [
            {
              id: 'act-net',
              group: isAr ? 'إجراءات سريعة' : 'Quick Actions',
              title: isOnline ? (isAr ? 'محاكاة انقطاع الإنترنت' : 'Simulate Offline Mode') : (isAr ? 'استعادة الاتصال' : 'Reconnect Online'),
              subtitle: isOnline ? 'Online → Offline' : 'Offline → Online',
              icon: 'action' as const,
              onSelect: () => { onToggleOnline(); onClose(); },
            },
          ]
        : []),
      {
        id: 'act-docs',
        group: isAr ? 'إجراءات سريعة' : 'Quick Actions',
        title: isAr ? 'فتح وثائق المعمارية وقاعدة البيانات' : 'Open Architecture & DB Specs',
        subtitle: 'Tauri · SQLite · RLS',
        icon: 'action',
        onSelect: () => { onOpenDocs(); onClose(); },
      },
      {
        id: 'act-logout',
        group: isAr ? 'إجراءات سريعة' : 'Quick Actions',
        title: isAr ? 'تسجيل الخروج' : 'Sign Out',
        subtitle: roleId,
        icon: 'action',
        onSelect: () => { onLogout(); onClose(); },
      },
    ];
    list.push(...actions);

    // Searchable org entities (only when query present or limited preview)
    if (q.length > 0) {
      if (canAccess('products')) {
        for (const p of state.products.filter((x) => x.orgId === orgId)) {
          if (
            p.tradeNameAr.toLowerCase().includes(q) ||
            p.tradeNameEn.toLowerCase().includes(q) ||
            p.genericName.toLowerCase().includes(q) ||
            p.barcode.toLowerCase().includes(q) ||
            p.sku.toLowerCase().includes(q)
          ) {
            list.push({
              id: `prd-${p.id}`,
              group: isAr ? 'الأدوية والمستحضرات' : 'Medicines & Products',
              title: isAr ? p.tradeNameAr : p.tradeNameEn,
              subtitle: `${p.barcode} · ${formatMoneyMinor(p.salePriceMinor)}`,
              icon: 'product',
              onSelect: () => { onNavigate('products'); onClose(); },
            });
          }
        }
      }
      if (canAccess('customers')) {
        for (const c of state.customers.filter((x) => x.orgId === orgId)) {
          if (c.fullName.toLowerCase().includes(q) || c.phone.includes(q)) {
            list.push({
              id: `cus-${c.id}`,
              group: isAr ? 'العملاء' : 'Customers',
              title: c.fullName,
              subtitle: `${c.phone} · ${formatMoneyMinor(c.balanceMinor)}`,
              icon: 'customer',
              onSelect: () => { onNavigate('customers'); onClose(); },
            });
          }
        }
      }
      if (canAccess('suppliers')) {
        for (const s of state.suppliers.filter((x) => x.orgId === orgId)) {
          if (s.name.toLowerCase().includes(q) || s.phone.includes(q)) {
            list.push({
              id: `sup-${s.id}`,
              group: isAr ? 'الموردون' : 'Suppliers',
              title: s.name,
              subtitle: `${s.phone} · ${formatMoneyMinor(s.balanceMinor)}`,
              icon: 'supplier',
              onSelect: () => { onNavigate('suppliers'); onClose(); },
            });
          }
        }
      }
      if (canAccess('sales_pos')) {
        for (const inv of state.sales.filter((x) => x.orgId === orgId)) {
          if (inv.receiptNo.toLowerCase().includes(q) || inv.customerName.toLowerCase().includes(q)) {
            list.push({
              id: `sal-${inv.id}`,
              group: isAr ? 'فواتير البيع' : 'Sales Receipts',
              title: inv.receiptNo,
              subtitle: `${inv.customerName} · ${formatMoneyMinor(inv.totalMinor)}`,
              icon: 'receipt',
              onSelect: () => { onNavigate('sales_pos'); onClose(); },
            });
          }
        }
      }
      return list.filter(
        (it) =>
          it.title.toLowerCase().includes(q) ||
          it.subtitle.toLowerCase().includes(q) ||
          it.group.toLowerCase().includes(q)
      ).slice(0, 24);
    }

    return list.slice(0, 22);
  }, [
    query,
    authorizedModules,
    isAr,
    language,
    theme,
    isOnline,
    roleId,
    state,
    orgId,
    onNavigate,
    onClose,
    onToggleLanguage,
    onToggleTheme,
    onToggleOnline,
    onOpenDocs,
    onLogout,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (items.length ? (prev + 1) % items.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (items.length ? (prev - 1 + items.length) % items.length : 0));
    } else if (e.key === 'Enter' && items[activeIndex]) {
      e.preventDefault();
      items[activeIndex].onSelect();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  const renderIcon = (item: PaletteItem) => {
    if (item.id === 'act-lang') return <Languages className="w-4 h-4 text-[var(--text-muted)]" />;
    if (item.id === 'act-theme') return theme === 'dark' ? <Sun className="w-4 h-4 text-[var(--text-muted)]" /> : <Moon className="w-4 h-4 text-[var(--text-muted)]" />;
    if (item.id === 'act-net') return <Wifi className="w-4 h-4 text-[var(--text-muted)]" />;
    if (item.id === 'act-logout') return <LogOut className="w-4 h-4 text-[#DC2626]" />;
    if (item.icon === 'product') return <Pill className="w-4 h-4 text-[var(--accent)]" />;
    if (item.icon === 'customer') return <Users className="w-4 h-4 text-[var(--accent)]" />;
    if (item.icon === 'supplier') return <Truck className="w-4 h-4 text-[var(--accent)]" />;
    if (item.icon === 'receipt') return <Receipt className="w-4 h-4 text-[var(--accent)]" />;
    if (item.icon === 'action') return <Command className="w-4 h-4 text-[var(--text-muted)]" />;
    return <ArrowRight className="w-4 h-4 text-[var(--accent)]" />;
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex items-start justify-center pt-[12vh] p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isAr ? 'لوحة الأوامر السريعة' : 'Command Palette'}
      onClick={onClose}
    >
      <div
        className="surface-panel rounded-lg w-full max-w-xl shadow-2xl overflow-hidden flex flex-col max-h-[70vh]"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
          <Search className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              isAr
                ? 'ابحث عن وحدة، دواء، باركود، عميل، مورد، أو أمر سريع...'
                : 'Jump to module, medicine, barcode, customer, receipt, or action...'
            }
            className="flex-1 bg-transparent text-sm outline-none text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
          />
          <kbd className="text-[11px] font-mono px-1.5 py-0.5 rounded border border-[var(--border-hairline)] text-[var(--text-muted)]" dir="ltr">
            ESC
          </kbd>
        </div>

        <div className="overflow-y-auto py-2 divide-y divide-[var(--border-hairline)]">
          {items.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-[var(--text-muted)]">
              {isAr ? 'لا توجد نتائج مطابقة للبحث.' : 'No matching commands or records.'}
            </div>
          ) : (
            items.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={item.onSelect}
                className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-start cursor-pointer transition-colors ${
                  idx === activeIndex ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--surface-subtle)]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="shrink-0">{renderIcon(item)}</span>
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[var(--text-primary)] truncate">
                      {item.title}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] truncate">
                      {item.group}
                    </div>
                  </div>
                </div>
                <span className="text-[11px] font-mono text-[var(--text-muted)] shrink-0 max-w-[180px] truncate" dir="ltr">
                  {item.subtitle}
                </span>
              </button>
            ))
          )}
        </div>

        <div className="px-4 py-2 border-t border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex items-center justify-between text-[11px] text-[var(--text-muted)] font-mono">
          <span>↑↓ {isAr ? 'تنقل' : 'Navigate'} · Enter {isAr ? 'فتح' : 'Select'}</span>
          <span dir="ltr">Ctrl+K</span>
        </div>
      </div>
    </div>
  );
}
