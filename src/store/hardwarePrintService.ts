import { invokeDesktop, isNativeTauriRuntime } from '../bridge/desktopBridge';
import {
  CutMode,
  NativeHardwareCapabilities,
  NativePrintJobResult,
  NativePrinterConnectionCheck,
  NativePrinterInfo,
  PrintDensity,
  ReceiptPrintData,
  ReceiptPrinterConfig,
} from '../types/hardware';
import { renderReceiptToEscPosBitmap } from './receiptCanvasRenderer';

export async function nativeGetHardwareCapabilities() {
  return invokeDesktop<NativeHardwareCapabilities>('hardware_get_capabilities');
}

export async function nativeListPrintersDetailed() {
  return invokeDesktop<NativePrinterInfo[]>('list_windows_printers_detailed');
}

export async function nativeTestPrinterConnection(printerName: string) {
  return invokeDesktop<NativePrinterConnectionCheck>('test_printer_connection', {
    printerName,
  });
}

export async function nativePrintEscPosTestSlip(
  printerName: string,
  density: PrintDensity,
  cutMode: CutMode,
) {
  return invokeDesktop<NativePrintJobResult>('print_escpos_test_slip', {
    printerName,
    density,
    cutMode,
  });
}

export interface DispatchReceiptResult {
  ok: boolean;
  mode: 'escpos_native' | 'web_preview_fallback' | 'error';
  messageAr: string;
  messageEn: string;
  bytesWritten?: number;
}

/**
 * High-level receipt printing coordinator.
 * - On Windows Tauri v2 with a configured printer name: renders the Arabic RTL receipt to a
 *   1-bit monochrome bitmap via Canvas/WebView2 and transmits RAW ESC/POS commands through
 *   Windows Print Spooler (`winspool.drv`).
 * - Outside Windows / web preview or when no Windows printer is selected: returns a clear,
 *   honest status so the caller can display the preview or trigger browser printing fallback.
 * - Never throws and never reverses or duplicates a completed sale.
 */
export async function dispatchThermalReceiptPrint(
  data: ReceiptPrintData,
  config: ReceiptPrinterConfig,
): Promise<DispatchReceiptResult> {
  if (!isNativeTauriRuntime()) {
    return {
      ok: false,
      mode: 'web_preview_fallback',
      messageAr:
        'معاينة الويب: الطباعة المباشرة ESC/POS عبر Windows Spooler متاحة داخل تطبيق سطح المكتب Windows. يمكنك استخدام المعاينة أو طباعة المتصفح.',
      messageEn:
        'Web Preview: Direct RAW ESC/POS spooler printing runs inside the Windows Desktop Tauri app. Use the preview or browser print.',
    };
  }

  if (!config.printerName.trim()) {
    return {
      ok: false,
      mode: 'error',
      messageAr:
        'لم يتم تحديد طابعة إيصالات افتراضية. يرجى اختيار Xprinter XP-851 من: الإعدادات ← الأجهزة ← طابعة الإيصالات.',
      messageEn:
        'No default receipt printer selected. Configure your Xprinter XP-851 in Settings → Hardware → Receipt Printer.',
    };
  }

  try {
    const bitmap = await renderReceiptToEscPosBitmap(data);
    const res = await invokeDesktop<NativePrintJobResult>('print_receipt_raster', {
      request: {
        printerName: config.printerName,
        widthBytes: bitmap.widthBytes,
        heightPx: bitmap.heightPx,
        rasterB64: bitmap.rasterB64,
        copies: config.copies,
        density: config.density,
        cutMode: config.cutMode,
        feedLinesBeforeCut: config.feedLinesBeforeCut,
        openCashDrawer: config.openCashDrawer,
        nativeQrPayload: null,
        jobName: `TOM Receipt ${data.invoiceNo}`,
      },
    });

    if (!res.ok) {
      return {
        ok: false,
        mode: 'error',
        messageAr: `تعذّرت الطباعة على "${config.printerName}": ${res.reason}. تأكد من توصيل USB وتشغيل الطابعة ووجود ورق.`,
        messageEn: `Printing to "${config.printerName}" failed: ${res.reason}. Check USB cable, power, and paper roll.`,
      };
    }

    return {
      ok: true,
      mode: 'escpos_native',
      bytesWritten: res.data.bytesWritten,
      messageAr: `تم إرسال الإيصال (${res.data.copiesPrinted} نسخة · ${Math.round(res.data.bytesWritten / 1024)} KB) إلى الطابعة "${res.data.printerName}".`,
      messageEn: `Sent receipt (${res.data.copiesPrinted} copy · ${Math.round(res.data.bytesWritten / 1024)} KB) to "${res.data.printerName}".`,
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      mode: 'error',
      messageAr: `خطأ أثناء تجهيز الإيصال الحراري: ${detail}`,
      messageEn: `Error preparing thermal receipt bitmap: ${detail}`,
    };
  }
}
