import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Database,
  Search,
  ShieldAlert,
} from 'lucide-react';
import {
  DATABASE_DOMAINS,
  INSPECTION_ITEMS,
  REPO_TREE_TEXT,
  SQLITE_PRAGMAS,
} from '../../data/architectureData';
import { Translations } from '../../data/translations';
import { Language, Phase0SectionId } from '../../types/erp';

interface NavProps {
  t: Translations;
  language: Language;
  onNavigate: (id: Phase0SectionId) => void;
}

export function OverviewView({ t, language, onNavigate }: NavProps) {
  const ArrowIcon = language === 'ar' ? ArrowLeft : ArrowRight;

  const quickLinks: Phase0SectionId[] = [
    'inspection',
    'architecture',
    'database',
    'isolation',
    'sync',
    'security',
    'design_ci',
    'roadmap',
  ];

  const kpis = [
    { label: t.overview.kpiModules, value: '17', sub: t.overview.kpiSubModules },
    { label: t.overview.kpiDomains, value: '20', sub: t.overview.kpiSubDomains },
    { label: t.overview.kpiRoles, value: '8', sub: t.overview.kpiSubRoles },
    { label: t.overview.kpiPhases, value: '11', sub: t.overview.kpiSubPhases },
  ];

  return (
    <div className="space-y-6">
      {/* Executive Summary Band */}
      <section className="surface-panel rounded-lg p-6">
        <div className="max-w-3xl space-y-3">
          <div className="text-xs font-medium text-[var(--text-muted)]">
            {t.appSubtitle}
            <span className="mx-2" aria-hidden="true">·</span>
            {t.phaseTag}
          </div>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-[var(--text-primary)] text-balance leading-tight">
            {t.overview.heroTitle}
          </h1>
          <p className="text-sm md:text-[15px] leading-relaxed text-[var(--text-secondary)] max-w-[68ch]">
            {t.overview.heroBody}
          </p>
          <div className="pt-2 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('roadmap')}
              className="px-4 py-2 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white dark:text-[#0B1117] text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t.overview.viewRoadmap}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('inspection')}
              className="px-4 py-2 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] hover:border-[var(--border-strong)] text-[var(--text-primary)] text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t.overview.viewInspection}
            </button>
          </div>
        </div>
      </section>

      {/* Honest Environment Disclosure */}
      <section className="surface-subtle rounded-lg p-4 flex items-start gap-3">
        <AlertTriangle
          className="w-4 h-4 shrink-0 mt-0.5 text-[#D97706] dark:text-[#F59E0B]"
          strokeWidth={1.85}
        />
        <div className="space-y-1 text-sm">
          <div className="font-semibold text-[var(--text-primary)]">
            {t.overview.honestyTitle}
          </div>
          <p className="text-[var(--text-secondary)] leading-relaxed">
            {t.overview.honestyBody}
          </p>
        </div>
      </section>

      {/* 4-Column Quantitative Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 border border-[var(--border-hairline)] rounded-lg bg-[var(--surface)] divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-hairline)] overflow-hidden">
        {kpis.map((item) => (
          <div key={item.label} className="p-5 space-y-1">
            <div className="text-xs font-medium text-[var(--text-muted)]">{item.label}</div>
            <div className="text-3xl font-bold font-mono tabular-nums text-[var(--text-primary)]">
              {item.value}
            </div>
            <div className="text-xs text-[var(--text-secondary)]">{item.sub}</div>
          </div>
        ))}
      </section>

      {/* Approved Decisions */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-[var(--text-primary)]">
          {t.overview.decisionsTitle}
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {t.overview.decisions.map((decision, idx) => (
            <div key={decision.title} className="surface-panel rounded-lg p-5 space-y-1.5">
              <div className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
                0{idx + 1}.
              </div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                {decision.title}
              </h3>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                {decision.detail}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Quick Access Index */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-[var(--text-primary)]">
          {t.overview.quickAccessTitle}
        </h2>
        <div className="surface-panel rounded-lg divide-y divide-[var(--border-hairline)]">
          {quickLinks.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => onNavigate(id)}
              className="w-full px-5 py-3.5 flex items-center justify-between gap-4 text-start hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer"
            >
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[var(--text-primary)]">
                  {t.sections[id].title}
                </div>
                <div className="text-xs text-[var(--text-secondary)] truncate mt-0.5">
                  {t.sections[id].subtitle}
                </div>
              </div>
              <ArrowIcon className="w-4 h-4 shrink-0 text-[var(--text-muted)]" strokeWidth={1.75} />
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

export function InspectionView({ t, language }: { t: Translations; language: Language }) {
  return (
    <div className="space-y-6">
      {/* Inspection Table */}
      <section className="surface-panel rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--text-muted)] text-xs">
                <th className="py-3 px-4 text-start font-medium">{t.inspection.tableItem}</th>
                <th className="py-3 px-4 text-start font-medium">{t.inspection.tableResult}</th>
                <th className="py-3 px-4 text-start font-medium whitespace-nowrap">{t.inspection.tableStatus}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {INSPECTION_ITEMS.map((row) => (
                <tr key={row.id} className="hover:bg-[var(--surface-subtle)] transition-colors">
                  <td className="py-3 px-4 font-medium text-[var(--text-primary)] whitespace-nowrap">
                    {row.item[language]}
                  </td>
                  <td className="py-3 px-4 text-[var(--text-secondary)]">
                    {row.result[language]}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <span
                      className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                        row.status === 'nominal'
                          ? 'text-[#16A34A] dark:text-[#22C55E]'
                          : row.status === 'warning'
                            ? 'text-[#D97706] dark:text-[#F59E0B]'
                            : 'text-[#DC2626] dark:text-[#EF4444]'
                      }`}
                    >
                      {row.status === 'nominal' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" strokeWidth={1.85} />
                      ) : row.status === 'warning' ? (
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.85} />
                      ) : (
                        <ShieldAlert className="w-3.5 h-3.5 shrink-0" strokeWidth={1.85} />
                      )}
                      {row.statusLabel[language]}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Conflicts & Preservation */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <section className="surface-panel rounded-lg p-5 space-y-4">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            {t.inspection.conflictsTitle}
          </h2>
          <div className="divide-y divide-[var(--border-hairline)]">
            {t.inspection.conflicts.map((item, idx) => (
              <div key={item.title} className={`${idx > 0 ? 'pt-3.5' : ''} ${idx < t.inspection.conflicts.length - 1 ? 'pb-3.5' : ''} space-y-1`}>
                <div className="text-sm font-semibold text-[var(--text-primary)]">{item.title}</div>
                <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{item.detail}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="surface-panel rounded-lg p-5 space-y-4">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            {t.inspection.preservationTitle}
          </h2>
          <ul className="space-y-2.5 text-sm text-[var(--text-secondary)] leading-relaxed">
            {t.inspection.preservation.map((point, idx) => (
              <li key={point} className="flex items-start gap-2.5">
                <span className="font-mono tabular-nums text-xs text-[var(--text-muted)] mt-0.5">
                  0{idx + 1}.
                </span>
                <span>{point}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

export function ArchitectureView({ t }: { t: Translations }) {
  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-[var(--text-primary)]">
          {t.architecture.layersTitle}
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {t.architecture.layers.map((layer) => (
            <div key={layer.layer} className="surface-panel rounded-lg p-5 space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">{layer.layer}</h3>
                <div className="text-xs font-mono text-[var(--accent)] mt-0.5">{layer.tech}</div>
              </div>
              <ul className="space-y-1.5 text-sm text-[var(--text-secondary)] leading-relaxed">
                {layer.responsibilities.map((r) => (
                  <li key={r} className="flex items-start gap-2">
                    <span className="text-[var(--text-muted)]" aria-hidden="true">–</span>
                    <span>{r}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-5 surface-panel rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-sm font-semibold text-[var(--text-primary)]">
            {t.architecture.repoTitle}
          </div>
          <pre
            dir="ltr"
            className="p-4 text-xs leading-relaxed font-mono text-[var(--text-secondary)] overflow-x-auto"
          >
            {REPO_TREE_TEXT}
          </pre>
        </section>

        <section className="lg:col-span-7 surface-panel rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-sm font-semibold text-[var(--text-primary)]">
            {t.architecture.windowsTitle}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] text-xs text-[var(--text-muted)]">
                  <th className="py-2.5 px-4 text-start font-medium">{t.architecture.windowsHeaders.capability}</th>
                  <th className="py-2.5 px-4 text-start font-medium">{t.architecture.windowsHeaders.implementation}</th>
                  <th className="py-2.5 px-4 text-start font-medium">{t.architecture.windowsHeaders.exposure}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {t.architecture.windowsRows.map((row) => (
                  <tr key={row.capability} className="hover:bg-[var(--surface-subtle)]">
                    <td className="py-2.5 px-4 font-medium text-[var(--text-primary)] whitespace-nowrap">
                      {row.capability}
                    </td>
                    <td className="py-2.5 px-4 text-[var(--text-secondary)]">{row.implementation}</td>
                    <td className="py-2.5 px-4 font-mono text-xs text-[var(--text-secondary)]" dir="ltr">
                      {row.exposure}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}

export function DatabaseView({ t, language }: { t: Translations; language: Language }) {
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>(DATABASE_DOMAINS[0].id);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return DATABASE_DOMAINS;
    return DATABASE_DOMAINS.filter(
      (d) =>
        d.name.ar.toLowerCase().includes(q) ||
        d.name.en.toLowerCase().includes(q) ||
        d.tables.some((tbl) => tbl.toLowerCase().includes(q)) ||
        d.columns.some((col) => col.name.toLowerCase().includes(q))
    );
  }, [query]);

  const activeDomain =
    filtered.find((d) => d.id === selectedId) ?? filtered[0] ?? null;

  return (
    <div className="space-y-6">
      {/* Pragmas & Precision Strip */}
      <section className="surface-panel rounded-lg p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            {t.database.pragmasTitle}
          </h2>
          <span className="text-xs text-[var(--text-muted)]">SQLite 3 · WAL · Strict FK</span>
        </div>
        <div dir="ltr" className="flex flex-wrap gap-x-5 gap-y-1.5 font-mono text-xs text-[var(--accent)]">
          {SQLITE_PRAGMAS.map((p) => (
            <code key={p}>{p}</code>
          ))}
        </div>
        <p className="text-xs text-[var(--text-secondary)] leading-relaxed pt-1 border-t border-[var(--border-hairline)]">
          {t.database.precisionNote}
        </p>
      </section>

      {/* Live Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" strokeWidth={1.75} />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.database.searchPlaceholder}
            aria-label={t.database.searchPlaceholder}
            className="w-full h-9 ps-9 pe-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
          />
        </div>
        <div className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
          {filtered.length} / {DATABASE_DOMAINS.length}
        </div>
      </div>

      {/* Master-Detail Explorer */}
      {filtered.length === 0 ? (
        <div className="surface-panel rounded-lg p-10 text-center space-y-3">
          <Database className="w-6 h-6 mx-auto text-[var(--text-muted)]" strokeWidth={1.5} />
          <p className="text-sm text-[var(--text-secondary)]">{t.database.noResults}</p>
          <button
            type="button"
            onClick={() => setQuery('')}
            className="px-4 py-2 rounded-md border border-[var(--border-hairline)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] cursor-pointer"
          >
            {t.database.clearSearch}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Domain List */}
          <div className="lg:col-span-4 surface-panel rounded-lg overflow-hidden divide-y divide-[var(--border-hairline)] max-h-[540px] overflow-y-auto">
            {filtered.map((domain) => {
              const isSelected = activeDomain?.id === domain.id;
              return (
                <button
                  key={domain.id}
                  type="button"
                  onClick={() => setSelectedId(domain.id)}
                  className={`w-full px-4 py-3 text-start transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'hover:bg-[var(--surface-subtle)] text-[var(--text-primary)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold truncate">
                      <span className="font-mono tabular-nums text-xs opacity-70 me-2">
                        {String(domain.order).padStart(2, '0')}.
                      </span>
                      {domain.name[language]}
                    </span>
                    <span className="text-[11px] font-mono tabular-nums opacity-70 shrink-0">
                      {domain.tables.length}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-[var(--text-muted)] truncate mt-0.5" dir="ltr">
                    {domain.tables.join(', ')}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Domain Inspector */}
          {activeDomain && (
            <div className="lg:col-span-8 surface-panel rounded-lg overflow-hidden">
              <div className="p-5 space-y-3 border-b border-[var(--border-hairline)]">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-lg font-semibold text-[var(--text-primary)]">
                    {String(activeDomain.order).padStart(2, '0')}. {activeDomain.name[language]}
                  </h3>
                  <span className="text-xs font-mono text-[var(--text-muted)]" dir="ltr">
                    {t.database.sampleTableLabel}: {activeDomain.sampleTable}
                  </span>
                </div>
                <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                  {activeDomain.summary[language]}
                </p>
                <div className="pt-1 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="text-[var(--text-muted)] font-medium">{t.database.tablesLabel}: </span>
                    <span className="font-mono text-[var(--text-primary)]" dir="ltr">
                      {activeDomain.tables.join(' · ')}
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)] font-medium">{t.database.indexesLabel}: </span>
                    <span className="font-mono text-[var(--text-primary)]" dir="ltr">
                      {activeDomain.indexes.join(' · ')}
                    </span>
                  </div>
                </div>
                <div className="text-xs text-[var(--text-secondary)]">
                  <span className="font-medium text-[var(--text-primary)]">{t.database.keyRulesLabel}: </span>
                  {activeDomain.keyRules[language]}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs text-[var(--text-muted)]">
                      <th className="py-2.5 px-4 text-start font-medium">{t.database.colName}</th>
                      <th className="py-2.5 px-4 text-start font-medium">{t.database.colType}</th>
                      <th className="py-2.5 px-4 text-start font-medium">{t.database.colConstraints}</th>
                      <th className="py-2.5 px-4 text-start font-medium">{t.database.colNote}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)]">
                    {activeDomain.columns.map((col) => (
                      <tr key={col.name} className="hover:bg-[var(--surface-subtle)]">
                        <td className="py-2.5 px-4 font-mono text-xs font-medium text-[var(--text-primary)] whitespace-nowrap" dir="ltr">
                          {col.name}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-xs text-[var(--accent)] whitespace-nowrap" dir="ltr">
                          {col.type}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-xs text-[var(--text-secondary)] whitespace-nowrap" dir="ltr">
                          {col.constraints}
                        </td>
                        <td className="py-2.5 px-4 text-xs text-[var(--text-secondary)]">
                          {col.note[language]}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
