import { formatBpsPercent } from './medicalContractsEngine';
import { PharmacyBranding, resolveBrandName } from './brandingStore';
import { getPaymentMethodLabel } from './paymentsHelper';
import { BankAccount, Language, Organization, SaleInvoice } from '../types/erp';
import {
  NumberLocaleMode,
  ReceiptContractSummary,
  ReceiptPaymentLine,
  ReceiptPrintData,
  ReceiptPrinterConfig,
} from '../types/hardware';

const ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

export function localizeDigits(text: string, mode: NumberLocaleMode): string {
  if (mode !== 'arabic') return text;
  return text.replace(/[0-9]/g, (d) => ARABIC_DIGITS[d.charCodeAt(0) - 48]);
}

export function formatReceiptMoney(
  minor: number,
  currency: string,
  locale: NumberLocaleMode,
): string {
  const formatted = (minor / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return localizeDigits(`${formatted} ${currency}`, locale);
}

/** Generate a short deterministic return-reference identifier from invoice receipt number. */
export function buildReturnRefCode(receiptNo: string): string {
  const cleaned = receiptNo.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (cleaned.length <= 8) return `RET-${cleaned}`;
  return `RET-${cleaned.slice(-8)}`;
}

/** Safe internal invoice reference for QR / barcode — never embeds customer PII. */
export function buildSafeInvoiceQrPayload(receiptNo: string): string {
  const cleaned = receiptNo.replace(/[\r\n\0]/g, '').trim();
  return `TOM-INV:${cleaned}`;
}

export const DEVELOPER_NAME_AR = 'شركة TOM لتطوير الأعمال';
export const DEVELOPER_PHONE_LINE_AR = 'رقم التواصل : 0121133424';
export const WISH_LINE_AR = 'نتمنى لكم الشفاء العاجل';

function formatDateTimeParts(iso: string): { date: string; time: string } {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return {
      date: iso.slice(0, 10),
      time: iso.slice(11, 19),
    };
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  return { date, time };
}

function paymentLabel(method: 'cash' | 'bank' | 'credit' | 'mixed', isAr: boolean): string {
  return getPaymentMethodLabel(method, isAr ? 'ar' : 'en');
}

/**
 * Builds receipt print data directly from a finalized `SaleInvoice` record.
 * Never recalculates totals independently — guarantees printed totals match the posted ledger.
 */
export function buildReceiptPrintData(params: {
  invoice: SaleInvoice;
  org: Organization | undefined;
  branding: PharmacyBranding;
  printerConfig: ReceiptPrinterConfig;
  language: Language;
  banks?: BankAccount[];
  isReprint?: boolean;
  amountPaidMinorOverride?: number;
}): ReceiptPrintData {
  const { invoice, org, branding, printerConfig, language, banks = [], isReprint, amountPaidMinorOverride } = params;
  const isAr = language === 'ar';
  const { date, time } = formatDateTimeParts(invoice.createdAt);

  const subtotalMinor =
    typeof invoice.subtotalMinor === 'number'
      ? invoice.subtotalMinor
      : invoice.lines.reduce((acc, l) => acc + l.lineTotalMinor, 0);
  const discountMinor = typeof invoice.discountMinor === 'number' ? invoice.discountMinor : 0;

  let contractSummary: ReceiptContractSummary | null = null;
  let patientPayableMinor = invoice.totalMinor;
  let amountPaidMinor =
    typeof amountPaidMinorOverride === 'number' && amountPaidMinorOverride >= 0
      ? amountPaidMinorOverride
      : invoice.paymentMethod === 'credit'
        ? 0
        : invoice.totalMinor;
  let remainingBalanceMinor = Math.max(0, patientPayableMinor - amountPaidMinor);

  if (invoice.contractSnapshot) {
    const snap = invoice.contractSnapshot;
    contractSummary = {
      institutionName: isAr ? snap.institutionNameAr : snap.institutionNameEn,
      contractNumber: snap.contractNumber,
      beneficiaryName: snap.beneficiaryName,
      beneficiaryCode: snap.beneficiaryCode,
      coveredAmountMinor: snap.coveredAmountMinor,
      excessAmountMinor: snap.excessAmountMinor,
      patientRateBps: snap.appliedPatientRateBps,
      institutionRateBps: snap.appliedInstitutionRateBps,
      patientContributionMinor: snap.patientContributionMinor,
      institutionContributionMinor: snap.institutionContributionMinor,
    };
    patientPayableMinor = snap.patientContributionMinor;
    amountPaidMinor =
      typeof amountPaidMinorOverride === 'number' && amountPaidMinorOverride >= 0
        ? amountPaidMinorOverride
        : snap.actualPatientPaymentMinor;
    remainingBalanceMinor = snap.remainingPatientBalanceMinor;
  }

  const resolveBankName = (bankId?: string | null, snapshot?: string | null): string | null => {
    if (snapshot && snapshot.trim()) return snapshot.trim();
    if (!bankId) return null;
    return banks.find((b) => b.id === bankId)?.bankName ?? null;
  };

  const paymentLines: ReceiptPaymentLine[] =
    invoice.payments && invoice.payments.length > 0
      ? invoice.payments.map((p) => ({
          method: p.paymentMethod,
          label: paymentLabel(p.paymentMethod, isAr),
          bankName: p.paymentMethod === 'bank' ? resolveBankName(p.bankId, p.bankNameSnapshot) : null,
          referenceNo: p.referenceNo ?? null,
          amountMinor: p.amountMinor,
        }))
      : [
          {
            method: invoice.paymentMethod,
            label: paymentLabel(invoice.paymentMethod, isAr),
            bankName: invoice.paymentMethod === 'bank' ? resolveBankName(invoice.bankId) : null,
            referenceNo: invoice.bankReferenceNo ?? null,
            amountMinor: patientPayableMinor,
          },
        ];

  const isMixed = paymentLines.length > 1;
  const headerPaymentLabel = isMixed
    ? paymentLabel('mixed', isAr)
    : paymentLabel(paymentLines[0]?.method ?? invoice.paymentMethod, isAr);

  return {
    language,
    paperWidthMm: printerConfig.paperWidthMm,
    numberLocale: printerConfig.numberLocale,
    showLogo: printerConfig.showLogo,
    logoDataUrl: printerConfig.showLogo ? branding.logoDataUrl : null,
    pharmacyName: resolveBrandName(branding, org, language),
    pharmacyAddress: printerConfig.pharmacyAddress.trim(),
    pharmacyPhone: printerConfig.pharmacyPhone.trim(),
    invoiceNo: invoice.receiptNo,
    invoiceDate: date,
    invoiceTime: time,
    cashierName: invoice.createdBy,
    invoiceTypeLabel:
      invoice.invoiceType === 'medical_contract'
        ? isAr
          ? 'فاتورة تعاقد طبي'
          : 'Medical Contract Invoice'
        : isAr
          ? 'فاتورة مبيعات نقدية'
          : 'Cash Sales Invoice',
    paymentMethodLabel: headerPaymentLabel,
    paymentLines,
    customerName: invoice.customerName ? invoice.customerName : null,
    lines: invoice.lines.map((line) => {
      const displayQty = typeof line.unitQty === 'number' && line.unitQty > 0 ? line.unitQty : line.qty;
      const displayPrice =
        typeof line.unitSalePriceMinor === 'number' && line.unitSalePriceMinor >= 0
          ? line.unitSalePriceMinor
          : line.unitPriceMinor;
      return {
        name: line.unitName ? `${line.productName} (${line.unitName})` : line.productName,
        qty: displayQty,
        unitName: line.unitName,
        unitPriceMinor: displayPrice,
        lineTotalMinor: line.lineTotalMinor,
        lotNumber: line.lotNumber,
      };
    }),
    subtotalMinor,
    productDiscountMinor: 0,
    customerDiscountMinor: discountMinor,
    taxMinor: 0,
    finalTotalMinor: invoice.totalMinor,
    patientPayableMinor,
    amountPaidMinor,
    remainingBalanceMinor,
    contractSummary,
    qrPayload: buildSafeInvoiceQrPayload(invoice.receiptNo),
    returnRefCode: buildReturnRefCode(invoice.receiptNo),
    wishLine: WISH_LINE_AR,
    returnPolicy: isAr ? printerConfig.returnPolicyAr : printerConfig.returnPolicyEn,
    developerName: DEVELOPER_NAME_AR,
    developerPhoneLine: DEVELOPER_PHONE_LINE_AR,
    barcodeFormat: printerConfig.barcodeFormat,
    isReprint,
  };
}

/** Sample test receipt showcasing Arabic RTL, mixed English product names, wrapping, and QR code. */
export function buildTestReceiptPrintData(params: {
  org: Organization | undefined;
  branding: PharmacyBranding;
  printerConfig: ReceiptPrinterConfig;
  language: Language;
}): ReceiptPrintData {
  const { org, branding, printerConfig, language } = params;
  const isAr = language === 'ar';
  const now = new Date().toISOString();
  const { date, time } = formatDateTimeParts(now);
  return {
    language,
    paperWidthMm: printerConfig.paperWidthMm,
    numberLocale: printerConfig.numberLocale,
    showLogo: printerConfig.showLogo,
    logoDataUrl: printerConfig.showLogo ? branding.logoDataUrl : null,
    pharmacyName: resolveBrandName(branding, org, language),
    pharmacyAddress: printerConfig.pharmacyAddress.trim(),
    pharmacyPhone: printerConfig.pharmacyPhone.trim(),
    invoiceNo: 'TEST-XP851-0001',
    invoiceDate: date,
    invoiceTime: time,
    cashierName: isAr ? 'اختبار النظام' : 'System Test',
    invoiceTypeLabel: isAr ? 'إيصال اختبار طابعة حرارية (80mm)' : 'Thermal Printer Test Receipt',
    paymentMethodLabel: isAr ? 'نقدي' : 'Cash',
    paymentLines: [{ method: 'cash', label: isAr ? 'نقدي' : 'Cash', amountMinor: 1200000 }],
    customerName: isAr ? 'عميل تجريبي' : 'Test Customer',
    lines: [
      {
        name: 'باراسيتامول 500 مجم - Paracetamol 500mg Tablets (20 Tabs)',
        qty: 2,
        unitPriceMinor: 150000,
        lineTotalMinor: 300000,
      },
      {
        name: 'أموكسيسيلين كلافولانات 1 جم - Amoxicillin/Clavulanate 1g',
        qty: 1,
        unitPriceMinor: 650000,
        lineTotalMinor: 650000,
      },
      {
        name: 'فيتامين سي فوار 1000 مجم Vitamin C Effervescent',
        qty: 1,
        unitPriceMinor: 250000,
        lineTotalMinor: 250000,
      },
    ],
    subtotalMinor: 1200000,
    productDiscountMinor: 0,
    customerDiscountMinor: 0,
    taxMinor: 0,
    finalTotalMinor: 1200000,
    patientPayableMinor: 1200000,
    amountPaidMinor: 1200000,
    remainingBalanceMinor: 0,
    contractSummary: null,
    qrPayload: 'TOM-INV:TEST-XP851-0001',
    returnRefCode: 'RET-TEST0001',
    wishLine: WISH_LINE_AR,
    returnPolicy: isAr ? printerConfig.returnPolicyAr : printerConfig.returnPolicyEn,
    developerName: DEVELOPER_NAME_AR,
    developerPhoneLine: DEVELOPER_PHONE_LINE_AR,
    barcodeFormat: printerConfig.barcodeFormat,
    isTestReceipt: true,
  };
}

export { formatBpsPercent };
