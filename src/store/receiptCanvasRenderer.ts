import { formatBpsPercent } from './medicalContractsEngine';
import { formatReceiptMoney, localizeDigits } from './receiptDataBuilder';
import { ReceiptPrintData } from '../types/hardware';
import { encodeQrMatrix } from '../utils/qrCode';

export interface RasterBitmapOutput {
  widthPx: number;
  widthBytes: number;
  heightPx: number;
  rasterB64: string;
}

const CODE39_PATTERNS: Record<string, string> = {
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

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = words[0];

  // Handle single ultra-long token
  if (ctx.measureText(current).width > maxWidth) {
    let chunk = '';
    for (const ch of current) {
      if (ctx.measureText(chunk + ch).width > maxWidth && chunk.length > 0) {
        lines.push(chunk);
        chunk = ch;
      } else {
        chunk += ch;
      }
    }
    current = chunk;
  }

  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (ctx.measureText(current).width > maxWidth) {
        let chunk = '';
        for (const ch of current) {
          if (ctx.measureText(chunk + ch).width > maxWidth && chunk.length > 0) {
            lines.push(chunk);
            chunk = ch;
          } else {
            chunk += ch;
          }
        }
        current = chunk;
      }
    }
  }
  lines.push(current);
  return lines;
}

function loadSafeImage(dataUrl: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 8192;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Renders a complete Arabic RTL / mixed English thermal receipt onto an offscreen HTML5 Canvas
 * using the OS WebView2 HarfBuzz/DirectWrite text shaping engine (proper Arabic joining, ligatures,
 * BiDi, punctuation, and wrapping), then thresholds into a 1-bit MSB-first monochrome bitmap
 * compatible with ESC/POS `GS v 0`.
 */
export async function renderReceiptToEscPosBitmap(
  data: ReceiptPrintData,
): Promise<RasterBitmapOutput> {
  const is80 = data.paperWidthMm === 80;
  const widthPx = is80 ? 576 : 384; // Standard 203 DPI thermal head widths
  const widthBytes = widthPx / 8; // 72 bytes (80mm) / 48 bytes (58mm)
  const padX = is80 ? 18 : 10;
  const contentW = widthPx - padX * 2;
  const isAr = data.language === 'ar';
  const loc = data.numberLocale;
  const fmt = (minor: number) => formatReceiptMoney(minor, 'SDG', loc);
  const num = (v: string | number) => localizeDigits(String(v), loc);

  const fontStack = isAr
    ? '"IBM Plex Sans Arabic", "Segoe UI", Tahoma, Arial, sans-serif'
    : '"Manrope", "Segoe UI", Arial, sans-serif';

  // Ensure webfonts are settled when available
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await Promise.race([
        document.fonts.ready,
        new Promise((r) => setTimeout(r, 250)),
      ]);
    } catch {
      // Proceed immediately with Windows system Arabic font fallback
    }
  }

  const logoImg = data.showLogo && data.logoDataUrl ? await loadSafeImage(data.logoDataUrl) : null;

  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = widthPx;
  measureCanvas.height = 100;
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) throw new Error('Canvas 2D context unavailable for receipt rendering.');

  type DrawOp = (ctx: CanvasRenderingContext2D, y: number) => number;
  const ops: DrawOp[] = [];

  const addSpace = (h: number) => {
    ops.push((_ctx, y) => y + h);
  };

  const addDivider = (dashed = true) => {
    ops.push((ctx, y) => {
      ctx.save();
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = dashed ? 1.5 : 2.5;
      ctx.setLineDash(dashed ? [6, 4] : []);
      ctx.beginPath();
      ctx.moveTo(padX, y + 6);
      ctx.lineTo(widthPx - padX, y + 6);
      ctx.stroke();
      ctx.restore();
      return y + 14;
    });
  };

  const addCenteredText = (text: string, size: number, bold = false, lineH?: number, dir?: 'rtl' | 'ltr') => {
    if (!text.trim()) return;
    const lh = lineH ?? Math.round(size * 1.45);
    mctx.font = `${bold ? '700' : '500'} ${size}px ${fontStack}`;
    const wrapped = wrapCanvasText(mctx, text, contentW);
    ops.push((ctx, y) => {
      ctx.save();
      ctx.fillStyle = '#000000';
      ctx.font = `${bold ? '700' : '500'} ${size}px ${fontStack}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.direction = dir ?? (isAr ? 'rtl' : 'ltr');
      for (const line of wrapped) {
        ctx.fillText(line, widthPx / 2, y);
        y += lh;
      }
      ctx.restore();
      return y;
    });
  };

  const addKeyValue = (label: string, value: string, size: number, bold = false, valueLtr = false) => {
    const lh = Math.round(size * 1.45);
    ops.push((ctx, y) => {
      ctx.save();
      ctx.fillStyle = '#000000';
      ctx.font = `${bold ? '700' : '500'} ${size}px ${fontStack}`;
      ctx.textBaseline = 'top';
      if (isAr) {
        ctx.direction = 'rtl';
        ctx.textAlign = 'right';
        ctx.fillText(label, widthPx - padX, y);
        ctx.direction = valueLtr ? 'ltr' : 'rtl';
        ctx.textAlign = 'left';
        ctx.fillText(value, padX, y);
      } else {
        ctx.direction = 'ltr';
        ctx.textAlign = 'left';
        ctx.fillText(label, padX, y);
        ctx.textAlign = 'right';
        ctx.fillText(value, widthPx - padX, y);
      }
      ctx.restore();
      return y + lh;
    });
  };

  // Header
  addSpace(10);
  if (logoImg) {
    const maxLogoH = is80 ? 90 : 72;
    const maxLogoW = is80 ? 180 : 140;
    const scale = Math.min(maxLogoW / logoImg.width, maxLogoH / logoImg.height, 1);
    const dw = Math.max(24, Math.round(logoImg.width * scale));
    const dh = Math.max(24, Math.round(logoImg.height * scale));
    ops.push((ctx, y) => {
      ctx.drawImage(logoImg, (widthPx - dw) / 2, y, dw, dh);
      return y + dh + 8;
    });
  }

  addCenteredText(data.pharmacyName, is80 ? 28 : 22, true, is80 ? 38 : 30);
  if (data.pharmacyAddress) addCenteredText(data.pharmacyAddress, is80 ? 18 : 15, false);
  if (data.pharmacyPhone) addCenteredText(`${isAr ? 'هاتف:' : 'Tel:'} ${num(data.pharmacyPhone)}`, is80 ? 18 : 15, false);
  if (data.isTestReceipt) {
    addCenteredText(isAr ? '--- إيصال اختبار ---' : '--- TEST RECEIPT ---', is80 ? 20 : 16, true);
  }
  if (data.isReprint) {
    addCenteredText(isAr ? 'نسخة معاد طباعتها (REPRINT)' : 'REPRINTED COPY', is80 ? 18 : 15, true);
  }
  addDivider(false);

  // Invoice metadata
  const metaSize = is80 ? 19 : 15;
  addKeyValue(isAr ? 'رقم الفاتورة:' : 'Invoice No:', num(data.invoiceNo), metaSize, true, true);
  addKeyValue(isAr ? 'التاريخ:' : 'Date:', num(data.invoiceDate), metaSize, false, true);
  addKeyValue(isAr ? 'الوقت:' : 'Time:', num(data.invoiceTime), metaSize, false, true);
  addKeyValue(isAr ? 'الكاشير:' : 'Cashier:', data.cashierName, metaSize, false);
  addKeyValue(isAr ? 'النوع:' : 'Type:', data.invoiceTypeLabel, metaSize, false);
  addKeyValue(isAr ? 'طريقة الدفع:' : 'Payment:', data.paymentMethodLabel, metaSize, false);
  if (data.paymentLines.length === 1 && data.paymentLines[0].method === 'bank') {
    const line = data.paymentLines[0];
    if (line.bankName) {
      addKeyValue(isAr ? 'البنك:' : 'Bank:', line.bankName, metaSize - 1, false);
    }
    if (line.referenceNo) {
      addKeyValue(isAr ? 'المرجع:' : 'Ref:', num(line.referenceNo), metaSize - 1, false, true);
    }
  } else if (data.paymentLines.length > 1) {
    for (const line of data.paymentLines) {
      const label =
        line.method === 'bank' && line.bankName
          ? `${line.label} (${line.bankName}):`
          : `${line.label}:`;
      addKeyValue(label, fmt(line.amountMinor), metaSize - 2, false, true);
    }
  }
  if (data.customerName) {
    addKeyValue(isAr ? 'العميل:' : 'Customer:', data.customerName, metaSize, false);
  }
  addDivider(true);

  // Product Table Header
  const colTotalW = is80 ? 132 : 92;
  const colPriceW = is80 ? 102 : 70;
  const colQtyW = is80 ? 52 : 38;
  const colNameW = contentW - colTotalW - colPriceW - colQtyW - 12;
  const tblFont = is80 ? 18 : 14;
  const tblLh = is80 ? 25 : 20;

  ops.push((ctx, y) => {
    ctx.save();
    ctx.fillStyle = '#000000';
    ctx.font = `700 ${tblFont}px ${fontStack}`;
    ctx.textBaseline = 'top';
    ctx.direction = isAr ? 'rtl' : 'ltr';
    if (isAr) {
      let rx = widthPx - padX;
      ctx.textAlign = 'right';
      ctx.fillText('الصنف', rx, y);
      rx -= colNameW + 4;
      ctx.textAlign = 'center';
      ctx.fillText('ك', rx - colQtyW / 2, y);
      rx -= colQtyW + 4;
      ctx.fillText('السعر', rx - colPriceW / 2, y);
      rx -= colPriceW + 4;
      ctx.textAlign = 'left';
      ctx.fillText('الإجمالي', padX, y);
    } else {
      let lx = padX;
      ctx.textAlign = 'left';
      ctx.fillText('Item', lx, y);
      lx += colNameW + 4;
      ctx.textAlign = 'center';
      ctx.fillText('Qty', lx + colQtyW / 2, y);
      lx += colQtyW + 4;
      ctx.fillText('Price', lx + colPriceW / 2, y);
      ctx.textAlign = 'right';
      ctx.fillText('Total', widthPx - padX, y);
    }
    ctx.restore();
    return y + tblLh + 4;
  });
  addDivider(true);

  // Product Rows (with full automatic wrapping for long Arabic/English names!)
  for (const line of data.lines) {
    mctx.font = `600 ${tblFont}px ${fontStack}`;
    const nameLines = wrapCanvasText(mctx, line.name, colNameW);
    const qtyStr = num(line.qty);
    const unitStr = num((line.unitPriceMinor / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }));
    const totalStr = num((line.lineTotalMinor / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }));

    ops.push((ctx, y) => {
      ctx.save();
      ctx.fillStyle = '#000000';
      ctx.textBaseline = 'top';
      ctx.font = `600 ${tblFont}px ${fontStack}`;

      // Draw wrapped medicine name
      ctx.direction = isAr ? 'rtl' : 'ltr';
      ctx.textAlign = isAr ? 'right' : 'left';
      const nameAnchorX = isAr ? widthPx - padX : padX;
      let ly = y;
      for (const nl of nameLines) {
        ctx.fillText(nl, nameAnchorX, ly);
        ly += tblLh;
      }

      // Draw numeric columns on top row for crisp alignment
      ctx.direction = 'ltr';
      ctx.font = `600 ${tblFont - 1}px ${fontStack}`;
      if (isAr) {
        const qtyCenterX = widthPx - padX - colNameW - 4 - colQtyW / 2;
        const priceCenterX = widthPx - padX - colNameW - colQtyW - 8 - colPriceW / 2;
        ctx.textAlign = 'center';
        ctx.fillText(qtyStr, qtyCenterX, y);
        ctx.fillText(unitStr, priceCenterX, y);
        ctx.textAlign = 'left';
        ctx.font = `700 ${tblFont - 1}px ${fontStack}`;
        ctx.fillText(totalStr, padX, y);
      } else {
        const qtyCenterX = padX + colNameW + 4 + colQtyW / 2;
        const priceCenterX = padX + colNameW + colQtyW + 8 + colPriceW / 2;
        ctx.textAlign = 'center';
        ctx.fillText(qtyStr, qtyCenterX, y);
        ctx.fillText(unitStr, priceCenterX, y);
        ctx.textAlign = 'right';
        ctx.font = `700 ${tblFont - 1}px ${fontStack}`;
        ctx.fillText(totalStr, widthPx - padX, y);
      }

      ctx.restore();
      return ly + 6;
    });
  }

  addDivider(true);

  // Financial Summary (strictly from finalized invoice)
  const sumSize = is80 ? 20 : 16;
  addKeyValue(isAr ? 'المجموع الفرعي:' : 'Subtotal:', fmt(data.subtotalMinor), sumSize, false, true);
  if (data.productDiscountMinor > 0) {
    addKeyValue(isAr ? 'خصومات الأصناف:' : 'Product Discounts:', `-${fmt(data.productDiscountMinor)}`, sumSize, false, true);
  }
  if (data.customerDiscountMinor > 0) {
    addKeyValue(isAr ? 'خصم العميل:' : 'Discount:', `-${fmt(data.customerDiscountMinor)}`, sumSize, false, true);
  }
  if (data.taxMinor > 0) {
    addKeyValue(isAr ? 'الضريبة:' : 'Tax:', fmt(data.taxMinor), sumSize, false, true);
  }

  if (data.contractSummary) {
    const cs = data.contractSummary;
    addDivider(true);
    addCenteredText(cs.institutionName, is80 ? 20 : 16, true);
    addKeyValue(isAr ? 'رقم العقد:' : 'Contract No:', num(cs.contractNumber), sumSize - 1, false, true);
    addKeyValue(isAr ? 'المستفيد:' : 'Beneficiary:', cs.beneficiaryName, sumSize - 1, false);
    addKeyValue(isAr ? 'رمز المستفيد:' : 'Code:', num(cs.beneficiaryCode), sumSize - 1, false, true);
    addKeyValue(isAr ? 'المبلغ المغطى:' : 'Covered Amount:', fmt(cs.coveredAmountMinor), sumSize - 1, false, true);
    if (cs.excessAmountMinor > 0) {
      addKeyValue(isAr ? 'فائض نقدي فوق السقف:' : 'Excess Above Limit:', fmt(cs.excessAmountMinor), sumSize - 1, true, true);
    }
    addKeyValue(
      isAr
        ? `حصة المؤسسة (${formatBpsPercent(cs.institutionRateBps)}):`
        : `Institution (${formatBpsPercent(cs.institutionRateBps)}):`,
      fmt(cs.institutionContributionMinor),
      sumSize - 1,
      true,
      true,
    );
    addKeyValue(
      isAr
        ? `نسبة تحمل المريض (${formatBpsPercent(cs.patientRateBps)}):`
        : `Patient Rate (${formatBpsPercent(cs.patientRateBps)}):`,
      fmt(cs.patientContributionMinor),
      sumSize - 1,
      true,
      true,
    );
  }

  addDivider(false);
  addKeyValue(
    isAr
      ? data.contractSummary
        ? 'المطلوب دفعه من المريض:'
        : 'الإجمالي النهائي المستحق:'
      : data.contractSummary
        ? 'PATIENT PAYABLE:'
        : 'FINAL TOTAL DUE:',
    fmt(data.patientPayableMinor),
    is80 ? 24 : 18,
    true,
    true,
  );
  addKeyValue(isAr ? 'المدفوع:' : 'Paid:', fmt(data.amountPaidMinor), sumSize, false, true);
  if (data.remainingBalanceMinor > 0) {
    addKeyValue(isAr ? 'المتبقي:' : 'Remaining:', fmt(data.remainingBalanceMinor), sumSize, true, true);
  }
  addDivider(true);

  // Scannable QR Code &/or Code-39 Barcode with generous quiet zone
  if (data.barcodeFormat === 'qr' || data.barcodeFormat === 'both') {
    const qr = encodeQrMatrix(data.qrPayload);
    const scale = is80 ? 5 : 4;
    const quiet = 3;
    const boxPx = (qr.size + quiet * 2) * scale;
    ops.push((ctx, y) => {
      const ox = Math.floor((widthPx - boxPx) / 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(ox, y, boxPx, boxPx);
      ctx.fillStyle = '#000000';
      for (let r = 0; r < qr.size; r++) {
        for (let c = 0; c < qr.size; c++) {
          if (qr.modules[r][c]) {
            ctx.fillRect(ox + (c + quiet) * scale, y + (r + quiet) * scale, scale, scale);
          }
        }
      }
      return y + boxPx + 8;
    });
  }

  if (data.barcodeFormat === 'code39' || data.barcodeFormat === 'both') {
    const cleanVal = data.invoiceNo
      .toUpperCase()
      .split('')
      .filter((ch) => Boolean(CODE39_PATTERNS[ch]))
      .join('') || '000000';
    const full = `*${cleanVal}*`;
    const narrow = is80 ? 2 : 1.5;
    const wide = is80 ? 4.5 : 3.5;
    const barH = is80 ? 64 : 50;
    let totalW = 12;
    for (const ch of full) {
      const pat = CODE39_PATTERNS[ch];
      for (const p of pat) totalW += p === 'w' ? wide : narrow;
      totalW += narrow;
    }
    const drawScale = totalW > contentW ? contentW / totalW : 1;
    ops.push((ctx, y) => {
      let cx = (widthPx - totalW * drawScale) / 2 + 6 * drawScale;
      ctx.fillStyle = '#000000';
      for (const ch of full) {
        const pat = CODE39_PATTERNS[ch];
        for (let i = 0; i < pat.length; i++) {
          const w = (pat[i] === 'w' ? wide : narrow) * drawScale;
          if (i % 2 === 0) ctx.fillRect(cx, y, Math.max(1, w), barH);
          cx += w;
        }
        cx += narrow * drawScale;
      }
      return y + barH + 8;
    });
  }

  addCenteredText(num(data.invoiceNo), is80 ? 18 : 14, true, undefined, 'ltr');
  addCenteredText(`${isAr ? 'مرجع الإرجاع:' : 'Return Ref:'} ${data.returnRefCode}`, is80 ? 16 : 13, false, undefined, 'ltr');
  addSpace(6);

  // Footer
  addCenteredText(data.wishLine, is80 ? 21 : 17, true, undefined, 'rtl');
  addSpace(4);
  if (data.returnPolicy) {
    addCenteredText(data.returnPolicy, is80 ? 15 : 13, false, is80 ? 21 : 18);
  }
  addDivider(true);

  // Exact required Developer Info footer (centered, clear, unmodified)
  addCenteredText(data.developerName, is80 ? 18 : 15, true, undefined, 'rtl');
  addCenteredText(data.developerPhoneLine, is80 ? 18 : 15, true, undefined, 'rtl');
  addSpace(18);

  // Measure pass
  let totalHeight = 0;
  for (const op of ops) {
    totalHeight = op(mctx, totalHeight);
  }
  totalHeight = Math.ceil(Math.max(120, totalHeight));

  // Final render pass on white monochrome canvas
  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = totalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable for final receipt render.');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, widthPx, totalHeight);
  let y = 0;
  for (const op of ops) {
    y = op(ctx, y);
  }

  // Convert RGBA to packed 1-bit MSB-first ESC/POS raster buffer (1 = black dot)
  const img = ctx.getImageData(0, 0, widthPx, totalHeight).data;
  const packed = new Uint8Array(widthBytes * totalHeight);
  const threshold = 172; // Crisp high-contrast monochrome threshold for thermal heads
  for (let row = 0; row < totalHeight; row++) {
    const rowOff = row * widthBytes;
    const pxRowOff = row * widthPx * 4;
    for (let col = 0; col < widthPx; col++) {
      const idx = pxRowOff + col * 4;
      const lum = img[idx] * 0.299 + img[idx + 1] * 0.587 + img[idx + 2] * 0.114;
      if (lum < threshold) {
        packed[rowOff + (col >> 3)] |= 0x80 >> (col & 7);
      }
    }
  }

  return {
    widthPx,
    widthBytes,
    heightPx: totalHeight,
    rasterB64: uint8ToBase64(packed),
  };
}
