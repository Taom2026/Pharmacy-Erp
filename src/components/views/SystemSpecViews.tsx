import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  RefreshCw,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  ERP_MODULES,
  KEYBOARD_SHORTCUTS,
  PALETTE_SWATCHES,
  ROADMAP_PHASES,
  ROLES,
} from '../../data/architectureData';
import { Translations } from '../../data/translations';
import {
  ChecklistItem,
  ErpModuleId,
  Language,
  RoleId,
  SyncSimulationEvent,
} from '../../types/erp';

export function IsolationLicensingView({ t }: { t: Translations }) {
  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-[var(--text-primary)]">
          {t.isolation.isolationTitle}
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {t.isolation.isolationItems.map((item, idx) => (
            <div key={item.title} className="surface-panel rounded-lg p-5 space-y-1.5">
              <div className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
                0{idx + 1}.
              </div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">{item.title}</h3>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{item.detail}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="surface-panel rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-sm font-semibold text-[var(--text-primary)]">
          {t.isolation.branchTitle}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] text-xs text-[var(--text-muted)]">
                <th className="py-2.5 px-4 text-start font-medium">{t.isolation.branchHeaders.concern}</th>
                <th className="py-2.5 px-4 text-start font-medium">{t.isolation.branchHeaders.local}</th>
                <th className="py-2.5 px-4 text-start font-medium">{t.isolation.branchHeaders.cloud}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {t.isolation.branchRows.map((row) => (
                <tr key={row.concern} className="hover:bg-[var(--surface-subtle)]">
                  <td className="py-3 px-4 font-medium text-[var(--text-primary)] whitespace-nowrap">{row.concern}</td>
                  <td className="py-3 px-4 text-[var(--text-secondary)]">{row.local}</td>
                  <td className="py-3 px-4 text-[var(--text-secondary)]">{row.cloud}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-[var(--text-primary)]">
          {t.isolation.licensingTitle}
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {t.isolation.licensingPlans.map((plan) => (
            <div key={plan.name} className="surface-panel rounded-lg p-5 space-y-3">
              <div>
                <h3 className="text-base font-semibold text-[var(--text-primary)]">{plan.name}</h3>
                <div className="text-xs text-[var(--text-muted)] mt-0.5">{plan.audience}</div>
              </div>
              <dl className="space-y-2 text-xs border-t border-[var(--border-hairline)] pt-3">
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">Billing</dt>
                  <dd className="font-medium text-[var(--text-primary)] text-end">{plan.billing}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">Limits</dt>
                  <dd className="text-[var(--text-secondary)] text-end">{plan.limits}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--text-muted)]">Offline</dt>
                  <dd className="text-[var(--text-secondary)] text-end">{plan.grace}</dd>
                </div>
              </dl>
            </div>
          ))}
        </div>
        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
          {t.isolation.licensingSecurityNote}
        </p>
      </section>
    </div>
  );
}

export function OfflineSyncView({ t, language }: { t: Translations; language: Language }) {
  const [online, setOnline] = useState(false);
  const [seq, setSeq] = useState(3);
  const [events, setEvents] = useState<SyncSimulationEvent[]>([
    {
      eventId: 'evt-0194-a1',
      idempotencyKey: 'KRT-01-sale-0001',
      type: 'sale.posted',
      label: { ar: 'فاتورة بيع نقدية', en: 'POS Cash Sale' },
      amountOrQty: '18,500 SDG',
      status: 'pending',
      attempts: 0,
      note: { ar: 'محفوظة محلياً بانتظار الاتصال', en: 'Committed locally; awaiting link' },
      createdAt: '09:14:22',
    },
    {
      eventId: 'evt-0194-a2',
      idempotencyKey: 'KRT-01-stk-0002',
      type: 'stock.adjusted',
      label: { ar: 'صرف تشغيلة FEFO', en: 'FEFO Batch Dispense' },
      amountOrQty: '-4 units',
      status: 'pending',
      attempts: 0,
      note: { ar: 'دفتر مخزون إلحاقي', en: 'Append-only stock ledger' },
      createdAt: '09:14:22',
    },
  ]);

  const enqueue = (type: SyncSimulationEvent['type']) => {
    const next = seq;
    setSeq((s) => s + 1);
    const pad = String(next).padStart(4, '0');
    const now = new Date().toTimeString().slice(0, 8);
    const newEvt: SyncSimulationEvent =
      type === 'sale.posted'
        ? {
            eventId: `evt-0194-a${next}`,
            idempotencyKey: `KRT-01-sale-${pad}`,
            type,
            label: { ar: 'فاتورة بيع جديدة', en: 'New POS Sale' },
            amountOrQty: '24,000 SDG',
            status: 'pending',
            attempts: 0,
            note: { ar: 'محفوظة محلياً مع قيد مزدوج', en: 'Atomic SQLite + GL commit' },
            createdAt: now,
          }
        : type === 'stock.adjusted'
          ? {
              eventId: `evt-0194-a${next}`,
              idempotencyKey: `KRT-01-stk-${pad}`,
              type,
              label: { ar: 'تحويل مخزون صادر', en: 'Branch Transfer Out' },
              amountOrQty: '-12 units',
              status: 'pending',
              attempts: 0,
              note: { ar: 'غير قابل للتعديل المباشر', en: 'Immutable transfer ledger' },
              createdAt: now,
            }
          : {
              eventId: `evt-0194-a${next}`,
              idempotencyKey: `KRT-01-prc-${pad}`,
              type,
              label: { ar: 'تعديل سعر صنف', en: 'Catalog Price Edit' },
              amountOrQty: 'v3 → v4',
              status: 'pending',
              attempts: 0,
              note: { ar: 'سيخضع لفحص الإصدار المتزامن', en: 'Optimistic version check' },
              createdAt: now,
            };
    setEvents((prev) => [newEvt, ...prev]);
  };

  const runSync = () => {
    setEvents((prev) =>
      prev.map((evt) => {
        if (evt.status === 'synced' || evt.status === 'conflict') return evt;
        if (!online) {
          return {
            ...evt,
            status: 'retry_wait',
            attempts: evt.attempts + 1,
            note: { ar: 'لا يوجد اتصال · تأجيل آمن (backoff)', en: 'Offline · bounded backoff retry queued' },
          };
        }
        if (evt.type === 'price.updated') {
          return {
            ...evt,
            status: 'conflict',
            attempts: evt.attempts + 1,
            note: { ar: 'تعارض 409 · الإدارة عدّلت السعر مسبقاً', en: '409 Conflict · HQ holds newer version' },
          };
        }
        return {
          ...evt,
          status: 'synced',
          attempts: evt.attempts + 1,
          note: { ar: 'تم القبول بمفتاح منع التكرار', en: '200 OK · Idempotent ack stored' },
        };
      })
    );
  };

  const resolveConflict = (eventId: string) => {
    setEvents((prev) =>
      prev.map((evt) =>
        evt.eventId === eventId
          ? {
              ...evt,
              status: 'synced',
              note: { ar: 'تم اعتماد القرار البشري وتوثيقه في التدقيق', en: 'Human decision audited & applied' },
            }
          : evt
      )
    );
  };

  const pendingCount = events.filter((e) => e.status === 'pending' || e.status === 'retry_wait').length;
  const syncedCount = events.filter((e) => e.status === 'synced').length;
  const conflictCount = events.filter((e) => e.status === 'conflict').length;

  return (
    <div className="space-y-6">
      <section className="surface-panel rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              {t.sync.simulatorTitle}
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">{t.sync.simulatorNote}</p>
          </div>
          <div className="flex items-center gap-1 p-1 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
            <button
              type="button"
              onClick={() => setOnline(false)}
              className={`h-8 px-3 rounded text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                !online ? 'bg-[var(--surface)] text-[#D97706] dark:text-[#F59E0B]' : 'text-[var(--text-secondary)]'
              }`}
            >
              <WifiOff className="w-3.5 h-3.5" strokeWidth={1.75} />
              {t.sync.modeOffline}
            </button>
            <button
              type="button"
              onClick={() => setOnline(true)}
              className={`h-8 px-3 rounded text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                online ? 'bg-[var(--surface)] text-[#16A34A] dark:text-[#22C55E]' : 'text-[var(--text-secondary)]'
              }`}
            >
              <Wifi className="w-3.5 h-3.5" strokeWidth={1.75} />
              {t.sync.modeOnline}
            </button>
          </div>
        </div>

        {/* Action Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-hairline)]">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => enqueue('sale.posted')}
              className="h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] hover:border-[var(--border-strong)] text-xs font-medium text-[var(--text-primary)] whitespace-nowrap cursor-pointer"
            >
              {t.sync.enqueueSale}
            </button>
            <button
              type="button"
              onClick={() => enqueue('stock.adjusted')}
              className="h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] hover:border-[var(--border-strong)] text-xs font-medium text-[var(--text-primary)] whitespace-nowrap cursor-pointer"
            >
              {t.sync.enqueueStock}
            </button>
            <button
              type="button"
              onClick={() => enqueue('price.updated')}
              className="h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] hover:border-[var(--border-strong)] text-xs font-medium text-[var(--text-primary)] whitespace-nowrap cursor-pointer"
            >
              {t.sync.enqueuePrice}
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={runSync}
              className="h-9 px-4 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white dark:text-[#0B1117] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.85} />
              {t.sync.syncNow}
            </button>
            <button
              type="button"
              onClick={() => setEvents([])}
              className="h-9 px-3 rounded-md border border-[var(--border-hairline)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap cursor-pointer"
            >
              {t.sync.resetDemo}
            </button>
          </div>
        </div>

        {/* Clean Unboxed Queue Summary */}
        <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--text-secondary)] tabular-nums">
          <span>
            {t.sync.pendingLabel}: <strong className="font-mono text-[var(--text-primary)]">{pendingCount}</strong>
          </span>
          <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
          <span>
            {t.sync.syncedLabel}: <strong className="font-mono text-[#16A34A] dark:text-[#22C55E]">{syncedCount}</strong>
          </span>
          <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
          <span>
            {t.sync.conflictLabel}: <strong className="font-mono text-[#DC2626] dark:text-[#EF4444]">{conflictCount}</strong>
          </span>
        </div>

        {/* Outbox Table */}
        <div className="border border-[var(--border-hairline)] rounded-md overflow-x-auto">
          {events.length === 0 ? (
            <div className="p-8 text-center text-sm text-[var(--text-secondary)]">
              {t.sync.emptyQueue}
            </div>
          ) : (
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs text-[var(--text-muted)]">
                  <th className="py-2.5 px-3 text-start font-medium">{t.sync.tableEvent}</th>
                  <th className="py-2.5 px-3 text-start font-medium">{t.sync.tableIdempotency}</th>
                  <th className="py-2.5 px-3 text-start font-medium">{t.sync.tableType}</th>
                  <th className="py-2.5 px-3 text-start font-medium">{t.sync.tableValue}</th>
                  <th className="py-2.5 px-3 text-start font-medium">{t.sync.tableStatus}</th>
                  <th className="py-2.5 px-3 text-end font-medium">{t.sync.tableAttempts}</th>
                  <th className="py-2.5 px-3 text-start font-medium">{t.sync.tableNote}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {events.map((evt) => (
                  <tr key={evt.eventId} className="hover:bg-[var(--surface-subtle)]">
                    <td className="py-2.5 px-3 font-mono text-xs text-[var(--text-primary)] whitespace-nowrap" dir="ltr">
                      {evt.eventId}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-xs text-[var(--text-secondary)] whitespace-nowrap" dir="ltr">
                      {evt.idempotencyKey}
                    </td>
                    <td className="py-2.5 px-3 text-xs text-[var(--text-primary)] whitespace-nowrap">
                      {evt.label[language]}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-xs text-[var(--text-primary)] whitespace-nowrap" dir="ltr">
                      {evt.amountOrQty}
                    </td>
                    <td className="py-2.5 px-3 text-xs font-medium whitespace-nowrap">
                      {evt.status === 'synced' ? (
                        <span className="text-[#16A34A] dark:text-[#22C55E]">synced</span>
                      ) : evt.status === 'conflict' ? (
                        <span className="inline-flex items-center gap-2 text-[#DC2626] dark:text-[#EF4444]">
                          conflict
                          <button
                            type="button"
                            onClick={() => resolveConflict(evt.eventId)}
                            className="underline font-semibold cursor-pointer"
                          >
                            {t.sync.resolveConflict}
                          </button>
                        </span>
                      ) : evt.status === 'retry_wait' ? (
                        <span className="text-[#D97706] dark:text-[#F59E0B]">retry_wait</span>
                      ) : (
                        <span className="text-[var(--text-secondary)]">pending</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-xs text-[var(--text-secondary)] text-end">
                      {evt.attempts}
                    </td>
                    <td className="py-2.5 px-3 text-xs text-[var(--text-secondary)]">
                      {evt.note[language]}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      <section className="surface-panel rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-sm font-semibold text-[var(--text-primary)]">
          {t.sync.matrixTitle}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] text-xs text-[var(--text-muted)]">
                <th className="py-2.5 px-4 text-start font-medium">{t.sync.matrixHeaders.domain}</th>
                <th className="py-2.5 px-4 text-start font-medium">{t.sync.matrixHeaders.strategy}</th>
                <th className="py-2.5 px-4 text-start font-medium">{t.sync.matrixHeaders.automatic}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {t.sync.matrixRows.map((row) => (
                <tr key={row.domain} className="hover:bg-[var(--surface-subtle)]">
                  <td className="py-3 px-4 font-medium text-[var(--text-primary)] whitespace-nowrap">{row.domain}</td>
                  <td className="py-3 px-4 text-[var(--text-secondary)]">{row.strategy}</td>
                  <td className="py-3 px-4 text-xs text-[var(--text-secondary)] whitespace-nowrap">{row.automatic}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export function SecurityRbacView({
  t,
  language,
  activeRole,
  onSelectRole,
}: {
  t: Translations;
  language: Language;
  activeRole: RoleId;
  onSelectRole: (role: RoleId) => void;
}) {
  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-[var(--text-primary)]">
          {t.security.principlesTitle}
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {t.security.principles.map((p, idx) => (
            <div key={p.title} className="surface-panel rounded-lg p-5 space-y-1.5">
              <div className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
                0{idx + 1}.
              </div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">{p.title}</h3>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">{p.detail}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="surface-panel rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] space-y-1">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            {t.security.rbacTitle}
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">{t.security.rbacNote}</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                <th className="py-2.5 px-3 text-start font-medium whitespace-nowrap">
                  {t.security.moduleCol}
                </th>
                {ROLES.map((role) => {
                  const isActive = role.id === activeRole;
                  return (
                    <th key={role.id} className="py-2.5 px-2.5 text-center font-medium whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onSelectRole(role.id)}
                        className={`px-2 py-1 rounded transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                            : 'hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {role.label[language]}
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {ERP_MODULES.map((mod) => (
                <tr key={mod.id} className="hover:bg-[var(--surface-subtle)]">
                  <td className="py-2 px-3 font-medium text-[var(--text-primary)] whitespace-nowrap">
                    {mod.label[language]}
                  </td>
                  {ROLES.map((role) => {
                    const level = mod.permissions[role.id];
                    const isActive = role.id === activeRole;
                    return (
                      <td
                        key={role.id}
                        className={`py-2 px-2.5 text-center font-mono whitespace-nowrap ${
                          isActive ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]' : ''
                        } ${level === 'None' ? 'text-[var(--text-muted)] opacity-45' : 'text-[var(--text-secondary)]'}`}
                      >
                        {level === 'None' ? '—' : level}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export function DesignCiView({ t, language }: { t: Translations; language: Language }) {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <section className="surface-panel rounded-lg p-5 space-y-4">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            {t.designCi.typographyTitle}
          </h2>
          <div className="space-y-3 border-t border-[var(--border-hairline)] pt-3">
            <div>
              <div className="text-xs text-[var(--text-muted)] font-mono">IBM Plex Sans Arabic</div>
              <div className="text-base font-semibold text-[var(--text-primary)] mt-0.5" dir="rtl">
                {t.designCi.typographySampleArabic}
              </div>
            </div>
            <div>
              <div className="text-xs text-[var(--text-muted)] font-mono">Manrope</div>
              <div className="text-base font-semibold text-[var(--text-primary)] mt-0.5" dir="ltr">
                {t.designCi.typographySampleEnglish}
              </div>
            </div>
            <div>
              <div className="text-xs text-[var(--text-muted)] font-mono">IBM Plex Mono · tabular-nums</div>
              <div className="text-sm font-mono tabular-nums text-[var(--text-secondary)] mt-0.5" dir="ltr">
                INV-2026-000148 &nbsp;·&nbsp; 1,450,200.00 SDG &nbsp;·&nbsp; LOT-8821A &nbsp;·&nbsp; 2028-04-30
              </div>
            </div>
          </div>
        </section>

        <section className="surface-panel rounded-lg p-5 space-y-4">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            {t.designCi.paletteTitle}
          </h2>
          <div className="divide-y divide-[var(--border-hairline)]">
            {PALETTE_SWATCHES.map((s) => (
              <div key={s.light} className="py-2 flex items-center justify-between gap-3 text-xs">
                <span className="font-medium text-[var(--text-primary)]">{s.name[language]}</span>
                <div className="flex items-center gap-3 font-mono tabular-nums text-[var(--text-secondary)]" dir="ltr">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3.5 h-3.5 rounded border border-black/15" style={{ backgroundColor: s.light }} />
                    {s.light}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3.5 h-3.5 rounded border border-white/15" style={{ backgroundColor: s.dark }} />
                    {s.dark}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <section className="surface-panel rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-sm font-semibold text-[var(--text-primary)]">
            {t.designCi.shortcutsTitle}
          </div>
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] text-xs text-[var(--text-muted)]">
                <th className="py-2 px-4 text-start font-medium">{t.designCi.shortcutKey}</th>
                <th className="py-2 px-4 text-start font-medium">{t.designCi.shortcutAction}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {KEYBOARD_SHORTCUTS.map((sc) => (
                <tr key={sc.key}>
                  <td className="py-2 px-4 font-mono text-xs font-medium text-[var(--accent)] whitespace-nowrap" dir="ltr">
                    {sc.key}
                  </td>
                  <td className="py-2 px-4 text-xs text-[var(--text-secondary)]">
                    {sc.action[language]}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="surface-panel rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-sm font-semibold text-[var(--text-primary)]">
            {t.designCi.ciGatesTitle}
          </div>
          <table className="w-full text-sm border-collapse">
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {t.designCi.ciGates.map((gate) => (
                <tr key={gate.name}>
                  <td className="py-2.5 px-4">
                    <div className="text-xs font-semibold text-[var(--text-primary)]">{gate.name}</div>
                    <div className="text-[11px] font-mono text-[var(--text-muted)]" dir="ltr">
                      {gate.runner} · {gate.command}
                    </div>
                  </td>
                  <td className="py-2.5 px-4 text-end text-xs text-[var(--text-secondary)] whitespace-nowrap">
                    {gate.timing}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
}

export function RoadmapView({
  t,
  language,
  checklist,
  onToggleCheck,
}: {
  t: Translations;
  language: Language;
  checklist: ChecklistItem[];
  onToggleCheck: (id: string) => void;
}) {
  const checkedCount = checklist.filter((c) => c.checked).length;

  return (
    <div className="space-y-6">
      <section className="surface-panel rounded-lg p-5 flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-[var(--accent)]" strokeWidth={1.85} />
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            {t.roadmap.approvalBannerTitle}
          </h2>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
            {t.roadmap.approvalBannerBody}
          </p>
          <p className="text-xs font-medium text-[var(--accent)] pt-1">{t.roadmap.phase1Note}</p>
        </div>
      </section>

      <section className="surface-panel rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {t.roadmap.checklistTitle}
            </h2>
            <p className="text-xs text-[var(--text-muted)]">{t.roadmap.checklistNote}</p>
          </div>
          <span className="text-xs font-mono tabular-nums font-semibold text-[var(--accent)]">
            {checkedCount} / {checklist.length}
          </span>
        </div>
        <div className="divide-y divide-[var(--border-hairline)]">
          {checklist.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onToggleCheck(item.id)}
              className="w-full px-4 py-3 flex items-center justify-between gap-4 text-start hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span
                  className={`w-4 h-4 rounded shrink-0 flex items-center justify-center border ${
                    item.checked
                      ? 'bg-[var(--accent)] border-[var(--accent)] text-white dark:text-[#0B1117]'
                      : 'border-[var(--border-strong)] bg-[var(--surface)]'
                  }`}
                >
                  {item.checked && <Check className="w-3 h-3" strokeWidth={2.5} />}
                </span>
                <span
                  className={`text-sm ${
                    item.checked ? 'text-[var(--text-primary)] font-medium' : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {item.label[language]}
                </span>
              </span>
              <span className="text-[11px] font-mono text-[var(--text-muted)] shrink-0 hidden sm:inline" dir="ltr">
                {item.artifact}
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="surface-panel rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs text-[var(--text-muted)]">
                <th className="py-2.5 px-4 text-start font-medium">{t.roadmap.tablePhase}</th>
                <th className="py-2.5 px-4 text-start font-medium">{t.roadmap.tableScope}</th>
                <th className="py-2.5 px-4 text-start font-medium whitespace-nowrap">{t.roadmap.tableStatus}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {ROADMAP_PHASES.map((p) => (
                <tr key={p.phase} className="hover:bg-[var(--surface-subtle)]">
                  <td className="py-3 px-4 font-semibold text-[var(--text-primary)] whitespace-nowrap">
                    <span className="font-mono tabular-nums text-xs text-[var(--text-muted)] me-2">
                      P{p.phase}
                    </span>
                    {p.title[language]}
                  </td>
                  <td className="py-3 px-4 text-[var(--text-secondary)]">{p.scope[language]}</td>
                  <td className="py-3 px-4 text-xs font-medium whitespace-nowrap">
                    {p.status === 'ready_for_approval' ? (
                      <span className="inline-flex items-center gap-1.5 text-[#16A34A] dark:text-[#22C55E]">
                        <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.85} />
                        {t.roadmap.statusLabels.ready_for_approval}
                      </span>
                    ) : p.status === 'blocked' ? (
                      <span className="text-[#D97706] dark:text-[#F59E0B]">
                        {t.roadmap.statusLabels.blocked}
                      </span>
                    ) : (
                      <span className="text-[var(--text-muted)]">
                        {t.roadmap.statusLabels.planned}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export function ModulePreviewView({
  t,
  language,
  moduleId,
  activeRole,
  onBack,
}: {
  t: Translations;
  language: Language;
  moduleId: ErpModuleId;
  activeRole: RoleId;
  onBack: () => void;
}) {
  const mod = ERP_MODULES.find((m) => m.id === moduleId);
  const role = ROLES.find((r) => r.id === activeRole);
  if (!mod || !role) return null;

  return (
    <section className="surface-panel rounded-lg p-6 max-w-2xl space-y-4">
      <div className="space-y-1">
        <div className="text-xs font-mono text-[var(--text-muted)]">
          {t.modulePreview.phaseLabel}: P{mod.phase}
          <span className="mx-2" aria-hidden="true">·</span>
          {t.modulePreview.accessLabel}: {mod.permissions[activeRole]}
        </div>
        <h2 className="text-xl font-bold text-[var(--text-primary)]">{mod.label[language]}</h2>
      </div>
      <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
        {t.modulePreview.plannedNotice}
      </p>
      <div className="text-xs text-[var(--text-muted)]">
        {role.label[language]} — {role.summary[language]}
      </div>
      <div className="pt-2">
        <button
          type="button"
          onClick={onBack}
          className="px-4 py-2 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] hover:border-[var(--border-strong)] text-xs font-medium text-[var(--text-primary)] cursor-pointer"
        >
          {t.modulePreview.backToOverview}
        </button>
      </div>
    </section>
  );
}
