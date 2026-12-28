import { invokeDesktop, isNativeTauriRuntime } from '../bridge/desktopBridge';
import {
  BarcodeScannerConfig,
  CutMode,
  HardwareSettings,
  PrintDensity,
  PrinterPaperWidth,
  ReceiptBarcodeFormat,
  ReceiptPrinterConfig,
  ScannerInputMode,
  ScannerSuffixMode,
} from '../types/hardware';

export const HARDWARE_STORAGE_KEY = 'tom_pharmacy_hardware_v1';
const NATIVE_SETTINGS_KEY = 'hardware_config';

export const DEFAULT_PRINTER_CONFIG: ReceiptPrinterConfig = {
  printerName: '',
  paperWidthMm: 80,
  copies: 1,
  autoPrint: false, // Disabled initially per specification
  manualPrintEnabled: true, // Enabled initially per specification
  density: 'normal',
  cutMode: 'partial',
  feedLinesBeforeCut: 4,
  openCashDrawer: false, // Never open drawer unless explicitly enabled
  useNativeArabicCodepage: false, // Default to bitmap raster for accurate Arabic shaping
  showLogo: true,
  barcodeFormat: 'qr',
  numberLocale: 'latin',
  pharmacyAddress: '',
  pharmacyPhone: '',
  returnPolicyAr: 'يمكن إرجاع أو استبدال الأدوية وفق سياسة الصيدلية خلال 7 أيام بإحضار أصل الفاتورة (عدا أصناف الثلاجة والمستحضرات المفتوحة).',
  returnPolicyEn: 'Returns/exchanges accepted within 7 days with original receipt (excluding cold-chain or opened items).',
};

export const DEFAULT_SCANNER_CONFIG: BarcodeScannerConfig = {
  enabledByDefault: true,
  inputMode: 'hid_wedge',
  prefix: '',
  suffix: 'Enter',
  customSuffix: '',
  minLength: 4,
  maxLength: 64,
  maxInterCharMs: 45,
  maxTotalDurationMs: 600,
  inputTimeoutMs: 120,
  preventDuplicateMs: 250,
  soundEnabled: true,
  lastScannedBarcode: null,
  lastScannedAt: null,
};

export const DEFAULT_HARDWARE_SETTINGS: HardwareSettings = {
  version: 1,
  printer: DEFAULT_PRINTER_CONFIG,
  scanner: DEFAULT_SCANNER_CONFIG,
  updatedAt: new Date(0).toISOString(),
};

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? Math.round(val) : fallback;
  return Math.max(min, Math.min(max, n));
}

function cleanStr(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.replace(/\0/g, '').slice(0, maxLen);
}

export function sanitizeHardwareSettings(raw: unknown): HardwareSettings {
  if (!raw || typeof raw !== 'object') return DEFAULT_HARDWARE_SETTINGS;
  const obj = raw as Partial<HardwareSettings>;
  const p = (obj.printer ?? {}) as Partial<ReceiptPrinterConfig>;
  const s = (obj.scanner ?? {}) as Partial<BarcodeScannerConfig>;

  const paperWidthMm: PrinterPaperWidth = p.paperWidthMm === 58 ? 58 : 80;
  const density: PrintDensity =
    p.density === 'light' || p.density === 'dark' ? p.density : 'normal';
  const cutMode: CutMode =
    p.cutMode === 'none' || p.cutMode === 'full' ? p.cutMode : 'partial';
  const barcodeFormat: ReceiptBarcodeFormat =
    p.barcodeFormat === 'code39' || p.barcodeFormat === 'both' ? p.barcodeFormat : 'qr';
  const numberLocale = p.numberLocale === 'arabic' ? 'arabic' : 'latin';
  const inputMode: ScannerInputMode = s.inputMode === 'raw_input_auto' ? 'raw_input_auto' : 'hid_wedge';
  const suffix: ScannerSuffixMode =
    s.suffix === 'Tab' || s.suffix === 'Custom' ? s.suffix : 'Enter';

  return {
    version: 1,
    printer: {
      printerName: cleanStr(p.printerName, 256, '').trim(),
      paperWidthMm,
      copies: clampInt(p.copies, 1, 5, DEFAULT_PRINTER_CONFIG.copies),
      autoPrint: typeof p.autoPrint === 'boolean' ? p.autoPrint : false,
      manualPrintEnabled: typeof p.manualPrintEnabled === 'boolean' ? p.manualPrintEnabled : true,
      density,
      cutMode,
      feedLinesBeforeCut: clampInt(p.feedLinesBeforeCut, 1, 12, DEFAULT_PRINTER_CONFIG.feedLinesBeforeCut),
      openCashDrawer: typeof p.openCashDrawer === 'boolean' ? p.openCashDrawer : false,
      useNativeArabicCodepage: typeof p.useNativeArabicCodepage === 'boolean' ? p.useNativeArabicCodepage : false,
      showLogo: typeof p.showLogo === 'boolean' ? p.showLogo : true,
      barcodeFormat,
      numberLocale,
      pharmacyAddress: cleanStr(p.pharmacyAddress, 180, ''),
      pharmacyPhone: cleanStr(p.pharmacyPhone, 64, ''),
      returnPolicyAr: cleanStr(p.returnPolicyAr, 320, DEFAULT_PRINTER_CONFIG.returnPolicyAr),
      returnPolicyEn: cleanStr(p.returnPolicyEn, 320, DEFAULT_PRINTER_CONFIG.returnPolicyEn),
    },
    scanner: {
      enabledByDefault: typeof s.enabledByDefault === 'boolean' ? s.enabledByDefault : true,
      inputMode,
      prefix: cleanStr(s.prefix, 8, ''),
      suffix,
      customSuffix: cleanStr(s.customSuffix, 8, ''),
      minLength: clampInt(s.minLength, 1, 32, DEFAULT_SCANNER_CONFIG.minLength),
      maxLength: clampInt(s.maxLength, 8, 128, DEFAULT_SCANNER_CONFIG.maxLength),
      maxInterCharMs: clampInt(s.maxInterCharMs, 15, 150, DEFAULT_SCANNER_CONFIG.maxInterCharMs),
      maxTotalDurationMs: clampInt(s.maxTotalDurationMs, 100, 3000, DEFAULT_SCANNER_CONFIG.maxTotalDurationMs),
      inputTimeoutMs: clampInt(s.inputTimeoutMs, 40, 1000, DEFAULT_SCANNER_CONFIG.inputTimeoutMs),
      preventDuplicateMs: clampInt(s.preventDuplicateMs, 0, 5000, DEFAULT_SCANNER_CONFIG.preventDuplicateMs),
      soundEnabled: typeof s.soundEnabled === 'boolean' ? s.soundEnabled : true,
      lastScannedBarcode: typeof s.lastScannedBarcode === 'string' ? cleanStr(s.lastScannedBarcode, 128) : null,
      lastScannedAt: typeof s.lastScannedAt === 'string' ? cleanStr(s.lastScannedAt, 64) : null,
    },
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : new Date().toISOString(),
  };
}

export function loadHardwareSettings(): HardwareSettings {
  try {
    const raw = localStorage.getItem(HARDWARE_STORAGE_KEY);
    if (!raw) return DEFAULT_HARDWARE_SETTINGS;
    return sanitizeHardwareSettings(JSON.parse(raw));
  } catch {
    return DEFAULT_HARDWARE_SETTINGS;
  }
}

export async function loadHardwareSettingsHydrated(): Promise<HardwareSettings> {
  if (isNativeTauriRuntime()) {
    const native = await invokeDesktop<string | null>('settings_get', {
      key: NATIVE_SETTINGS_KEY,
    });
    if (native.ok && native.data) {
      try {
        const sanitized = sanitizeHardwareSettings(JSON.parse(native.data));
        try {
          localStorage.setItem(HARDWARE_STORAGE_KEY, JSON.stringify(sanitized));
        } catch {
          // Ignore quota error
        }
        return sanitized;
      } catch {
        // Fallback to localStorage below
      }
    }
  }
  return loadHardwareSettings();
}

export function saveHardwareSettings(settings: HardwareSettings): HardwareSettings {
  const safe = sanitizeHardwareSettings({
    ...settings,
    updatedAt: new Date().toISOString(),
  });
  try {
    localStorage.setItem(HARDWARE_STORAGE_KEY, JSON.stringify(safe));
  } catch {
    // Ignore storage quota errors
  }
  if (isNativeTauriRuntime()) {
    void invokeDesktop('settings_set', {
      key: NATIVE_SETTINGS_KEY,
      value_json: JSON.stringify(safe),
    });
  }
  return safe;
}
