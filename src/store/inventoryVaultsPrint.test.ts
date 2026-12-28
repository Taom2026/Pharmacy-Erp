import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addCashVault,
  addProductValidated,
  addSupplier,
  computeAccountBalanceMinor,
  deleteOrDeactivateCashVault,
  deleteOrDeactivateSupplier,
  findAccountByCode,
  hasCashVaultTransactions,
  hasSupplierTransactions,
  isPrimaryCashVault,
  isValidIsoCalendarDate,
  postPurchaseBatchEntry,
  registerAltBarcodeForProduct,
  resolveCashVaultDisplayName,
  updateBatchExpiryDate,
  updateCashVault,
  updateSupplierDetails,
} from './erpStore';
import { lookupProductByBarcode } from './barcodeLookup';
import { DEFAULT_BRANDING, resolveDocumentIdentity } from './brandingStore';
import {
  CASH_PAYMENT_LABEL_AR,
  MIXED_PAYMENT_LABEL_AR,
  MIXED_PAYMENT_LABEL_EN,
  getPaymentMethodLabel,
} from './paymentsHelper';
import { createInitialErpState } from './seedData';
import { ErpState } from '../types/erp';

function setup() {
  const state = createInitialErpState();
  const org = state.organizations[0];
  const orgId = org.id;
  const branchId = state.branches.find((b) => b.orgId === orgId)!.id;
  const supplier = state.suppliers.find((s) => s.orgId === orgId)!;
  const products = state.products.filter((p) => p.orgId === orgId);
  const activeBank = state.banks.find((b) => b.orgId === orgId && b.isActive !== false)!;
  return { state, org, orgId, branchId, supplier, products, activeBank };
}

function assertBalancedJournal(state: ErpState, jeId: string) {
  const je = state.journals.find((j) => j.id === jeId);
  assert.ok(je, `Journal entry ${jeId} must exist`);
  const dr = je.lines.reduce((s, l) => s + l.debitMinor, 0);
  const cr = je.lines.reduce((s, l) => s + l.creditMinor, 0);
  assert.equal(dr, cr, `Journal ${je.entryNo} must balance (Dr ${dr} === Cr ${cr})`);
  return je;
}

describe('Inventory Stock Entry, Barcode Registration & Batch Integrity', () => {
  it('posts multi-item stock entry, keeps distinct batches separate, computes discount/additional costs/partial payment & balanced GL', async () => {
    const { state, orgId, branchId, supplier, products } = setup();
    const p1 = products[0];
    const p2 = products[1] ?? products[0];
    const startAp = supplier.balanceMinor;
    const startBatches = state.batches.length;

    const res = await postPurchaseBatchEntry(state, {
      orgId,
      branchId,
      actor: 'inventory_mgr',
      supplierId: supplier.id,
      supplierInvoiceNo: 'SUP-INV-900',
      purchaseDate: '2026-04-15',
      paymentMethod: 'cash',
      paidAmountMinor: 50_000_00,
      additionalCostsMinor: 10_000_00,
      idempotencyKey: 'idem-stock-001',
      lines: [
        {
          productId: p1.id,
          lotNumber: 'LOT-A-1',
          expiryDate: '2028-05-20',
          qty: 10,
          unitCostMinor: 5_000_00,
          sellingPriceMinor: 7_500_00,
          discountMinor: 5_000_00,
        },
        {
          productId: p1.id,
          lotNumber: 'LOT-A-2',
          expiryDate: '2029-01-15',
          qty: 5,
          unitCostMinor: 6_000_00,
        },
        {
          productId: p2.id,
          lotNumber: 'LOT-B-1',
          expiryDate: '2027-11-30',
          qty: 4,
          unitCostMinor: 10_000_00,
        },
      ],
    });

    assert.equal(res.ok, true);
    if (!res.ok) return;

    // Subtotal: (50,000 - 5,000) + 30,000 + 40,000 = 115,000; + 10,000 additional = 125,000 SDG
    assert.equal(res.totalMinor, 125_000_00);
    assert.equal(res.remainingMinor, 75_000_00);
    assert.equal(res.invoices.length, 3);
    assert.equal(res.state.batches.length, startBatches + 3);

    // Distinct batches for the same medicine must never be merged
    const p1Lot1 = res.state.batches.find((b) => b.lotNumber === 'LOT-A-1')!;
    const p1Lot2 = res.state.batches.find((b) => b.lotNumber === 'LOT-A-2')!;
    assert.notEqual(p1Lot1.id, p1Lot2.id);
    assert.equal(p1Lot1.qty, 10);
    assert.equal(p1Lot2.qty, 5);
    assert.equal(p1Lot1.expiryDate, '2028-05-20');
    assert.equal(p1Lot2.expiryDate, '2029-01-15');

    // Selling price update applied to catalog
    assert.equal(res.state.products.find((p) => p.id === p1.id)?.salePriceMinor, 7_500_00);

    // Supplier AP increased strictly by remaining unpaid portion
    assert.equal(res.state.suppliers.find((s) => s.id === supplier.id)?.balanceMinor, startAp + 75_000_00);

    // Balanced double-entry GL journal
    const je = assertBalancedJournal(res.state, res.invoices[0].journalEntryId);
    const invGl = findAccountByCode(res.state, orgId, '1200');
    const cashGl = findAccountByCode(res.state, orgId, '1010');
    const apGl = findAccountByCode(res.state, orgId, '2010');
    assert.equal(je.lines.find((l) => l.accountId === invGl)?.debitMinor, 125_000_00);
    assert.equal(je.lines.find((l) => l.accountId === cashGl)?.creditMinor, 50_000_00);
    assert.equal(je.lines.find((l) => l.accountId === apGl)?.creditMinor, 75_000_00);

    // Duplicate submission prevented via idempotency key
    const dup = await postPurchaseBatchEntry(res.state, {
      orgId,
      branchId,
      actor: 'inventory_mgr',
      supplierId: supplier.id,
      paymentMethod: 'credit',
      idempotencyKey: 'idem-stock-001',
      lines: [{ productId: p1.id, lotNumber: 'LOT-DUP', expiryDate: '2028-05-20', qty: 1, unitCostMinor: 1000 }],
    });
    assert.equal(dup.ok, false);
  });

  it('rejects invalid expiry calendar date on stock entry', async () => {
    const { state, orgId, branchId, supplier, products } = setup();
    const res = await postPurchaseBatchEntry(state, {
      orgId,
      branchId,
      actor: 'inventory_mgr',
      supplierId: supplier.id,
      paymentMethod: 'credit',
      lines: [{ productId: products[0].id, lotNumber: 'LOT-BAD', expiryDate: '2026-02-30', qty: 2, unitCostMinor: 500_00 }],
    });
    assert.equal(res.ok, false);
  });

  it('supports bank payment routing to selected active bank GL on stock entry', async () => {
    const { state, orgId, branchId, supplier, products, activeBank } = setup();
    const res = await postPurchaseBatchEntry(state, {
      orgId,
      branchId,
      actor: 'inventory_mgr',
      supplierId: supplier.id,
      paymentMethod: 'bank',
      bankId: activeBank.id,
      lines: [{ productId: products[0].id, lotNumber: 'LOT-BNK', expiryDate: '2029-03-01', qty: 2, unitCostMinor: 10_000_00 }],
    });
    assert.equal(res.ok, true);
    if (!res.ok) return;
    const je = assertBalancedJournal(res.state, res.invoices[0].journalEntryId);
    assert.equal(je.lines.some((l) => l.accountId === activeBank.glAccountId && l.creditMinor === 20_000_00), true);
  });

  it('allows empty barcode registration, blocks duplicate barcodes, and links alt barcodes without duplicating products', async () => {
    const { state, orgId, branchId, products } = setup();
    const existingBarcode = products[0].barcode;

    // Empty barcode allowed when allowEmptyBarcode=true
    const emptyOk = await addProductValidated(state, {
      orgId,
      branchId,
      actor: 'pharmacist',
      allowEmptyBarcode: true,
      sku: 'NO-BC-1',
      tradeNameAr: 'دواء بدون باركود',
      tradeNameEn: 'No Barcode Med',
      genericName: 'Generic',
      category: 'General',
      unit: 'Box',
      barcode: '',
      salePriceMinor: 500_00,
      costPriceMinor: 300_00,
      reorderLevel: 5,
      requiresRx: false,
    });
    assert.equal(emptyOk.ok, true);
    if (!emptyOk.ok) return;

    // Duplicate barcode rejected
    const dupRes = await addProductValidated(emptyOk.state, {
      orgId,
      branchId,
      actor: 'pharmacist',
      sku: 'DUP-BC',
      tradeNameAr: 'مكرر',
      tradeNameEn: 'Dup',
      genericName: 'Generic',
      category: 'General',
      unit: 'Box',
      barcode: existingBarcode,
      salePriceMinor: 500_00,
      costPriceMinor: 300_00,
      reorderLevel: 5,
      requiresRx: false,
    });
    assert.equal(dupRes.ok, false);

    // Unknown barcode linked to existing medicine without creating a duplicate product
    const prodCountBefore = emptyOk.state.products.length;
    const linked = await registerAltBarcodeForProduct(emptyOk.state, {
      orgId,
      branchId,
      actor: 'pharmacist',
      productId: products[0].id,
      barcode: '6299990001234',
    });
    assert.equal(linked.ok, true);
    if (!linked.ok) return;
    assert.equal(linked.state.products.length, prodCountBefore);
    const lookup = lookupProductByBarcode(linked.state.products, orgId, '6299990001234');
    assert.equal(lookup.product?.id, products[0].id);

    // Attempting to assign the same alt barcode to another medicine must fail
    const conflict = await registerAltBarcodeForProduct(linked.state, {
      orgId,
      branchId,
      actor: 'pharmacist',
      productId: emptyOk.product.id,
      barcode: '6299990001234',
    });
    assert.equal(conflict.ok, false);
  });
});

describe('Batch Expiry Date Editing & Audit History', () => {
  it('validates real calendar dates strictly', () => {
    assert.equal(isValidIsoCalendarDate('2028-02-29'), true); // leap year
    assert.equal(isValidIsoCalendarDate('2026-02-29'), false);
    assert.equal(isValidIsoCalendarDate('2026-02-30'), false);
    assert.equal(isValidIsoCalendarDate('2026-13-01'), false);
    assert.equal(isValidIsoCalendarDate(''), false);
  });

  it('updates only target batch expiry date, records immutable history & audit log, and rejects invalid/unchanged edits', async () => {
    const { state, orgId, branchId } = setup();
    const batches = state.batches.filter((b) => b.orgId === orgId);
    const target = batches[0];
    const other = batches[1];
    const oldExpiry = target.expiryDate;
    const otherExpiryBefore = other?.expiryDate;
    const qtyBefore = target.qty;
    const costBefore = target.unitCostMinor;

    // Invalid calendar date rejected
    const bad = await updateBatchExpiryDate(state, {
      orgId,
      branchId,
      actor: 'manager',
      batchId: target.id,
      newExpiryDate: '2027-02-30',
      reason: 'Typo test',
    });
    assert.equal(bad.ok, false);

    // Unchanged date rejected
    const same = await updateBatchExpiryDate(state, {
      orgId,
      branchId,
      actor: 'manager',
      batchId: target.id,
      newExpiryDate: oldExpiry,
      reason: 'No change',
    });
    assert.equal(same.ok, false);

    // Valid edit
    const nextDate = oldExpiry === '2029-09-30' ? '2030-03-31' : '2029-09-30';
    const ok = await updateBatchExpiryDate(state, {
      orgId,
      branchId,
      actor: 'manager',
      batchId: target.id,
      newExpiryDate: nextDate,
      reason: 'تصحيح خطأ إدخال بناءً على العبوة الفعلية',
    });
    assert.equal(ok.ok, true);
    if (!ok.ok) return;

    const updatedTarget = ok.state.batches.find((b) => b.id === target.id)!;
    assert.equal(updatedTarget.expiryDate, nextDate);
    assert.equal(updatedTarget.qty, qtyBefore);
    assert.equal(updatedTarget.unitCostMinor, costBefore);
    assert.equal(updatedTarget.expiryHistory?.length, 1);
    assert.equal(updatedTarget.expiryHistory?.[0].previousExpiryDate, oldExpiry);
    assert.equal(updatedTarget.expiryHistory?.[0].newExpiryDate, nextDate);
    assert.equal(updatedTarget.expiryHistory?.[0].changedBy, 'manager');
    assert.equal(ok.state.expiryEditHistory?.length, 1);
    assert.equal(ok.state.auditLogs[0].action, 'BATCH_EXPIRY_UPDATED');

    // Other batch remains untouched
    if (other) {
      assert.equal(ok.state.batches.find((b) => b.id === other.id)?.expiryDate, otherExpiryBefore);
    }
  });
});

describe('Supplier Management (Edit, Safe Delete, Deactivate, Reactivate)', () => {
  it('edits supplier details without altering historical balances or invoices', async () => {
    const { state, orgId, branchId, supplier } = setup();
    const balBefore = supplier.balanceMinor;
    const purchasesBefore = state.purchases.filter((p) => p.supplierId === supplier.id);

    const res = await updateSupplierDetails(state, {
      orgId,
      branchId,
      actor: 'admin',
      supplierId: supplier.id,
      name: `${supplier.name} — محدث`,
      phone: '0912345678',
      contactPerson: 'أحمد حسن',
      email: 'sales@supplier.sd',
      address: 'الخرطوم - شارع الستين',
      creditDays: 45,
      notes: 'توريد أسبوعي',
    });
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.supplier.balanceMinor, balBefore);
    assert.equal(res.supplier.creditDays, 45);
    assert.equal(res.supplier.contactPerson, 'أحمد حسن');
    assert.deepEqual(
      res.state.purchases.filter((p) => p.supplierId === supplier.id),
      purchasesBefore,
    );
  });

  it('deletes unlinked suppliers cleanly, blocks permanent deletion when linked, and archives/reactivates safely', async () => {
    const { state, orgId, branchId, products } = setup();

    // Add a fresh unlinked supplier
    const addedState = await addSupplier(state, {
      orgId,
      branchId,
      actor: 'admin',
      name: 'مورد مؤقت بدون حركات',
      phone: '0900000001',
      creditDays: 15,
    });
    const unlinked = addedState.suppliers.find((s) => s.name === 'مورد مؤقت بدون حركات')!;
    assert.equal(hasSupplierTransactions(addedState, orgId, unlinked.id), false);

    // Unlinked supplier can be deleted
    const delOk = await deleteOrDeactivateSupplier(addedState, {
      orgId,
      branchId,
      actor: 'admin',
      supplierId: unlinked.id,
      mode: 'delete',
    });
    assert.equal(delOk.ok, true);
    if (delOk.ok) {
      assert.equal(delOk.outcome, 'deleted');
      assert.equal(delOk.state.suppliers.some((s) => s.id === unlinked.id), false);
    }

    // Now create a supplier linked to a purchase invoice
    const linkedState0 = await addSupplier(state, {
      orgId,
      branchId,
      actor: 'admin',
      name: 'مورد مرتبط بفواتير',
      phone: '0900000002',
      creditDays: 30,
    });
    const linked = linkedState0.suppliers.find((s) => s.name === 'مورد مرتبط بفواتير')!;
    const pur = await postPurchaseBatchEntry(linkedState0, {
      orgId,
      branchId,
      actor: 'admin',
      supplierId: linked.id,
      paymentMethod: 'credit',
      lines: [{ productId: products[0].id, lotNumber: 'LOT-LINK', expiryDate: '2029-12-31', qty: 1, unitCostMinor: 5_000_00 }],
    });
    assert.equal(pur.ok, true);
    if (!pur.ok) return;

    assert.equal(hasSupplierTransactions(pur.state, orgId, linked.id), true);

    // Delete must be blocked
    const blocked = await deleteOrDeactivateSupplier(pur.state, {
      orgId,
      branchId,
      actor: 'admin',
      supplierId: linked.id,
      mode: 'delete',
    });
    assert.equal(blocked.ok, false);
    if (!blocked.ok) assert.equal(blocked.hasHistory, true);

    // Deactivate/archive succeeds and keeps invoice history intact
    const archived = await deleteOrDeactivateSupplier(pur.state, {
      orgId,
      branchId,
      actor: 'admin',
      supplierId: linked.id,
      mode: 'deactivate',
    });
    assert.equal(archived.ok, true);
    if (!archived.ok) return;
    assert.equal(archived.outcome, 'deactivated');
    assert.equal(archived.state.suppliers.find((s) => s.id === linked.id)?.isActive, false);
    assert.equal(archived.state.purchases.some((p) => p.supplierId === linked.id), true);

    // Reactivate restores active status
    const restored = await deleteOrDeactivateSupplier(archived.state, {
      orgId,
      branchId,
      actor: 'admin',
      supplierId: linked.id,
      mode: 'reactivate',
    });
    assert.equal(restored.ok, true);
    if (!restored.ok) return;
    assert.equal(restored.state.suppliers.find((s) => s.id === linked.id)?.isActive, true);
  });
});

describe('Cash Vaults Management & Primary Vault Protection', () => {
  it('resolves legacy primary drawer names to Main Cash Vault while preserving balances', () => {
    const { state, orgId } = setup();
    const primary = state.cashboxes.find((c) => c.orgId === orgId)!;
    assert.equal(isPrimaryCashVault(state, primary), true);
    assert.equal(resolveCashVaultDisplayName(state, primary, 'ar'), 'الخزنة الرئيسية');
    assert.equal(resolveCashVaultDisplayName(state, primary, 'en'), 'Main Cash Vault');

    const legacyCopy = { ...primary, nameAr: 'صندوق الكاشير الرئيسي (1)', nameEn: 'Main POS Drawer #1' };
    assert.equal(resolveCashVaultDisplayName(state, legacyCopy, 'ar'), 'الخزنة الرئيسية');
    assert.equal(resolveCashVaultDisplayName(state, legacyCopy, 'en'), 'Main Cash Vault');
  });

  it('creates additional vaults with independent GL accounts & opening balances and protects primary/used vaults from deletion', async () => {
    const { state, orgId, branchId } = setup();
    const primary = state.cashboxes.find((c) => c.orgId === orgId)!;
    const primaryBalBefore = computeAccountBalanceMinor(state, primary.glAccountId).netMinor;

    // Cannot delete primary vault
    const delPrimary = await deleteOrDeactivateCashVault(state, {
      orgId,
      branchId,
      actor: 'admin',
      vaultId: primary.id,
      mode: 'delete',
    });
    assert.equal(delPrimary.ok, false);

    // Create secondary vault with opening balance
    const created = await addCashVault(state, {
      orgId,
      branchId,
      actor: 'admin',
      nameAr: 'خزنة الاحتياط',
      nameEn: 'Reserve Vault',
      description: 'للإيداعات المسائية',
      openingBalanceMinor: 25_000_00,
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    assert.notEqual(created.vault.glAccountId, primary.glAccountId);
    assert.equal(computeAccountBalanceMinor(created.state, created.vault.glAccountId).netMinor, 25_000_00);
    // Primary balance untouched
    assert.equal(computeAccountBalanceMinor(created.state, primary.glAccountId).netMinor, primaryBalBefore);
    // Opening balance journal exists & is balanced
    const opJe = created.state.journals.find((j) => j.sourceId === created.vault.id);
    assert.ok(opJe);
    assertBalancedJournal(created.state, opJe!.id);

    // Vault with opening balance has transactions -> delete blocked, archive allowed
    assert.equal(hasCashVaultTransactions(created.state, created.vault.id), true);
    const delUsed = await deleteOrDeactivateCashVault(created.state, {
      orgId,
      branchId,
      actor: 'admin',
      vaultId: created.vault.id,
      mode: 'delete',
    });
    assert.equal(delUsed.ok, false);

    // Edit vault name works
    const edited = await updateCashVault(created.state, {
      orgId,
      branchId,
      actor: 'admin',
      vaultId: created.vault.id,
      nameAr: 'خزنة المساء',
      nameEn: 'Evening Vault',
    });
    assert.equal(edited.ok, true);
    if (!edited.ok) return;
    assert.equal(edited.vault.nameAr, 'خزنة المساء');

    // Empty unlinked vault can be deleted
    const emptyVault = await addCashVault(edited.state, {
      orgId,
      branchId,
      actor: 'admin',
      nameAr: 'خزنة فارغة للاختبار',
      openingBalanceMinor: 0,
    });
    assert.equal(emptyVault.ok, true);
    if (!emptyVault.ok) return;
    const delEmpty = await deleteOrDeactivateCashVault(emptyVault.state, {
      orgId,
      branchId,
      actor: 'admin',
      vaultId: emptyVault.vault.id,
      mode: 'delete',
    });
    assert.equal(delEmpty.ok, true);
    if (delEmpty.ok) assert.equal(delEmpty.outcome, 'deleted');
  });
});

describe('Payment Terminology & Unified Print Document Identity', () => {
  it('uses updated Arabic & English payment terminology without changing internal keys', () => {
    assert.equal(CASH_PAYMENT_LABEL_AR, 'كاش');
    assert.equal(MIXED_PAYMENT_LABEL_AR, 'كاش وبنك');
    assert.equal(MIXED_PAYMENT_LABEL_EN, 'Cash & Bank');
    assert.equal(getPaymentMethodLabel('cash', 'ar'), 'كاش');
    assert.equal(getPaymentMethodLabel('bank', 'ar'), 'بنكي');
  });

  it('resolves document identity from branding first, falls back cleanly, omits empty optional fields, and respects header/footer toggles', () => {
    const { org } = setup();
    const customBranding = {
      ...DEFAULT_BRANDING,
      pharmacyNameAr: 'صيدلية الشفاء التخصصية',
      pharmacyNameEn: 'Al-Shifa Specialty Pharmacy',
      addressAr: 'الخرطوم — الرياض',
      addressEn: 'Khartoum — Riyadh',
      phone: '0911223344',
      secondaryPhone: '0122334455',
      showDocHeader: true,
      showDocFooter: true,
    };

    const idAr = resolveDocumentIdentity(customBranding, org, 'ar', {
      pharmacyAddress: 'Fallback Address',
      pharmacyPhone: '000000',
    });
    assert.equal(idAr.pharmacyName, 'صيدلية الشفاء التخصصية');
    assert.equal(idAr.address, 'الخرطوم — الرياض');
    assert.equal(idAr.phone, '0911223344');
    assert.equal(idAr.secondaryPhone, '0122334455');
    assert.equal(idAr.showHeader, true);
    assert.equal(idAr.showFooter, true);

    const minimal = resolveDocumentIdentity(
      { ...DEFAULT_BRANDING, showDocHeader: false, showDocFooter: false, addressAr: '', phone: '', secondaryPhone: '' },
      org,
      'ar',
      { pharmacyAddress: '', pharmacyPhone: '' },
    );
    assert.equal(minimal.address, '');
    assert.equal(minimal.phone, '');
    assert.equal(minimal.secondaryPhone, '');
    assert.equal(minimal.showHeader, false);
    assert.equal(minimal.showFooter, false);
  });
});
