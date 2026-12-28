import { useEffect, useState } from 'react';
import { AlertTriangle, Calendar, CheckCircle2, History, X } from 'lucide-react';
import { isValidIsoCalendarDate, updateBatchExpiryDate } from '../../store/erpStore';
import { ErpState, InventoryBatch, Language, Product } from '../../types/erp';

interface EditExpiryModalProps {
  batch: InventoryBatch | null;
  product: Product | undefined;
  state: ErpState;
  orgId: string;
  branchId: string;
  actor: string;
  language: Language;
  onClose: () => void;
  onUpdated: (nextState: ErpState, message: string) => void;
}

export function EditExpiryModal({
  batch,
  product,
  state,
  orgId,
  branchId,
  actor,
  language,
  onClose,
  onUpdated,
}: EditExpiryModalProps) {
  const isAr = language === 'ar';
  const [newDate, setNewDate] = useState('');
  const [reason, setReason] = useState('');
  const [step, setStep] = useState<'edit' | 'confirm'>('edit');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (batch) {
      setNewDate(batch.expiryDate);
      setReason('');
      setStep('edit');
      setError(null);
      setSubmitting(false);
    }
  }, [batch?.id]);

  if (!batch) return null;

  const medicineName = product
    ? isAr
      ? product.tradeNameAr
      : product.tradeNameEn
    : batch.productId;
  const history = batch.expiryHistory ?? [];
  const dateChanged = newDate.trim() !== batch.expiryDate;
  const isEarlier = isValidIsoCalendarDate(newDate) && newDate < batch.expiryDate;
  const isLater = isValidIsoCalendarDate(newDate) && newDate > batch.expiryDate;

  const handleProceed = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!newDate.trim()) {
      setError(isAr ? 'يرجى إدخال تاريخ الصلاحية الجديد.' : 'Please enter the new expiry date.');
      return;
    }
    if (!isValidIsoCalendarDate(newDate)) {
      setError(
        isAr
          ? 'تنسيق التاريخ غير صالح. يرجى اختيار تاريخ صحيح (YYYY-MM-DD).'
          : 'Invalid calendar date. Please use a valid YYYY-MM-DD date.',
      );
      return;
    }
    if (!dateChanged) {
      setError(
        isAr
          ? 'تاريخ الصلاحية الجديد مطابق للتاريخ الحالي.'
          : 'New expiry date matches the current date.',
      );
      return;
    }
    if (reason.trim().length < 3) {
      setError(
        isAr
          ? 'يرجى إدخال سبب التعديل (3 أحرف على الأقل) لأغراض سجل التدقيق.'
          : 'Please enter a brief modification reason (at least 3 characters) for audit history.',
      );
      return;
    }
    setStep('confirm');
  };

  const handleConfirm = async () => {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    const res = await updateBatchExpiryDate(state, {
      orgId,
      branchId,
      actor,
      batchId: batch.id,
      newExpiryDate: newDate.trim(),
      reason: reason.trim(),
    });
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error);
      setStep('edit');
      return;
    }
    onUpdated(
      res.state,
      isAr
        ? `تم تحديث تاريخ صلاحية التشغيلة ${batch.lotNumber} من ${batch.expiryDate} إلى ${newDate.trim()} وتسجيل العملية في سجل التدقيق.`
        : `Updated expiry date for batch ${batch.lotNumber} from ${batch.expiryDate} to ${newDate.trim()} and logged to audit history.`,
    );
    onClose();
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-expiry-title"
      onClick={onClose}
    >
      <div
        className="surface-panel rounded-xl w-full max-w-lg max-h-[88vh] flex flex-col overflow-hidden text-xs shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[var(--accent)]" />
            <h2 id="edit-expiry-title" className="text-sm font-bold">
              {isAr ? 'تعديل تاريخ الصلاحية' : 'Edit Expiry Date'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isAr ? 'إغلاق' : 'Close'}
            className="h-7 w-7 rounded border border-[var(--border-hairline)] flex items-center justify-center cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="overflow-y-auto p-5 space-y-4">
          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3 grid grid-cols-2 gap-3">
            <div>
              <div className="text-[11px] text-[var(--text-muted)]">{isAr ? 'اسم الدواء' : 'Medicine'}</div>
              <div className="font-semibold text-[var(--text-primary)]">{medicineName}</div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-muted)]">{isAr ? 'رقم التشغيلة' : 'Batch Number'}</div>
              <div className="font-mono font-semibold" dir="ltr">{batch.lotNumber}</div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-muted)]">{isAr ? 'تاريخ الصلاحية الحالي' : 'Current Expiry Date'}</div>
              <div className="font-mono font-bold text-[#D97706]" dir="ltr">{batch.expiryDate}</div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-muted)]">{isAr ? 'الكمية المتاحة (لن تتغير)' : 'Qty (unchanged)'}</div>
              <div className="font-mono font-semibold">{batch.qty}</div>
            </div>
          </div>

          {step === 'edit' ? (
            <form onSubmit={handleProceed} className="space-y-3">
              <label className="block space-y-1">
                <span className="font-semibold text-[var(--text-secondary)]">
                  {isAr ? 'تاريخ الصلاحية الجديد *' : 'New Expiry Date *'}
                </span>
                <input
                  type="date"
                  required
                  value={newDate}
                  onChange={(e) => {
                    setNewDate(e.target.value);
                    setError(null);
                  }}
                  dir="ltr"
                  className="w-full h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono"
                />
              </label>

              {dateChanged && isValidIsoCalendarDate(newDate) && (
                <div
                  className={`flex items-start gap-2 rounded-md border p-2.5 text-[11px] ${
                    isEarlier
                      ? 'border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                      : 'border-sky-500/35 bg-sky-500/10 text-sky-800 dark:text-sky-300'
                  }`}
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    {isEarlier
                      ? isAr
                        ? 'تنبيه: التاريخ الجديد أقدم من التاريخ الحالي وقد يؤدي إلى ظهور تنبيه صلاحية أو حظر الصرف فوراً.'
                        : 'Warning: The new expiry date is earlier than the current date and may trigger expiry alerts or block dispensing.'
                      : isLater
                        ? isAr
                          ? 'تنبيه: التاريخ الجديد أحدث من التاريخ الحالي — يرجى التأكد من العبوة الفعلية قبل التأكيد.'
                          : 'Notice: The new expiry date is later than the current date — verify against the physical package before confirming.'
                        : ''}
                  </span>
                </div>
              )}

              <label className="block space-y-1">
                <span className="font-semibold text-[var(--text-secondary)]">
                  {isAr ? 'سبب التعديل (يوثّق في سجل التدقيق) *' : 'Reason for Modification (audited) *'}
                </span>
                <input
                  type="text"
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={
                    isAr
                      ? 'مثال: خطأ إدخال عند استلام الفاتورة، تم التحقق من العبوة'
                      : 'e.g. Data entry typo during receiving, verified on package'
                  }
                  className="w-full h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface)]"
                />
              </label>

              <p className="text-[11px] text-[var(--text-muted)]">
                {isAr
                  ? 'سيتم تحديث هذه التشغيلة فقط دون التأثير على التشغيلات الأخرى أو الكميات أو التكلفة أو تاريخ الشراء.'
                  : 'Only this batch will be updated. Other batches, quantities, purchase cost, and purchase date remain unchanged.'}
              </p>

              {error && <div className="text-xs font-medium text-[#DC2626]">{error}</div>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-9 px-4 rounded border border-[var(--border-hairline)] cursor-pointer"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="h-9 px-4 rounded bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer"
                >
                  {isAr ? 'مراجعة التعديل' : 'Review Change'}
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] p-3.5 space-y-2">
                <div className="flex items-center gap-1.5 font-bold text-[var(--accent)]">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{isAr ? 'تأكيد تعديل تاريخ الصلاحية' : 'Confirm Expiry Date Correction'}</span>
                </div>
                <div className="flex items-center justify-between gap-3 font-mono text-sm" dir="ltr">
                  <span className="line-through text-[var(--text-muted)]">{batch.expiryDate}</span>
                  <span>→</span>
                  <span className="font-bold text-[var(--accent)]">{newDate}</span>
                </div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  <span className="font-semibold">{isAr ? 'السبب: ' : 'Reason: '}</span>
                  {reason}
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setStep('edit')}
                  className="h-9 px-4 rounded border border-[var(--border-hairline)] cursor-pointer"
                >
                  {isAr ? 'رجوع' : 'Back'}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleConfirm}
                  className="h-9 px-5 rounded bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer disabled:opacity-60"
                >
                  {submitting
                    ? isAr ? 'جارٍ الحفظ...' : 'Saving...'
                    : isAr ? 'تأكيد وحفظ' : 'Confirm & Save'}
                </button>
              </div>
            </div>
          )}

          {history.length > 0 && (
            <div className="pt-3 border-t border-[var(--border-hairline)] space-y-2">
              <div className="flex items-center gap-1.5 font-semibold text-[var(--text-secondary)]">
                <History className="w-3.5 h-3.5" />
                <span>{isAr ? `سجل تعديلات الصلاحية (${history.length})` : `Expiry Modification History (${history.length})`}</span>
              </div>
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {history.map((h) => (
                  <div
                    key={h.id}
                    className="rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-2 space-y-0.5 text-[11px]"
                  >
                    <div className="flex items-center justify-between gap-2 font-mono" dir="ltr">
                      <span>{h.previousExpiryDate} → <strong>{h.newExpiryDate}</strong></span>
                      <span className="text-[var(--text-muted)]">{h.changedAt.slice(0, 16).replace('T', ' ')}</span>
                    </div>
                    <div className="text-[var(--text-secondary)]">{h.reason} · <span className="font-mono">{h.changedBy}</span></div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
