import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addBankAccount,
  findAccountByCode,
  postSalesReturn,
  postSaleTransaction,
  recordInstitutionPayment,
  toggleBankAccountStatus,
} from './erpStore';
import {
  BANK_PAYMENT_LABEL_AR,
  formatInvoicePaymentSummary,
  getActiveOrgBanks,
  getPaymentMethodLabel,
  isInvoiceMixedPayment,
  validateAndResolvePayments,
} from './paymentsHelper';
import { validateBeneficiaryInput } from './medicalContractsEngine';
import { DEFAULT_BRANDING } from './brandingStore';
import { DEFAULT_HARDWARE_SETTINGS } from './hardwareStore';
import { buildReceiptPrintData } from './receiptDataBuilder';
import { createInitialErpState } from './seedData';
import { ErpState } from '../types/erp';

function createFreshState(): { state: ErpState; orgId: string; branchId: string; productId: string; customerId: string; cashBankId: string } {
  const state = createInitialErpState();
  const orgId = state.organizations[0].id;
  const branchId = state.branches.find((b) => b.orgId === orgId)!.id;
  const batch = state.batches.find((b) => b.orgId === orgId && b.branchId === branchId && b.qty >= 20)!;
  const productId = batch.productId;
  const customerId = state.customers.find((c) => c.orgId === orgId)!.id;
  // Ensure we have a known high-price product stock for clean 100,000 SDG tests
  const product = state.products.find((p) => p.id === productId)!;
  product.salePriceMinor = 100_000 * 100; // 100,000.00 SDG per unit
  batch.qty = 50;
  batch.expiryDate = '2030-12-31';

  // Ensure a distinct GL account exists for a second bank so we can prove per-bank GL routing
  const altBankGlId = 'acc-test-1021';
  state.accounts.push({
    id: altBankGlId,
    orgId,
    code: '1021',
    nameAr: 'بنك فيصل — حساب فرعي',
    nameEn: 'Faisal Bank Sub-GL',
    type: 'asset',
  });
  state.banks.push({
    id: 'bnk-test-faisal',
    orgId,
    bankName: 'بنك فيصل الإسلامي (SDG)',
    accountNumber: '1234567890',
    currency: 'SDG',
    glAccountId: altBankGlId,
    isActive: true,
  });

  const cashBankId = state.banks.find((b) => b.orgId === orgId && b.currency === 'SDG')!.id;
  return { state, orgId, branchId, productId, customerId, cashBankId };
}

function assertBalancedJournal(state: ErpState, jeId: string) {
  const je = state.journals.find((j) => j.id === jeId);
  assert.ok(je, `Journal entry ${jeId} should exist`);
  const dr = je.lines.reduce((s, l) => s + l.debitMinor, 0);
  const cr = je.lines.reduce((s, l) => s + l.creditMinor, 0);
  assert.equal(dr, cr, `Journal ${je.entryNo} must be balanced (Dr ${dr} === Cr ${cr})`);
  return je;
}

describe('Prescription Number Removal & Bank Payment ("بنكي") Upgrade', () => {
  it('1. Cash sale succeeds without prescription number or bank selection', async () => {
    const { state, orgId, branchId, productId } = createFreshState();
    const res = await postSaleTransaction(state, {
      orgId,
      branchId,
      actor: 'cashier1',
      customerId: null,
      paymentMethod: 'cash',
      items: [{ productId, qty: 1 }],
    });
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.invoice.paymentMethod, 'cash');
    assert.equal(res.invoice.bankId, null);
    assert.equal(res.invoice.payments?.length, 1);
    assert.equal(res.invoice.payments?.[0].bankId, null);
    assertBalancedJournal(res.state, res.invoice.journalEntryId);
  });

  it('2. Medical contract invoice succeeds without prescriptionNo even on legacy institutions with requiresPrescriptionNo=true', async () => {
    const { state, orgId, branchId, productId } = createFreshState();
    const inst = state.medicalInstitutions!.find((i) => i.orgId === orgId)!;
    // Simulate a legacy DB record that still has requiresPrescriptionNo: true
    inst.requiresPrescriptionNo = true;

    const benCheck = validateBeneficiaryInput(inst, {
      beneficiaryCode: 'EMP-100',
      beneficiaryName: 'محمد عثمان',
      beneficiaryType: 'employee',
      relationship: 'same_person',
    });
    assert.equal(benCheck.ok, true);

    const res = await postSaleTransaction(state, {
      orgId,
      branchId,
      actor: 'cashier1',
      customerId: null,
      paymentMethod: 'cash',
      invoiceType: 'medical_contract',
      items: [{ productId, qty: 1 }],
      contract: {
        institutionId: inst.id,
        beneficiaryCode: 'EMP-100',
        beneficiaryName: 'محمد عثمان',
        beneficiaryType: 'employee',
        relationship: 'same_person',
      },
    });
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.invoice.contractSnapshot?.prescriptionNo, undefined);
    assertBalancedJournal(res.state, res.invoice.journalEntryId);
  });

  it('3. Historical finalized invoices with prescriptionNo remain readable and intact without mutating totals', () => {
    const { state, orgId } = createFreshState();
    const historical = {
      id: 'inv-hist-1',
      orgId,
      branchId: 'br-1',
      receiptNo: 'RCP-HIST-00001',
      customerId: null,
      customerName: 'عميل قديم',
      paymentMethod: 'bank' as const,
      invoiceType: 'medical_contract' as const,
      currency: 'SDG' as const,
      totalMinor: 100_000_00,
      lines: [
        {
          productId: 'p1',
          productName: 'دواء تجريبي',
          batchId: 'b1',
          lotNumber: 'L1',
          qty: 1,
          unitPriceMinor: 100_000_00,
          unitCostMinor: 50_000_00,
          lineTotalMinor: 100_000_00,
        },
      ],
      journalEntryId: 'je-hist-1',
      contractSnapshot: {
        institutionId: 'inst-1',
        institutionCode: 'SCF',
        institutionNameAr: 'قوات الجمارك',
        institutionNameEn: 'Customs',
        contractNumber: 'MC-1',
        ruleId: 'r1',
        ruleVersion: 1,
        beneficiaryCode: 'EMP-1',
        beneficiaryName: 'علي أحمد',
        beneficiaryType: 'employee' as const,
        relationship: 'same_person' as const,
        prescriptionNo: 'RX-LEGACY-999',
        originalSubtotalMinor: 100_000_00,
        appliedDiscountMinor: 0,
        eligibleInvoiceMinor: 100_000_00,
        coverageLimitMinor: null,
        coveredAmountMinor: 100_000_00,
        excessAmountMinor: 0,
        appliedPatientRateBps: 2500,
        appliedInstitutionRateBps: 7500,
        contractualPatientMinor: 25_000_00,
        excessPatientMinor: 0,
        patientContributionMinor: 25_000_00,
        institutionContributionMinor: 75_000_00,
        actualPatientPaymentMinor: 25_000_00,
        patientPaymentMethod: 'bank' as const,
        remainingPatientBalanceMinor: 0,
        overridden: false,
        status: 'finalized' as const,
        finalizedAt: '2026-01-01T00:00:00.000Z',
        finalizedBy: 'admin',
      },
      createdBy: 'admin',
      createdAt: '2026-01-01T00:00:00.000Z',
    };

    // Historical field stays untouched in record
    assert.equal(historical.contractSnapshot.prescriptionNo, 'RX-LEGACY-999');
    assert.equal(historical.totalMinor, 100_000_00);
    // Receipt builder still renders cleanly and omits prescriptionNo from printed summary
    const receipt = buildReceiptPrintData({
      invoice: historical,
      org: state.organizations[0],
      branding: DEFAULT_BRANDING,
      printerConfig: DEFAULT_HARDWARE_SETTINGS.printer,
      language: 'ar',
      banks: state.banks,
    });
    assert.equal(receipt.paymentMethodLabel, 'بنكي');
    assert.equal('prescriptionNo' in (receipt.contractSummary ?? {}), false);
  });

  it('4. Bank payment method label is consistently "بنكي" (not "بنكك / تحويل")', () => {
    assert.equal(BANK_PAYMENT_LABEL_AR, 'بنكي');
    assert.equal(getPaymentMethodLabel('bank', 'ar'), 'بنكي');
    assert.equal(getPaymentMethodLabel('bank', 'en'), 'Bank');
    assert.equal(getPaymentMethodLabel('cash', 'ar'), 'كاش');
    assert.equal(getPaymentMethodLabel('credit', 'ar'), 'آجل');
    assert.equal(getPaymentMethodLabel('mixed', 'ar'), 'كاش وبنك');
  });

  it('5 & 11. Active banks filter excludes inactive banks and blocks inactive bank payment', async () => {
    const { state, orgId, branchId, productId } = createFreshState();
    const bank1 = state.banks.find((b) => b.orgId === orgId && b.id !== 'bnk-test-faisal')!;
    const deactivated = await toggleBankAccountStatus(state, {
      orgId,
      branchId,
      actor: 'admin',
      bankId: bank1.id,
      isActive: false,
    });
    assert.equal(deactivated.ok, true);
    if (!deactivated.ok) return;

    const activeList = getActiveOrgBanks(deactivated.state.banks, orgId);
    assert.equal(activeList.some((b) => b.id === bank1.id), false);
    assert.equal(activeList.some((b) => b.id === 'bnk-test-faisal'), true);

    const rejected = await postSaleTransaction(deactivated.state, {
      orgId,
      branchId,
      actor: 'cashier1',
      customerId: null,
      paymentMethod: 'bank',
      bankId: bank1.id,
      items: [{ productId, qty: 1 }],
    });
    assert.equal(rejected.ok, false);
    if (!rejected.ok) assert.match(rejected.error, /غير نشط/);
  });

  it('6 & 12. Single "بنكي" payment persists bankId and debits bank GL account (never cashbox 1010)', async () => {
    const { state, orgId, branchId, productId } = createFreshState();
    const res = await postSaleTransaction(state, {
      orgId,
      branchId,
      actor: 'cashier1',
      customerId: null,
      paymentMethod: 'bank',
      bankId: 'bnk-test-faisal',
      bankReferenceNo: 'TRX-889900',
      items: [{ productId, qty: 1 }],
    });
    assert.equal(res.ok, true);
    if (!res.ok) return;

    assert.equal(res.invoice.bankId, 'bnk-test-faisal');
    assert.equal(res.invoice.bankReferenceNo, 'TRX-889900');
    assert.equal(res.invoice.payments?.length, 1);
    assert.equal(res.invoice.payments?.[0].bankId, 'bnk-test-faisal');
    assert.equal(res.invoice.payments?.[0].referenceNo, 'TRX-889900');
    assert.equal(res.invoice.payments?.[0].status, 'posted');

    const je = assertBalancedJournal(res.state, res.invoice.journalEntryId);
    const cashGlId = findAccountByCode(res.state, orgId, '1010');
    assert.equal(je.lines.some((l) => l.accountId === cashGlId && l.debitMinor > 0), false);
    assert.equal(je.lines.some((l) => l.accountId === 'acc-test-1021' && l.debitMinor === 100_000_00), true);
  });

  it('7. Blocks "بنكي" payment when no bank is selected or when no active banks exist', async () => {
    const { state, orgId, branchId, productId } = createFreshState();
    const noBank = await postSaleTransaction(state, {
      orgId,
      branchId,
      actor: 'cashier1',
      customerId: null,
      paymentMethod: 'bank',
      items: [{ productId, qty: 1 }],
    });
    assert.equal(noBank.ok, false);
    if (!noBank.ok) assert.match(noBank.error, /اختر|اختيار البنك/);

    // Clear all banks to test empty-banks guidance
    const emptyBanksState: ErpState = { ...state, banks: [] };
    const noActiveBanks = validateAndResolvePayments({
      banks: emptyBanksState.banks,
      orgId,
      targetAmountMinor: 10_000_00,
      hasCustomer: false,
      defaultMethod: 'bank',
    });
    assert.equal(noActiveBanks.ok, false);
    if (!noActiveBanks.ok) assert.match(noActiveBanks.error, /لا توجد بنوك نشطة/);
  });

  it('9 & 13. Mixed payment (cash 40,000 + bank 60,000) posts exact debits and reverses accurately on return', async () => {
    const { state, orgId, branchId, productId, cashBankId } = createFreshState();
    const res = await postSaleTransaction(state, {
      orgId,
      branchId,
      actor: 'cashier1',
      customerId: null,
      paymentMethod: 'bank',
      items: [{ productId, qty: 1 }],
      payments: [
        { paymentMethod: 'cash', amountMinor: 40_000_00 },
        { paymentMethod: 'bank', bankId: cashBankId, amountMinor: 60_000_00, referenceNo: 'BNK-42' },
      ],
    });
    assert.equal(res.ok, true);
    if (!res.ok) return;

    assert.equal(isInvoiceMixedPayment(res.invoice), true);
    assert.equal(formatInvoicePaymentSummary(res.invoice, res.state.banks, 'ar'), 'كاش وبنك');
    assert.equal(res.invoice.payments?.length, 2);

    const cashGlId = findAccountByCode(res.state, orgId, '1010');
    const bankGlId = res.state.banks.find((b) => b.id === cashBankId)!.glAccountId;
    const saleJe = assertBalancedJournal(res.state, res.invoice.journalEntryId);
    assert.equal(saleJe.lines.find((l) => l.accountId === cashGlId)?.debitMinor, 40_000_00);
    assert.equal(saleJe.lines.find((l) => l.accountId === bankGlId)?.debitMinor, 60_000_00);

    // Return / refund must reverse exact cash & bank entries and mark payments reversed (never delete)
    const ret = await postSalesReturn(res.state, {
      orgId,
      branchId,
      actor: 'manager1',
      invoiceId: res.invoice.id,
      reason: 'Customer changed mind',
    });
    assert.equal(ret.ok, true);
    if (!ret.ok) return;

    const updatedInv = ret.state.sales.find((s) => s.id === res.invoice.id)!;
    assert.equal(updatedInv.payments?.length, 2);
    assert.equal(updatedInv.payments?.every((p) => p.status === 'reversed'), true);

    const revJeId = ret.state.salesReturns!.find((r) => r.originalInvoiceId === res.invoice.id)!.journalEntryId;
    const revJe = assertBalancedJournal(ret.state, revJeId);
    assert.equal(revJe.lines.find((l) => l.accountId === cashGlId)?.creditMinor, 40_000_00);
    assert.equal(revJe.lines.find((l) => l.accountId === bankGlId)?.creditMinor, 60_000_00);
  });

  it('10. Multi-bank payment links each entry to its own bankId and GL account and reverses both on return', async () => {
    const { state, orgId, branchId, productId, cashBankId } = createFreshState();
    const res = await postSaleTransaction(state, {
      orgId,
      branchId,
      actor: 'cashier1',
      customerId: null,
      paymentMethod: 'bank',
      items: [{ productId, qty: 1 }],
      payments: [
        { paymentMethod: 'bank', bankId: cashBankId, amountMinor: 30_000_00, referenceNo: 'B1-001' },
        { paymentMethod: 'bank', bankId: 'bnk-test-faisal', amountMinor: 70_000_00, referenceNo: 'B2-002' },
      ],
    });
    assert.equal(res.ok, true);
    if (!res.ok) return;

    assert.equal(isInvoiceMixedPayment(res.invoice), true);
    assert.equal(res.invoice.payments?.[0].bankId, cashBankId);
    assert.equal(res.invoice.payments?.[1].bankId, 'bnk-test-faisal');

    const bank1Gl = res.state.banks.find((b) => b.id === cashBankId)!.glAccountId;
    const saleJe = assertBalancedJournal(res.state, res.invoice.journalEntryId);
    assert.equal(saleJe.lines.find((l) => l.accountId === bank1Gl)?.debitMinor, 30_000_00);
    assert.equal(saleJe.lines.find((l) => l.accountId === 'acc-test-1021')?.debitMinor, 70_000_00);

    const ret = await postSalesReturn(res.state, {
      orgId,
      branchId,
      actor: 'manager1',
      invoiceId: res.invoice.id,
      reason: 'Multi-bank refund',
    });
    assert.equal(ret.ok, true);
    if (!ret.ok) return;
    const revJeId = ret.state.salesReturns!.find((r) => r.originalInvoiceId === res.invoice.id)!.journalEntryId;
    const revJe = assertBalancedJournal(ret.state, revJeId);
    assert.equal(revJe.lines.find((l) => l.accountId === bank1Gl)?.creditMinor, 30_000_00);
    assert.equal(revJe.lines.find((l) => l.accountId === 'acc-test-1021')?.creditMinor, 70_000_00);
  });

  it('14. Receipt builder formats cash, single bank, and mixed/multi-bank lines accurately', async () => {
    const { state, orgId, branchId, productId, cashBankId } = createFreshState();
    const printerConfig = DEFAULT_HARDWARE_SETTINGS.printer;

    const cashSale = await postSaleTransaction(state, {
      orgId,
      branchId,
      actor: 'cashier1',
      customerId: null,
      paymentMethod: 'cash',
      items: [{ productId, qty: 1 }],
    });
    assert.equal(cashSale.ok, true);
    if (!cashSale.ok) return;
    const cashReceipt = buildReceiptPrintData({
      invoice: cashSale.invoice,
      org: state.organizations[0],
      branding: DEFAULT_BRANDING,
      printerConfig,
      language: 'ar',
      banks: cashSale.state.banks,
    });
    assert.equal(cashReceipt.paymentMethodLabel, 'كاش');
    assert.equal(cashReceipt.paymentLines.length, 1);
    assert.equal(cashReceipt.paymentLines[0].bankName, null);

    const bankSale = await postSaleTransaction(cashSale.state, {
      orgId,
      branchId,
      actor: 'cashier1',
      customerId: null,
      paymentMethod: 'bank',
      bankId: 'bnk-test-faisal',
      bankReferenceNo: 'REF-11',
      items: [{ productId, qty: 1 }],
    });
    assert.equal(bankSale.ok, true);
    if (!bankSale.ok) return;
    const bankReceipt = buildReceiptPrintData({
      invoice: bankSale.invoice,
      org: state.organizations[0],
      branding: DEFAULT_BRANDING,
      printerConfig,
      language: 'ar',
      banks: bankSale.state.banks,
    });
    assert.equal(bankReceipt.paymentMethodLabel, 'بنكي');
    assert.equal(bankReceipt.paymentLines[0].bankName, 'بنك فيصل الإسلامي (SDG)');
    assert.equal(bankReceipt.paymentLines[0].referenceNo, 'REF-11');

    const mixedSale = await postSaleTransaction(bankSale.state, {
      orgId,
      branchId,
      actor: 'cashier1',
      customerId: null,
      paymentMethod: 'bank',
      items: [{ productId, qty: 1 }],
      payments: [
        { paymentMethod: 'cash', amountMinor: 40_000_00 },
        { paymentMethod: 'bank', bankId: cashBankId, amountMinor: 60_000_00 },
      ],
    });
    assert.equal(mixedSale.ok, true);
    if (!mixedSale.ok) return;
    const mixedReceipt = buildReceiptPrintData({
      invoice: mixedSale.invoice,
      org: state.organizations[0],
      branding: DEFAULT_BRANDING,
      printerConfig,
      language: 'ar',
      banks: mixedSale.state.banks,
    });
    assert.equal(mixedReceipt.paymentMethodLabel, 'كاش وبنك');
    assert.equal(mixedReceipt.paymentLines.length, 2);
    assert.equal(mixedReceipt.paymentLines[0].amountMinor, 40_000_00);
    assert.equal(mixedReceipt.paymentLines[1].amountMinor, 60_000_00);
    assert.ok(mixedReceipt.paymentLines[1].bankName);
  });

  it('15. Rejects split payments whose sum does not equal payable total', async () => {
    const { state, orgId, branchId, productId, cashBankId } = createFreshState();
    const res = await postSaleTransaction(state, {
      orgId,
      branchId,
      actor: 'cashier1',
      customerId: null,
      paymentMethod: 'bank',
      items: [{ productId, qty: 1 }],
      payments: [
        { paymentMethod: 'cash', amountMinor: 30_000_00 },
        { paymentMethod: 'bank', bankId: cashBankId, amountMinor: 60_000_00 },
      ],
    });
    assert.equal(res.ok, false);
    if (!res.ok) assert.match(res.error, /لا يطابق/);
  });

  it('16. Mixed cash + credit updates customer balance strictly by credit share and reverses exact credit share on return', async () => {
    const { state, orgId, branchId, productId, customerId } = createFreshState();
    const cust = state.customers.find((c) => c.id === customerId)!;
    cust.creditLimitMinor = 0; // unlimited for test clarity
    const startBal = cust.balanceMinor;

    const sale = await postSaleTransaction(state, {
      orgId,
      branchId,
      actor: 'cashier1',
      customerId,
      paymentMethod: 'cash',
      items: [{ productId, qty: 1 }],
      payments: [
        { paymentMethod: 'cash', amountMinor: 70_000_00 },
        { paymentMethod: 'credit', amountMinor: 30_000_00 },
      ],
    });
    assert.equal(sale.ok, true);
    if (!sale.ok) return;
    assert.equal(sale.state.customers.find((c) => c.id === customerId)!.balanceMinor, startBal + 30_000_00);

    const ret = await postSalesReturn(sale.state, {
      orgId,
      branchId,
      actor: 'manager1',
      invoiceId: sale.invoice.id,
      reason: 'Mixed credit return',
    });
    assert.equal(ret.ok, true);
    if (!ret.ok) return;
    assert.equal(ret.state.customers.find((c) => c.id === customerId)!.balanceMinor, startBal);
  });

  it('Medical claim settlement enforces active bank selection and debits selected bank GL', async () => {
    const { state, orgId, branchId, productId } = createFreshState();
    const inst = state.medicalInstitutions!.find((i) => i.orgId === orgId)!;
    const addedBank = await addBankAccount(state, {
      orgId,
      branchId,
      actor: 'admin',
      bankName: 'بنك أم درمان الوطني',
      accountNumber: '555666777',
      currency: 'SDG',
    });
    assert.equal(addedBank.ok, true);
    if (!addedBank.ok) return;

    const sale = await postSaleTransaction(addedBank.state, {
      orgId,
      branchId,
      actor: 'cashier1',
      customerId: null,
      paymentMethod: 'cash',
      invoiceType: 'medical_contract',
      items: [{ productId, qty: 1 }],
      contract: {
        institutionId: inst.id,
        beneficiaryCode: 'EMP-202',
        beneficiaryName: 'سارة علي',
        beneficiaryType: 'employee',
        relationship: 'same_person',
      },
    });
    assert.equal(sale.ok, true);
    if (!sale.ok) return;
    const claim = sale.state.medicalClaims![0];

    const missingBank = await recordInstitutionPayment(sale.state, {
      orgId,
      branchId,
      actor: 'accountant',
      claimId: claim.id,
      amountMinor: 10_000_00,
      method: 'bank',
    });
    assert.equal(missingBank.ok, false);

    const paid = await recordInstitutionPayment(sale.state, {
      orgId,
      branchId,
      actor: 'accountant',
      claimId: claim.id,
      amountMinor: 10_000_00,
      method: 'bank',
      bankId: 'bnk-test-faisal',
      referenceNo: 'CLM-TRX-7',
    });
    assert.equal(paid.ok, true);
    if (!paid.ok) return;
    assert.equal(paid.payment.bankId, 'bnk-test-faisal');
    const je = assertBalancedJournal(paid.state, paid.payment.journalEntryId);
    assert.equal(je.lines.some((l) => l.accountId === 'acc-test-1021' && l.debitMinor === 10_000_00), true);
  });
});
