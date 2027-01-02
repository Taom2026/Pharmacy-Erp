export type PrinterPaperWidth = 80 | 58;
export type CutMode = 'none' | 'partial' | 'full';
export type PrintDensity = 'light' | 'normal' | 'dark';
export type ReceiptBarcodeFormat = 'qr' | 'code39' | 'both';
export type NumberLocaleMode = 'latin' | 'arabic';
export type ScannerInputMode = 'hid_wedge' | 'raw_input_auto';
export type ScannerSuffixMode = 'Enter' | 'Tab' | 'Custom';

export interface ReceiptPrinterConfig {
  /** Exact Windows printer queue name (e.g., "XP-851"). Empty means unconfigured. */
  printerName: string;
  paperWidthMm: PrinterPaperWidth;
  copies: number; // 1..5
  autoPrint: boolean; // Disabled initially per specification
  manualPrintEnabled: boolean; // Enabled initially
  density: PrintDensity;
  cutMode: CutMode;
  feedLinesBeforeCut: number; // 1..12
  openCashDrawer: boolean; // Disabled by default; never pulse blindly
  useNativeArabicCodepage: boolean; // Defaults to false (monochrome bitmap raster)
  showLogo: boolean;
  barcodeFormat: ReceiptBarcodeFormat;
  numberLocale: NumberLocaleMode;
  /** Organization receipt metadata stored cleanly in settings (never hardcoded). */
  pharmacyAddress: string;
  pharmacyPhone: string;
  returnPolicyAr: string;
  returnPolicyEn: string;
}

export interface BarcodeScannerConfig {
  enabledByDefault: boolean;
  inputMode: ScannerInputMode;
  prefix: string;
  suffix: ScannerSuffixMode;
  customSuffix: string;
  minLength: number;
  maxLength: number;
  maxInterCharMs: number;
  maxTotalDurationMs: number;
  inputTimeoutMs: number;
  preventDuplicateMs: number;
  soundEnabled: boolean;
  lastScannedBarcode: string | null;
  lastScannedAt: string | null;
}

export interface HardwareSettings {
  version: 1;
  printer: ReceiptPrinterConfig;
  scanner: BarcodeScannerConfig;
  updatedAt: string;
}

export interface NativePrinterInfo {
  name: string;
  portName: string;
  driverName: string;
  status: string;
  isDefault: boolean;
  isUsb: boolean;
  isOnline: boolean;
}

export interface NativePrinterConnectionCheck {
  printerName: string;
  found: boolean;
  isOnline: boolean;
  portName: string;
  driverName: string;
  status: string;
  transport: string;
  guidance: string;
}

export interface NativePrintJobResult {
  ok: boolean;
  printerName: string;
  bytesWritten: number;
  copiesPrinted: number;
  transport: string;
  message: string;
}

export interface NativeHardwareCapabilities {
  os: string;
  printerSpoolerAvailable: boolean;
  printerTransport: string;
  escposRasterSupported: boolean;
  rawInputDeviceIdAvailable: boolean;
  scannerDetectionMode: string;
  notes: string;
}

export interface ReceiptLineData {
  name: string;
  qty: number;
  unitName?: string;
  unitPriceMinor: number;
  lineTotalMinor: number;
  lotNumber?: string;
}

export interface ReceiptPaymentLine {
  method: 'cash' | 'bank' | 'credit';
  label: string;
  bankName?: string | null;
  referenceNo?: string | null;
  amountMinor: number;
}

export interface ReceiptContractSummary {
  institutionName: string;
  contractNumber: string;
  beneficiaryName: string;
  beneficiaryCode: string;
  coveredAmountMinor: number;
  excessAmountMinor: number;
  patientRateBps: number;
  institutionRateBps: number;
  patientContributionMinor: number;
  institutionContributionMinor: number;
}

export interface ReceiptPrintData {
  language: 'ar' | 'en';
  paperWidthMm: PrinterPaperWidth;
  numberLocale: NumberLocaleMode;
  showLogo: boolean;
  logoDataUrl: string | null;
  pharmacyName: string;
  pharmacyAddress: string;
  pharmacyPhone: string;
  invoiceNo: string;
  invoiceDate: string;
  invoiceTime: string;
  cashierName: string;
  invoiceTypeLabel: string;
  paymentMethodLabel: string;
  paymentLines: ReceiptPaymentLine[];
  customerName: string | null;
  lines: ReceiptLineData[];
  subtotalMinor: number;
  productDiscountMinor: number;
  customerDiscountMinor: number;
  taxMinor: number;
  finalTotalMinor: number;
  patientPayableMinor: number;
  amountPaidMinor: number;
  remainingBalanceMinor: number;
  contractSummary: ReceiptContractSummary | null;
  /** Safe internal reference only — never includes customer PII. */
  qrPayload: string;
  returnRefCode: string;
  wishLine: string;
  returnPolicy: string;
  developerName: string;
  developerPhoneLine: string;
  barcodeFormat: ReceiptBarcodeFormat;
  isReprint?: boolean;
  isTestReceipt?: boolean;
}
