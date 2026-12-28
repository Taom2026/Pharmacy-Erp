import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  Info,
  RotateCcw,
  Search,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { generateCsvDownload } from '../../bridge/desktopBridge';
import {
  AuditStatusKind,
  filterAuditLogs,
  formatAuditDateTime,
  getAuditActionMeta,
  getAuditModuleLabel,
  getAuditStatusLabel,
  paginateAuditLogs,
  redactSensitiveAuditText,
} from '../../store/auditLogHelper';
import { verifyAuditChain } from '../../store/erpStore';
import { AuditLogEntry, ErpState, Language } from '../../types/erp';

interface AuditLogPanelProps {
  state: ErpState;
  language: Language;
  orgId: string;
}

function StatusIcon({ status }: { status: AuditStatusKind }) {
  switch (status) {
    case 'success':
      return <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />;
    case 'failed':
      return <XCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />;
    case 'warning':
      return <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />;
    case 'info':
    default:
      return <Info className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />;
  }
}

function statusBadgeClass(status: AuditStatusKind): string {
  switch (status) {
    case 'success':
      return 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25';
    case 'failed':
      return 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25';
    case 'warning':
      return 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25';
    case 'info':
    default:
      return 'bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/25';
  }
}

export function AuditLogPanel({ state, language, orgId }: AuditLogPanelProps) {
  const isAr = language === 'ar';
  const [search, setSearch] = useState('');
  const [actorFilter, setActorFilter] = useState('ALL');
  const [actionFilter, setActionFilter] = useState('ALL');
  const [moduleFilter, setModuleFilter] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [selectedEntry, setSelectedEntry] = useState<AuditLogEntry | null>(null);
  const [verifyResult, setVerifyResult] = useState<{ valid: boolean; checked: number; reason?: string } | null>(null);

  const allOrgLogs = useMemo(
    () => state.auditLogs.filter((l) => l.orgId === orgId),
    [state.auditLogs, orgId],
  );

  const actors = useMemo(
    () => Array.from(new Set(allOrgLogs.map((l) => l.actor))).sort(),
    [allOrgLogs],
  );
  const actionTypes = useMemo(
    () => Array.from(new Set(allOrgLogs.map((l) => l.action))).sort(),
    [allOrgLogs],
  );
  const modules = useMemo(
    () => Array.from(new Set(allOrgLogs.map((l) => l.resourceType))).sort(),
    [allOrgLogs],
  );

  const filtered = useMemo(
    () =>
      filterAuditLogs(allOrgLogs, {
        search,
        actor: actorFilter,
        action: actionFilter,
        module: moduleFilter,
        dateFrom,
        dateTo,
      }),
    [allOrgLogs, search, actorFilter, actionFilter, moduleFilter, dateFrom, dateTo],
  );

  const { items: pageRows, totalPages, safePage } = useMemo(
    () => paginateAuditLogs(filtered, page, pageSize),
    [filtered, page, pageSize],
  );

  const hasFilters =
    Boolean(search.trim()) ||
    actorFilter !== 'ALL' ||
    actionFilter !== 'ALL' ||
    moduleFilter !== 'ALL' ||
    Boolean(dateFrom) ||
    Boolean(dateTo);

  const resetFilters = () => {
    setSearch('');
    setActorFilter('ALL');
    setActionFilter('ALL');
    setModuleFilter('ALL');
    setDateFrom('');
    setDateTo('');
    setPage(1);
  };

  const handleExportCsv = () => {
    generateCsvDownload(
      'audit_log.csv',
      ['DateTime', 'User', 'Action', 'Module', 'RecordId', 'Status', 'Description'],
      filtered.map((l) => {
        const meta = getAuditActionMeta(l.action, l.summary);
        return [
          formatAuditDateTime(l.createdAt),
          l.actor,
          isAr ? meta.labelAr : meta.labelEn,
          getAuditModuleLabel(l.resourceType, isAr),
          l.resourceId,
          getAuditStatusLabel(meta.status, isAr),
          redactSensitiveAuditText(l.summary),
        ];
      }),
    );
  };

  return (
    <section className="surface-panel rounded-lg overflow-hidden">
      {/* Header */}
      <div className="px-5 py-4 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
            <ShieldCheck className="w-4 h-4 text-[var(--accent)]" />
            <span>{isAr ? 'سجل التدقيق الأمني' : 'Security Audit Log'}</span>
            <span className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded bg-[var(--surface)] border border-[var(--border-hairline)] text-[var(--text-secondary)]">
              {filtered.length}
            </span>
          </div>
          <p className="text-[11px] text-[var(--text-muted)]">
            {isAr
              ? 'سجل إلحاقي محمي بسلسلة التجزئة لتتبع جميع العمليات دون إظهار أي كلمات مرور أو أسرار.'
              : 'Append-only hash-chained audit history with automatic redaction of sensitive credentials.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              const res = await verifyAuditChain(state.auditLogs);
              setVerifyResult(res);
            }}
            className="h-8 px-3 rounded-md bg-[var(--accent)] text-white dark:text-[#0B1117] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{isAr ? 'التحقق من سلامة السجل' : 'Verify Chain'}</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="h-8 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] text-xs font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{isAr ? 'تصدير CSV' : 'Export CSV'}</span>
          </button>
        </div>
      </div>

      {/* Integrity Banner */}
      {verifyResult && (
        <div
          className={`px-5 py-2.5 border-b border-[var(--border-hairline)] text-xs font-medium flex items-center gap-2 ${
            verifyResult.valid
              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-500/10 text-rose-700 dark:text-rose-300'
          }`}
        >
          <StatusIcon status={verifyResult.valid ? 'success' : 'failed'} />
          <span>
            {verifyResult.valid
              ? isAr
                ? `تم التحقق بنجاح — جميع السجلات (${verifyResult.checked}) سليمة ولم يتم التلاعب بها.`
                : `Integrity verified — all ${verifyResult.checked} hash-chain records are intact.`
              : isAr
                ? `تحذير سلامة: ${verifyResult.reason}`
                : `Integrity failure: ${verifyResult.reason}`}
          </span>
        </div>
      )}

      {/* Search & Filters */}
      <div className="px-5 py-3.5 border-b border-[var(--border-hairline)] bg-[var(--surface)] space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs">
          <div className="relative lg:col-span-2">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute top-1/2 -translate-y-1/2 start-2.5 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder={isAr ? 'بحث بالمستخدم أو العملية أو معرّف السجل...' : 'Search user, action, or record ID...'}
              className="w-full h-9 ps-8 pe-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <select
            value={actorFilter}
            onChange={(e) => {
              setActorFilter(e.target.value);
              setPage(1);
            }}
            aria-label={isAr ? 'تصفية بالمستخدم' : 'Filter by user'}
            className="h-9 px-2.5 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)]"
          >
            <option value="ALL">{isAr ? 'كل المستخدمين' : 'All Users'}</option>
            {actors.map((a) => (
              <option key={a} value={a}>{a}</option>
            ))}
          </select>

          <select
            value={moduleFilter}
            onChange={(e) => {
              setModuleFilter(e.target.value);
              setPage(1);
            }}
            aria-label={isAr ? 'تصفية بالوحدة' : 'Filter by module'}
            className="h-9 px-2.5 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)]"
          >
            <option value="ALL">{isAr ? 'كل الوحدات' : 'All Modules'}</option>
            {modules.map((m) => (
              <option key={m} value={m}>{getAuditModuleLabel(m, isAr)}</option>
            ))}
          </select>

          <select
            value={actionFilter}
            onChange={(e) => {
              setActionFilter(e.target.value);
              setPage(1);
            }}
            aria-label={isAr ? 'تصفية بنوع العملية' : 'Filter by action type'}
            className="h-9 px-2.5 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)]"
          >
            <option value="ALL">{isAr ? 'كل أنواع الإجراءات' : 'All Action Types'}</option>
            {actionTypes.map((a) => {
              const meta = getAuditActionMeta(a);
              return (
                <option key={a} value={a}>{isAr ? meta.labelAr : meta.labelEn}</option>
              );
            })}
          </select>

          <div className="flex items-center gap-1.5">
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
              aria-label={isAr ? 'من تاريخ' : 'From date'}
              className="flex-1 min-w-0 h-9 px-2 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono text-[11px]"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              aria-label={isAr ? 'إلى تاريخ' : 'To date'}
              className="flex-1 min-w-0 h-9 px-2 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono text-[11px]"
            />
          </div>
        </div>

        {hasFilters && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={resetFilters}
              className="text-xs font-medium text-[var(--accent)] flex items-center gap-1 hover:underline cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{isAr ? 'إعادة ضبط عوامل التصفية' : 'Reset Filters'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr className="border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--text-muted)]">
              <th className="py-2.5 px-4 text-start font-semibold whitespace-nowrap">{isAr ? 'التاريخ والوقت' : 'Date & Time'}</th>
              <th className="py-2.5 px-4 text-start font-semibold whitespace-nowrap">{isAr ? 'المستخدم' : 'User'}</th>
              <th className="py-2.5 px-4 text-start font-semibold whitespace-nowrap">{isAr ? 'الإجراء المنفّذ' : 'Action Performed'}</th>
              <th className="py-2.5 px-4 text-start font-semibold whitespace-nowrap">{isAr ? 'الوحدة المتأثرة' : 'Affected Module'}</th>
              <th className="py-2.5 px-4 text-start font-semibold whitespace-nowrap">{isAr ? 'السجل / المعرّف' : 'Record / ID'}</th>
              <th className="py-2.5 px-4 text-start font-semibold whitespace-nowrap">{isAr ? 'الحالة' : 'Status'}</th>
              <th className="py-2.5 px-4 text-end font-semibold whitespace-nowrap">{isAr ? 'التفاصيل' : 'Details'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-hairline)]">
            {pageRows.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 px-4 text-center text-xs text-[var(--text-muted)]">
                  {isAr
                    ? 'لا توجد سجلات تدقيق مطابقة لعوامل البحث الحالية.'
                    : 'No audit records match the current search or filters.'}
                </td>
              </tr>
            ) : (
              pageRows.map((entry) => {
                const meta = getAuditActionMeta(entry.action, entry.summary);
                const moduleLabel = getAuditModuleLabel(entry.resourceType, isAr);
                return (
                  <tr
                    key={entry.id}
                    className="hover:bg-[var(--surface-subtle)] transition-colors"
                  >
                    <td className="py-2.5 px-4 font-mono tabular-nums text-[var(--text-muted)] whitespace-nowrap" dir="ltr">
                      {formatAuditDateTime(entry.createdAt)}
                    </td>
                    <td className="py-2.5 px-4 font-semibold text-[var(--text-primary)] whitespace-nowrap">
                      {entry.actor}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-[var(--text-primary)]">
                        {isAr ? meta.labelAr : meta.labelEn}
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)] truncate max-w-[300px]">
                        {redactSensitiveAuditText(entry.summary)}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-[var(--text-secondary)] whitespace-nowrap">
                      {moduleLabel}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-[var(--text-muted)] whitespace-nowrap" dir="ltr">
                      {entry.resourceId || '—'}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-semibold ${statusBadgeClass(meta.status)}`}>
                        <StatusIcon status={meta.status} />
                        <span>{getAuditStatusLabel(meta.status, isAr)}</span>
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-end whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSelectedEntry(entry)}
                        className="h-7 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)] text-[11px] font-semibold inline-flex items-center gap-1 hover:border-[var(--border-strong)] cursor-pointer"
                      >
                        <Eye className="w-3 h-3" />
                        <span>{isAr ? 'عرض' : 'View'}</span>
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      <div className="px-5 py-3 border-t border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 text-[var(--text-muted)]">
          <span>
            {isAr
              ? `عرض ${pageRows.length} من أصل ${filtered.length} سجل`
              : `Showing ${pageRows.length} of ${filtered.length} records`}
          </span>
          <select
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
            aria-label={isAr ? 'عدد الصفوف في الصفحة' : 'Rows per page'}
            className="h-7 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface)] text-[11px]"
          >
            <option value={15}>15 / {isAr ? 'صفحة' : 'page'}</option>
            <option value={25}>25 / {isAr ? 'صفحة' : 'page'}</option>
            <option value={50}>50 / {isAr ? 'صفحة' : 'page'}</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="h-8 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)] inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
          >
            {isAr ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
            <span>{isAr ? 'السابق' : 'Previous'}</span>
          </button>
          <span className="font-mono tabular-nums text-[var(--text-secondary)]">
            {safePage} / {totalPages}
          </span>
          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="h-8 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)] inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
          >
            <span>{isAr ? 'التالي' : 'Next'}</span>
            {isAr ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Activity Details Modal */}
      {selectedEntry && (() => {
        const meta = getAuditActionMeta(selectedEntry.action, selectedEntry.summary);
        const branch = state.branches.find((b) => b.id === selectedEntry.branchId);
        return (
          <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4" role="dialog" aria-modal="true">
            <div className="surface-panel rounded-xl w-full max-w-xl border border-[var(--border-strong)] shadow-xl overflow-hidden">
              <div className="px-5 py-3.5 bg-[var(--surface-subtle)] border-b border-[var(--border-hairline)] flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
                  <StatusIcon status={meta.status} />
                  <span>{isAr ? meta.labelAr : meta.labelEn}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedEntry(null)}
                  aria-label={isAr ? 'إغلاق' : 'Close'}
                  className="h-8 w-8 rounded-md hover:bg-[var(--canvas)] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 space-y-4 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3 space-y-1">
                    <div className="text-[var(--text-muted)]">{isAr ? 'المستخدم المنفّذ' : 'User'}</div>
                    <div className="font-semibold text-[var(--text-primary)]">{selectedEntry.actor}</div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3 space-y-1">
                    <div className="text-[var(--text-muted)]">{isAr ? 'التاريخ والوقت' : 'Date & Time'}</div>
                    <div className="font-mono font-semibold text-[var(--text-primary)]" dir="ltr">
                      {formatAuditDateTime(selectedEntry.createdAt)}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3 space-y-1">
                    <div className="text-[var(--text-muted)]">{isAr ? 'الوحدة المتأثرة' : 'Affected Module'}</div>
                    <div className="font-semibold text-[var(--text-primary)]">
                      {getAuditModuleLabel(selectedEntry.resourceType, isAr)}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3 space-y-1">
                    <div className="text-[var(--text-muted)]">{isAr ? 'معرّف السجل المتأثر' : 'Record Identifier'}</div>
                    <div className="font-mono font-semibold text-[var(--text-primary)] break-all" dir="ltr">
                      {selectedEntry.resourceId || '—'}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3 space-y-1">
                    <div className="text-[var(--text-muted)]">{isAr ? 'الحالة' : 'Status'}</div>
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-semibold ${statusBadgeClass(meta.status)}`}>
                      <StatusIcon status={meta.status} />
                      <span>{getAuditStatusLabel(meta.status, isAr)}</span>
                    </span>
                  </div>
                  <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3 space-y-1">
                    <div className="text-[var(--text-muted)]">{isAr ? 'الموقع / الفرع' : 'Location / Branch'}</div>
                    <div className="font-semibold text-[var(--text-primary)]">
                      {branch ? (isAr ? branch.nameAr : branch.nameEn) : selectedEntry.branchId}
                    </div>
                  </div>
                </div>

                <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3 space-y-1">
                  <div className="text-[var(--text-muted)]">{isAr ? 'وصف العملية (بعد تنقيح البيانات الحساسة)' : 'Operation Description (Redacted)'}</div>
                  <div className="text-[var(--text-primary)] leading-relaxed">
                    {redactSensitiveAuditText(selectedEntry.summary)}
                  </div>
                </div>

                <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3 space-y-1">
                  <div className="text-[var(--text-muted)]">{isAr ? 'توثيق سلسلة التجزئة' : 'Chain Verification Reference'}</div>
                  <div className="font-mono text-[11px] text-[var(--text-secondary)] break-all" dir="ltr">
                    {selectedEntry.entryHash.slice(0, 16)}… ← {selectedEntry.prevHash.slice(0, 12)}…
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setSelectedEntry(null)}
                    className="h-9 px-4 rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] text-xs font-semibold cursor-pointer"
                  >
                    {isAr ? 'إغلاق' : 'Close'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </section>
  );
}
