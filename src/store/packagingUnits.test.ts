import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateMinorTotalAcrossSlices,
  buildPackagingEquivalenceLabel,
  cascadeUnitPrices,
  computeUnitMargin,
  formatStockBreakdown,
  recalculatePackagingMultipliers,
  setManualUnitPrice,
  validatePackagingUnits,
} from './packagingUnitsHelper';
import { lookupProductByBarcode } from './barcodeLookup';
import {
  addProductValidated,
  postPurchaseBatchEntry,
  postPurchaseReturn,
  postSalesReturn,
  postSaleTransaction,
  updateProduct,
} from './erpStore';
import { getCartLineKey, getReservedBaseQtyForProduct } from './posViewHelper';
import { createInitialErpState } from './seedData';
import { ErpState, PackagingUnitConfig } from '../types/erp';

function assertAllJournalsBalanced(state: ErpState) {
  for (const j of state.journals) {
    const dr = j.lines.reduce((s, l) => s + l.debitMinor, 0);
    const cr = j.lines.reduce((s, l) => s + l.creditMinor, 0);
    assert.equal(dr, cr, `Journal ${j.entryNo} unbalanced: DR=${dr} CR=${cr}`);
  }
}

function buildCartonStripTabletConfig(): PackagingUnitConfig[] {
  const base: PackagingUnitConfig[] = [
    {
      id: 'unit-carton',
      name: 'Carton',
      nameAr: 'كرتونة',
      containsCount: 5,
      multiplier: 50,
      barcode: '6281000000010',
      purchasePriceMinor: 1_000_000, // 10,000.00 SDG
      salePriceMinor: 1_500_000, // 15,000.00 SDG
      isSellable: true,
      isPurchasable: true,
    },
    {
      id: 'unit-strip',
      name: 'Strip',
      nameAr: 'شريط',
      containsCount: 10,
      multiplier: 10,
      barcode: '6281000000027',
      salePriceMinor: 0,
      isSellable: true,
      isPurchasable: true,
    },
    {
      id: 'unit-tablet',
      name: 'Tablet',
      nameAr: 'حبة',
      containsCount: 1,
      multiplier: 1,
      barcode: '6281000000034',
      salePriceMinor: 0,
      isSellable: true,
      isPurchasable: true,
    },
  ];
  return cascadeUnitPrices(recalculatePackagingMultipliers(base), 0, 'both', true);
}

describe('Advanced Medicine Packaging & Unit Conversion System', () => {
  it('recalculates exact bottom-up multipliers and auto-cascades purchase/sale prices accurately', () => {
    const units = buildCartonStripTabletConfig();
    assert.equal(units[0].multiplier, 50);
    assert.equal(units[1].multiplier, 10);
    assert.equal(units[2].multiplier, 1);

    // Carton: 10,000 / 15,000 SDG
    assert.equal(units[0].purchasePriceMinor, 1_000_000);
    assert.equal(units[0].salePriceMinor, 1_500_000);
    // Strip: 2,000 / 3,000 SDG
    assert.equal(units[1].purchasePriceMinor, 200_000);
    assert.equal(units[1].salePriceMinor, 300_000);
    // Tablet: 200 / 300 SDG
    assert.equal(units[2].purchasePriceMinor, 20_000);
    assert.equal(units[2].salePriceMinor, 30_000);

    const eqEn = buildPackagingEquivalenceLabel(units, 'en');
    assert.equal(eqEn, '1 Carton = 5 Strips = 50 Tablets');
    const eqAr = buildPackagingEquivalenceLabel(units, 'ar');
    assert.equal(eqAr, '1 كرتونة = 5 شريط = 50 حبة');

    const margin = computeUnitMargin(units[0].purchasePriceMinor ?? 0, units[0].salePriceMinor ?? 0);
    assert.equal(margin.profitMinor, 500_000);
    assert.equal(margin.markupPct, 50);
  });

  it('protects manually overridden unit prices during cascading unless forceOverwrite is true', () => {
    let units = buildCartonStripTabletConfig();
    // Override strip sale price to 3,200 SDG (320,000 minor)
    units = setManualUnitPrice(units, 1, 'sale', 320_000);
    assert.equal(units[1].salePriceOverridden, true);
    assert.equal(units[1].salePriceMinor, 320_000);

    // Change carton sale price to 18,000 SDG and cascade without forceOverwrite
    units[0] = { ...units[0], salePriceMinor: 1_800_000 };
    const cascaded = cascadeUnitPrices(units, 0, 'sale', false);
    // Overridden strip price MUST stay 320,000
    assert.equal(cascaded[1].salePriceMinor, 320_000);
    // Tablet is NOT overridden -> derives from carton (1,800,000 / 50 = 36,000)
    assert.equal(cascaded[2].salePriceMinor, 36_000);

    // Force recalculate resets overridden strip price
    const forced = cascadeUnitPrices(cascaded, 0, 'sale', true);
    assert.equal(forced[1].salePriceMinor, 360_000);
    assert.equal(forced[1].salePriceOverridden, false);
  });

  it('executes Section 9 end-to-end scenario: purchase 10 cartons, sell 3 strips, 1 carton, 5 tablets with exact GL & stock', async () => {
    let state = createInitialErpState();
    const orgId = state.organizations[0].id;
    const branchId = state.branches.find((b) => b.orgId === orgId)!.id;
    const supplier = state.suppliers.find((s) => s.orgId === orgId)!;

    const units = buildCartonStripTabletConfig();
    const addRes = await addProductValidated(state, {
      orgId,
      branchId,
      actor: 'admin',
      sku: 'EX-PKG-50',
      tradeNameAr: 'دواء تجريبي تعبئة',
      tradeNameEn: 'Example Medicine',
      genericName: 'Testium',
      category: 'General',
      unit: 'Tablet',
      baseUnitName: 'Tablet',
      defaultPurchaseUnitId: 'unit-carton',
      defaultSaleUnitId: 'unit-strip',
      packageUnits: units,
      barcode: '6281000000010', // allowed to match own Carton barcode
      costPriceMinor: 20_000, // 200 SDG per tablet
      salePriceMinor: 30_000, // 300 SDG per tablet
      reorderLevel: 50,
      requiresRx: false,
    });
    assert.equal(addRes.ok, true, addRes.ok ? '' : addRes.error);
    if (!addRes.ok) return;
    state = addRes.state;
    const prod = addRes.product;

    // Purchase 10 Cartons @ 10,000 SDG = 100,000 SDG -> 500 Tablets in base inventory
    const purRes = await postPurchaseBatchEntry(state, {
      orgId,
      branchId,
      actor: 'admin',
      supplierId: supplier.id,
      supplierInvoiceNo: 'SUP-PKG-001',
      purchaseDate: '2027-01-01',
      paymentMethod: 'credit',
      paidAmountMinor: 0,
      idempotencyKey: 'pkg-pur-1',
      lines: [
        {
          productId: prod.id,
          lotNumber: 'LOT-PKG-A',
          expiryDate: '2029-12-31',
          qty: 10,
          unitId: 'unit-carton',
          unitName: 'Carton',
          conversionFactor: 50,
          unitCostMinor: 1_000_000,
          sellingPriceMinor: 1_500_000,
          discountMinor: 0,
        },
      ],
    });
    assert.equal(purRes.ok, true, purRes.ok ? '' : purRes.error);
    if (!purRes.ok) return;
    state = purRes.state;

    const batchAfterPur = state.batches.find((b) => b.productId === prod.id && b.lotNumber === 'LOT-PKG-A')!;
    assert.equal(batchAfterPur.qty, 500);
    assert.equal(batchAfterPur.unitCostMinor, 20_000);
    assert.equal(purRes.totalMinor, 10_000_000); // 100,000.00 SDG
    const purInv = purRes.invoices[0];
    assert.equal(purInv.qty, 500);
    assert.equal(purInv.purchaseUnitQty, 10);
    assert.equal(purInv.conversionFactor, 50);
    assert.ok(purInv.unitName === 'كرتونة' || purInv.unitName === 'Carton');
    assert.equal(purInv.purchaseUnitCostMinor, 1_000_000);
    // Base product salePriceMinor must NOT be overwritten by Carton price (15,000 SDG)
    const prodAfterPur = state.products.find((p) => p.id === prod.id)!;
    assert.equal(prodAfterPur.salePriceMinor, 30_000);
    assertAllJournalsBalanced(state);

    // Sale 1: 3 Strips -> deduct 30 Tablets, remaining 470 Tablets, sale 9,000 SDG
    const sale1Res = await postSaleTransaction(state, {
      orgId,
      branchId,
      actor: 'cashier',
      customerId: null,
      paymentMethod: 'cash',
      items: [
        {
          productId: prod.id,
          qty: 3,
          unitId: 'unit-strip',
          unitName: 'Strip',
          conversionFactor: 10,
          unitSalePriceMinor: 300_000,
        },
      ],
    });
    assert.equal(sale1Res.ok, true, sale1Res.ok ? '' : sale1Res.error);
    if (!sale1Res.ok) return;
    state = sale1Res.state;
    assert.equal(sale1Res.invoice.totalMinor, 900_000); // 9,000.00 SDG
    assert.equal(sale1Res.invoice.lines[0].qty, 30);
    assert.equal(sale1Res.invoice.lines[0].unitQty, 3);
    assert.equal(sale1Res.invoice.lines[0].conversionFactor, 10);
    assert.ok(
      sale1Res.invoice.lines[0].unitName === 'شريط' || sale1Res.invoice.lines[0].unitName === 'Strip',
    );

    let remQty = state.batches.find((b) => b.id === batchAfterPur.id)!.qty;
    assert.equal(remQty, 470);
    assert.equal(formatStockBreakdown(remQty, prod, 'en'), '9 Cartons + 2 Strips + 0 Tablets');
    assert.equal(formatStockBreakdown(remQty, prod, 'ar'), '9 كرتونة + 2 شريط + 0 حبة');

    // Sale 2: 1 Carton -> deduct 50 Tablets, remaining 420 Tablets, sale 15,000 SDG
    const sale2Res = await postSaleTransaction(state, {
      orgId,
      branchId,
      actor: 'cashier',
      customerId: null,
      paymentMethod: 'cash',
      items: [
        {
          productId: prod.id,
          qty: 1,
          unitId: 'unit-carton',
          unitName: 'Carton',
          conversionFactor: 50,
          unitSalePriceMinor: 1_500_000,
        },
      ],
    });
    assert.equal(sale2Res.ok, true, sale2Res.ok ? '' : sale2Res.error);
    if (!sale2Res.ok) return;
    state = sale2Res.state;
    assert.equal(sale2Res.invoice.totalMinor, 1_500_000); // 15,000.00 SDG
    remQty = state.batches.find((b) => b.id === batchAfterPur.id)!.qty;
    assert.equal(remQty, 420);

    // Sale 3: 5 Tablets -> deduct 5 Tablets, remaining 415 Tablets, sale 1,500 SDG
    const sale3Res = await postSaleTransaction(state, {
      orgId,
      branchId,
      actor: 'cashier',
      customerId: null,
      paymentMethod: 'cash',
      items: [
        {
          productId: prod.id,
          qty: 5,
          unitId: 'unit-tablet',
          unitName: 'Tablet',
          conversionFactor: 1,
          unitSalePriceMinor: 30_000,
        },
      ],
    });
    assert.equal(sale3Res.ok, true, sale3Res.ok ? '' : sale3Res.error);
    if (!sale3Res.ok) return;
    state = sale3Res.state;
    assert.equal(sale3Res.invoice.totalMinor, 150_000); // 1,500.00 SDG
    remQty = state.batches.find((b) => b.id === batchAfterPur.id)!.qty;
    assert.equal(remQty, 415);
    assert.equal(formatStockBreakdown(remQty, prod, 'en'), '8 Cartons + 1 Strip + 5 Tablets');

    // Verify all GL journal entries remain strictly balanced
    assertAllJournalsBalanced(state);

    // Verify historical invoices are immutable when packaging config changes later
    const updatedUnits = units.map((u, idx) => (idx === 0 ? { ...u, containsCount: 6, multiplier: 60 } : u));
    const updRes = await updateProduct(state, {
      orgId,
      branchId,
      actor: 'admin',
      productId: prod.id,
      barcode: prod.barcode,
      salePriceMinor: prod.salePriceMinor,
      costPriceMinor: prod.costPriceMinor,
      reorderLevel: prod.reorderLevel,
      requiresRx: prod.requiresRx,
      packageUnits: updatedUnits,
    });
    assert.equal(updRes.ok, true, updRes.ok ? '' : updRes.error);
    if (!updRes.ok) return;
    state = updRes.state;

    // Historical sale1 still holds conversionFactor 10 & unitQty 3 & base qty 30
    const historicalSale1 = state.sales.find((s) => s.id === sale1Res.invoice.id)!;
    assert.equal(historicalSale1.lines[0].conversionFactor, 10);
    assert.equal(historicalSale1.lines[0].unitQty, 3);
    assert.equal(historicalSale1.lines[0].qty, 30);

    // Audit log recorded PACKAGING_CONFIG_UPDATED
    assert.ok(
      state.auditLogs.some((a) => a.action === 'PACKAGING_CONFIG_UPDATED' && a.resourceId === prod.sku),
      'Expected PACKAGING_CONFIG_UPDATED audit log entry',
    );
  });

  it('allows multiple packaging units of the SAME medicine in one invoice and rejects cross-unit overselling', async () => {
    let state = createInitialErpState();
    const orgId = state.organizations[0].id;
    const branchId = state.branches.find((b) => b.orgId === orgId)!.id;
    const supplier = state.suppliers.find((s) => s.orgId === orgId)!;

    const addRes = await addProductValidated(state, {
      orgId,
      branchId,
      actor: 'admin',
      sku: 'MIX-PKG-01',
      tradeNameAr: 'مضاد مختلط',
      tradeNameEn: 'Mixed Unit Med',
      genericName: 'Mixillin',
      category: 'Antibiotics',
      unit: 'Tablet',
      packageUnits: buildCartonStripTabletConfig(),
      barcode: '6289000000011',
      costPriceMinor: 20_000,
      salePriceMinor: 30_000,
      reorderLevel: 10,
      requiresRx: false,
    });
    assert.equal(addRes.ok, true);
    if (!addRes.ok) return;
    state = addRes.state;
    const prod = addRes.product;

    // Purchase 2 Cartons = 100 Tablets
    const purRes = await postPurchaseBatchEntry(state, {
      orgId,
      branchId,
      actor: 'admin',
      supplierId: supplier.id,
      supplierInvoiceNo: 'SUP-MIX-1',
      purchaseDate: '2027-01-01',
      paymentMethod: 'cash',
      paidAmountMinor: 2_000_000,
      idempotencyKey: 'mix-pur-1',
      lines: [
        {
          productId: prod.id,
          lotNumber: 'LOT-MIX',
          expiryDate: '2029-12-31',
          qty: 2,
          unitId: 'unit-carton',
          conversionFactor: 50,
          unitCostMinor: 1_000_000,
          sellingPriceMinor: 1_500_000,
          discountMinor: 0,
        },
      ],
    });
    assert.equal(purRes.ok, true);
    if (!purRes.ok) return;
    state = purRes.state;

    // Cart reservation helper sums across units accurately
    const cart = [
      { lineKey: getCartLineKey(prod.id, 'unit-carton'), productId: prod.id, qty: 1, unitId: 'unit-carton', conversionFactor: 50 },
      { lineKey: getCartLineKey(prod.id, 'unit-strip'), productId: prod.id, qty: 2, unitId: 'unit-strip', conversionFactor: 10 },
      { lineKey: getCartLineKey(prod.id, 'unit-tablet'), productId: prod.id, qty: 4, unitId: 'unit-tablet', conversionFactor: 1 },
    ];
    assert.equal(getReservedBaseQtyForProduct(cart, prod.id), 74);

    // Oversell attempt: 1 Carton (50) + 6 Strips (60) = 110 > 100
    const overRes = await postSaleTransaction(state, {
      orgId,
      branchId,
      actor: 'cashier',
      customerId: null,
      paymentMethod: 'cash',
      items: [
        { productId: prod.id, qty: 1, unitId: 'unit-carton', conversionFactor: 50 },
        { productId: prod.id, qty: 6, unitId: 'unit-strip', conversionFactor: 10 },
      ],
    });
    assert.equal(overRes.ok, false);

    // Valid mixed invoice: 1 Carton (50) + 2 Strips (20) + 4 Tablets (4) = 74 Tablets
    // Total: 15,000 + 6,000 + 1,200 = 22,200 SDG = 2,220,000 minor
    const okRes = await postSaleTransaction(state, {
      orgId,
      branchId,
      actor: 'cashier',
      customerId: null,
      paymentMethod: 'cash',
      items: [
        { productId: prod.id, qty: 1, unitId: 'unit-carton', conversionFactor: 50 },
        { productId: prod.id, qty: 2, unitId: 'unit-strip', conversionFactor: 10 },
        { productId: prod.id, qty: 4, unitId: 'unit-tablet', conversionFactor: 1 },
      ],
    });
    assert.equal(okRes.ok, true, okRes.ok ? '' : okRes.error);
    if (!okRes.ok) return;
    state = okRes.state;
    assert.equal(okRes.invoice.totalMinor, 2_220_000);
    assert.equal(state.batches.find((b) => b.productId === prod.id)!.qty, 26);

    // Sales return restores exact 74 base units -> 100 Tablets
    const retRes = await postSalesReturn(state, {
      orgId,
      branchId,
      actor: 'admin',
      invoiceId: okRes.invoice.id,
      reason: 'Customer returned unopened',
    });
    assert.equal(retRes.ok, true, retRes.ok ? '' : retRes.error);
    if (!retRes.ok) return;
    state = retRes.state;
    assert.equal(state.batches.find((b) => b.productId === prod.id)!.qty, 100);

    // Purchase return deducts exact 100 base units -> 0 Tablets
    const pretRes = await postPurchaseReturn(state, {
      orgId,
      branchId,
      actor: 'admin',
      purchaseId: purRes.invoices[0].id,
      reason: 'Supplier recall',
    });
    assert.equal(pretRes.ok, true, pretRes.ok ? '' : pretRes.error);
    if (!pretRes.ok) return;
    state = pretRes.state;
    assert.equal(state.batches.find((b) => b.productId === prod.id)!.qty, 0);
    assertAllJournalsBalanced(state);
  });

  it('detects exact packaging unit via barcode lookup and rejects duplicate barcodes across levels and products', async () => {
    const state = createInitialErpState();
    const orgId = state.organizations[0].id;
    const branchId = state.branches.find((b) => b.orgId === orgId)!.id;

    const units = buildCartonStripTabletConfig();
    const addRes = await addProductValidated(state, {
      orgId,
      branchId,
      actor: 'admin',
      sku: 'BC-PKG-01',
      tradeNameAr: 'دواء باركود متعدد',
      tradeNameEn: 'Multi Barcode Med',
      genericName: 'Barcodin',
      category: 'General',
      unit: 'Tablet',
      packageUnits: units,
      barcode: '6281000000010',
      costPriceMinor: 20_000,
      salePriceMinor: 30_000,
      reorderLevel: 5,
      requiresRx: false,
    });
    assert.equal(addRes.ok, true);
    if (!addRes.ok) return;
    const nextState = addRes.state;
    const products = nextState.products.filter((p) => p.orgId === orgId);

    // Lookup Strip barcode
    const stripLookup = lookupProductByBarcode(products, '6281000000027');
    assert.equal(stripLookup.status, 'found');
    assert.equal(stripLookup.matchedBy, 'package_unit');
    assert.equal(stripLookup.matchedUnit?.id, 'unit-strip');
    assert.equal(stripLookup.matchedUnit?.multiplier, 10);

    // Lookup Tablet barcode
    const tabLookup = lookupProductByBarcode(products, '6281000000034');
    assert.equal(tabLookup.status, 'found');
    assert.equal(tabLookup.matchedUnit?.id, 'unit-tablet');
    assert.equal(tabLookup.matchedUnit?.multiplier, 1);

    // Duplicate barcode inside SAME medicine packaging units -> rejected
    const dupInside = validatePackagingUnits(
      [
        { ...units[0], barcode: '9999999999991' },
        { ...units[1], barcode: '9999999999991' },
        units[2],
      ],
      [],
      orgId,
      '6281000000010',
    );
    assert.equal(dupInside.ok, false);

    // Duplicate barcode across DIFFERENT medicines -> rejected
    const dupAcross = await addProductValidated(nextState, {
      orgId,
      branchId,
      actor: 'admin',
      sku: 'BC-DUP-02',
      tradeNameAr: 'دواء مكرر',
      tradeNameEn: 'Dup Med',
      genericName: 'Dup',
      category: 'General',
      unit: 'Box',
      barcode: '6281000000027', // conflicts with Strip barcode of first medicine
      costPriceMinor: 1000,
      salePriceMinor: 2000,
      reorderLevel: 5,
      requiresRx: false,
    });
    assert.equal(dupAcross.ok, false);
  });

  it('allocates exact integer minor units across multi-batch FEFO slices with zero drift', () => {
    const alloc = allocateMinorTotalAcrossSlices(10_000, [10, 10, 10]);
    assert.equal(alloc.length, 3);
    assert.equal(alloc.reduce((s, n) => s + n, 0), 10_000);
    assert.deepEqual(alloc, [3333, 3333, 3334]);

    const alloc2 = allocateMinorTotalAcrossSlices(150_001, [7, 13, 5]);
    assert.equal(alloc2.reduce((s, n) => s + n, 0), 150_001);
  });
});
