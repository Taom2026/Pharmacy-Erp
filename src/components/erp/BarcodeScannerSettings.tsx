import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Barcode,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  Save,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import {
  lookupProductByBarcode,
  playScannerBeep,
  ScannerKeystrokeDetector,
} from '../../store/barcodeLookup';
import { saveHardwareSettings } from '../../store/hardwareStore';
import { Language, Product } from '../../types/erp';
import { HardwareSettings, ScannerSuffixMode } from '../../types/hardware';

interface BarcodeScannerSettingsProps {
  language: Language;
  products: Product[];
  settings: HardwareSettings;
  onSaveSettings: (next: HardwareSettings) => void;
}

interface TestLogEntry {
  barcode: string;
  method: string;
  durationMs: number;
  avgInterCharMs: number;
  matchStatus: string;
  matchName: string;
  ok: boolean;
  timestamp: string;
}

export function BarcodeScannerSettings({
  language,
  products,
  settings,
  onSaveSettings,
}: BarcodeScannerSettingsProps) {
  const isAr = language === 'ar';
  const [draft, setDraft] = useState(settings.scanner);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [testListening, setTestListening] = useState(false);
  const [testManualInput, setTestManualInput] = useState('');
  const [testLogs, setTestLogs] = useState<TestLogEntry[]>([]);
  const [rejectedNote, setRejectedNote] = useState<string | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);

  const detectorRef = useRef(new ScannerKeystrokeDetector());
  const draftRef = useRef(draft);
  const productsRef = useRef(products);
  draftRef.current = draft;
  productsRef.current = products;

  useEffect(() => {
    setDraft(settings.scanner);
  }, [settings.scanner]);

  const recordLookup = (
    barcode: string,
    method: string,
    durationMs: number,
    avgInterCharMs: number,
  ) => {
    const res = lookupProductByBarcode(productsRef.current, barcode);
    const ok = res.status === 'found';
    playScannerBeep(ok ? 'ok' : 'error', draftRef.current.soundEnabled);
    const entry: TestLogEntry = {
      barcode,
      method,
      durationMs,
      avgInterCharMs,
      matchStatus:
        res.status === 'found'
          ? isAr
            ? `متطابق (${res.matchedBy})`
            : `Matched (${res.matchedBy})`
          : res.status === 'duplicate'
            ? isAr
              ? `تعارض تكرار (${res.matches?.length ?? 2})`
              : `Duplicate (${res.matches?.length ?? 2})`
            : res.status === 'invalid'
              ? isAr
                ? 'باركود غير صالح'
                : 'Invalid'
              : isAr
                ? 'المنتج غير مسجل'
                : 'Not Registered',
      matchName: res.product
        ? isAr
          ? res.product.tradeNameAr
          : res.product.tradeNameEn
        : '—',
      ok,
      timestamp: new Date().toLocaleTimeString('en-US', { hour12: false }),
    };
    setTestLogs((prev) => [entry, ...prev].slice(0, 8));
    setRejectedNote(null);
    setDraft((prev) => ({
      ...prev,
      lastScannedBarcode: barcode,
      lastScannedAt: new Date().toISOString(),
    }));
  };

  useEffect(() => {
    if (!testListening) return;
    detectorRef.current.reset();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const outcome = detectorRef.current.feedKey(e.key, performance.now(), draftRef.current);
      if (outcome.kind === 'scan') {
        e.preventDefault();
        recordLookup(
          outcome.barcode,
          outcome.detectionMethod,
          outcome.durationMs,
          outcome.avgInterCharMs,
        );
      } else if (outcome.kind === 'rejected') {
        setRejectedNote(
          isAr
            ? `تم رفض الإدخال (${outcome.reason}) — المدة: ${Math.round(outcome.durationMs)}ms، متوسط الفاصل: ${Math.round(outcome.avgInterCharMs)}ms`
            : `Rejected (${outcome.reason}) — Duration: ${Math.round(outcome.durationMs)}ms, Avg gap: ${Math.round(outcome.avgInterCharMs)}ms`,
        );
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [testListening, isAr]);

  const handleSave = () => {
    const saved = saveHardwareSettings({ ...settings, scanner: draft });
    onSaveSettings(saved);
    setSavedMsg(
      isAr
        ? 'تم حفظ إعدادات قارئ الباركود بنجاح.'
        : 'Barcode scanner settings saved.',
    );
  };

  const catalogStats = useMemo(() => {
    const altCount = products.reduce((sum, p) => sum + (p.altBarcodes?.length ?? 0), 0);
    return { total: products.length, altCount };
  }, [products]);

  return (
    <div className="space-y-4">
      <section className="surface-panel rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Barcode className="w-4 h-4 text-[var(--accent)]" />
              {isAr ? 'قارئ الباركود الليزري USB (HID Keyboard Wedge)' : 'USB HID Handheld Laser Barcode Scanner'}
            </h3>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              {isAr
                ? 'يعمل مباشرة بدون برامج إضافية أو منافذ COM. يميز النظام بين مسح القارئ السريع والكتابة اليدوية العادية.'
                : 'Works out-of-the-box without COM ports or vendor apps. Distinguishes rapid scanner bursts from slow manual typing.'}
            </p>
          </div>
          <div className="text-[11px] font-mono bg-[var(--surface-subtle)] border border-[var(--border-hairline)] rounded px-2.5 py-1.5" dir="ltr">
            Products: {catalogStats.total} · Alt Barcodes: {catalogStats.altCount}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs bg-[var(--surface-subtle)] border border-[var(--border-hairline)] rounded-md p-3">
          <div>
            <div className="text-[var(--text-muted)]">{isAr ? 'حالة الكشف' : 'Detection Status'}</div>
            <div className="font-semibold text-[var(--accent)]">
              {isAr ? 'جاهز (HID Timing Burst)' : 'Ready (HID Timing Burst)'}
            </div>
          </div>
          <div>
            <div className="text-[var(--text-muted)]">{isAr ? 'آخر باركود ممسوح' : 'Last Scanned Barcode'}</div>
            <div className="font-mono font-semibold" dir="ltr">
              {draft.lastScannedBarcode ?? '—'}
            </div>
          </div>
          <div>
            <div className="text-[var(--text-muted)]">{isAr ? 'وقت آخر مسح' : 'Last Scan Timestamp'}</div>
            <div className="font-mono" dir="ltr">
              {draft.lastScannedAt ? draft.lastScannedAt.slice(0, 19).replace('T', ' ') : '—'}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          <label className="space-y-1">
            <span className="font-semibold">{isAr ? 'وضع الإدخال' : 'Input Mode'}</span>
            <select
              value={draft.inputMode}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  inputMode: e.target.value === 'raw_input_auto' ? 'raw_input_auto' : 'hid_wedge',
                }))
              }
              className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)]"
            >
              <option value="hid_wedge">{isAr ? 'HID Keyboard Wedge (موصى به)' : 'HID Keyboard Wedge (Recommended)'}</option>
              <option value="raw_input_auto">{isAr ? 'توقيت متقدم (عند غياب Raw Input)' : 'Adaptive Timing (No Raw Input)'}</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="font-semibold">{isAr ? 'اللاحقة (Suffix)' : 'Scanner Suffix'}</span>
            <select
              value={draft.suffix}
              onChange={(e) => setDraft((prev) => ({ ...prev, suffix: e.target.value as ScannerSuffixMode }))}
              className="w-full h-9 px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--surface)]"
            >
              <option value="Enter">Enter (Default)</option>
              <option value="Tab">Tab</option>
              <option value="Custom">{isAr ? 'مخصص' : 'Custom'}</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="font-semibold">{isAr ? 'البادئة الاختيارية (Prefix)' : 'Optional Prefix'}</span>
            <input
              value={draft.prefix}
              onChange={(e) => setDraft((prev) => ({ ...prev, prefix: e.target.value }))}
              placeholder={isAr ? 'اختياري (مثال: ]C1)' : 'Optional'}
              className="w-full h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono"
              dir="ltr"
            />
          </label>

          {draft.suffix === 'Custom' && (
            <label className="space-y-1">
              <span className="font-semibold">{isAr ? 'رمز اللاحقة المخصص' : 'Custom Suffix Key'}</span>
              <input
                value={draft.customSuffix}
                onChange={(e) => setDraft((prev) => ({ ...prev, customSuffix: e.target.value }))}
                placeholder=";"
                className="w-full h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono"
                dir="ltr"
              />
            </label>
          )}

          <label className="space-y-1">
            <span className="font-semibold">{isAr ? 'الحد الأدنى للطول' : 'Min Barcode Length'}</span>
            <input
              type="number"
              min={1}
              max={32}
              value={draft.minLength}
              onChange={(e) => setDraft((prev) => ({ ...prev, minLength: Math.max(1, Number(e.target.value) || 4) }))}
              className="w-full h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono"
              dir="ltr"
            />
          </label>

          <label className="space-y-1">
            <span className="font-semibold">{isAr ? 'الحد الأقصى للطول' : 'Max Barcode Length'}</span>
            <input
              type="number"
              min={8}
              max={128}
              value={draft.maxLength}
              onChange={(e) => setDraft((prev) => ({ ...prev, maxLength: Math.max(8, Number(e.target.value) || 64) }))}
              className="w-full h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono"
              dir="ltr"
            />
          </label>

          <label className="space-y-1">
            <span className="font-semibold">{isAr ? 'أقصى فاصل بين الأحرف (ms)' : 'Max Inter-Char Gap (ms)'}</span>
            <input
              type="number"
              min={15}
              max={150}
              value={draft.maxInterCharMs}
              onChange={(e) => setDraft((prev) => ({ ...prev, maxInterCharMs: Math.max(15, Number(e.target.value) || 45) }))}
              className="w-full h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono"
              dir="ltr"
            />
          </label>

          <label className="space-y-1">
            <span className="font-semibold">{isAr ? 'مهلة انتهاء المسح (ms)' : 'Input Timeout (ms)'}</span>
            <input
              type="number"
              min={40}
              max={1000}
              value={draft.inputTimeoutMs}
              onChange={(e) => setDraft((prev) => ({ ...prev, inputTimeoutMs: Math.max(40, Number(e.target.value) || 120) }))}
              className="w-full h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono"
              dir="ltr"
            />
          </label>

          <label className="space-y-1">
            <span className="font-semibold">{isAr ? 'منع المسح المكرر (ms)' : 'Duplicate Prevention (ms)'}</span>
            <input
              type="number"
              min={0}
              max={5000}
              value={draft.preventDuplicateMs}
              onChange={(e) => setDraft((prev) => ({ ...prev, preventDuplicateMs: Math.max(0, Number(e.target.value) || 0) }))}
              className="w-full h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono"
              dir="ltr"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-5 pt-2 border-t border-[var(--border-hairline)] text-xs">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.enabledByDefault}
              onChange={(e) => setDraft((prev) => ({ ...prev, enabledByDefault: e.target.checked }))}
            />
            <span className="font-medium">{isAr ? 'تفعيل قارئ الباركود تلقائياً في الكاشير' : 'Enable scanner mode by default in POS'}</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.soundEnabled}
              onChange={(e) => setDraft((prev) => ({ ...prev, soundEnabled: e.target.checked }))}
            />
            <span className="font-medium flex items-center gap-1">
              {draft.soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              {isAr ? 'صوت التنبيه عند المسح' : 'Scan confirmation sound'}
            </span>
          </label>
          <button
            type="button"
            onClick={() => playScannerBeep('ok', true)}
            className="h-7 px-2.5 rounded border border-[var(--border-hairline)] text-[11px] cursor-pointer"
          >
            {isAr ? 'تجربة الصوت' : 'Test Beep'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleSave}
            className="h-9 px-4 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white dark:text-[#0B1117] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            {isAr ? 'حفظ إعدادات القارئ' : 'Save Scanner Settings'}
          </button>
          {savedMsg && <span className="text-xs font-medium text-[#16A34A]">{savedMsg}</span>}
        </div>
      </section>

      {/* Interactive Scanner Test Area */}
      <section className="surface-panel rounded-lg p-5 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-bold">{isAr ? 'منطقة اختبار قارئ الباركود' : 'Scanner Test Area'}</h4>
            <p className="text-[var(--text-muted)]">
              {isAr
                ? 'اضغط "بدء الاستماع للاختبار" ثم امسح باركود منتج، أو جرب البحث اليدوي بالأسفل.'
                : 'Click Start Test Listener and scan a barcode, or test a barcode lookup manually below.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setTestListening((v) => !v)}
            className={`h-9 px-3.5 rounded-md font-semibold cursor-pointer border ${
              testListening
                ? 'bg-[#16A34A] text-white border-[#16A34A]'
                : 'border-[var(--border-hairline)] bg-[var(--surface-subtle)]'
            }`}
          >
            {testListening
              ? isAr
                ? 'جارٍ الاستماع — اضغط للإيقاف'
                : 'Listening — Click to Stop'
              : isAr
                ? 'بدء الاستماع للاختبار'
                : 'Start Test Listener'}
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!testManualInput.trim()) return;
            recordLookup(testManualInput.trim(), 'manual_test_lookup', 0, 0);
            setTestManualInput('');
          }}
          className="flex gap-2"
        >
          <input
            value={testManualInput}
            onChange={(e) => setTestManualInput(e.target.value)}
            placeholder={isAr ? 'أو أدخل باركود يدوياً للتحقق من المطابقة...' : 'Or enter a barcode manually to verify lookup...'}
            className="flex-1 h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface)] font-mono"
            dir="ltr"
          />
          <button
            type="submit"
            className="h-9 px-3 rounded border border-[var(--border-hairline)] bg-[var(--surface-subtle)] font-medium cursor-pointer"
          >
            {isAr ? 'فحص المطابقة' : 'Test Lookup'}
          </button>
        </form>

        {rejectedNote && (
          <div className="rounded border border-[#D97706]/35 bg-[#D97706]/10 px-3 py-2 text-[11px]">
            {rejectedNote}
          </div>
        )}

        <div className="border border-[var(--border-hairline)] rounded overflow-x-auto">
          {testLogs.length === 0 ? (
            <div className="p-4 text-center text-[var(--text-muted)]">
              {isAr ? 'لا توجد قراءات مسجّلة بعد.' : 'No test scans recorded yet.'}
            </div>
          ) : (
            <table className="w-full text-xs border-collapse">
              <thead className="bg-[var(--surface-subtle)] border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                <tr>
                  <th className="py-2 px-3 text-start">{isAr ? 'الباركود' : 'Barcode'}</th>
                  <th className="py-2 px-3 text-start">{isAr ? 'طريقة الكشف' : 'Method'}</th>
                  <th className="py-2 px-3 text-end">{isAr ? 'المدة' : 'Duration'}</th>
                  <th className="py-2 px-3 text-start">{isAr ? 'الصنف المطابق' : 'Product'}</th>
                  <th className="py-2 px-3 text-start">{isAr ? 'النتيجة' : 'Result'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {testLogs.map((log, i) => (
                  <tr key={i}>
                    <td className="py-2 px-3 font-mono font-semibold" dir="ltr">{log.barcode}</td>
                    <td className="py-2 px-3 font-mono text-[11px]" dir="ltr">{log.method}</td>
                    <td className="py-2 px-3 font-mono text-end tabular-nums" dir="ltr">{log.durationMs} ms</td>
                    <td className="py-2 px-3">{log.matchName}</td>
                    <td className="py-2 px-3">
                      <span className={`inline-flex items-center gap-1 font-semibold ${log.ok ? 'text-[#16A34A]' : 'text-[#DC2626]'}`}>
                        {log.ok ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                        {log.matchStatus}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Practical HID Scanner Setup Guide */}
      <section className="surface-panel rounded-lg overflow-hidden">
        <button
          type="button"
          onClick={() => setGuideOpen((v) => !v)}
          className="w-full px-5 py-3 flex items-center justify-between text-xs font-bold cursor-pointer bg-[var(--surface-subtle)]"
        >
          <span className="flex items-center gap-2">
            <HelpCircle className="w-4 h-4 text-[var(--accent)]" />
            {isAr ? 'دليل توصيل واختبار قارئ الباركود USB (HID)' : 'USB HID Barcode Scanner Setup & Test Guide'}
          </span>
          {guideOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>
        {guideOpen && (
          <div className="p-5 text-xs text-[var(--text-secondary)] space-y-2 leading-relaxed">
            <ol className="list-decimal ps-5 space-y-1.5">
              <li>{isAr ? 'وصّل القارئ بمنفذ USB؛ سيتعرف عليه Windows تلقائياً كلوحة مفاتيح (HID Keyboard) بدون تعريفات أو COM Ports.' : 'Plug the scanner into USB; Windows automatically detects it as an HID keyboard with no COM port or driver needed.'}</li>
              <li>{isAr ? 'تأكد أن إعداد القارئ يضيف مفتاح Enter في نهاية كل مسحة (الإعداد الافتراضي في معظم القارئات).' : 'Ensure the scanner appends Enter after each barcode (default on almost all USB laser scanners).'}</li>
              <li>{isAr ? 'ملاحظة: يعتمد كشف المسح على التوقيت السريع بين الأحرف (Inter-Character Timing) ولا يضمن تحديد هوية الجهاز الفيزيائي منفرداً.' : 'Note: Detection relies on rapid inter-character burst timing and does not guarantee physical USB device identity.'}</li>
              <li>{isAr ? 'في شاشة الكاشير فعّل زر "تفعيل قارئ الباركود"، ثم امسح أي دواء؛ سيزيد العدد بمقدار 1 عند تكرار المسح.' : 'In POS, toggle Enable Barcode Scanner on and scan an item; repeated scans increment quantity by exactly 1.'}</li>
              <li>{isAr ? 'الكتابة اليدوية البطيئة داخل حقول البحث والعملاء والمبالغ لن تُعامل كمسح باركود.' : 'Normal manual typing in search, customer, discount, or payment inputs will not trigger scanner handling.'}</li>
            </ol>
          </div>
        )}
      </section>
    </div>
  );
}
