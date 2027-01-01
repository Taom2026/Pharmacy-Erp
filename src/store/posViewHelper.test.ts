import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computePosPaymentSummary,
  filterPosProducts,
  getEarliestValidExpiry,
  getExpiredStock,
  getSellableStock,
  moveSearchHighlightIndex,
  validatePosCartQuantity,
} from './posViewHelper';
import { postSaleTransaction } from './erpStore';
import { createInitialErpState } from './seedData';
import { BankAccount, InventoryBatch, Product } from '../types/erp';

const TODAY = '2027-01-01';

const sampleProducts: Product[] = [
  {
    id: 'p-amox',
    orgId: 'org-1',
    sku: 'SKU-1',
    tradeNameAr: 'أموكسيسيلين',
    tradeNameEn: 'Amoxicillin',
    genericName: 'Amoxicillin Trihydrate',
    dosageStrength: '500mg',
    category: 'antibiotic',
    unit: 'box',
    barcode: '6291000000011',
    altBarcodes: ['6291000000999'],
    internalCode: 'AMX500',
    salePriceMinor: 350000,
    costPriceMinor: 250000,
    reorderLevel: 5,
    requiresRx: true,
    version: 1,
  },
  {
    id: 'p-para',
    orgId: 'org-1',
    sku: 'SKU-2',
    tradeNameAr: 'باراسيتامول',
    tradeNameEn: 'Paracetamol',
    genericName: 'Acetaminophen',
    dosageStrength: '1000mg',
    category: 'analgesic',
    unit: 'strip',
    barcode: '6291000000028',
    salePriceMinor: 120000,
    costPriceMinor: 80000,
    reorderLevel: 10,
    requiresRx: false,
    version: 1,
  },
];

const sampleBatches: InventoryBatch[] = [
  {
    id: 'b-1',
    orgId: 'org-1',
    branchId: 'br-1',
    productId: 'p-amox',
    warehouse: 'main',
    lotNumber: 'LOT-EXP',
    expiryDate: '2026-06-01',
    qty: 5,
    unitCostMinor: 240000,
  },
  {
    id: 'b-2',
    orgId: 'org-1',
    branchId: 'br-1',
    productId: 'p-amox',
    warehouse: 'main',
    lotNumber: 'LOT-OK-2',
    expiryDate: '2028-09-01',
    qty: 4,
    unitCostMinor: 250000,
  },
  {
    id: 'b-3',
    orgId: 'org-1',
    branchId: 'br-1',
    productId: 'p-amox',
    warehouse: 'main',
    lotNumber: 'LOT-OK-1',
    expiryDate: '2027-08-15',
    qty: 6,
    unitCostMinor: 250000,
  },
];

test('filterPosProducts matches Arabic name, English name, strength, barcode, altBarcode, and returns empty when missing', () => {
  assert.equal(filterPosProducts(sampleProducts, 'أموكسي').length, 1);
  assert.equal(filterPosProducts(sampleProducts, 'paracetamol')[0]?.id, 'p-para');
  assert.equal(filterPosProducts(sampleProducts, '500mg')[0]?.id, 'p-amox');
  assert.equal(filterPosProducts(sampleProducts, '6291000000999')[0]?.id, 'p-amox');
  assert.equal(filterPosProducts(sampleProducts, 'non-existent-med').length, 0);
});

test('moveSearchHighlightIndex navigates forward, backward, and wraps cleanly', () => {
  assert.equal(moveSearchHighlightIndex(-1, 'next', 3), 0);
  assert.equal(moveSearchHighlightIndex(0, 'next', 3), 1);
  assert.equal(moveSearchHighlightIndex(2, 'next', 3), 0);
  assert.equal(moveSearchHighlightIndex(0, 'prev', 3), 2);
  assert.equal(moveSearchHighlightIndex(-1, 'prev', 3), 2);
  assert.equal(moveSearchHighlightIndex(0, 'next', 0), -1);
});

test('stock helpers exclude expired batches and expose earliest FEFO expiry', () => {
  assert.equal(getSellableStock(sampleBatches, 'org-1', 'br-1', 'p-amox', TODAY), 10);
  assert.equal(getExpiredStock(sampleBatches, 'org-1', 'br-1', 'p-amox', TODAY), 5);
  assert.equal(getEarliestValidExpiry(sampleBatches, 'org-1', 'br-1', 'p-amox', TODAY), '2027-08-15');
});

test('validatePosCartQuantity accepts valid edits and rejects invalid, insufficient, or expired-only stock', () => {
  const ok = validatePosCartQuantity(sampleProducts[0], 3, 10, 5);
  assert.equal(ok.ok, true);
  assert.equal(ok.qty, 3);

  const zero = validatePosCartQuantity(sampleProducts[0], 0, 10, 0);
  assert.equal(zero.ok, false);

  const tooMany = validatePosCartQuantity(sampleProducts[0], 11, 10, 5);
  assert.equal(tooMany.ok, false);
  assert.match(tooMany.errorEn ?? '', /Available: 10/);

  const expiredOnly = validatePosCartQuantity(sampleProducts[0], 1, 0, 5);
  assert.equal(expiredOnly.ok, false);
  assert.match(expiredOnly.errorEn ?? '', /expired stock \(5\)/);
});

test('computePosPaymentSummary calculates subtotal, discount, final total, change due, and shortfall accurately', () => {
  // No discount, exact cash
  const cashExact = computePosPaymentSummary({
    subtotalMinor: 700000,
    requestedDiscountMinor: 0,
    tenderedCashMinor: 700000,
  });
  assert.equal(cashExact.finalTotalMinor, 700000);
  assert.equal(cashExact.discountMinor, 0);
  assert.equal(cashExact.changeDueMinor, 0);
  assert.equal(cashExact.remainingDueMinor, 0);

  // With discount + overpaid cash (change due)
  const discounted = computePosPaymentSummary({
    subtotalMinor: 700000,
    requestedDiscountMinor: 50000,
    tenderedCashMinor: 1000000,
  });
  assert.equal(discounted.discountMinor, 50000);
  assert.equal(discounted.finalTotalMinor, 650000);
  assert.equal(discounted.changeDueMinor, 350000);
  assert.equal(discounted.remainingDueMinor, 0);

  // Underpaid cash (remaining amount)
  const short = computePosPaymentSummary({
    subtotalMinor: 500000,
    requestedDiscountMinor: 0,
    tenderedCashMinor: 300000,
  });
  assert.equal(short.changeDueMinor, 0);
  assert.equal(short.remainingDueMinor, 200000);

  // Invalid discount >= subtotal
  const badDiscount = computePosPaymentSummary({
    subtotalMinor: 500000,
    requestedDiscountMinor: 500000,
  });
  assert.equal(badDiscount.hasDiscountError, true);
  assert.equal(badDiscount.finalTotalMinor, 500000);

  // Medical contract patient due overrides cash formula
  const contract = computePosPaymentSummary({
    subtotalMinor: 1000000,
    requestedDiscountMinor: 0,
    contractPatientDueMinor: 200000,
    tenderedCashMinor: 500000,
  });
  assert.equal(contract.finalTotalMinor, 200000);
  assert.equal(contract.changeDueMinor, 300000);
});

test('postSaleTransaction persists optional invoice notes and internalNote without breaking totals', async () => {
  const state = createInitialErpState();
  const org = state.organizations[0];
  const branch = state.branches.find((b) => b.orgId === org.id)!;
  const prod = state.products.find((p) => p.orgId === org.id)!;
  const bank: BankAccount | undefined = state.banks.find((b) => b.orgId === org.id && b.isActive !== false);

  // Cash sale with notes & internalNote & discount
  const cashRes = await postSaleTransaction(state, {
    orgId: org.id,
    branchId: branch.id,
    actor: 'cashier-test',
    customerId: null,
    paymentMethod: 'cash',
    items: [{ productId: prod.id, qty: 1 }],
    requestedDiscountMinor: 100,
    notes: 'تؤخذ بعد الأكل',
    internalNote: 'خصم موافقة المدير',
  });
  assert.equal(cashRes.ok, true);
  if (!cashRes.ok) return;
  assert.equal(cashRes.invoice.notes, 'تؤخذ بعد الأكل');
  assert.equal(cashRes.invoice.internalNote, 'خصم موافقة المدير');
  assert.equal(cashRes.invoice.discountMinor, 100);
  assert.equal(cashRes.invoice.totalMinor, prod.salePriceMinor - 100);

  // Bank transfer with active bank succeeds
  if (bank) {
    const bankRes = await postSaleTransaction(cashRes.state, {
      orgId: org.id,
      branchId: branch.id,
      actor: 'cashier-test',
      customerId: null,
      paymentMethod: 'bank',
      bankId: bank.id,
      bankReferenceNo: 'BNK-7788',
      items: [{ productId: prod.id, qty: 1 }],
    });
    assert.equal(bankRes.ok, true);
    if (!bankRes.ok) return;
    assert.equal(bankRes.invoice.bankId, bank.id);
    assert.equal(bankRes.invoice.bankReferenceNo, 'BNK-7788');
  }
});
