import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  Printer,
  RefreshCw,
  Save,
  ShieldAlert,
  Usb,
  WifiOff,
} from 'lucide-react';
import { isNativeTauriRuntime } from '../../bridge/desktopBridge';
import { PharmacyBranding } from '../../store/brandingStore';
import {
  dispatchThermalReceiptPrint,
  nativeGetHardwareCapabilities,
  nativeListPrintersDetailed,
  nativeTestPrinterConnection,
} from '../../store/hardwarePrintService';
import { saveHardwareSettings } from '../../store/hardwareStore';
import { buildTestReceiptPrintData } from '../../store/receiptDataBuilder';
import { Language, Organization } from '../../types/erp';
import {
  CutMode,
  HardwareSettings,
  NativeHardwareCapabilities,
  NativePrinterConnectionCheck,
  NativePrinterInfo,
  PrintDensity,
  PrinterPaperWidth,
  ReceiptBarcodeFormat,
} from '../../types/hardware';
import { ReceiptPreview } from './ReceiptPreview';

interface PrinterSettingsProps {
  language: Language;
  org: Organization | undefined;
  branding: PharmacyBranding;
  settings: HardwareSettings;
  onSaveSettings: (next: HardwareSettings) => void;
}

export function PrinterSettings({
  language,
  org,
  branding,
  settings,
  onSaveSettings,
}: PrinterSettingsProps) {
  const isAr = language === 'ar';
  const isNative = isNativeTauriRuntime();

  const [draft, setDraft] = useState(settings.printer);
  const [printers, setPrinters] = useState<NativePrinterInfo[]>([]);
  const [discovering, setDiscovering] = useState(false);
  const [capabilities, setCapabilities] = useState<NativeHardwareCapabilities | null>(null);
  const [connResult, setConnResult] = useState<NativePrinterConnectionCheck | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [testingPrint, setTestingPrint] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  useEffect(() => {
    setDraft(settings.printer);
  }, [settings.printer]);

  const discoverPrinters = useCallback(async () => {
    setDiscovering(true);
    setStatusMsg(null);
    try {
      const cap = await nativeGetHardwareCapabilities();
      if (cap.ok) setCapabilities(cap.data);

      const res = await nativeListPrintersDetailed();
      if (!res.ok) {
        setPrinters([]);
        setStatusMsg({
          ok: false,
          text: isAr
            ? 'وضع معاينة الويب: اكتشاف طابعات Windows عبر Spooler متاح داخل تطبيق سطح المكتب Windows Tauri.'
            : 'Web Preview: Windows Spooler printer discovery runs inside the Windows Desktop Tauri app.',
        });
      } else {
        setPrinters(res.data);
        setStatusMsg({
          ok: true,
          text: isAr
            ? `تم اكتشاف ${res.data.length} طابعة مثبتة في Windows.`
            : `Discovered ${res.data.length} installed Windows printer(s).`,
        });
      }
    } finally {
      setDiscovering(false);
    }
  }, [isAr]);

  useEffect(() => {
    if (isNative) {
      void discoverPrinters();
    }
  }, [isNative, discoverPrinters]);

  const previewData = useMemo(
    () =>
      buildTestReceiptPrintData({
        org,
        branding,
        printerConfig: draft,
        language,
      }),
    [org, branding, draft, language],
  );

  const handleSave = () => {
    const saved = saveHardwareSettings({ ...settings, printer: draft });
    onSaveSettings(saved);
    setStatusMsg({
      ok: true,
      text: isAr
        ? 'تم حفظ إعدادات طابعة الإيصالات بنجاح.'
        : 'Receipt printer settings saved.',
    });
  };

  const handleTestConnection = async () => {
    if (!draft.printerName.trim()) {
      setStatusMsg({
        ok: false,
        text: isAr
          ? 'اختر أو اكتب اسم الطابعة أولاً قبل فحص الاتصال.'
          : 'Select or enter a printer name before testing the connection.',
      });
      return;
    }
    setTestingConn(true);
    setConnResult(null);
    try {
      const res = await nativeTestPrinterConnection(draft.printerName.trim());
      if (!res.ok) {
        setStatusMsg({
          ok: false,
          text: isAr
            ? 'فحص Windows Spooler المباشر متاح فقط داخل تطبيق سطح المكتب Windows.'
            : 'Direct Windows Spooler connection testing is available inside the Windows Desktop app.',
        });
      } else {
        setConnResult(res.data);
        setStatusMsg({
          ok: res.data.found && res.data.isOnline,
          text: res.data.guidance,
        });
      }
    } finally {
      setTestingConn(false);
    }
  };

  const handlePrintTestReceipt = async () => {
    setTestingPrint(true);
    setStatusMsg(null);
    try {
      const res = await dispatchThermalReceiptPrint(previewData, draft);
      setStatusMsg({
        ok: res.ok,
        text: isAr ? res.messageAr : res.messageEn,
      });
    } finally {
      setTestingPrint(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      <div className="xl:col-span-7 space-y-4">
        {/* Printer Discovery & Selection */}
        <section className="surface-panel rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold flex items-center gap-2">
                <Printer className="w-4 h-4 text-[var(--accent)]" />
                {isAr ? 'طابعة الإيصالات الحرارية (Xprinter XP-851 · 80mm)' : 'Thermal Receipt Printer (Xprinter XP-851 · 80mm)'}
              </h3>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                {isAr
                  ? 'ترسل الأوامر الحرارية ESC/POS كصورة نقطية أحادية اللون لضمان اتصال الحروف العربية ودعم RTL بدقة.'
                  : 'Transmits Arabic RTL receipts as 1-bit monochrome raster bitmaps over Windows Print Spooler (RAW ESC/POS).'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void discoverPrinters()}
              disabled={discovering}
              className="h-8 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${discovering ? 'animate-spin' : ''}`} />
              {isAr ? 'اكتشاف الطابعات' : 'Detect Printers'}
            </button>
          </div>

          {!isNative && (
            <div className="rounded-md border border-[#D97706]/35 bg-[#D97706]/10 px-3 py-2 text-xs text-[var(--text-primary)] flex items-start gap-2">
              <WifiOff className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
              <span>
                {isAr
                  ? 'أنت في وضع معاينة الويب. يمكنك ضبط وحفظ الإعدادات ومعاينة الإيصال العربي بالكامل هنا؛ أما الطباعة الفعلية عبر Windows Spooler فتعمل داخل تطبيق Windows Desktop المثبت (Tauri).'
                  : 'Running in Web Preview. You can configure settings and preview the Arabic receipt here; live Windows Spooler RAW ESC/POS printing runs inside the installed Windows Desktop app.'}
              </span>
            </div>
          )}

          {capabilities && (
            <div className="text-[11px] font-mono text-[var(--text-muted)] bg-[var(--surface-subtle)] border border-[var(--border-hairline)] rounded px-3 py-2" dir="ltr">
              Transport: {capabilities.printerTransport} · Raster ESC/POS: {capabilities.escposRasterSupported ? 'YES' : 'NO'} · Raw Input Device ID: {capabilities.rawInputDeviceIdAvailable ? 'YES' : 'NO (HID Timing Fallback)'}
            </div>
          )}

          {/* Discovered Windows printers list */}
          {printers.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-[var(--text-secondary)]">
                {isAr ? 'الطابعات المكتشفة في Windows:' : 'Installed Windows Printers:'}
              </div>
              <div className="divide-y divide-[var(--border-hairline)] border border-[var(--border-hairline)] rounded-md overflow-hidden">
                {printers.map((pr) => {
                  const selected = draft.printerName.toLowerCase() === pr.name.toLowerCase();
                  return (
                    <button
                      key={pr.name}
                      type="button"
                      onClick={() => setDraft((prev) => ({ ...prev, printerName: pr.name }))}
                      className={`w-full px-3 py-2.5 text-start flex items-center justify-between gap-2 text-xs cursor-pointer transition-colors ${
                        selected ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--surface-subtle)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-semibold flex items-center gap-1.5" dir="ltr">
                          {pr.isUsb && <Usb className="w-3.5 h-3.5 text-[var(--accent)]" />}
                          <span className="truncate">{pr.name}</span>
                          {pr.isDefault && (
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--surface)] border border-[var(--border-hairline)]">
                              Default
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-[var(--text-muted)] truncate" dir="ltr">
                          {pr.portName} · {pr.driverName}
                        </div>
                      </div>
                      <span
                        className={`text-[11px] font-semibold shrink-0 ${
                          pr.isOnline ? 'text-[#16A34A]' : 'text-[#DC2626]'
                        }`}
                      >
                        {pr.isOnline ? (isAr ? 'متصلة' : 'Online') : pr.status}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Manual printer name input */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="space-y-1 sm:col-span-2">
              <span className="font-semibold">{isAr ? 'اسم طابعة الإيصالات الافتراضية (Windows Queue)' : 'Default Receipt Printer Name (Windows Queue)'}</span>
              <input
                value={draft.printerName}
                onChange={(e) => setDraft((prev) => ({ ...prev, printerName: e.target.value }))}
                placeholder="XP-851"
                className="w-full h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono"
                dir="ltr"
              />
            </label>

            <label className="space-y-1">
              <span className="font-semibold">{isAr ? 'عرض الورق' : 'Paper Width'}</span>
              <select
                value={draft.paperWidthMm}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    paperWidthMm: Number(e.target.value) === 58 ? 58 : (80 as PrinterPaperWidth),
                  }))
                }
                className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)]"
              >
                <option value={80}>{isAr ? '80 مم (Xprinter XP-851 قياسي · 576 نقطة)' : '80mm (XP-851 Standard · 576 dots)'}</option>
                <option value={58}>{isAr ? '58 مم (طابعات مدمجة · 384 نقطة)' : '58mm (Compact · 384 dots)'}</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="font-semibold">{isAr ? 'عدد النسخ' : 'Receipt Copies'}</span>
              <input
                type="number"
                min={1}
                max={5}
                value={draft.copies}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    copies: Math.max(1, Math.min(5, Number(e.target.value) || 1)),
                  }))
                }
                className="w-full h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono"
                dir="ltr"
              />
            </label>

            <label className="space-y-1">
              <span className="font-semibold">{isAr ? 'كثافة الطباعة' : 'Print Density'}</span>
              <select
                value={draft.density}
                onChange={(e) => setDraft((prev) => ({ ...prev, density: e.target.value as PrintDensity }))}
                className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)]"
              >
                <option value="light">{isAr ? 'خفيفة' : 'Light'}</option>
                <option value="normal">{isAr ? 'عادية (افتراضي متوافق)' : 'Normal (Default Compatible)'}</option>
                <option value="dark">{isAr ? 'داكنة' : 'Dark'}</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="font-semibold">{isAr ? 'سلوك قص الورق' : 'Cutting Behavior'}</span>
              <select
                value={draft.cutMode}
                onChange={(e) => setDraft((prev) => ({ ...prev, cutMode: e.target.value as CutMode }))}
                className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)]"
              >
                <option value="partial">{isAr ? 'قص جزئي (Partial Cut)' : 'Partial Cut'}</option>
                <option value="full">{isAr ? 'قص كامل (Full Cut)' : 'Full Cut'}</option>
                <option value="none">{isAr ? 'بدون قص (Fallback آمن)' : 'No Cut (Safe Fallback)'}</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="font-semibold">{isAr ? 'نوع رمز الفاتورة' : 'Invoice Barcode Format'}</span>
              <select
                value={draft.barcodeFormat}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, barcodeFormat: e.target.value as ReceiptBarcodeFormat }))
                }
                className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)]"
              >
                <option value="qr">{isAr ? 'رمز QR (موصى به للمرتجعات)' : 'QR Code (Recommended)'}</option>
                <option value="code39">{isAr ? 'باركود خطي Code-39' : 'Linear Code-39'}</option>
                <option value="both">{isAr ? 'QR + باركود معاً' : 'Both QR & Code-39'}</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="font-semibold">{isAr ? 'نمط الأرقام' : 'Digit Style'}</span>
              <select
                value={draft.numberLocale}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    numberLocale: e.target.value === 'arabic' ? 'arabic' : 'latin',
                  }))
                }
                className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)]"
              >
                <option value="latin">{isAr ? 'أرقام قياسية (0123456789)' : 'Latin Digits (0123456789)'}</option>
                <option value="arabic">{isAr ? 'أرقام عربية هندية (٠١٢٣٤٥٦٧٨٩)' : 'Arabic-Indic Digits (٠١٢٣٤٥٦٧٨٩)'}</option>
              </select>
            </label>
          </div>

          {/* Toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-[var(--border-hairline)] text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.autoPrint}
                onChange={(e) => setDraft((prev) => ({ ...prev, autoPrint: e.target.checked }))}
              />
              <span className="font-medium">
                {isAr ? 'الطباعة التلقائية بعد إتمام الدفع' : 'Auto-print after payment'}
              </span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.manualPrintEnabled}
                onChange={(e) => setDraft((prev) => ({ ...prev, manualPrintEnabled: e.target.checked }))}
              />
              <span className="font-medium">
                {isAr ? 'تفعيل زر الطباعة اليدوية' : 'Enable manual print button'}
              </span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.showLogo}
                onChange={(e) => setDraft((prev) => ({ ...prev, showLogo: e.target.checked }))}
              />
              <span className="font-medium">
                {isAr ? 'طباعة شعار المؤسسة في الترويسة' : 'Print pharmacy logo'}
              </span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.openCashDrawer}
                onChange={(e) => setDraft((prev) => ({ ...prev, openCashDrawer: e.target.checked }))}
              />
              <span className="font-medium text-[#D97706]">
                {isAr ? 'فتح درج النقد (عند توصيل درج RJ11)' : 'Pulse cash drawer (RJ11)'}
              </span>
            </label>
          </div>
        </section>

        {/* Organization Receipt Header & Policy */}
        <section className="surface-panel rounded-lg p-5 space-y-3 text-xs">
          <h4 className="text-sm font-bold">
            {isAr ? 'بيانات الصيدلية في الإيصال وسياسة الإرجاع' : 'Pharmacy Receipt Header & Return Policy'}
          </h4>
          <p className="text-[var(--text-muted)]">
            {isAr
              ? 'اسم الصيدلية والشعار يُقرآن تلقائياً من إعدادات المؤسسة. أضف العنوان ورقم الهاتف وسياسة الإرجاع هنا.'
              : 'Pharmacy name and logo come from Organization Branding. Configure address, phone, and policy here.'}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="font-semibold">{isAr ? 'عنوان الصيدلية' : 'Pharmacy Address'}</span>
              <input
                value={draft.pharmacyAddress}
                onChange={(e) => setDraft((prev) => ({ ...prev, pharmacyAddress: e.target.value }))}
                placeholder={isAr ? 'الخرطوم - شارع الستين' : 'Street / District / City'}
                className="w-full h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface)]"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold">{isAr ? 'هاتف الصيدلية' : 'Pharmacy Phone'}</span>
              <input
                value={draft.pharmacyPhone}
                onChange={(e) => setDraft((prev) => ({ ...prev, pharmacyPhone: e.target.value }))}
                placeholder="0912345678"
                className="w-full h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono"
                dir="ltr"
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="font-semibold">{isAr ? 'سياسة الإرجاع والاستبدال (عربي)' : 'Return Policy (Arabic)'}</span>
              <textarea
                rows={2}
                value={draft.returnPolicyAr}
                onChange={(e) => setDraft((prev) => ({ ...prev, returnPolicyAr: e.target.value }))}
                className="w-full px-3 py-2 rounded border border-[var(--border-hairline)] bg-[var(--surface)]"
              />
            </label>
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={handleSave}
              className="h-9 px-4 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white dark:text-[#0B1117] font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              {isAr ? 'حفظ الإعدادات' : 'Save Settings'}
            </button>
            <button
              type="button"
              disabled={testingConn}
              onClick={() => void handleTestConnection()}
              className="h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {isAr ? 'فحص اتصال الطابعة' : 'Test Connection'}
            </button>
            <button
              type="button"
              disabled={testingPrint}
              onClick={() => void handlePrintTestReceipt()}
              className="h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Printer className="w-3.5 h-3.5" />
              {isAr ? 'طباعة إيصال اختبار' : 'Print Test Receipt'}
            </button>
          </div>

          {statusMsg && (
            <div
              className={`rounded-md border px-3 py-2 text-xs flex items-start gap-2 ${
                statusMsg.ok
                  ? 'border-[#16A34A]/35 bg-[#16A34A]/10 text-[#15803D] dark:text-[#4ADE80]'
                  : 'border-[#DC2626]/35 bg-[#DC2626]/10 text-[#B91C1C] dark:text-[#F87171]'
              }`}
            >
              {statusMsg.ok ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" /> : <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />}
              <span>{statusMsg.text}</span>
            </div>
          )}

          {connResult && connResult.found && (
            <div className="text-[11px] font-mono bg-[var(--surface-subtle)] border border-[var(--border-hairline)] rounded px-3 py-2 space-y-0.5" dir="ltr">
              <div>Queue: {connResult.printerName}</div>
              <div>Port: {connResult.portName} · Driver: {connResult.driverName}</div>
              <div>Status: {connResult.status} · Online: {connResult.isOnline ? 'YES' : 'NO'}</div>
            </div>
          )}
        </section>

        {/* Practical Windows Setup Guide */}
        <section className="surface-panel rounded-lg overflow-hidden">
          <button
            type="button"
            onClick={() => setGuideOpen((v) => !v)}
            className="w-full px-5 py-3 flex items-center justify-between text-xs font-bold cursor-pointer bg-[var(--surface-subtle)]"
          >
            <span className="flex items-center gap-2">
              <HelpCircle className="w-4 h-4 text-[var(--accent)]" />
              {isAr ? 'دليل توصيل وإعداد طابعة Xprinter XP-851 على Windows' : 'Xprinter XP-851 Windows Setup & Troubleshooting Guide'}
            </span>
            {guideOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
          {guideOpen && (
            <div className="p-5 text-xs text-[var(--text-secondary)] space-y-2 leading-relaxed">
              <ol className="list-decimal ps-5 space-y-1.5">
                <li>{isAr ? 'وصّل طابعة Xprinter XP-851 بالكهرباء ثم بالكمبيوتر عبر كابل USB، وتأكد من تركيب رول ورق حراري بعرض 80 مم.' : 'Connect XP-851 power and USB cable, and load an 80mm thermal paper roll.'}</li>
                <li>{isAr ? 'يتطلب نظام Windows تعريف الطابعة (Driver) الرسمي لـ Xprinter XP-851 أو تعريف POS-80 المتوافق لإنشاء قائمة انتظار Windows Spooler.' : 'Install the official Xprinter XP-851 (or compatible POS-80) Windows driver so Windows exposes a Print Spooler queue.'}</li>
                <li>{isAr ? 'افتح إعدادات Windows ← الطابعات والماسحات الضوئية، وتأكد من ظهور الطابعة بحالة Ready/Online.' : 'Verify the printer appears as Online/Ready in Windows Printers & Scanners.'}</li>
                <li>{isAr ? 'اضغط "اكتشاف الطابعات" أعلاه، واختر طابعة XP-851، ثم اضبط العرض على 80 مم واحفظ الإعدادات.' : 'Click Detect Printers above, select XP-851, confirm 80mm width, and click Save Settings.'}</li>
                <li>{isAr ? 'اضغط "طباعة إيصال اختبار" وتحقق من وضوح الحروف العربية المتصلة ورمز QR والقص.' : 'Click Print Test Receipt and verify Arabic joining, mixed English text, QR code, and paper cut.'}</li>
                <li>{isAr ? 'إذا كانت الطابعة لا تدعم القص التلقائي، غيّر سلوك القص إلى "بدون قص".' : 'If your unit lacks an auto-cutter, switch Cutting Behavior to No Cut.'}</li>
              </ol>
            </div>
          )}
        </section>
      </div>

      {/* Live 80mm / 58mm Preview */}
      <div className="xl:col-span-5 space-y-2">
        <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-secondary)] px-1">
          <span>{isAr ? `معاينة الإيصال الحراري (${draft.paperWidthMm} مم)` : `Thermal Receipt Preview (${draft.paperWidthMm}mm)`}</span>
          <span className="font-mono text-[11px]" dir="ltr">
            {draft.paperWidthMm === 80 ? '576px · 72B/row' : '384px · 48B/row'}
          </span>
        </div>
        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-4 overflow-auto">
          <ReceiptPreview data={previewData} />
        </div>
      </div>
    </div>
  );
}
