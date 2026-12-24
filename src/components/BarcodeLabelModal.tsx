import { useState } from 'react';
import { Printer, X } from 'lucide-react';
import { formatMoneyMinor } from '../bridge/desktopBridge';
import { Language, Product } from '../types/erp';

// Deterministic Code-39 pattern table (n = narrow, w = wide) for clean printable barcodes
const CODE39: Record<string, string> = {
  '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn',
  '4': 'nnnwwnnnw', '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw',
  '8': 'wnnwnnwnn', '9': 'nnwwnnwnn', A: 'wnnnnwnnw', B: 'nnwnnwnnw',
  C: 'wnwnnwnnn', D: 'nnnnwwnnw', E: 'wnnnwwnnn', F: 'nnwnwwnnn',
  G: 'nnnnnwwnw', H: 'wnnnnwwnn', I: 'nnwnnwwnn', J: 'nnnnwwwnn',
  K: 'wnnnnnnww', L: 'nnwnnnnww', M: 'wnwnnnnwn', N: 'nnnnwnnww',
  O: 'wnnnwnnwn', P: 'nnwnwnnwn', Q: 'nnnnnnwww', R: 'wnnnnnwwn',
  S: 'nnwnnnwwn', T: 'nnnnwnwwn', U: 'wwnnnnnnw', V: 'nwwnnnnnw',
  W: 'wwwnnnnnn', X: 'nwnnwnnnw', Y: 'wwnnwnnnn', Z: 'nwwnwnnnn',
  '-': 'nwnnnnwnw', '.': 'wwnnnnwnn', ' ': 'nwwnnnwnn', '*': 'nwnnwnwnn',
};

function sanitizeCode39(value: string): string {
  const cleaned = value
    .toUpperCase()
    .split('')
    .filter((ch) => Boolean(CODE39[ch]))
    .join('');
  return cleaned || '000000';
}

export function BarcodeSvg({ value, height = 42 }: { value: string; height?: number }) {
  const payload = `*${sanitizeCode39(value)}*`;
  const narrow = 1.6;
  const wide = 3.8;
  const rects: { x: number; w: number }[] = [];
  let cursor = 6;

  for (let i = 0; i < payload.length; i++) {
    const pattern = CODE39[payload[i]] ?? CODE39['0'];
    for (let j = 0; j < pattern.length; j++) {
      const w = pattern[j] === 'w' ? wide : narrow;
      if (j % 2 === 0) {
        rects.push({ x: cursor, w });
      }
      cursor += w;
    }
    cursor += narrow;
  }

  const totalWidth = cursor + 6;
  return (
    <svg
      viewBox={`0 0 ${totalWidth} ${height}`}
      className="w-full max-w-[220px] h-10 bg-white"
      role="img"
      aria-label={`Barcode ${value}`}
    >
      <rect x="0" y="0" width={totalWidth} height={height} fill="#ffffff" />
      {rects.map((r, i) => (
        <rect key={i} x={r.x} y={2} width={r.w} height={height - 4} fill="#000000" />
      ))}
    </svg>
  );
}

interface BarcodeLabelModalProps {
  product: Product | null;
  language: Language;
  orgName: string;
  onClose: () => void;
}

export function BarcodeLabelModal({ product, language, orgName, onClose }: BarcodeLabelModalProps) {
  const isAr = language === 'ar';
  const [copies, setCopies] = useState(4);
  const [showPrice, setShowPrice] = useState(true);
  const [showGeneric, setShowGeneric] = useState(true);

  if (!product) return null;
  const count = Math.max(1, Math.min(24, copies));

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isAr ? 'طباعة ملصقات الباركود والرفوف' : 'Print Barcode & Shelf Labels'}
      onClick={onClose}
    >
      <div
        className="surface-panel rounded-lg w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">
              {isAr ? 'مولّد ملصقات الباركود والرفوف (Code-39 SVG)' : 'Barcode & Shelf Label Generator (Code-39 SVG)'}
            </h2>
            <p className="text-[11px] text-[var(--text-muted)]">
              {isAr ? `${product.tradeNameAr} · ${product.barcode}` : `${product.tradeNameEn} · ${product.barcode}`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isAr ? 'إغلاق' : 'Close'}
            className="h-8 w-8 rounded border border-[var(--border-hairline)] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-3 border-b border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2">
              <span className="text-[var(--text-muted)]">{isAr ? 'عدد النسخ:' : 'Copies:'}</span>
              <input
                type="number"
                min={1}
                max={24}
                value={copies}
                onChange={(e) => setCopies(Number(e.target.value) || 1)}
                className="h-8 w-16 px-2 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-mono"
                dir="ltr"
              />
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={showPrice} onChange={(e) => setShowPrice(e.target.checked)} />
              {isAr ? 'إظهار السعر' : 'Show Price'}
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={showGeneric} onChange={(e) => setShowGeneric(e.target.checked)} />
              {isAr ? 'المادة الفعالة' : 'Generic Name'}
            </label>
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            className="h-8 px-4 rounded bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            {isAr ? 'طباعة الملصقات' : 'Print Labels'}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 bg-[var(--canvas)]">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
            {Array.from({ length: count }).map((_, idx) => (
              <div
                key={idx}
                className="bg-white text-black border border-neutral-300 rounded p-2.5 flex flex-col items-center text-center gap-1"
              >
                <div className="text-[9px] font-semibold text-neutral-600 truncate w-full">{orgName}</div>
                <div className="text-[11px] font-bold leading-tight line-clamp-1 w-full">
                  {isAr ? product.tradeNameAr : product.tradeNameEn}
                </div>
                {showGeneric && (
                  <div className="text-[9px] text-neutral-600 truncate w-full">{product.genericName}</div>
                )}
                <BarcodeSvg value={product.barcode} height={38} />
                <div className="text-[10px] font-mono tracking-wider" dir="ltr">
                  {product.barcode}
                </div>
                {showPrice && (
                  <div className="text-[11px] font-bold font-mono border-t border-neutral-200 pt-1 w-full" dir="ltr">
                    {formatMoneyMinor(product.salePriceMinor)}
                    {product.requiresRx ? ' · Rx' : ''}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
