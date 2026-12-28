import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Download,
  FileCheck2,
  Printer,
  Send,
  XCircle,
} from 'lucide-react';
import { formatMoneyMinor, generateCsvDownload } from '../../bridge/desktopBridge';
import { PharmacyBranding } from '../../store/brandingStore';
import { PrintDocumentFooter, PrintDocumentHeader } from './PrintDocumentFrame';
import {
  buildMonthlyInstitutionStatement,
  computeAccountBalanceMinor,
  findAccountByCode,
  localTodayIso,
  recordInstitutionPayment,
  rejectMedicalClaim,
  submitMonthlyClaimBatch,
} from '../../store/erpStore';
import { parseDecimalToMinor } from '../../store/medicalContractsEngine';
import { MEDICAL_RECEIVABLE_GL_CODE } from '../../store/medicalContractsSeed';
import { BANK_PAYMENT_LABEL_AR, getActiveOrgBanks, getPaymentMethodLabel } from '../../store/paymentsHelper';
import {
  ErpState,
  Language,
  MedicalClaim,
  MedicalClaimStatus,
  PermissionId,
} from '../../types/erp';

interface Props {
  state: ErpState;
  language: Language;
  orgId: string;
  branchId: string;
  actor: string;
  isSystemAdmin: boolean;
  permissions: Set<PermissionId>;
  branding?: PharmacyBranding;
  onUpdateState: (next: ErpState) => void;
}

const CLAIM_STATUS_META: Record<MedicalClaimStatus, { ar: string; en: string; cls: string }> = {
  not_submitted: { ar: 'غير مفوترة', en: 'Not Submitted', cls: 'text-[var(--text-secondary)]' },
  submitted: { ar: 'مرفوعة', en: 'Submitted', cls: 'text-[#2563EB] dark:text-[#60A5FA]' },
  partially_paid: { ar: 'مسددة جزئياً', en: 'Partially Paid', cls: 'text-[#D97706] dark:text-[#FBBF24]' },
  fully_paid: { ar: 'مسددة بالكامل', en: 'Fully Paid', cls: 'text-[#16A34A] dark:text-[#4ADE80]' },
  rejected: { ar: 'مرفوضة', en: 'Rejected', cls: 'text-[#DC2626] dark:text-[#F87171]' },
  cancelled: { ar: 'ملغاة', en: 'Cancelled', cls: 'text-[var(--text-muted)]' },
};

export function MedicalClaimsView({
  state,
  language,
  orgId,
  branchId,
  actor,
  isSystemAdmin,
  permissions,
  branding,
  onUpdateState,
}: Props) {
  const isAr = language === 'ar';
  const canSubmit = isSystemAdmin || permissions.has('contracts.submit_claims');
  const canPay = isSystemAdmin || permissions.has('contracts.record_payments');
  const canExport = isSystemAdmin || permissions.has('contracts.export_reports');

  const today = localTodayIso();
  const monthStart = `${today.slice(0, 7)}-01`;

  const institutions = useMemo(
    () => (state.medicalInstitutions ?? []).filter((i) => i.orgId === orgId),
    [state.medicalInstitutions, orgId],
  );
  const allClaims = useMemo(
    () => (state.medicalClaims ?? []).filter((c) => c.orgId === orgId),
    [state.medicalClaims, orgId],
  );
  const submissions = useMemo(
    () => (state.medicalClaimSubmissions ?? []).filter((s) => s.orgId === orgId),
    [state.medicalClaimSubmissions, orgId],
  );
  const payments = useMemo(
    () => (state.medicalClaimPayments ?? []).filter((p) => p.orgId === orgId),
    [state.medicalClaimPayments, orgId],
  );

  const [tab, setTab] = useState<'ledger' | 'statement' | 'submissions'>('ledger');
  const [filterInstId, setFilterInstId] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<MedicalClaimStatus | 'all'>('all');
  const [dateFrom, setDateFrom] = useState<string>(monthStart);
  const [dateTo, setDateTo] = useState<string>(today);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Batch submission modal
  const [submitModalOpen, setSubmitModalOpen] = useState(false);
  const [submitRefNo, setSubmitRefNo] = useState('');
  const [submitNotes, setSubmitNotes] = useState('');

  const activeBanks = useMemo(() => getActiveOrgBanks(state.banks, orgId), [state.banks, orgId]);

  // Payment modal
  const [payClaim, setPayClaim] = useState<MedicalClaim | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'bank' | 'cash'>('bank');
  const [payBankId, setPayBankId] = useState('');
  const [payRefNo, setPayRefNo] = useState('');
  const [payNotes, setPayNotes] = useState('');

  // Rejection modal
  const [rejectClaim, setRejectClaim] = useState<MedicalClaim | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectReclassify, setRejectReclassify] = useState<'keep_receivable' | '5100' | '1100'>('keep_receivable');

  // Statement selector
  const [stmtInstId, setStmtInstId] = useState<string>(() => institutions[0]?.id ?? '');
  const activeStmtInstId = stmtInstId || institutions[0]?.id || '';

  const filteredClaims = useMemo(
    () =>
      allClaims.filter((c) => {
        if (filterInstId !== 'all' && c.institutionId !== filterInstId) return false;
        if (filterStatus !== 'all' && c.status !== filterStatus) return false;
        if (dateFrom && c.invoiceDate < dateFrom) return false;
        if (dateTo && c.invoiceDate > dateTo) return false;
        return true;
      }),
    [allClaims, filterInstId, filterStatus, dateFrom, dateTo],
  );

  const gl1120Id = findAccountByCode(state, orgId, MEDICAL_RECEIVABLE_GL_CODE);
  const gl1120Balance = computeAccountBalanceMinor(state, gl1120Id).netMinor;
  const subledgerReceivable = allClaims
    .filter((c) => c.status !== 'cancelled')
    .reduce((s, c) => s + c.remainingBalanceMinor, 0);
  const totalPaid = allClaims.reduce((s, c) => s + c.paidAmountMinor, 0);
  const totalRejected = allClaims.reduce((s, c) => s + c.rejectedAmountMinor, 0);
  const totalBilled = allClaims.filter((c) => c.status !== 'cancelled').reduce((s, c) => s + c.institutionShareMinor, 0);

  const statement = useMemo(
    () =>
      activeStmtInstId
        ? buildMonthlyInstitutionStatement(state, {
            orgId,
            institutionId: activeStmtInstId,
            periodStart: dateFrom,
            periodEnd: dateTo,
          })
        : null,
    [state, orgId, activeStmtInstId, dateFrom, dateTo],
  );

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectedClaimsList = allClaims.filter((c) => selectedIds.has(c.id));
  const selectedInstSet = new Set(selectedClaimsList.map((c) => c.institutionId));

  const handleSubmitBatch = async () => {
    if (selectedInstSet.size !== 1) {
      setFeedback({
        ok: false,
        text: isAr
          ? 'يرجى تحديد مطالبات تابعة لمؤسسة واحدة فقط في كل دفعة رفع.'
          : 'Select claims belonging to a single institution per submission batch.',
      });
      return;
    }
    const instId = Array.from(selectedInstSet)[0];
    const res = await submitMonthlyClaimBatch(state, {
      orgId,
      branchId,
      actor,
      institutionId: instId,
      referenceNo: submitRefNo,
      periodStart: dateFrom,
      periodEnd: dateTo,
      claimIds: Array.from(selectedIds),
      notes: submitNotes,
      canSubmitClaims: canSubmit,
    });
    if (!res.ok) {
      setFeedback({ ok: false, text: res.error });
      return;
    }
    onUpdateState(res.state);
    setSelectedIds(new Set());
    setSubmitModalOpen(false);
    setSubmitRefNo('');
    setSubmitNotes('');
    setFeedback({
      ok: true,
      text: isAr
        ? `تم رفع ${res.submission.invoiceCount} مطالبة بمرجع ${res.submission.referenceNo}.`
        : `Submitted ${res.submission.invoiceCount} claim(s) under reference ${res.submission.referenceNo}.`,
    });
  };

  const handleRecordPayment = async () => {
    if (!payClaim) return;
    const amtMinor = parseDecimalToMinor(payAmount);
    if (amtMinor === null || amtMinor <= 0) {
      setFeedback({ ok: false, text: isAr ? 'أدخل مبلغ سداد صحيحاً.' : 'Enter a valid payment amount.' });
      return;
    }
    if (payMethod === 'bank' && !payBankId) {
      setFeedback({
        ok: false,
        text:
          activeBanks.length === 0
            ? (isAr ? 'لا توجد بنوك نشطة مسجلة. يرجى إضافة بنك من إدارة الحسابات البنكية أولاً.' : 'No active banks found. Add a bank account first.')
            : (isAr ? `يرجى اختيار البنك لإتمام الدفع عبر "${BANK_PAYMENT_LABEL_AR}".` : 'Please select a bank account.'),
      });
      return;
    }
    const res = await recordInstitutionPayment(state, {
      orgId,
      branchId,
      actor,
      claimId: payClaim.id,
      amountMinor: amtMinor,
      method: payMethod,
      bankId: payMethod === 'bank' ? payBankId : null,
      referenceNo: payRefNo,
      notes: payNotes,
      canRecordPayments: canPay,
    });
    if (!res.ok) {
      setFeedback({ ok: false, text: res.error });
      return;
    }
    onUpdateState(res.state);
    setPayClaim(null);
    setPayAmount('');
    setPayBankId('');
    setPayRefNo('');
    setPayNotes('');
    setFeedback({
      ok: true,
      text: isAr
        ? `تم تسجيل السداد (${res.payment.receiptNo}) وترحيل القيد المحاسبي.`
        : `Payment recorded (${res.payment.receiptNo}) and GL journal posted.`,
    });
  };

  const handleRejectClaim = async () => {
    if (!rejectClaim) return;
    const res = await rejectMedicalClaim(state, {
      orgId,
      branchId,
      actor,
      claimId: rejectClaim.id,
      reason: rejectReason,
      reclassifyTo: rejectReclassify,
      canRecordPayments: canPay,
    });
    if (!res.ok) {
      setFeedback({ ok: false, text: res.error });
      return;
    }
    onUpdateState(res.state);
    setRejectClaim(null);
    setRejectReason('');
    setFeedback({
      ok: true,
      text: isAr
        ? 'تم تسجيل الرفض مع الاحتفاظ بسجل المطالبة وأثرها المحاسبي.'
        : 'Rejection recorded with full receivable and audit trail preserved.',
    });
  };

  return (
    <div className="space-y-5">
      {/* Top KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="surface-panel rounded-lg p-4 space-y-1">
          <div className="text-xs text-[var(--text-muted)]">{isAr ? 'إجمالي مطالبات المؤسسات' : 'Total Institution Share'}</div>
          <div className="text-lg font-bold font-mono tabular-nums" dir="ltr">{formatMoneyMinor(totalBilled)}</div>
        </div>
        <div className="surface-panel rounded-lg p-4 space-y-1">
          <div className="text-xs text-[var(--text-muted)]">{isAr ? 'المحصّل من المؤسسات' : 'Payments Received'}</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#16A34A] dark:text-[#4ADE80]" dir="ltr">{formatMoneyMinor(totalPaid)}</div>
        </div>
        <div className="surface-panel rounded-lg p-4 space-y-1">
          <div className="text-xs text-[var(--text-muted)]">{isAr ? 'مطالبات مرفوضة' : 'Rejected Claims'}</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#DC2626] dark:text-[#F87171]" dir="ltr">{formatMoneyMinor(totalRejected)}</div>
        </div>
        <div className="surface-panel rounded-lg p-4 space-y-1">
          <div className="text-xs text-[var(--text-muted)]">
            {isAr ? 'الرصيد المتبقي (GL 1120)' : 'Remaining Receivable (GL 1120)'}
          </div>
          <div className="text-lg font-bold font-mono tabular-nums text-[var(--accent)]" dir="ltr">{formatMoneyMinor(subledgerReceivable)}</div>
          <div className={`text-[11px] font-mono ${gl1120Balance === subledgerReceivable ? 'text-[#16A34A]' : 'text-[#D97706]'}`} dir="ltr">
            GL: {formatMoneyMinor(gl1120Balance)}
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="inline-flex rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-1 gap-1 text-xs">
          {[
            { id: 'ledger', ar: 'دفتر المطالبات والذمم', en: 'Claims Ledger' },
            { id: 'statement', ar: 'كشف الحساب الشهري', en: 'Monthly Statement' },
            { id: 'submissions', ar: `الدفعات المرفوعة (${submissions.length})`, en: `Submissions (${submissions.length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as 'ledger' | 'statement' | 'submissions')}
              className={`h-8 px-3 rounded-md font-semibold cursor-pointer ${
                tab === t.id ? 'bg-[var(--surface)] text-[var(--accent)]' : 'text-[var(--text-secondary)]'
              }`}
            >
              {isAr ? t.ar : t.en}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="h-8 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono" dir="ltr" />
          <span className="text-[var(--text-muted)]">→</span>
          <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="h-8 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono" dir="ltr" />
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-md border px-3.5 py-2.5 text-xs flex items-center gap-2 no-print ${
            feedback.ok
              ? 'border-[#16A34A]/40 bg-[#16A34A]/10 text-[#15803D] dark:text-[#4ADE80]'
              : 'border-[#DC2626]/40 bg-[#DC2626]/10 text-[#DC2626] dark:text-[#F87171]'
          }`}
        >
          {feedback.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* CLAIMS LEDGER TAB */}
      {tab === 'ledger' && (
        <section className="surface-panel rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={filterInstId}
                onChange={(e) => setFilterInstId(e.target.value)}
                className="h-8 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)]"
              >
                <option value="all">{isAr ? 'كل المؤسسات' : 'All Institutions'}</option>
                {institutions.map((i) => (
                  <option key={i.id} value={i.id}>{isAr ? i.nameAr : i.nameEn}</option>
                ))}
              </select>
              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value as MedicalClaimStatus | 'all')}
                className="h-8 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)]"
              >
                <option value="all">{isAr ? 'كل الحالات' : 'All Statuses'}</option>
                {(Object.keys(CLAIM_STATUS_META) as MedicalClaimStatus[]).map((st) => (
                  <option key={st} value={st}>{isAr ? CLAIM_STATUS_META[st].ar : CLAIM_STATUS_META[st].en}</option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-2">
              {canSubmit && selectedIds.size > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSubmitRefNo(`CLM-BATCH-${today.slice(0, 7)}`);
                    setSubmitModalOpen(true);
                  }}
                  className="h-8 px-3 rounded bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{isAr ? `رفع مطالبة (${selectedIds.size})` : `Submit Batch (${selectedIds.size})`}</span>
                </button>
              )}
              {canExport && (
                <button
                  type="button"
                  onClick={() =>
                    generateCsvDownload(
                      `medical_claims_${dateFrom}_${dateTo}.csv`,
                      ['Claim No', 'Receipt No', 'Date', 'Institution', 'Beneficiary', 'Code', 'Total SDG', 'Patient SDG', 'Institution SDG', 'Paid SDG', 'Rejected SDG', 'Remaining SDG', 'Status', 'Submission Ref'],
                      filteredClaims.map((c) => [
                        c.claimNumber,
                        c.receiptNo,
                        c.invoiceDate,
                        c.institutionNameSnapshotEn,
                        c.beneficiaryName,
                        c.beneficiaryCode,
                        (c.invoiceTotalMinor / 100).toFixed(2),
                        (c.patientShareMinor / 100).toFixed(2),
                        (c.institutionShareMinor / 100).toFixed(2),
                        (c.paidAmountMinor / 100).toFixed(2),
                        (c.rejectedAmountMinor / 100).toFixed(2),
                        (c.remainingBalanceMinor / 100).toFixed(2),
                        c.status,
                        c.submissionRefNo ?? '',
                      ]),
                    )
                  }
                  className="h-8 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-medium flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  CSV
                </button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                  <th className="py-2.5 px-3 text-center w-8">✓</th>
                  <th className="py-2.5 px-3 text-start">{isAr ? 'المطالبة / الإيصال' : 'Claim / Receipt'}</th>
                  <th className="py-2.5 px-3 text-start">{isAr ? 'المؤسسة' : 'Institution'}</th>
                  <th className="py-2.5 px-3 text-start">{isAr ? 'المستفيد' : 'Beneficiary'}</th>
                  <th className="py-2.5 px-3 text-end">{isAr ? 'حصة المؤسسة' : 'Inst Share'}</th>
                  <th className="py-2.5 px-3 text-end">{isAr ? 'المسدد' : 'Paid'}</th>
                  <th className="py-2.5 px-3 text-end">{isAr ? 'المتبقي' : 'Remaining'}</th>
                  <th className="py-2.5 px-3 text-start">{isAr ? 'الحالة' : 'Status'}</th>
                  <th className="py-2.5 px-3 text-end">{isAr ? 'إجراءات' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {filteredClaims.map((claim) => {
                  const st = CLAIM_STATUS_META[claim.status];
                  const canSelect = claim.status === 'not_submitted' && claim.submissionId === null;
                  const canAct = claim.status !== 'cancelled' && claim.status !== 'fully_paid' && claim.status !== 'rejected';
                  return (
                    <tr key={claim.id} className="hover:bg-[var(--surface-subtle)]">
                      <td className="py-2.5 px-3 text-center">
                        <input
                          type="checkbox"
                          disabled={!canSelect || !canSubmit}
                          checked={selectedIds.has(claim.id)}
                          onChange={() => toggleSelect(claim.id)}
                        />
                      </td>
                      <td className="py-2.5 px-3 font-mono" dir="ltr">
                        <div className="font-semibold">{claim.claimNumber}</div>
                        <div className="text-[11px] text-[var(--text-muted)]">{claim.receiptNo} · {claim.invoiceDate}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium">{isAr ? claim.institutionNameSnapshotAr : claim.institutionNameSnapshotEn}</div>
                        <div className="text-[11px] font-mono text-[var(--text-muted)]" dir="ltr">Rule v{claim.ruleVersion}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div>{claim.beneficiaryName}</div>
                        <div className="text-[11px] font-mono text-[var(--text-muted)]" dir="ltr">
                          {claim.beneficiaryCode}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-end font-semibold" dir="ltr">
                        {formatMoneyMinor(claim.institutionShareMinor)}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-end text-[#16A34A]" dir="ltr">
                        {formatMoneyMinor(claim.paidAmountMinor)}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-end font-bold text-[var(--accent)]" dir="ltr">
                        {formatMoneyMinor(claim.remainingBalanceMinor)}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className={`font-semibold ${st.cls}`}>{isAr ? st.ar : st.en}</span>
                        {claim.submissionRefNo && (
                          <div className="text-[11px] font-mono text-[var(--text-muted)]" dir="ltr">{claim.submissionRefNo}</div>
                        )}
                        {claim.rejectionReason && (
                          <div className="text-[11px] text-[#DC2626] max-w-[180px] truncate" title={claim.rejectionReason}>
                            {claim.rejectionReason}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-end whitespace-nowrap space-x-2 rtl:space-x-reverse">
                        {canPay && canAct && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setPayClaim(claim);
                                setPayAmount((claim.remainingBalanceMinor / 100).toFixed(2));
                              }}
                              className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline cursor-pointer"
                            >
                              <Banknote className="w-3.5 h-3.5" />
                              {isAr ? 'سداد' : 'Pay'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRejectClaim(claim);
                                setRejectReason('');
                                setRejectReclassify('keep_receivable');
                              }}
                              className="inline-flex items-center gap-1 text-[#DC2626] hover:underline cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              {isAr ? 'رفض' : 'Reject'}
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {filteredClaims.length === 0 && (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-xs text-[var(--text-muted)]">
                      {isAr
                        ? 'لا توجد مطالبات مطابقة للفترة والفلاتر المحددة.'
                        : 'No medical claims found for the selected filters and date range.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* MONTHLY INSTITUTION STATEMENT TAB */}
      {tab === 'statement' && (
        <section className="surface-panel rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] pb-3 no-print">
            <div className="flex items-center gap-2">
              <FileCheck2 className="w-4 h-4 text-[var(--accent)]" />
              <select
                value={activeStmtInstId}
                onChange={(e) => setStmtInstId(e.target.value)}
                className="h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-semibold"
              >
                {institutions.map((i) => (
                  <option key={i.id} value={i.id}>{isAr ? i.nameAr : i.nameEn}</option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-2">
              {canExport && statement && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      generateCsvDownload(
                        `statement_${statement.contractNumber}_${statement.periodStart}_${statement.periodEnd}.csv`,
                        ['Claim No', 'Receipt No', 'Date', 'Beneficiary', 'Code', 'Total SDG', 'Patient Share SDG', 'Institution Share SDG', 'Paid SDG', 'Rejected SDG', 'Remaining SDG', 'Status'],
                        statement.claims.map((c) => [
                          c.claimNumber,
                          c.receiptNo,
                          c.invoiceDate,
                          c.beneficiaryName,
                          c.beneficiaryCode,
                          (c.invoiceTotalMinor / 100).toFixed(2),
                          (c.patientShareMinor / 100).toFixed(2),
                          (c.institutionShareMinor / 100).toFixed(2),
                          (c.paidAmountMinor / 100).toFixed(2),
                          (c.rejectedAmountMinor / 100).toFixed(2),
                          (c.remainingBalanceMinor / 100).toFixed(2),
                          c.status,
                        ]),
                      )
                    }
                    className="h-8 px-3 rounded border border-[var(--border-hairline)] text-xs font-medium flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {isAr ? 'تصدير CSV' : 'Export CSV'}
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="h-8 px-3 rounded bg-[var(--accent)] text-white dark:text-[#0B1117] text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    {isAr ? 'طباعة / PDF' : 'Print / PDF'}
                  </button>
                </>
              )}
            </div>
          </div>

          {statement && (
            <div className="space-y-4">
              <PrintDocumentHeader
                branding={branding}
                org={state.organizations.find((o) => o.id === orgId)}
                language={language}
                documentTitle={isAr ? 'كشف حساب شهري' : 'Monthly Account Statement'}
                subtitle={isAr ? statement.institutionNameAr : statement.institutionNameEn}
                referenceNo={statement.contractNumber}
                periodLabel={`${statement.periodStart} → ${statement.periodEnd}`}
              />
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[var(--text-secondary)]">
                    {isAr ? `ملخص المطالبات — ${statement.institutionNameAr}` : `Claims Summary — ${statement.institutionNameEn}`}
                  </h3>
                  <div className="text-xs font-mono text-[var(--text-muted)]" dir="ltr">
                    Contract: {statement.contractNumber} · Period: {statement.periodStart} → {statement.periodEnd}
                  </div>
                </div>
                <div className="text-xs font-mono" dir="ltr">
                  {statement.invoiceCount} {isAr ? 'فواتير' : 'invoices'}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs border border-[var(--border-hairline)] rounded-lg p-3 bg-[var(--surface-subtle)]">
                <div>
                  <div className="text-[var(--text-muted)]">{isAr ? 'إجمالي الفواتير' : 'Total Invoices'}</div>
                  <div className="font-mono font-bold" dir="ltr">{formatMoneyMinor(statement.totalInvoiceMinor)}</div>
                </div>
                <div>
                  <div className="text-[var(--text-muted)]">{isAr ? 'حصة المرضى' : 'Patient Share'}</div>
                  <div className="font-mono font-semibold" dir="ltr">{formatMoneyMinor(statement.totalPatientShareMinor)}</div>
                </div>
                <div>
                  <div className="text-[var(--text-muted)]">{isAr ? 'حصة المؤسسة' : 'Institution Share'}</div>
                  <div className="font-mono font-bold text-[var(--accent)]" dir="ltr">{formatMoneyMinor(statement.totalInstitutionShareMinor)}</div>
                </div>
                <div>
                  <div className="text-[var(--text-muted)]">{isAr ? 'رصيد سابق غير مسدد' : 'Prior Unpaid Balance'}</div>
                  <div className="font-mono font-semibold" dir="ltr">{formatMoneyMinor(statement.previousUnpaidBalanceMinor)}</div>
                </div>
                <div>
                  <div className="text-[var(--text-muted)]">{isAr ? 'مدفوعات مستلمة بالفترة' : 'Payments Received'}</div>
                  <div className="font-mono font-semibold text-[#16A34A]" dir="ltr">{formatMoneyMinor(statement.paymentsReceivedMinor)}</div>
                </div>
                <div>
                  <div className="text-[var(--text-muted)]">{isAr ? 'مطالبات مرفوضة' : 'Rejected Amount'}</div>
                  <div className="font-mono font-semibold text-[#DC2626]" dir="ltr">{formatMoneyMinor(statement.rejectedAmountMinor)}</div>
                </div>
                <div className="sm:col-span-2">
                  <div className="text-[var(--text-muted)]">{isAr ? 'الرصيد النهائي المستحق على المؤسسة' : 'Total Remaining Receivable'}</div>
                  <div className="font-mono text-base font-bold text-[var(--accent)]" dir="ltr">{formatMoneyMinor(statement.remainingReceivableMinor)}</div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                      <th className="py-2 px-3 text-start">{isAr ? 'التاريخ' : 'Date'}</th>
                      <th className="py-2 px-3 text-start">{isAr ? 'الإيصال' : 'Receipt'}</th>
                      <th className="py-2 px-3 text-start">{isAr ? 'المستفيد' : 'Beneficiary'}</th>
                      <th className="py-2 px-3 text-end">{isAr ? 'الإجمالي' : 'Invoice'}</th>
                      <th className="py-2 px-3 text-end">{isAr ? 'المريض' : 'Patient'}</th>
                      <th className="py-2 px-3 text-end">{isAr ? 'المؤسسة' : 'Institution'}</th>
                      <th className="py-2 px-3 text-end">{isAr ? 'المتبقي' : 'Balance'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)]">
                    {statement.claims.map((c) => (
                      <tr key={c.id}>
                        <td className="py-2 px-3 font-mono" dir="ltr">{c.invoiceDate}</td>
                        <td className="py-2 px-3 font-mono font-semibold" dir="ltr">{c.receiptNo}</td>
                        <td className="py-2 px-3">{c.beneficiaryName} ({c.beneficiaryCode})</td>
                        <td className="py-2 px-3 font-mono text-end" dir="ltr">{formatMoneyMinor(c.invoiceTotalMinor)}</td>
                        <td className="py-2 px-3 font-mono text-end" dir="ltr">{formatMoneyMinor(c.patientShareMinor)}</td>
                        <td className="py-2 px-3 font-mono text-end font-semibold" dir="ltr">{formatMoneyMinor(c.institutionShareMinor)}</td>
                        <td className="py-2 px-3 font-mono text-end text-[var(--accent)]" dir="ltr">{formatMoneyMinor(c.remainingBalanceMinor)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <PrintDocumentFooter branding={branding} language={language} />
            </div>
          )}
        </section>
      )}

      {/* SUBMISSIONS & PAYMENTS HISTORY TAB */}
      {tab === 'submissions' && (
        <div className="space-y-4">
          <section className="surface-panel rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-semibold">
              {isAr ? `دفعات المطالبات المرفوعة (${submissions.length})` : `Submitted Claim Batches (${submissions.length})`}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                    <th className="py-2 px-3 text-start">{isAr ? 'المرجع' : 'Ref No'}</th>
                    <th className="py-2 px-3 text-start">{isAr ? 'المؤسسة' : 'Institution'}</th>
                    <th className="py-2 px-3 text-start">{isAr ? 'الفترة' : 'Period'}</th>
                    <th className="py-2 px-3 text-end">{isAr ? 'الفواتير' : 'Count'}</th>
                    <th className="py-2 px-3 text-end">{isAr ? 'إجمالي المطالبة' : 'Total Claimed'}</th>
                    <th className="py-2 px-3 text-start">{isAr ? 'بواسطة' : 'By'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {submissions.map((s) => (
                    <tr key={s.id}>
                      <td className="py-2.5 px-3 font-mono font-semibold" dir="ltr">{s.referenceNo}</td>
                      <td className="py-2.5 px-3">{s.institutionNameSnapshot}</td>
                      <td className="py-2.5 px-3 font-mono" dir="ltr">{s.periodStart} → {s.periodEnd}</td>
                      <td className="py-2.5 px-3 font-mono text-end">{s.invoiceCount}</td>
                      <td className="py-2.5 px-3 font-mono text-end font-bold" dir="ltr">{formatMoneyMinor(s.totalClaimedMinor)}</td>
                      <td className="py-2.5 px-3 font-mono text-[var(--text-muted)]">{s.submittedBy}</td>
                    </tr>
                  ))}
                  {submissions.length === 0 && (
                    <tr><td colSpan={6} className="py-8 text-center text-[var(--text-muted)]">{isAr ? 'لا توجد دفعات مرفوعة بعد.' : 'No batches submitted yet.'}</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="surface-panel rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-semibold">
              {isAr ? `سجل تحصيلات المؤسسات (${payments.length})` : `Institution Payment Receipts (${payments.length})`}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                    <th className="py-2 px-3 text-start">{isAr ? 'الإيصال' : 'Receipt'}</th>
                    <th className="py-2 px-3 text-start">{isAr ? 'التاريخ' : 'Date'}</th>
                    <th className="py-2 px-3 text-start">{isAr ? 'الطريقة' : 'Method'}</th>
                    <th className="py-2 px-3 text-end">{isAr ? 'المبلغ' : 'Amount'}</th>
                    <th className="py-2 px-3 text-start">{isAr ? 'المرجع' : 'Reference'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {payments.map((p) => {
                    const bName = p.bankId ? state.banks.find((b) => b.id === p.bankId)?.bankName : undefined;
                    const methodLabel = getPaymentMethodLabel(p.paymentMethod, language);
                    return (
                      <tr key={p.id}>
                        <td className="py-2 px-3 font-mono font-semibold" dir="ltr">{p.receiptNo}</td>
                        <td className="py-2 px-3 font-mono" dir="ltr">{p.recordedAt.slice(0, 10)}</td>
                        <td className="py-2 px-3">{bName ? `${methodLabel} — ${bName}` : methodLabel}</td>
                        <td className="py-2 px-3 font-mono text-end font-semibold text-[#16A34A]" dir="ltr">{formatMoneyMinor(p.amountMinor)}</td>
                        <td className="py-2 px-3 font-mono text-[var(--text-muted)]" dir="ltr">{p.referenceNo || '—'}</td>
                      </tr>
                    );
                  })}
                  {payments.length === 0 && (
                    <tr><td colSpan={5} className="py-8 text-center text-[var(--text-muted)]">{isAr ? 'لا توجد دفعات مسجلة بعد.' : 'No payments recorded yet.'}</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* Submit Batch Modal */}
      {submitModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="surface-panel rounded-lg w-full max-w-md p-6 space-y-4 text-xs">
            <h3 className="text-base font-bold">{isAr ? 'رفع دفعة مطالبات شهرية' : 'Submit Monthly Claim Batch'}</h3>
            <div className="rounded bg-[var(--surface-subtle)] p-3 border border-[var(--border-hairline)] space-y-1">
              <div>{isAr ? 'عدد الفواتير:' : 'Claims selected:'} <strong>{selectedIds.size}</strong></div>
              <div>{isAr ? 'إجمالي المطالبة:' : 'Total claimed:'} <strong className="font-mono" dir="ltr">{formatMoneyMinor(selectedClaimsList.reduce((s, c) => s + c.remainingBalanceMinor, 0))}</strong></div>
            </div>
            <label className="block space-y-1">
              <span>{isAr ? 'رقم مرجع المطالبة' : 'Submission Reference No'}</span>
              <input value={submitRefNo} onChange={(e) => setSubmitRefNo(e.target.value)} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
            </label>
            <label className="block space-y-1">
              <span>{isAr ? 'ملاحظات' : 'Notes'}</span>
              <textarea value={submitNotes} onChange={(e) => setSubmitNotes(e.target.value)} rows={2} className="w-full p-2 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setSubmitModalOpen(false)} className="h-9 px-3 rounded border border-[var(--border-hairline)] cursor-pointer">{isAr ? 'إلغاء' : 'Cancel'}</button>
              <button type="button" onClick={() => void handleSubmitBatch()} className="h-9 px-4 rounded bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer">{isAr ? 'تأكيد الرفع' : 'Submit Batch'}</button>
            </div>
          </div>
        </div>
      )}

      {/* Record Payment Modal */}
      {payClaim && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="surface-panel rounded-lg w-full max-w-md p-6 space-y-4 text-xs">
            <h3 className="text-base font-bold">{isAr ? `تسجيل سداد — ${payClaim.claimNumber}` : `Record Payment — ${payClaim.claimNumber}`}</h3>
            <div className="text-[var(--text-secondary)]">
              {isAr ? 'الرصيد المتبقي:' : 'Remaining balance:'} <strong className="font-mono" dir="ltr">{formatMoneyMinor(payClaim.remainingBalanceMinor)}</strong>
            </div>
            <label className="block space-y-1">
              <span>{isAr ? 'المبلغ المستلم (SDG)' : 'Payment Amount (SDG)'}</span>
              <input type="number" step="0.01" min="0" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
            </label>
            <label className="block space-y-1">
              <span>{isAr ? 'طريقة التحصيل' : 'Payment Method'}</span>
              <select
                value={payMethod}
                onChange={(e) => {
                  const m = e.target.value as 'bank' | 'cash';
                  setPayMethod(m);
                  if (m === 'cash') setPayBankId('');
                }}
                className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]"
              >
                <option value="bank">{isAr ? `${BANK_PAYMENT_LABEL_AR} (GL 1020)` : 'Bank (GL 1020)'}</option>
                <option value="cash">{isAr ? 'كاش (GL 1010)' : 'Cash Vault (GL 1010)'}</option>
              </select>
            </label>
            {payMethod === 'bank' && (
              <label className="block space-y-1">
                <span>{isAr ? 'اختر البنك *' : 'Select Bank *'}</span>
                {activeBanks.length === 0 ? (
                  <div className="p-2.5 rounded border border-[#DC2626]/40 bg-[#DC2626]/5 text-[#DC2626] text-[11px]">
                    {isAr
                      ? 'لا توجد بنوك نشطة مسجلة. يرجى إضافة بنك من إدارة الحسابات البنكية أولاً.'
                      : 'No active banks found. Please add an active bank in Bank Accounts first.'}
                  </div>
                ) : (
                  <select
                    required
                    value={payBankId}
                    onChange={(e) => setPayBankId(e.target.value)}
                    className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]"
                  >
                    <option value="">{isAr ? 'اختر البنك' : 'Select Bank'}</option>
                    {activeBanks.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.bankName} ({b.currency})
                      </option>
                    ))}
                  </select>
                )}
              </label>
            )}
            <label className="block space-y-1">
              <span>{isAr ? 'رقم الحوالة / المرجع (اختياري)' : 'Bank / Cheque Reference (optional)'}</span>
              <input value={payRefNo} onChange={(e) => setPayRefNo(e.target.value)} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono" dir="ltr" />
            </label>
            <label className="block space-y-1">
              <span>{isAr ? 'ملاحظات' : 'Notes'}</span>
              <input value={payNotes} onChange={(e) => setPayNotes(e.target.value)} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPayClaim(null)} className="h-9 px-3 rounded border border-[var(--border-hairline)] cursor-pointer">{isAr ? 'إلغاء' : 'Cancel'}</button>
              <button
                type="button"
                disabled={payMethod === 'bank' && (activeBanks.length === 0 || !payBankId)}
                onClick={() => void handleRecordPayment()}
                className="h-9 px-4 rounded bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isAr ? 'ترحيل السداد' : 'Post Receipt'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reject Claim Modal */}
      {rejectClaim && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="surface-panel rounded-lg w-full max-w-md p-6 space-y-4 text-xs">
            <h3 className="text-base font-bold text-[#DC2626]">{isAr ? `رفض المطالبة — ${rejectClaim.claimNumber}` : `Reject Claim — ${rejectClaim.claimNumber}`}</h3>
            <p className="text-[var(--text-secondary)]">
              {isAr
                ? 'لن يتم حذف الذمة نهائياً؛ سيتم حفظ سبب الرفض في سجل التدقيق وتطبيق المعالجة المحاسبية المحددة.'
                : 'The receivable record is never silently deleted. Rejection reason is audited and handled via your chosen GL classification.'}
            </p>
            <label className="block space-y-1">
              <span>{isAr ? 'سبب الرفض (إلزامي)' : 'Rejection Reason (required)'}</span>
              <textarea value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} rows={2} className="w-full p-2 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]" />
            </label>
            <label className="block space-y-1">
              <span>{isAr ? 'المعالجة المحاسبية' : 'Accounting Treatment'}</span>
              <select value={rejectReclassify} onChange={(e) => setRejectReclassify(e.target.value as 'keep_receivable' | '5100' | '1100')} className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)]">
                <option value="keep_receivable">{isAr ? 'إبقاء الرصيد في ذمم المؤسسات للمراجعة/الاعتراض (1120)' : 'Keep in Institutional Receivables for appeal (1120)'}</option>
                <option value="5100">{isAr ? 'إعادة تصنيف إلى مصروفات تشغيلية / ديون معدومة (5100)' : 'Reclassify to Operating Expense / Write-off (5100)'}</option>
                <option value="1100">{isAr ? 'تحويل إلى ذمم المرضى / العملاء (1100)' : 'Reclassify to Patient / Customer AR (1100)'}</option>
              </select>
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRejectClaim(null)} className="h-9 px-3 rounded border border-[var(--border-hairline)] cursor-pointer">{isAr ? 'إلغاء' : 'Cancel'}</button>
              <button type="button" onClick={() => void handleRejectClaim()} className="h-9 px-4 rounded bg-[#DC2626] text-white font-semibold cursor-pointer">{isAr ? 'تأكيد الرفض' : 'Confirm Rejection'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
