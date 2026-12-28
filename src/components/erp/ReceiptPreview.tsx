import { useMemo } from 'react';
import { BarcodeSvg } from '../BarcodeLabelModal';
import { formatBpsPercent } from '../../store/medicalContractsEngine';
import { formatReceiptMoney, localizeDigits } from '../../store/receiptDataBuilder';
import { ReceiptPrintData } from '../../types/hardware';
import { encodeQrMatrix } from '../../utils/qrCode';

function QrCodeSvg({ payload, size = 112 }: { payload: string; size?: number }) {
  const matrix = useMemo(() => {
    try {
      return encodeQrMatrix(payload);
    } catch {
      return null;
    }
  }, [payload]);

  if (!matrix) return null;
  const quiet = 3;
  const total = matrix.size + quiet * 2;
  const cells: { x: number; y: number }[] = [];
  for (let r = 0; r < matrix.size; r++) {
    for (let c = 0; c < matrix.size; c++) {
      if (matrix.modules[r][c]) cells.push({ x: c + quiet, y: r + quiet });
    }
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${total} ${total}`}
      className="bg-white mx-auto block"
      role="img"
      aria-label={`QR ${payload}`}
      shapeRendering="crispEdges"
    >
      <rect x="0" y="0" width={total} height={total} fill="#FFFFFF" />
      {cells.map((c, i) => (
        <rect key={i} x={c.x} y={c.y} width={1} height={1} fill="#000000" />
      ))}
    </svg>
  );
}

interface ReceiptPreviewProps {
  data: ReceiptPrintData;
  className?: string;
}

/**
 * Monochrome 80mm / 58mm Arabic RTL thermal receipt preview.
 * Mirrors the exact data and layout transmitted by the ESC/POS raster renderer.
 */
export function ReceiptPreview({ data, className = '' }: ReceiptPreviewProps) {
  const isAr = data.language === 'ar';
  const loc = data.numberLocale;
  const fmt = (minor: number) => formatReceiptMoney(minor, 'SDG', loc);
  const num = (v: string | number) => localizeDigits(String(v), loc);
  const widthClass = data.paperWidthMm === 80 ? 'w-full max-w-[302px]' : 'w-full max-w-[224px]';

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      className={`${widthClass} mx-auto bg-white text-black border border-neutral-300 shadow-xs px-3.5 py-4 font-sans text-[11px] leading-snug select-text receipt-print-surface ${className}`}
      style={{ colorScheme: 'light' }}
    >
      {/* Header */}
      <div className="text-center space-y-1 pb-2 border-b-2 border-black">
        {data.showLogo && data.logoDataUrl && (
          <img
            src={data.logoDataUrl}
            alt={data.pharmacyName}
            className="mx-auto max-h-12 max-w-[120px] object-contain grayscale contrast-200 mb-1"
          />
        )}
        <div className="text-sm font-extrabold leading-tight break-words">{data.pharmacyName}</div>
        {data.pharmacyAddress && (
          <div className="text-[10px] text-neutral-800 break-words">{data.pharmacyAddress}</div>
        )}
        {data.pharmacyPhone && (
          <div className="text-[10px] text-neutral-800" dir="ltr">
            {isAr ? `هاتف: ${num(data.pharmacyPhone)}` : `Tel: ${num(data.pharmacyPhone)}`}
          </div>
        )}
        {data.isTestReceipt && (
          <div className="text-[10px] font-bold tracking-wide pt-0.5">
            {isAr ? '--- إيصال اختبار طابعة حرارية ---' : '--- TEST RECEIPT ---'}
          </div>
        )}
        {data.isReprint && (
          <div className="text-[10px] font-bold pt-0.5">
            {isAr ? 'نسخة معاد طباعتها (REPRINT)' : 'REPRINTED COPY'}
          </div>
        )}
      </div>

      {/* Invoice Information */}
      <div className="py-2 border-b border-dashed border-black space-y-0.5 text-[10px]">
        <div className="flex justify-between gap-2 font-bold">
          <span>{isAr ? 'رقم الفاتورة:' : 'Invoice No:'}</span>
          <span className="font-mono tabular-nums" dir="ltr">{num(data.invoiceNo)}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span>{isAr ? 'التاريخ:' : 'Date:'}</span>
          <span className="font-mono tabular-nums" dir="ltr">{num(data.invoiceDate)}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span>{isAr ? 'الوقت:' : 'Time:'}</span>
          <span className="font-mono tabular-nums" dir="ltr">{num(data.invoiceTime)}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span>{isAr ? 'الكاشير:' : 'Cashier:'}</span>
          <span className="break-words text-end">{data.cashierName}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span>{isAr ? 'نوع الفاتورة:' : 'Type:'}</span>
          <span className="text-end">{data.invoiceTypeLabel}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span>{isAr ? 'طريقة الدفع:' : 'Payment:'}</span>
          <span className="text-end font-semibold">{data.paymentMethodLabel}</span>
        </div>
        {data.paymentLines.length === 1 && data.paymentLines[0].method === 'bank' && (
          <>
            {data.paymentLines[0].bankName && (
              <div className="flex justify-between gap-2">
                <span>{isAr ? 'البنك:' : 'Bank:'}</span>
                <span className="break-words text-end">{data.paymentLines[0].bankName}</span>
              </div>
            )}
            {data.paymentLines[0].referenceNo && (
              <div className="flex justify-between gap-2">
                <span>{isAr ? 'رقم المرجع:' : 'Ref:'}</span>
                <span className="font-mono tabular-nums" dir="ltr">{num(data.paymentLines[0].referenceNo)}</span>
              </div>
            )}
          </>
        )}
        {data.paymentLines.length > 1 && (
          <div className="pt-1 mt-1 border-t border-dotted border-neutral-400 space-y-0.5 text-[9.5px]">
            {data.paymentLines.map((pl, idx) => (
              <div key={idx} className="flex justify-between gap-2">
                <span className="break-words">
                  {pl.method === 'bank' && pl.bankName ? `${pl.label} — ${pl.bankName}` : pl.label}
                  {pl.referenceNo ? ` (${pl.referenceNo})` : ''}
                </span>
                <span className="font-mono tabular-nums shrink-0" dir="ltr">{fmt(pl.amountMinor)}</span>
              </div>
            ))}
          </div>
        )}
        {data.customerName && (
          <div className="flex justify-between gap-2">
            <span>{isAr ? 'العميل:' : 'Customer:'}</span>
            <span className="break-words text-end">{data.customerName}</span>
          </div>
        )}
      </div>

      {/* Product Table (auto-wrapped, no overlapping columns) */}
      <div className="py-2 border-b border-dashed border-black">
        <div className="grid grid-cols-12 gap-1 font-bold text-[10px] pb-1 border-b border-dashed border-neutral-500">
          <div className="col-span-5">{isAr ? 'الصنف' : 'Item'}</div>
          <div className="col-span-2 text-center">{isAr ? 'ك' : 'Qty'}</div>
          <div className="col-span-2 text-center">{isAr ? 'السعر' : 'Price'}</div>
          <div className="col-span-3 text-end">{isAr ? 'الإجمالي' : 'Total'}</div>
        </div>
        <div className="divide-y divide-dotted divide-neutral-300">
          {data.lines.map((line, i) => (
            <div key={i} className="grid grid-cols-12 gap-1 py-1.5 items-start text-[10px]">
              <div className="col-span-5 font-semibold break-words leading-snug whitespace-normal">
                {line.name}
              </div>
              <div className="col-span-2 text-center font-mono tabular-nums" dir="ltr">
                {num(line.qty)}
              </div>
              <div className="col-span-2 text-center font-mono tabular-nums" dir="ltr">
                {num((line.unitPriceMinor / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }))}
              </div>
              <div className="col-span-3 text-end font-mono tabular-nums font-bold" dir="ltr">
                {num((line.lineTotalMinor / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }))}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Financial Summary */}
      <div className="py-2 border-b-2 border-black space-y-1 text-[10px]">
        <div className="flex justify-between gap-2">
          <span>{isAr ? 'المجموع الفرعي:' : 'Subtotal:'}</span>
          <span className="font-mono tabular-nums" dir="ltr">{fmt(data.subtotalMinor)}</span>
        </div>
        {data.productDiscountMinor > 0 && (
          <div className="flex justify-between gap-2">
            <span>{isAr ? 'خصومات الأصناف:' : 'Product Discounts:'}</span>
            <span className="font-mono tabular-nums" dir="ltr">-{fmt(data.productDiscountMinor)}</span>
          </div>
        )}
        {data.customerDiscountMinor > 0 && (
          <div className="flex justify-between gap-2">
            <span>{isAr ? 'خصم العميل:' : 'Customer Discount:'}</span>
            <span className="font-mono tabular-nums" dir="ltr">-{fmt(data.customerDiscountMinor)}</span>
          </div>
        )}
        {data.taxMinor > 0 && (
          <div className="flex justify-between gap-2">
            <span>{isAr ? 'الضريبة:' : 'Tax:'}</span>
            <span className="font-mono tabular-nums" dir="ltr">{fmt(data.taxMinor)}</span>
          </div>
        )}

        {data.contractSummary && (
          <div className="mt-1.5 pt-1.5 border-t border-dashed border-black space-y-0.5">
            <div className="font-bold text-center">{data.contractSummary.institutionName}</div>
            <div className="flex justify-between gap-2">
              <span>{isAr ? 'رقم العقد:' : 'Contract No:'}</span>
              <span className="font-mono" dir="ltr">{num(data.contractSummary.contractNumber)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span>{isAr ? 'المستفيد:' : 'Beneficiary:'}</span>
              <span className="break-words text-end">{data.contractSummary.beneficiaryName}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span>{isAr ? 'رمز المستفيد:' : 'Code:'}</span>
              <span className="font-mono" dir="ltr">{num(data.contractSummary.beneficiaryCode)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span>{isAr ? 'المبلغ المغطى:' : 'Covered:'}</span>
              <span className="font-mono tabular-nums" dir="ltr">{fmt(data.contractSummary.coveredAmountMinor)}</span>
            </div>
            {data.contractSummary.excessAmountMinor > 0 && (
              <div className="flex justify-between gap-2 font-bold">
                <span>{isAr ? 'فائض نقدي فوق السقف:' : 'Excess Cash:'}</span>
                <span className="font-mono tabular-nums" dir="ltr">{fmt(data.contractSummary.excessAmountMinor)}</span>
              </div>
            )}
            <div className="flex justify-between gap-2 font-semibold">
              <span>
                {isAr
                  ? `حصة المؤسسة (${formatBpsPercent(data.contractSummary.institutionRateBps)}):`
                  : `Institution (${formatBpsPercent(data.contractSummary.institutionRateBps)}):`}
              </span>
              <span className="font-mono tabular-nums" dir="ltr">{fmt(data.contractSummary.institutionContributionMinor)}</span>
            </div>
            <div className="flex justify-between gap-2 font-semibold">
              <span>
                {isAr
                  ? `نسبة المريض (${formatBpsPercent(data.contractSummary.patientRateBps)}):`
                  : `Patient Rate (${formatBpsPercent(data.contractSummary.patientRateBps)}):`}
              </span>
              <span className="font-mono tabular-nums" dir="ltr">{fmt(data.contractSummary.patientContributionMinor)}</span>
            </div>
          </div>
        )}

        <div className="pt-1.5 mt-1 border-t border-black flex justify-between items-baseline gap-2 font-extrabold text-[13px]">
          <span>
            {isAr
              ? data.contractSummary
                ? 'المطلوب من المريض:'
                : 'الإجمالي النهائي:'
              : data.contractSummary
                ? 'Patient Payable:'
                : 'Final Total:'}
          </span>
          <span className="font-mono tabular-nums" dir="ltr">{fmt(data.patientPayableMinor)}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span>{isAr ? 'المدفوع:' : 'Paid:'}</span>
          <span className="font-mono tabular-nums" dir="ltr">{fmt(data.amountPaidMinor)}</span>
        </div>
        {data.remainingBalanceMinor > 0 && (
          <div className="flex justify-between gap-2 font-bold">
            <span>{isAr ? 'المتبقي:' : 'Remaining:'}</span>
            <span className="font-mono tabular-nums" dir="ltr">{fmt(data.remainingBalanceMinor)}</span>
          </div>
        )}
      </div>

      {/* Barcode / QR Code */}
      <div className="py-2.5 border-b border-dashed border-black text-center space-y-1.5">
        {(data.barcodeFormat === 'qr' || data.barcodeFormat === 'both') && (
          <QrCodeSvg payload={data.qrPayload} size={data.paperWidthMm === 80 ? 116 : 96} />
        )}
        {(data.barcodeFormat === 'code39' || data.barcodeFormat === 'both') && (
          <div className="flex justify-center pt-1">
            <BarcodeSvg value={data.invoiceNo} height={38} />
          </div>
        )}
        <div className="font-mono text-[10px] font-bold tracking-wider" dir="ltr">
          {num(data.invoiceNo)}
        </div>
        <div className="font-mono text-[9px] text-neutral-700" dir="ltr">
          {isAr ? `مرجع الإرجاع: ${data.returnRefCode}` : `Return Ref: ${data.returnRefCode}`}
        </div>
      </div>

      {/* Footer */}
      <div className="pt-2.5 text-center space-y-1.5">
        <div className="text-[11px] font-bold">{data.wishLine}</div>
        {data.returnPolicy && (
          <p className="text-[9px] leading-relaxed text-neutral-800 whitespace-normal break-words">
            {data.returnPolicy}
          </p>
        )}
        <div className="pt-2 mt-2 border-t border-dashed border-black text-[10px] font-bold space-y-0.5" dir="rtl">
          <div>{data.developerName}</div>
          <div>{data.developerPhoneLine}</div>
        </div>
      </div>
    </div>
  );
}
