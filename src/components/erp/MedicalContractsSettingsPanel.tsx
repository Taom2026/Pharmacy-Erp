import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Edit3,
  Plus,
  ShieldAlert,
} from 'lucide-react';
import { formatMoneyMinor } from '../../bridge/desktopBridge';
import {
  calculateContractInvoice,
  detectRuleConflicts,
  formatBpsPercent,
  parseDecimalToMinor,
  parsePercentToBps,
  resolveApplicableRule,
  validateContractRule,
} from '../../store/medicalContractsEngine';
import {
  saveMedicalContractRuleVersion,
  toggleMedicalContractRuleActive,
  upsertMedicalInstitution,
} from '../../store/erpStore';
import {
  BeneficiaryType,
  ErpState,
  Language,
  MedicalContractRule,
  MedicalContractStatus,
  MedicalInstitution,
  PermissionId,
  RuleBeneficiaryScope,
} from '../../types/erp';

interface Props {
  state: ErpState;
  language: Language;
  orgId: string;
  branchId: string;
  actor: string;
  isSystemAdmin: boolean;
  permissions: Set<PermissionId>;
  onUpdateState: (next: ErpState) => void;
}

const STATUS_LABELS: Record<MedicalContractStatus, { ar: string; en: string; cls: string }> = {
  active: { ar: 'نشط', en: 'Active', cls: 'text-[#16A34A] dark:text-[#4ADE80]' },
  inactive: { ar: 'غير نشط', en: 'Inactive', cls: 'text-[var(--text-muted)]' },
  expired: { ar: 'منتهي', en: 'Expired', cls: 'text-[#DC2626] dark:text-[#F87171]' },
  suspended: { ar: 'موقوف مؤقتاً', en: 'Suspended', cls: 'text-[#D97706] dark:text-[#FBBF24]' },
};

const SCOPE_LABELS: Record<RuleBeneficiaryScope, { ar: string; en: string }> = {
  any: { ar: 'الكل (افتراضي)', en: 'All Beneficiaries' },
  employee: { ar: 'الموظف / نفس الشخص', en: 'Employee / Same Person' },
  relative_first_degree: { ar: 'قريب درجة أولى', en: 'First-Degree Relative' },
};

export function MedicalContractsSettingsPanel({
  state,
  language,
  orgId,
  branchId,
  actor,
  isSystemAdmin,
  permissions,
  onUpdateState,
}: Props) {
  const isAr = language === 'ar';
  const canCreate = isSystemAdmin || permissions.has('contracts.create');
  const canEdit = isSystemAdmin || permissions.has('contracts.edit');
  const canManageRules = isSystemAdmin || permissions.has('contracts.manage_rules');

  const institutions = useMemo(
    () => (state.medicalInstitutions ?? []).filter((i) => i.orgId === orgId),
    [state.medicalInstitutions, orgId],
  );
  const allRules = useMemo(
    () => (state.medicalContractRules ?? []).filter((r) => r.orgId === orgId),
    [state.medicalContractRules, orgId],
  );

  const [selectedInstId, setSelectedInstId] = useState<string>(() => institutions[0]?.id ?? '');
  const selectedInst = institutions.find((i) => i.id === selectedInstId) ?? institutions[0] ?? null;
  const instRules = useMemo(
    () =>
      selectedInst
        ? allRules
            .filter((r) => r.institutionId === selectedInst.id)
            .sort((a, b) => b.version - a.version || b.createdAt.localeCompare(a.createdAt))
        : [],
    [allRules, selectedInst],
  );

  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Institution Form Modal
  const [instModalOpen, setInstModalOpen] = useState(false);
  const [editingInstId, setEditingInstId] = useState<string | undefined>(undefined);
  const [instCode, setInstCode] = useState('');
  const [instNameAr, setInstNameAr] = useState('');
  const [instNameEn, setInstNameEn] = useState('');
  const [instContractNo, setInstContractNo] = useState('');
  const [instStart, setInstStart] = useState('2026-01-01');
  const [instEnd, setInstEnd] = useState('2028-12-31');
  const [instStatus, setInstStatus] = useState<MedicalContractStatus>('active');
  const [instCycleDays, setInstCycleDays] = useState('30');
  const [instContact, setInstContact] = useState('');
  const [instCategories, setInstCategories] = useState('');
  const [instAllowDisc, setInstAllowDisc] = useState(false);
  const [instReqCode, setInstReqCode] = useState(true);
  const [instReqName, setInstReqName] = useState(true);
  const [instReqType, setInstReqType] = useState(false);
  const [instReqRel, setInstReqRel] = useState(false);
  const [instReqRx, setInstReqRx] = useState(false);
  const [instNotes, setInstNotes] = useState('');
  const [instAttachNote, setInstAttachNote] = useState('');

  // Rule Version Editor + Confirm Modal
  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [ruleNameAr, setRuleNameAr] = useState('');
  const [ruleNameEn, setRuleNameEn] = useState('');
  const [ruleScope, setRuleScope] = useState<RuleBeneficiaryScope>('any');
  const [rulePatientPct, setRulePatientPct] = useState('20');
  const [ruleLimitSdg, setRuleLimitSdg] = useState('');
  const [ruleMaxPatientSdg, setRuleMaxPatientSdg] = useState('');
  const [ruleExcessByPatient, setRuleExcessByPatient] = useState(true);
  const [ruleAllowDisc, setRuleAllowDisc] = useState(false);
  const [ruleCategories, setRuleCategories] = useState('');
  const [ruleFrom, setRuleFrom] = useState(() => new Date().toISOString().slice(0, 10));
  const [ruleTo, setRuleTo] = useState('');
  const [ruleSupersedeId, setRuleSupersedeId] = useState<string | null>(null);
  const [ruleConfirmStep, setRuleConfirmStep] = useState(false);
  const [ruleModalError, setRuleModalError] = useState<string | null>(null);

  // Live Preview Calculator
  const [previewAmount, setPreviewAmount] = useState('150000');
  const [previewDiscount, setPreviewDiscount] = useState('0');
  const [previewBenType, setPreviewBenType] = useState<BeneficiaryType>('employee');
  const todayIso = new Date().toISOString().slice(0, 10);

  const previewResult = useMemo(() => {
    if (!selectedInst) return null;
    const amtMinor = parseDecimalToMinor(previewAmount);
    const discMinor = parseDecimalToMinor(previewDiscount) ?? 0;
    if (amtMinor === null || amtMinor <= 0) return { ok: false as const, error: isAr ? 'أدخل مبلغاً صحيحاً موجباً.' : 'Enter a valid positive amount.' };
    const applicable = resolveApplicableRule(allRules, selectedInst.id, todayIso, previewBenType);
    return calculateContractInvoice({
      institution: selectedInst,
      rule: applicable,
      invoiceDate: todayIso,
      subtotalMinor: amtMinor,
      requestedDiscountMinor: discMinor,
      beneficiaryType: previewBenType,
    });
  }, [selectedInst, allRules, previewAmount, previewDiscount, previewBenType, todayIso, isAr]);

  const openNewInstitution = () => {
    setEditingInstId(undefined);
    setInstCode('');
    setInstNameAr('');
    setInstNameEn('');
    setInstContractNo('');
    setInstStart('2026-01-01');
    setInstEnd('2028-12-31');
    setInstStatus('active');
    setInstCycleDays('30');
    setInstContact('');
    setInstCategories('');
    setInstAllowDisc(false);
    setInstReqCode(true);
    setInstReqName(true);
    setInstReqType(false);
    setInstReqRel(false);
    setInstReqRx(false);
    setInstNotes('');
    setInstAttachNote('');
    setFeedback(null);
    setInstModalOpen(true);
  };

  const openEditInstitution = (inst: MedicalInstitution) => {
    setEditingInstId(inst.id);
    setInstCode(inst.code);
    setInstNameAr(inst.nameAr);
    setInstNameEn(inst.nameEn);
    setInstContractNo(inst.contractNumber);
    setInstStart(inst.startDate);
    setInstEnd(inst.endDate);
    setInstStatus(inst.status);
    setInstCycleDays(String(inst.claimsCycleDays));
    setInstContact(inst.claimsContact ?? '');
    setInstCategories(inst.eligibleCategories.join(', '));
    setInstAllowDisc(inst.allowCustomerDiscounts);
    setInstReqCode(inst.requiresBeneficiaryCode);
    setInstReqName(inst.requiresBeneficiaryName);
    setInstReqType(inst.requiresBeneficiaryType);
    setInstReqRel(inst.requiresRelationship);
    setInstReqRx(inst.requiresPrescriptionNo);
    setInstNotes(inst.notes ?? '');
    setInstAttachNote(inst.attachmentNote ?? '');
    setFeedback(null);
    setInstModalOpen(true);
  };

  const handleSaveInstitution = async () => {
    const res = await upsertMedicalInstitution(state, {
      orgId,
      branchId,
      actor,
      canCreate,
      canEdit,
      institution: {
        id: editingInstId,
        code: instCode,
        nameAr: instNameAr,
        nameEn: instNameEn,
        contractNumber: instContractNo,
        startDate: instStart,
        endDate: instEnd,
        status: instStatus,
        eligibleCategories: instCategories.split(',').map((s) => s.trim()).filter(Boolean),
        allowCustomerDiscounts: instAllowDisc,
        requiresBeneficiaryCode: instReqCode,
        requiresBeneficiaryName: instReqName,
        requiresBeneficiaryType: instReqType,
        requiresRelationship: instReqRel,
        requiresPrescriptionNo: instReqRx,
        claimsCycleDays: Number(instCycleDays) || 30,
        claimsContact: instContact,
        notes: instNotes,
        attachmentNote: instAttachNote,
      },
    });
    if (!res.ok) {
      setFeedback({ ok: false, text: res.error });
      return;
    }
    onUpdateState(res.state);
    setSelectedInstId(res.institution.id);
    setInstModalOpen(false);
    setFeedback({
      ok: true,
      text: isAr
        ? `تم حفظ المؤسسة "${res.institution.nameAr}" بنجاح.`
        : `Institution "${res.institution.nameEn}" saved successfully.`,
    });
  };

  const openNewRuleModal = (template?: MedicalContractRule) => {
    if (!selectedInst) return;
    setRuleModalError(null);
    setRuleConfirmStep(false);
    setRuleNameAr(template ? `${template.nameAr.split('—')[0].trim()}` : '');
    setRuleNameEn(template ? `${template.nameEn.split('—')[0].trim()}` : '');
    setRuleScope(template?.beneficiaryScope ?? (selectedInst.requiresRelationship ? 'employee' : 'any'));
    setRulePatientPct(template ? String(template.patientRateBps / 100) : '20');
    setRuleLimitSdg(
      template && template.coverageLimitMinor !== null ? String(template.coverageLimitMinor / 100) : '',
    );
    setRuleMaxPatientSdg(
      template && template.maxPatientContributionMinor !== null
        ? String(template.maxPatientContributionMinor / 100)
        : '',
    );
    setRuleExcessByPatient(template?.excessPaidByPatient ?? true);
    setRuleAllowDisc(template?.allowCustomerDiscounts ?? selectedInst.allowCustomerDiscounts);
    setRuleCategories(template?.eligibleProductCategories.join(', ') ?? '');
    setRuleFrom(todayIso);
    setRuleTo('');
    setRuleSupersedeId(template?.id ?? null);
    setRuleModalOpen(true);
  };

  const buildCandidateRule = () => {
    const patientRateBps = parsePercentToBps(rulePatientPct);
    const coverageLimitMinor = ruleLimitSdg.trim() === '' ? null : parseDecimalToMinor(ruleLimitSdg);
    const maxPatientContributionMinor =
      ruleMaxPatientSdg.trim() === '' ? null : parseDecimalToMinor(ruleMaxPatientSdg);
    return {
      patientRateBps,
      institutionRateBps: patientRateBps !== null ? 10000 - patientRateBps : null,
      coverageLimitMinor,
      maxPatientContributionMinor,
    };
  };

  const handleRulePrecheck = () => {
    if (!selectedInst) return;
    const c = buildCandidateRule();
    if (c.patientRateBps === null || c.institutionRateBps === null) {
      setRuleModalError(isAr ? 'نسبة المريض يجب أن تكون رقماً بين 0 و 100.' : 'Patient rate must be a valid percentage between 0 and 100.');
      return;
    }
    if (ruleLimitSdg.trim() !== '' && c.coverageLimitMinor === null) {
      setRuleModalError(isAr ? 'حد التغطية غير صالح.' : 'Coverage limit is invalid.');
      return;
    }
    if (ruleMaxPatientSdg.trim() !== '' && c.maxPatientContributionMinor === null) {
      setRuleModalError(isAr ? 'سقف تحمل المريض غير صالح.' : 'Maximum patient contribution is invalid.');
      return;
    }
    const check = validateContractRule({
      patientRateBps: c.patientRateBps,
      institutionRateBps: c.institutionRateBps,
      coverageLimitMinor: c.coverageLimitMinor,
      maxPatientContributionMinor: c.maxPatientContributionMinor,
      effectiveFrom: ruleFrom,
      effectiveTo: ruleTo.trim() === '' ? null : ruleTo.trim(),
    });
    if (!check.valid) {
      setRuleModalError(check.errors.join(' '));
      return;
    }
    setRuleModalError(null);
    setRuleConfirmStep(true);
  };

  const handleCommitRuleVersion = async () => {
    if (!selectedInst) return;
    const c = buildCandidateRule();
    if (c.patientRateBps === null || c.institutionRateBps === null) return;
    const res = await saveMedicalContractRuleVersion(state, {
      orgId,
      branchId,
      actor,
      canManageRules,
      rule: {
        institutionId: selectedInst.id,
        nameAr: ruleNameAr,
        nameEn: ruleNameEn,
        beneficiaryScope: ruleScope,
        patientRateBps: c.patientRateBps,
        institutionRateBps: c.institutionRateBps,
        coverageLimitMinor: c.coverageLimitMinor,
        maxPatientContributionMinor: c.maxPatientContributionMinor,
        excessPaidByPatient: ruleExcessByPatient,
        allowCustomerDiscounts: ruleAllowDisc,
        eligibleProductCategories: ruleCategories.split(',').map((s) => s.trim()).filter(Boolean),
        effectiveFrom: ruleFrom,
        effectiveTo: ruleTo.trim() === '' ? null : ruleTo.trim(),
        isActive: true,
        supersedesRuleId: ruleSupersedeId,
        deactivateConflicting: true,
      },
    });
    if (!res.ok) {
      setRuleModalError(res.error);
      setRuleConfirmStep(false);
      return;
    }
    onUpdateState(res.state);
    setRuleModalOpen(false);
    setRuleConfirmStep(false);
    setFeedback({
      ok: true,
      text: isAr
        ? `تم تفعيل الإصدار v${res.rule.version} بنجاح دون المساس بأي فواتير تاريخية سابقة.`
        : `Activated rule v${res.rule.version}. All historical invoices remain unchanged.`,
    });
  };

  const candidateConflicts = useMemo(() => {
    if (!selectedInst || !ruleModalOpen) return [];
    return detectRuleConflicts(allRules, {
      id: '__candidate__',
      institutionId: selectedInst.id,
      beneficiaryScope: ruleScope,
      effectiveFrom: ruleFrom,
      effectiveTo: ruleTo.trim() === '' ? null : ruleTo.trim(),
      isActive: true,
      supersedesRuleId: ruleSupersedeId,
    });
  }, [selectedInst, ruleModalOpen, allRules, ruleScope, ruleFrom, ruleTo, ruleSupersedeId]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold">
            {isAr ? 'التعاقدات الطبية والمؤسسات وقواعد التحمل' : 'Medical Contracts, Institutions & Co-Payment Rules'}
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            {isAr
              ? 'جميع النسب والسقوف قابلة للتعديل بإصدارات مؤرخة؛ لا تتغير الفواتير التاريخية أبداً عند تعديل أي قاعدة.'
              : 'All percentages and ceilings are versioned and database-driven. Updating rules never alters historical invoices.'}
          </p>
        </div>
        {canCreate && (
          <button
            type="button"
            onClick={openNewInstitution}
            className="h-9 px-3.5 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white dark:text-[#0B1117] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isAr ? 'إضافة مؤسسة جديدة' : 'Add Institution'}</span>
          </button>
        )}
      </div>

      {feedback && (
        <div
          className={`rounded-md border px-3.5 py-2.5 text-xs flex items-center gap-2 ${
            feedback.ok
              ? 'border-[#16A34A]/40 bg-[#16A34A]/10 text-[#15803D] dark:text-[#4ADE80]'
              : 'border-[#DC2626]/40 bg-[#DC2626]/10 text-[#DC2626] dark:text-[#F87171]'
          }`}
        >
          {feedback.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
          <span>{feedback.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Institutions Directory */}
        <section className="lg:col-span-4 surface-panel rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-semibold">
            {isAr ? `المؤسسات المتعاقدة (${institutions.length})` : `Contracted Institutions (${institutions.length})`}
          </div>
          <div className="divide-y divide-[var(--border-hairline)]">
            {institutions.map((inst) => {
              const selected = selectedInst?.id === inst.id;
              const st = STATUS_LABELS[inst.status];
              return (
                <button
                  key={inst.id}
                  type="button"
                  onClick={() => {
                    setSelectedInstId(inst.id);
                    setFeedback(null);
                  }}
                  className={`w-full text-start px-4 py-3 space-y-1 transition-colors cursor-pointer ${
                    selected ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--surface-subtle)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold truncate">
                      {isAr ? inst.nameAr : inst.nameEn}
                    </span>
                    <span className={`text-[11px] font-semibold shrink-0 ${st.cls}`}>
                      {isAr ? st.ar : st.en}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-[var(--text-muted)] flex items-center justify-between gap-2" dir="ltr">
                    <span>{inst.code} · {inst.contractNumber}</span>
                    <span>{inst.endDate}</span>
                  </div>
                </button>
              );
            })}
            {institutions.length === 0 && (
              <div className="p-6 text-center text-xs text-[var(--text-muted)]">
                {isAr ? 'لا توجد مؤسسات متعاقدة بعد.' : 'No contracted institutions configured.'}
              </div>
            )}
          </div>
        </section>

        {/* Institution Details + Rules + Live Calculator */}
        <section className="lg:col-span-8 space-y-4">
          {selectedInst && (
            <>
              <div className="surface-panel rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-hairline)] pb-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-bold">{isAr ? selectedInst.nameAr : selectedInst.nameEn}</h3>
                      <span className="text-xs font-mono text-[var(--text-muted)]" dir="ltr">({selectedInst.code})</span>
                    </div>
                    <div className="text-xs text-[var(--text-secondary)]">
                      {isAr ? selectedInst.nameEn : selectedInst.nameAr}
                    </div>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => openEditInstitution(selectedInst)}
                      className="h-8 px-3 rounded-md border border-[var(--border-hairline)] text-xs font-medium flex items-center gap-1.5 hover:bg-[var(--surface-subtle)] cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>{isAr ? 'تعديل العقد' : 'Edit Contract'}</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div>
                    <div className="text-[var(--text-muted)]">{isAr ? 'رقم العقد' : 'Contract No'}</div>
                    <div className="font-mono font-semibold" dir="ltr">{selectedInst.contractNumber}</div>
                  </div>
                  <div>
                    <div className="text-[var(--text-muted)]">{isAr ? 'بداية العقد' : 'Start Date'}</div>
                    <div className="font-mono" dir="ltr">{selectedInst.startDate}</div>
                  </div>
                  <div>
                    <div className="text-[var(--text-muted)]">{isAr ? 'انتهاء العقد' : 'Expiration Date'}</div>
                    <div className="font-mono" dir="ltr">{selectedInst.endDate}</div>
                  </div>
                  <div>
                    <div className="text-[var(--text-muted)]">{isAr ? 'حساب الذمم (GL)' : 'Receivable GL'}</div>
                    <div className="font-mono font-semibold" dir="ltr">{selectedInst.receivableGlCode}</div>
                  </div>
                </div>

                <div className="text-xs text-[var(--text-secondary)] flex flex-wrap gap-x-4 gap-y-1 pt-2 border-t border-[var(--border-hairline)]">
                  <span>
                    <strong>{isAr ? 'الخصومات الإضافية:' : 'Customer Discounts:'}</strong>{' '}
                    {selectedInst.allowCustomerDiscounts ? (isAr ? 'مسموحة' : 'Allowed') : (isAr ? 'غير مسموحة' : 'Disabled')}
                  </span>
                  <span>
                    <strong>{isAr ? 'دورة المطالبات:' : 'Claims Cycle:'}</strong>{' '}
                    {selectedInst.claimsCycleDays} {isAr ? 'يوم' : 'days'}
                  </span>
                  <span>
                    <strong>{isAr ? 'حقل صلة القرابة:' : 'Relationship Field:'}</strong>{' '}
                    {selectedInst.requiresRelationship ? (isAr ? 'مطلوب في الكاشير' : 'Required at POS') : (isAr ? 'غير مطلوب' : 'Not required')}
                  </span>
                  <span>
                    <strong>{isAr ? 'رقم الوصفة:' : 'Prescription No:'}</strong>{' '}
                    {selectedInst.requiresPrescriptionNo ? (isAr ? 'إلزامي' : 'Required') : (isAr ? 'اختياري' : 'Optional')}
                  </span>
                </div>
                {selectedInst.notes && (
                  <p className="text-xs text-[var(--text-muted)] leading-relaxed">{selectedInst.notes}</p>
                )}
              </div>

              {/* Financial Rules Table */}
              <div className="surface-panel rounded-lg overflow-hidden">
                <div className="px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold">
                    {isAr ? `قواعد الحساب وإصداراتها (${instRules.length})` : `Calculation Rules & Version History (${instRules.length})`}
                  </span>
                  {canManageRules && (
                    <button
                      type="button"
                      onClick={() => openNewRuleModal()}
                      className="h-8 px-3 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white dark:text-[#0B1117] text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{isAr ? 'إصدار قاعدة جديدة' : 'New Rule Version'}</span>
                    </button>
                  )}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                        <th className="py-2 px-3 text-start">{isAr ? 'الإصدار' : 'Ver'}</th>
                        <th className="py-2 px-3 text-start">{isAr ? 'نطاق المستفيد' : 'Scope'}</th>
                        <th className="py-2 px-3 text-end">{isAr ? 'المريض %' : 'Patient %'}</th>
                        <th className="py-2 px-3 text-end">{isAr ? 'المؤسسة %' : 'Inst %'}</th>
                        <th className="py-2 px-3 text-end">{isAr ? 'سقف التغطية' : 'Ceiling'}</th>
                        <th className="py-2 px-3 text-start">{isAr ? 'السريان' : 'Effective'}</th>
                        <th className="py-2 px-3 text-start">{isAr ? 'الحالة' : 'Status'}</th>
                        {canManageRules && <th className="py-2 px-3 text-end">{isAr ? 'إجراء' : 'Action'}</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-hairline)]">
                      {instRules.map((rule) => (
                        <tr key={rule.id} className={!rule.isActive ? 'opacity-60' : ''}>
                          <td className="py-2.5 px-3 font-mono font-semibold" dir="ltr">v{rule.version}</td>
                          <td className="py-2.5 px-3">{isAr ? SCOPE_LABELS[rule.beneficiaryScope].ar : SCOPE_LABELS[rule.beneficiaryScope].en}</td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-end font-semibold" dir="ltr">
                            {formatBpsPercent(rule.patientRateBps)}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-end" dir="ltr">
                            {formatBpsPercent(rule.institutionRateBps)}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-end" dir="ltr">
                            {rule.coverageLimitMinor === null ? (isAr ? 'بلا سقف' : 'Unlimited') : formatMoneyMinor(rule.coverageLimitMinor)}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px]" dir="ltr">
                            {rule.effectiveFrom}{rule.effectiveTo ? ` → ${rule.effectiveTo}` : ' → ∞'}
                          </td>
                          <td className="py-2.5 px-3 font-semibold">
                            <span className={rule.isActive ? 'text-[#16A34A] dark:text-[#4ADE80]' : 'text-[var(--text-muted)]'}>
                              {rule.isActive ? (isAr ? 'مفعّلة' : 'Active') : (isAr ? 'مؤرشفة' : 'Archived')}
                            </span>
                          </td>
                          {canManageRules && (
                            <td className="py-2.5 px-3 text-end whitespace-nowrap space-x-2 rtl:space-x-reverse">
                              <button
                                type="button"
                                onClick={() => openNewRuleModal(rule)}
                                className="text-[var(--accent)] hover:underline cursor-pointer"
                              >
                                {isAr ? 'تحديث إصدار' : 'New Ver'}
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const res = await toggleMedicalContractRuleActive(state, {
                                    orgId,
                                    branchId,
                                    actor,
                                    ruleId: rule.id,
                                    isActive: !rule.isActive,
                                    canManageRules,
                                  });
                                  if (!res.ok) setFeedback({ ok: false, text: res.error });
                                  else onUpdateState(res.state);
                                }}
                                className="text-[var(--text-secondary)] hover:underline cursor-pointer"
                              >
                                {rule.isActive ? (isAr ? 'تعطيل' : 'Disable') : (isAr ? 'تفعيل' : 'Enable')}
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Live Calculation Preview */}
              <div className="surface-panel rounded-lg p-5 space-y-3">
                <div className="flex items-center gap-2 text-sm font-bold">
                  <Calculator className="w-4 h-4 text-[var(--accent)]" />
                  <span>{isAr ? 'معاينة حية لاحتساب الفاتورة (للاختبار)' : 'Live Co-Payment Preview Calculator'}</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <label className="space-y-1">
                    <span className="text-[var(--text-muted)]">{isAr ? 'قيمة الفاتورة (SDG)' : 'Invoice Subtotal (SDG)'}</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={previewAmount}
                      onChange={(e) => setPreviewAmount(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono"
                      dir="ltr"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[var(--text-muted)]">{isAr ? 'خصم مطلوب (SDG)' : 'Requested Discount (SDG)'}</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={previewDiscount}
                      onChange={(e) => setPreviewDiscount(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono"
                      dir="ltr"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[var(--text-muted)]">{isAr ? 'نوع المستفيد' : 'Beneficiary Type'}</span>
                    <select
                      value={previewBenType}
                      onChange={(e) => setPreviewBenType(e.target.value as BeneficiaryType)}
                      className="w-full h-9 px-2.5 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)]"
                    >
                      <option value="employee">{isAr ? 'الموظف (نفس الشخص)' : 'Employee (Same Person)'}</option>
                      <option value="relative_first_degree">{isAr ? 'قريب درجة أولى' : 'First-Degree Relative'}</option>
                    </select>
                  </label>
                </div>

                {previewResult && previewResult.ok ? (
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-3 border-t border-[var(--border-hairline)] text-xs">
                    <div>
                      <div className="text-[var(--text-muted)]">{isAr ? 'المبلغ المغطى' : 'Covered Amount'}</div>
                      <div className="font-mono font-semibold" dir="ltr">{formatMoneyMinor(previewResult.breakdown.coveredAmountMinor)}</div>
                    </div>
                    <div>
                      <div className="text-[var(--text-muted)]">{isAr ? 'الفائض النقدي' : 'Excess (Cash)'}</div>
                      <div className="font-mono font-semibold text-[#D97706]" dir="ltr">{formatMoneyMinor(previewResult.breakdown.excessAmountMinor)}</div>
                    </div>
                    <div>
                      <div className="text-[var(--text-muted)]">{isAr ? 'تحمل المريض التعاقدي' : 'Contractual Patient'}</div>
                      <div className="font-mono" dir="ltr">
                        {formatMoneyMinor(previewResult.breakdown.contractualPatientMinor)} ({formatBpsPercent(previewResult.breakdown.appliedPatientRateBps)})
                      </div>
                    </div>
                    <div>
                      <div className="text-[var(--text-muted)]">{isAr ? 'إجمالي دفع المريض' : 'Total Patient Due'}</div>
                      <div className="font-mono font-bold text-[var(--text-primary)]" dir="ltr">{formatMoneyMinor(previewResult.breakdown.patientContributionMinor)}</div>
                    </div>
                    <div>
                      <div className="text-[var(--text-muted)]">{isAr ? 'حصة المؤسسة (ذمم)' : 'Institution Share'}</div>
                      <div className="font-mono font-bold text-[var(--accent)]" dir="ltr">{formatMoneyMinor(previewResult.breakdown.institutionContributionMinor)}</div>
                    </div>
                  </div>
                ) : previewResult ? (
                  <div className="text-xs text-[#DC2626] dark:text-[#F87171]">{previewResult.error}</div>
                ) : null}
              </div>
            </>
          )}
        </section>
      </div>

      {/* Add / Edit Institution Modal */}
      {instModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="surface-panel rounded-lg w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <h3 className="text-base font-bold border-b border-[var(--border-hairline)] pb-3">
              {editingInstId
                ? (isAr ? 'تعديل بيانات المؤسسة والعقد' : 'Edit Institution & Contract')
                : (isAr ? 'إضافة مؤسسة تعاقد طبي جديدة' : 'Add New Medical Contract Institution')}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span>{isAr ? 'الرمز المختصر (Code)' : 'Institution Code'}</span>
                <input value={instCode} onChange={(e) => setInstCode(e.target.value)} placeholder="SCF" className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
              </label>
              <label className="space-y-1">
                <span>{isAr ? 'رقم العقد' : 'Contract Number'}</span>
                <input value={instContractNo} onChange={(e) => setInstContractNo(e.target.value)} placeholder="MC-2026-04" className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
              </label>
              <label className="space-y-1">
                <span>{isAr ? 'الاسم بالعربية' : 'Arabic Name'}</span>
                <input value={instNameAr} onChange={(e) => setInstNameAr(e.target.value)} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
              </label>
              <label className="space-y-1">
                <span>{isAr ? 'الاسم بالإنجليزية' : 'English Name'}</span>
                <input value={instNameEn} onChange={(e) => setInstNameEn(e.target.value)} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" dir="ltr" />
              </label>
              <label className="space-y-1">
                <span>{isAr ? 'تاريخ بداية العقد' : 'Contract Start Date'}</span>
                <input type="date" value={instStart} onChange={(e) => setInstStart(e.target.value)} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
              </label>
              <label className="space-y-1">
                <span>{isAr ? 'تاريخ انتهاء العقد' : 'Contract Expiration Date'}</span>
                <input type="date" value={instEnd} onChange={(e) => setInstEnd(e.target.value)} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
              </label>
              <label className="space-y-1">
                <span>{isAr ? 'حالة العقد' : 'Contract Status'}</span>
                <select value={instStatus} onChange={(e) => setInstStatus(e.target.value as MedicalContractStatus)} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
                  {(['active', 'inactive', 'suspended', 'expired'] as MedicalContractStatus[]).map((s) => (
                    <option key={s} value={s}>{isAr ? STATUS_LABELS[s].ar : STATUS_LABELS[s].en}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span>{isAr ? 'دورة رفع المطالبات (أيام)' : 'Claims Cycle (Days)'}</span>
                <input type="number" min="1" max="365" value={instCycleDays} onChange={(e) => setInstCycleDays(e.target.value)} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span>{isAr ? 'فئات المستفيدين المؤهلين (مفصولة بفاصلة)' : 'Eligible Beneficiary Categories (comma-separated)'}</span>
                <input value={instCategories} onChange={(e) => setInstCategories(e.target.value)} placeholder="Employees, First-Degree Relatives" className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
              </label>
              <label className="space-y-1">
                <span>{isAr ? 'جهة الاتصال للمطالبات' : 'Claims Contact'}</span>
                <input value={instContact} onChange={(e) => setInstContact(e.target.value)} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
              </label>
              <label className="space-y-1">
                <span>{isAr ? 'مرجع مرفقات العقد' : 'Contract Attachment Ref'}</span>
                <input value={instAttachNote} onChange={(e) => setInstAttachNote(e.target.value)} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2 border-t border-[var(--border-hairline)] text-xs">
              {[
                { label: isAr ? 'رمز المستفيد إلزامي' : 'Require Beneficiary Code', checked: instReqCode, set: setInstReqCode },
                { label: isAr ? 'اسم المستفيد إلزامي' : 'Require Beneficiary Name', checked: instReqName, set: setInstReqName },
                { label: isAr ? 'نوع المستفيد إلزامي' : 'Require Beneficiary Type', checked: instReqType, set: setInstReqType },
                { label: isAr ? 'صلة القرابة (نفس الشخص/قريب)' : 'Require Relationship Field', checked: instReqRel, set: setInstReqRel },
                { label: isAr ? 'رقم الوصفة الطبية إلزامي' : 'Require Prescription No.', checked: instReqRx, set: setInstReqRx },
                { label: isAr ? 'السماح بخصومات العملاء' : 'Allow Customer Discounts', checked: instAllowDisc, set: setInstAllowDisc },
              ].map((opt) => (
                <label key={opt.label} className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={opt.checked} onChange={(e) => opt.set(e.target.checked)} />
                  <span>{opt.label}</span>
                </label>
              ))}
            </div>

            <label className="block space-y-1 text-xs">
              <span>{isAr ? 'ملاحظات العقد' : 'Notes'}</span>
              <textarea value={instNotes} onChange={(e) => setInstNotes(e.target.value)} rows={2} className="w-full p-2 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
            </label>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
              <button type="button" onClick={() => setInstModalOpen(false)} className="h-9 px-4 rounded-md border border-[var(--border-hairline)] text-xs font-medium cursor-pointer">
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button type="button" onClick={() => void handleSaveInstitution()} className="h-9 px-4 rounded-md bg-[var(--accent)] text-white dark:text-[#0B1117] text-xs font-semibold cursor-pointer">
                {isAr ? 'حفظ المؤسسة' : 'Save Institution'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New Rule Version Modal with Confirmation Step */}
      {ruleModalOpen && selectedInst && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="surface-panel rounded-lg w-full max-w-xl p-6 space-y-4">
            <h3 className="text-base font-bold border-b border-[var(--border-hairline)] pb-3">
              {isAr ? `إصدار قاعدة جديدة — ${selectedInst.nameAr}` : `New Rule Version — ${selectedInst.nameEn}`}
            </h3>

            {!ruleConfirmStep ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <label className="space-y-1">
                    <span>{isAr ? 'نطاق المستفيد' : 'Beneficiary Scope'}</span>
                    <select value={ruleScope} onChange={(e) => setRuleScope(e.target.value as RuleBeneficiaryScope)} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
                      {(['any', 'employee', 'relative_first_degree'] as RuleBeneficiaryScope[]).map((sc) => (
                        <option key={sc} value={sc}>{isAr ? SCOPE_LABELS[sc].ar : SCOPE_LABELS[sc].en}</option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span>{isAr ? 'نسبة تحمل المريض (%)' : 'Patient Contribution (%)'}</span>
                    <input type="number" min="0" max="100" step="0.01" value={rulePatientPct} onChange={(e) => setRulePatientPct(e.target.value)} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
                    <div className="text-[11px] text-[var(--text-muted)] font-mono" dir="ltr">
                      {isAr ? 'حصة المؤسسة التلقائية:' : 'Institution share:'} {(() => {
                        const b = parsePercentToBps(rulePatientPct);
                        return b === null ? '—' : formatBpsPercent(10000 - b);
                      })()}
                    </div>
                  </label>
                  <label className="space-y-1">
                    <span>{isAr ? 'سقف التغطية (SDG، فارغ = بلا سقف)' : 'Coverage Limit (SDG, blank = unlimited)'}</span>
                    <input type="number" min="0" step="0.01" value={ruleLimitSdg} onChange={(e) => setRuleLimitSdg(e.target.value)} placeholder="100000" className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
                  </label>
                  <label className="space-y-1">
                    <span>{isAr ? 'سقف تحمل المريض التعاقدي (اختياري)' : 'Max Patient Co-Pay Cap (optional)'}</span>
                    <input type="number" min="0" step="0.01" value={ruleMaxPatientSdg} onChange={(e) => setRuleMaxPatientSdg(e.target.value)} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
                  </label>
                  <label className="space-y-1">
                    <span>{isAr ? 'تاريخ بدء السريان' : 'Effective From'}</span>
                    <input type="date" value={ruleFrom} onChange={(e) => setRuleFrom(e.target.value)} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
                  </label>
                  <label className="space-y-1">
                    <span>{isAr ? 'تاريخ نهاية السريان (اختياري)' : 'Effective To (optional)'}</span>
                    <input type="date" value={ruleTo} onChange={(e) => setRuleTo(e.target.value)} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
                  </label>
                  <label className="space-y-1">
                    <span>{isAr ? 'وصف القاعدة (عربي)' : 'Rule Label (Arabic)'}</span>
                    <input value={ruleNameAr} onChange={(e) => setRuleNameAr(e.target.value)} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
                  </label>
                  <label className="space-y-1">
                    <span>{isAr ? 'وصف القاعدة (إنجليزي)' : 'Rule Label (English)'}</span>
                    <input value={ruleNameEn} onChange={(e) => setRuleNameEn(e.target.value)} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" dir="ltr" />
                  </label>
                  <label className="space-y-1 sm:col-span-2">
                    <span>{isAr ? 'تصنيفات الأدوية المؤهلة فقط (فارغ = جميع الأصناف)' : 'Eligible Product Categories (blank = all)'}</span>
                    <input value={ruleCategories} onChange={(e) => setRuleCategories(e.target.value)} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
                  </label>
                </div>

                <div className="flex flex-wrap gap-4 text-xs pt-2 border-t border-[var(--border-hairline)]">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={ruleExcessByPatient} onChange={(e) => setRuleExcessByPatient(e.target.checked)} />
                    <span>{isAr ? 'المبلغ الفائض فوق السقف يدفعه المريض 100% نقداً' : 'Excess above ceiling paid 100% cash by patient'}</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={ruleAllowDisc} onChange={(e) => setRuleAllowDisc(e.target.checked)} />
                    <span>{isAr ? 'السماح بخصم الفاتورة قبل حساب النسبة' : 'Allow discounts before co-pay split'}</span>
                  </label>
                </div>

                {candidateConflicts.length > 0 && (
                  <div className="rounded-md border border-[#D97706]/40 bg-[#D97706]/10 p-2.5 text-xs text-[#B45309] dark:text-[#FBBF24] flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>
                      {isAr
                        ? `سيؤدي تفعيل هذا الإصدار إلى أرشفة القاعدة المتداخلة v${candidateConflicts[0].version} تلقائياً دون تعديل أي فاتورة سابقة.`
                        : `Activating this rule will supersede overlapping active rule v${candidateConflicts[0].version} without altering any historical invoices.`}
                    </span>
                  </div>
                )}

                {ruleModalError && <div className="text-xs text-[#DC2626] dark:text-[#F87171]">{ruleModalError}</div>}

                <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
                  <button type="button" onClick={() => setRuleModalOpen(false)} className="h-9 px-4 rounded-md border border-[var(--border-hairline)] text-xs cursor-pointer">
                    {isAr ? 'إلغاء' : 'Cancel'}
                  </button>
                  <button type="button" onClick={handleRulePrecheck} className="h-9 px-4 rounded-md bg-[var(--accent)] text-white dark:text-[#0B1117] text-xs font-semibold cursor-pointer">
                    {isAr ? 'مراجعة وتأكيد التفعيل' : 'Review & Confirm'}
                  </button>
                </div>
              </>
            ) : (
              <div className="space-y-4 text-xs">
                <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-4 space-y-2">
                  <div className="font-bold text-sm">{isAr ? 'تأكيد تفعيل إصدار قاعدة جديد' : 'Confirm New Rule Version Activation'}</div>
                  <div>{isAr ? 'المؤسسة:' : 'Institution:'} <strong>{isAr ? selectedInst.nameAr : selectedInst.nameEn}</strong></div>
                  <div>{isAr ? 'نسبة المريض / المؤسسة:' : 'Patient / Institution:'} <strong className="font-mono">{rulePatientPct}% / {100 - Number(rulePatientPct)}%</strong></div>
                  <div>{isAr ? 'سقف التغطية:' : 'Coverage Limit:'} <strong className="font-mono">{ruleLimitSdg.trim() === '' ? (isAr ? 'بلا سقف' : 'Unlimited') : `${ruleLimitSdg} SDG`}</strong></div>
                  <div>{isAr ? 'تاريخ السريان:' : 'Effective From:'} <strong className="font-mono">{ruleFrom}</strong></div>
                  <p className="text-[var(--text-muted)] pt-1 border-t border-[var(--border-hairline)]">
                    {isAr
                      ? 'سيتم تطبيق هذه القاعدة على الفواتير الجديدة فقط. جميع الفواتير السابقة والمطالبات التاريخية ستحتفظ بلقطتها المالية الأصلية دون تغيير.'
                      : 'This rule applies ONLY to future invoices. All previously finalized invoices and claims remain strictly immutable.'}
                  </p>
                </div>
                {ruleModalError && <div className="text-xs text-[#DC2626] dark:text-[#F87171]">{ruleModalError}</div>}
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setRuleConfirmStep(false)} className="h-9 px-4 rounded-md border border-[var(--border-hairline)] text-xs cursor-pointer">
                    {isAr ? 'رجوع للتعديل' : 'Back'}
                  </button>
                  <button type="button" onClick={() => void handleCommitRuleVersion()} className="h-9 px-4 rounded-md bg-[var(--accent)] text-white dark:text-[#0B1117] text-xs font-semibold cursor-pointer">
                    {isAr ? 'تأكيد وتفعيل الإصدار' : 'Confirm & Activate'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
