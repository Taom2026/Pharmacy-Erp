import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { lookupProductByBarcode, ScannerKeystrokeDetector } from './barcodeLookup';
import { DEFAULT_BRANDING } from './brandingStore';
import { DEFAULT_PRINTER_CONFIG, DEFAULT_SCANNER_CONFIG } from './hardwareStore';
import {
  buildReceiptPrintData,
  buildReturnRefCode,
  buildSafeInvoiceQrPayload,
  DEVELOPER_NAME_AR,
  DEVELOPER_PHONE_LINE_AR,
  localizeDigits,
  WISH_LINE_AR,
} from './receiptDataBuilder';
import { Product, SaleInvoice } from '../types/erp';
import { encodeQrMatrix } from '../utils/qrCode';

const SAMPLE_PRODUCTS: Product[] = [
  {
    id: 'p1',
    orgId: 'org1',
    sku: 'PARA-500',
    tradeNameAr: 'باراسيتامول 500 مجم',
    tradeNameEn: 'Paracetamol 500mg',
    genericName: 'Paracetamol',
    category: 'Analgesic',
    unit: 'Box',
    barcode: '6291041500011',
    altBarcodes: ['8901234567890'],
    internalCode: 'INT-101',
    packageUnits: [
      { name: 'Carton 10x', barcode: '6291041509999', multiplier: 10, salePriceMinor: 1400000 },
    ],
    salePriceMinor: 150000,
    costPriceMinor: 100000,
    reorderLevel: 5,
    requiresRx: false,
    version: 1,
  },
  {
    id: 'p2',
    orgId: 'org1',
    sku: 'AMOX-1G',
    tradeNameAr: 'أموكسيسيلين 1 جم',
    tradeNameEn: 'Amoxicillin 1g',
    genericName: 'Amoxicillin',
    category: 'Antibiotic',
    unit: 'Pack',
    barcode: '6291041500028',
    salePriceMinor: 650000,
    costPriceMinor: 450000,
    reorderLevel: 3,
    requiresRx: true,
    version: 1,
  },
  {
    id: 'p3',
    orgId: 'org1',
    sku: 'DUP-TEST',
    tradeNameAr: 'صنف مكرر',
    tradeNameEn: 'Duplicate Item',
    genericName: 'Test',
    category: 'General',
    unit: 'Box',
    barcode: '9990001112223',
    salePriceMinor: 10000,
    costPriceMinor: 5000,
    reorderLevel: 1,
    requiresRx: false,
    version: 1,
  },
  {
    id: 'p4',
    orgId: 'org1',
    sku: 'DUP-TEST-2',
    tradeNameAr: 'صنف مكرر 2',
    tradeNameEn: 'Duplicate Item 2',
    genericName: 'Test',
    category: 'General',
    unit: 'Box',
    barcode: '9990001112223',
    salePriceMinor: 20000,
    costPriceMinor: 10000,
    reorderLevel: 1,
    requiresRx: false,
    version: 1,
  },
];

describe('USB HID Barcode Scanner Timing Detector', () => {
  const feedString = (
    detector: ScannerKeystrokeDetector,
    text: string,
    startMs: number,
    stepMs: number,
    suffix = 'Enter',
    cfg = DEFAULT_SCANNER_CONFIG,
  ) => {
    let t = startMs;
    for (const ch of text) {
      const out = detector.feedKey(ch, t, cfg);
      assert.equal(out.kind, 'buffering');
      t += stepMs;
    }
    return detector.feedKey(suffix, t, cfg);
  };

  it('accepts rapid laser scanner burst ending with Enter', () => {
    const det = new ScannerKeystrokeDetector();
    const out = feedString(det, '6291041500011', 1000, 8);
    assert.equal(out.kind, 'scan');
    if (out.kind === 'scan') {
      assert.equal(out.barcode, '6291041500011');
      assert.equal(out.detectionMethod, 'hid_timing_burst');
      assert.ok(out.durationMs <= DEFAULT_SCANNER_CONFIG.maxTotalDurationMs);
    }
  });

  it('rejects normal manual human keyboard typing', () => {
    const det = new ScannerKeystrokeDetector();
    // 100ms per key is human typing, well above 45ms inter-char threshold
    const out = feedString(det, '6291041500011', 1000, 100);
    assert.equal(out.kind, 'rejected');
    if (out.kind === 'rejected') {
      assert.equal(out.reason, 'manual_typing');
    }
  });

  it('suppresses duplicate immediate scans inside preventDuplicateMs window', () => {
    const det = new ScannerKeystrokeDetector();
    const first = feedString(det, '6291041500011', 1000, 8);
    assert.equal(first.kind, 'scan');
    const second = feedString(det, '6291041500011', 1180, 8);
    assert.equal(second.kind, 'rejected');
    if (second.kind === 'rejected') {
      assert.equal(second.reason, 'duplicate_suppressed');
    }
    // After window elapses, repeated scan succeeds (so qty increments by 1)
    const third = feedString(det, '6291041500011', 1500, 8);
    assert.equal(third.kind, 'scan');
  });

  it('resets stale buffer after inputTimeoutMs', () => {
    const det = new ScannerKeystrokeDetector();
    det.feedKey('6', 1000, DEFAULT_SCANNER_CONFIG);
    det.feedKey('2', 1008, DEFAULT_SCANNER_CONFIG);
    // Pause longer than 120ms timeout then hit Enter
    const out = det.feedKey('Enter', 1500, DEFAULT_SCANNER_CONFIG);
    assert.equal(out.kind, 'rejected');
    if (out.kind === 'rejected') {
      assert.equal(out.reason, 'timeout_reset');
    }
  });

  it('supports configurable prefix and Tab suffix', () => {
    const det = new ScannerKeystrokeDetector();
    const cfg = { ...DEFAULT_SCANNER_CONFIG, prefix: ']C1', suffix: 'Tab' as const };
    const missing = feedString(det, '6291041500011', 2000, 8, 'Tab', cfg);
    assert.equal(missing.kind, 'rejected');
    if (missing.kind === 'rejected') {
      assert.equal(missing.reason, 'missing_prefix');
    }
    const valid = feedString(det, ']C16291041500011', 3000, 8, 'Tab', cfg);
    assert.equal(valid.kind, 'scan');
    if (valid.kind === 'scan') {
      assert.equal(valid.barcode, '6291041500011');
      assert.equal(valid.detectionMethod, 'prefix_suffix_match');
    }
  });

  it('rejects barcodes shorter than minLength', () => {
    const det = new ScannerKeystrokeDetector();
    const out = feedString(det, '12', 4000, 5);
    assert.equal(out.kind, 'rejected');
    if (out.kind === 'rejected') {
      assert.equal(out.reason, 'invalid_length');
    }
  });
});

describe('Product Barcode Lookup Service', () => {
  it('matches main barcode, alt barcode, package unit, internal code, and SKU', () => {
    const main = lookupProductByBarcode(SAMPLE_PRODUCTS, '6291041500011');
    assert.equal(main.status, 'found');
    assert.equal(main.matchedBy, 'barcode');

    const alt = lookupProductByBarcode(SAMPLE_PRODUCTS, '8901234567890');
    assert.equal(alt.status, 'found');
    assert.equal(alt.matchedBy, 'alt_barcode');

    const unit = lookupProductByBarcode(SAMPLE_PRODUCTS, '6291041509999');
    assert.equal(unit.status, 'found');
    assert.equal(unit.matchedBy, 'package_unit');
    assert.equal(unit.matchedUnit?.multiplier, 10);

    const internal = lookupProductByBarcode(SAMPLE_PRODUCTS, 'INT-101');
    assert.equal(internal.status, 'found');
    assert.equal(internal.matchedBy, 'internal_code');

    const sku = lookupProductByBarcode(SAMPLE_PRODUCTS, 'AMOX-1G');
    assert.equal(sku.status, 'found');
    assert.equal(sku.matchedBy, 'sku');
  });

  it('reports unknown, duplicate conflicts, and invalid control characters', () => {
    assert.equal(lookupProductByBarcode(SAMPLE_PRODUCTS, '0000000000000').status, 'not_found');
    const dup = lookupProductByBarcode(SAMPLE_PRODUCTS, '9990001112223');
    assert.equal(dup.status, 'duplicate');
    assert.equal(dup.matches?.length, 2);
    assert.equal(lookupProductByBarcode(SAMPLE_PRODUCTS, '123\x00456').status, 'invalid');
  });
});

describe('Receipt Data Builder & Required Footer', () => {
  const sampleContractInvoice: SaleInvoice = {
    id: 'inv-100',
    orgId: 'org1',
    branchId: 'b1',
    receiptNo: 'RCP-2026-00100',
    customerId: 'c1',
    customerName: 'أحمد محمد علي',
    paymentMethod: 'cash',
    invoiceType: 'medical_contract',
    subtotalMinor: 15000000, // 150,000.00 SDG
    discountMinor: 0,
    currency: 'SDG',
    totalMinor: 15000000,
    lines: [
      {
        productId: 'p1',
        productName: 'باراسيتامول 500 مجم - Paracetamol 500mg Tablets',
        batchId: 'bt1',
        lotNumber: 'L1',
        qty: 100,
        unitPriceMinor: 150000,
        unitCostMinor: 100000,
        lineTotalMinor: 15000000,
      },
    ],
    journalEntryId: 'je-1',
    contractSnapshot: {
      institutionId: 'inst-ssmo',
      institutionCode: 'SSMO',
      institutionNameAr: 'الهيئة السودانية للمواصفات والمقاييس',
      institutionNameEn: 'Sudanese Standards and Metrology Organization',
      contractNumber: 'SSMO-2026-01',
      ruleId: 'r1',
      ruleVersion: 1,
      beneficiaryCode: 'SENSITIVE-EMP-999',
      beneficiaryName: 'أحمد محمد علي',
      beneficiaryType: 'employee',
      relationship: null,
      prescriptionNo: 'RX-SECRET-777',
      originalSubtotalMinor: 15000000,
      appliedDiscountMinor: 0,
      eligibleInvoiceMinor: 15000000,
      coverageLimitMinor: 10000000,
      coveredAmountMinor: 10000000,
      excessAmountMinor: 5000000,
      appliedPatientRateBps: 2000,
      appliedInstitutionRateBps: 8000,
      contractualPatientMinor: 2000000,
      excessPatientMinor: 5000000,
      patientContributionMinor: 7000000,
      institutionContributionMinor: 8000000,
      actualPatientPaymentMinor: 7000000,
      patientPaymentMethod: 'cash',
      remainingPatientBalanceMinor: 0,
      overridden: false,
      status: 'finalized',
      finalizedAt: '2026-12-28T10:00:00.000Z',
      finalizedBy: 'cashier1',
    },
    createdBy: 'cashier1',
    createdAt: '2026-12-28T10:00:00.000Z',
  };

  it('preserves exact finalized financial values and contract split without recalculation', () => {
    const receipt = buildReceiptPrintData({
      invoice: sampleContractInvoice,
      org: {
        id: 'org1',
        nameAr: 'صيدلية الشفاء',
        nameEn: 'Al-Shifa Pharmacy',
        defaultCurrency: 'SDG',
        licenseTier: 'annual',
        maxBranches: 5,
        maxUsers: 20,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      branding: DEFAULT_BRANDING,
      printerConfig: { ...DEFAULT_PRINTER_CONFIG, pharmacyAddress: 'الخرطوم', pharmacyPhone: '0911111111' },
      language: 'ar',
    });

    assert.equal(receipt.pharmacyName, 'صيدلية الشفاء');
    assert.equal(receipt.finalTotalMinor, 15000000);
    assert.equal(receipt.patientPayableMinor, 7000000);
    assert.equal(receipt.contractSummary?.coveredAmountMinor, 10000000);
    assert.equal(receipt.contractSummary?.excessAmountMinor, 5000000);
    assert.equal(receipt.contractSummary?.institutionContributionMinor, 8000000);
    // Exact required Arabic footer lines
    assert.equal(receipt.wishLine, WISH_LINE_AR);
    assert.equal(receipt.developerName, DEVELOPER_NAME_AR);
    assert.equal(receipt.developerPhoneLine, DEVELOPER_PHONE_LINE_AR);
    assert.equal(receipt.developerName, 'شركة TOM لتطوير الأعمال');
    assert.equal(receipt.developerPhoneLine, 'رقم التواصل : 0121133424');
  });

  it('keeps sensitive customer PII out of the QR code payload', () => {
    const qr = buildSafeInvoiceQrPayload('RCP-2026-00100');
    assert.equal(qr, 'TOM-INV:RCP-2026-00100');
    assert.ok(!qr.includes('أحمد'));
    assert.ok(!qr.includes('SENSITIVE'));
    assert.ok(!qr.includes('RX-SECRET'));
    assert.equal(buildReturnRefCode('RCP-2026-00100'), 'RET-02600100');
    assert.equal(localizeDigits('12345', 'arabic'), '١٢٣٤٥');
  });
});

describe('QR Code Matrix Encoder', () => {
  it('generates valid deterministic QR matrix with all 3 finder patterns', () => {
    const m = encodeQrMatrix('TOM-INV:RCP-2026-00100');
    assert.ok(m.version >= 1 && m.version <= 6);
    assert.equal(m.size, 17 + m.version * 4);
    assert.equal(m.modules.length, m.size);
    // Top-left finder corners and center must be dark
    assert.equal(m.modules[0][0], true);
    assert.equal(m.modules[0][6], true);
    assert.equal(m.modules[3][3], true);
    assert.equal(m.modules[1][1], false);
    // Top-right finder center dark
    assert.equal(m.modules[3][m.size - 4], true);
    // Bottom-left finder center dark
    assert.equal(m.modules[m.size - 4][3], true);
  });
});
