import { BankAccount, InvoicePaymentMethod, Language, SaleInvoice } from '../types/erp';

export const BANK_PAYMENT_LABEL_AR = 'بنكي';
export const BANK_PAYMENT_LABEL_EN = 'Bank';
export const CASH_PAYMENT_LABEL_AR = 'كاش';
export const CASH_PAYMENT_LABEL_EN = 'Cash';
export const CREDIT_PAYMENT_LABEL_AR = 'آجل';
export const CREDIT_PAYMENT_LABEL_EN = 'Credit';
export const MIXED_PAYMENT_LABEL_AR = 'كاش وبنك';
export const MIXED_PAYMENT_LABEL_EN = 'Cash & Bank';

export function getPaymentMethodLabel(
  method: InvoicePaymentMethod | 'mixed',
  language: Language,
): string {
  const isAr = language === 'ar';
  switch (method) {
    case 'cash':
      return isAr ? CASH_PAYMENT_LABEL_AR : CASH_PAYMENT_LABEL_EN;
    case 'bank':
      return isAr ? BANK_PAYMENT_LABEL_AR : BANK_PAYMENT_LABEL_EN;
    case 'credit':
      return isAr ? CREDIT_PAYMENT_LABEL_AR : CREDIT_PAYMENT_LABEL_EN;
    case 'mixed':
      return isAr ? MIXED_PAYMENT_LABEL_AR : MIXED_PAYMENT_LABEL_EN;
  }
}

/** Returns only active registered banks belonging to the specified organization. */
export function getActiveOrgBanks(banks: BankAccount[], orgId: string): BankAccount[] {
  return banks.filter((b) => b.orgId === orgId && b.isActive !== false);
}

export interface PaymentSplitInput {
  paymentMethod: InvoicePaymentMethod;
  bankId?: string | null;
  amountMinor: number;
  referenceNo?: string | null;
}

export interface ResolvedPaymentLine {
  paymentMethod: InvoicePaymentMethod;
  bankId: string | null;
  bankNameSnapshot: string | null;
  glAccountId: string | null;
  amountMinor: number;
  referenceNo: string | null;
}

/**
 * Validates single, mixed (cash + bank), and multi-bank invoice payments against active org banks.
 * Uses integer minor units to prevent floating-point rounding discrepancies.
 */
export function validateAndResolvePayments(params: {
  banks: BankAccount[];
  orgId: string;
  targetAmountMinor: number;
  hasCustomer: boolean;
  defaultMethod: InvoicePaymentMethod;
  defaultBankId?: string | null;
  defaultReferenceNo?: string | null;
  splits?: PaymentSplitInput[];
}): { ok: true; lines: ResolvedPaymentLine[] } | { ok: false; error: string } {
  const { banks, orgId, targetAmountMinor, hasCustomer, defaultMethod, defaultBankId, defaultReferenceNo, splits } = params;
  const activeBanks = getActiveOrgBanks(banks, orgId);
  const rawLines: PaymentSplitInput[] =
    splits && splits.length > 0
      ? splits
      : [
          {
            paymentMethod: defaultMethod,
            bankId: defaultMethod === 'bank' ? (defaultBankId ?? null) : null,
            amountMinor: targetAmountMinor,
            referenceNo: defaultReferenceNo ?? null,
          },
        ];

  if (targetAmountMinor === 0) {
    return { ok: true, lines: [] };
  }

  const resolved: ResolvedPaymentLine[] = [];
  let sumMinor = 0;

  for (const raw of rawLines) {
    const amt = Math.round(raw.amountMinor);
    if (!Number.isFinite(amt) || amt <= 0) {
      return { ok: false, error: 'كل دفعة يجب أن تكون بمبلغ أكبر من صفر.' };
    }
    if (raw.paymentMethod === 'credit' && !hasCustomer) {
      return { ok: false, error: 'يرجى اختيار عميل مسجل للدفع الآجل.' };
    }
    if (raw.paymentMethod === 'bank') {
      const bankId = (raw.bankId ?? '').trim();
      if (!bankId) {
        return {
          ok: false,
          error:
            activeBanks.length === 0
              ? 'لا توجد بنوك نشطة مسجلة. يرجى إضافة بنك من إدارة الحسابات البنكية أولاً.'
              : 'يرجى اختيار البنك لإتمام الدفع عبر "بنكي".',
        };
      }
      const bank = banks.find((b) => b.id === bankId && b.orgId === orgId);
      if (!bank) {
        return { ok: false, error: 'البنك المحدد غير موجود ضمن بنوك المؤسسة.' };
      }
      if (bank.isActive === false) {
        return { ok: false, error: `البنك "${bank.bankName}" غير نشط ولا يمكن استخدامه لمدفوعات جديدة.` };
      }
      resolved.push({
        paymentMethod: 'bank',
        bankId: bank.id,
        bankNameSnapshot: bank.bankName,
        glAccountId: bank.glAccountId,
        amountMinor: amt,
        referenceNo: raw.referenceNo?.trim() || null,
      });
    } else {
      // Non-bank methods (cash / credit) never store or require a bank reference.
      resolved.push({
        paymentMethod: raw.paymentMethod,
        bankId: null,
        bankNameSnapshot: null,
        glAccountId: null,
        amountMinor: amt,
        referenceNo: raw.referenceNo?.trim() || null,
      });
    }
    sumMinor += amt;
  }

  if (sumMinor !== targetAmountMinor) {
    return {
      ok: false,
      error: `مجموع الدفعات (${(sumMinor / 100).toFixed(2)}) لا يطابق المبلغ المستحق (${(targetAmountMinor / 100).toFixed(2)}).`,
    };
  }

  return { ok: true, lines: resolved };
}

export function isInvoiceMixedPayment(invoice: SaleInvoice): boolean {
  if (!invoice.payments || invoice.payments.length <= 1) return false;
  const distinctMethods = new Set(invoice.payments.map((p) => p.paymentMethod));
  const distinctBanks = new Set(invoice.payments.filter((p) => p.bankId).map((p) => p.bankId));
  return distinctMethods.size > 1 || distinctBanks.size > 1;
}

export function formatInvoicePaymentSummary(
  invoice: SaleInvoice,
  banks: BankAccount[],
  language: Language,
): string {
  const isAr = language === 'ar';
  if (invoice.payments && invoice.payments.length > 1) {
    return getPaymentMethodLabel('mixed', language);
  }
  const single = invoice.payments?.[0];
  const method = single?.paymentMethod ?? invoice.paymentMethod;
  if (method === 'bank') {
    const bankId = single?.bankId ?? invoice.bankId;
    const bankName =
      single?.bankNameSnapshot ||
      (bankId ? banks.find((b) => b.id === bankId)?.bankName : undefined);
    const label = getPaymentMethodLabel('bank', language);
    return bankName ? `${label} — ${bankName}` : label;
  }
  if (method === 'cash') return isAr ? CASH_PAYMENT_LABEL_AR : CASH_PAYMENT_LABEL_EN;
  return isAr ? CREDIT_PAYMENT_LABEL_AR : CREDIT_PAYMENT_LABEL_EN;
}
