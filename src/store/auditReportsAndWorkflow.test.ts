import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBankTransfersReport,
  buildPurchasesAuditReport,
  buildSafeCsvContent,
  buildSalesAuditReport,
  formatBankAppLabel,
  getPeriodBounds,
  getPreviousPeriodBounds,
  maskAccountNumber,
  sanitizeCsvCell,
} from './auditReportsHelper';
import {
  addBankAccount,
  countBankAccountReferences,
  deleteOrDeactivateBankAccount,
  postPurchaseBatchEntry,
  postSaleTransaction,
  updateBankAccount,
} from './erpStore';
import { ROLE_DEFAULT_PERMISSIONS } from './permissions';
import { createInitialErpState } from './seedData';
import { ErpState } from '../types/erp';

function createFixture() {
  const state = createInitialErpState();
  const org = state.organizations[0];
  const orgId = org.id;
  const branchId = state.branches.find((b) => b.orgId === orgId)!.id;
  const supplier = state.suppliers.find((s) => s.orgId === orgId)!;
  const products = state.products.filter((p) => p.orgId === orgId);
  return { state, orgId, branchId, supplier, products };
}

function getSellableProduct(state: ErpState, orgId: string, branchId: string, idx = 0) {
  const prod = state.products.filter((p) => p.orgId === orgId)[idx];
  const batch = state.batches.find(
    (b) => b.orgId === orgId && b.branchId === branchId && b.productId === prod.id && b.qty > 2,
  );
  if (!batch) throw new Error('Seed fixture missing sellable batch');
  return prod;
}

describe('Monthly & Annual Auditing, Bank Apps, Safe Delete & Workflow Tests', () => {
  it('1-2. computes accurate monthly & annual sales and purchases totals with previous-period comparison', async () => {
    const f = createFixture();
    let s = f.state;

    // Add a Bankak account and an O-Cash account
    const b1Res = await addBankAccount(s, {
      orgId: f.orgId,
      branchId: f.branchId,
      actor: 'admin',
      bankName: 'بنكك — بنك الخرطوم',
      accountHolderName: 'صيدلية توم الطبية',
      accountNumber: '2345678901',
      paymentAppType: 'bankak',
      currency: 'SDG',
    });
    assert.equal(b1Res.ok, true);
    s = b1Res.state;
    const bankak = b1Res.bank;

    const b2Res = await addBankAccount(s, {
      orgId: f.orgId,
      branchId: f.branchId,
      actor: 'admin',
      bankName: 'أوكاش — بنك أم درمان',
      accountHolderName: 'صيدلية توم فرع 1',
      accountNumber: '9876543210',
      paymentAppType: 'ocash',
      currency: 'SDG',
    });
    assert.equal(b2Res.ok, true);
    s = b2Res.state;
    const ocash = b2Res.bank;

    // Add a purchase batch dated 2026-06-10 paid via Bankak
    const p1 = f.products[0];
    const purRes = await postPurchaseBatchEntry(s, {
      orgId: f.orgId,
      branchId: f.branchId,
      actor: 'buyer1',
      supplierId: f.supplier.id,
      purchaseDate: '2026-06-10',
      paymentMethod: 'bank',
      bankId: bankak.id,
      paidAmountMinor: 40000,
      referenceNo: 'PUR-REF-77',
      lines: [
        {
          productId: p1.id,
          lotNumber: 'LOT-AUD-1',
          expiryDate: '2028-12-31',
          qty: 10,
          unitCostMinor: 5000,
        },
      ],
    });
    assert.equal(purRes.ok, true);
    s = purRes.state;

    // Post cash sale & mixed bank sale (Bankak + O-Cash)
    const prod = getSellableProduct(s, f.orgId, f.branchId, 0);
    const sale1 = await postSaleTransaction(s, {
      orgId: f.orgId,
      branchId: f.branchId,
      actor: 'cashier1',
      customerId: null,
      paymentMethod: 'cash',
      items: [{ productId: prod.id, qty: 1 }],
    });
    assert.equal(sale1.ok, true);
    s = sale1.state;

    const total2 = prod.salePriceMinor * 2;
    const part1 = Math.floor(total2 / 2);
    const part2 = total2 - part1;
    const sale2 = await postSaleTransaction(s, {
      orgId: f.orgId,
      branchId: f.branchId,
      actor: 'cashier2',
      customerId: null,
      paymentMethod: 'bank',
      payments: [
        { paymentMethod: 'bank', bankId: bankak.id, amountMinor: part1, referenceNo: 'BNK-001' },
        { paymentMethod: 'bank', bankId: ocash.id, amountMinor: part2, referenceNo: 'OCS-002' },
      ],
      items: [{ productId: prod.id, qty: 2 }],
    });
    assert.equal(sale2.ok, true);
    s = sale2.state;

    // Normalize invoice dates into 2026-06 for deterministic monthly/annual assertions
    const prevMonthSaleId = sale1.invoice.id;
    s = {
      ...s,
      sales: s.sales.map((inv) =>
        inv.id === prevMonthSaleId
          ? { ...inv, createdAt: '2026-05-15T10:00:00.000Z' }
          : inv.id === sale2.invoice.id
            ? { ...inv, createdAt: '2026-06-15T12:30:00.000Z' }
            : inv,
      ),
    };

    const monthlySales = buildSalesAuditReport(
      s,
      f.orgId,
      { mode: 'monthly', year: 2026, month: 6 },
      { language: 'ar', canViewFullAccount: false },
    );
    assert.equal(monthlySales.txCount, 1);
    assert.equal(monthlySales.bankMinor, total2);
    assert.equal(monthlySales.cashMinor, 0);
    assert.equal(monthlySales.prevNetSalesMinor, prod.salePriceMinor);
    assert.equal(monthlySales.deltaMinor, total2 - prod.salePriceMinor);
    assert.equal(monthlySales.rows[0].paymentMethodDisplay, 'mixed');
    // Masked account number for restricted viewer
    assert.match(monthlySales.rows[0].paymentSplits[0].accountNumberMasked, /\*+8901$/);
    // Exact payment app names preserved
    assert.ok(monthlySales.paymentAppBreakdown.some((b) => b.label.includes('بنكك')));
    assert.ok(monthlySales.paymentAppBreakdown.some((b) => b.label.includes('أوكاش')));

    // Annual sales aggregates both May and June sales
    const annualSales = buildSalesAuditReport(
      s,
      f.orgId,
      { mode: 'annual', year: 2026, month: 1 },
      { language: 'ar', canViewFullAccount: true },
    );
    assert.equal(annualSales.txCount >= 2, true);
    assert.ok(annualSales.netSalesMinor >= prod.salePriceMinor + total2);

    // Purchases monthly audit verifies paid vs outstanding & supplier breakdown
    const monthlyPurchases = buildPurchasesAuditReport(
      s,
      f.orgId,
      { mode: 'monthly', year: 2026, month: 6 },
      { language: 'ar', canViewFullAccount: true },
    );
    assert.equal(monthlyPurchases.txCount, 1);
    assert.equal(monthlyPurchases.totalPurchaseMinor, 50000);
    assert.equal(monthlyPurchases.paidMinor, 40000);
    assert.equal(monthlyPurchases.outstandingMinor, 10000);
    assert.equal(monthlyPurchases.bankMinor, 40000);
    assert.equal(monthlyPurchases.rows[0].employee, 'buyer1');
    assert.ok(monthlyPurchases.rows[0].bankLabel.includes('بنكك'));

    // Bank transfers report separates each split of the mixed sale individually
    const transfers = buildBankTransfersReport(
      s,
      f.orgId,
      { mode: 'monthly', year: 2026, month: 6 },
      { language: 'ar', canViewFullAccount: true },
    );
    const saleTransfers = transfers.filter((t) => t.sourceType === 'sale');
    assert.equal(saleTransfers.length, 2);
    assert.ok(saleTransfers.some((t) => t.referenceNo === 'BNK-001' && t.amountMinor === part1 && t.accountNumberMasked === '2345678901'));
    assert.ok(saleTransfers.some((t) => t.referenceNo === 'OCS-002' && t.amountMinor === part2 && t.accountNumberMasked === '9876543210'));
    const purTransfers = transfers.filter((t) => t.sourceType === 'purchase');
    assert.equal(purTransfers.length, 1);
    assert.equal(purTransfers[0].direction, 'out');
    assert.equal(purTransfers[0].amountMinor, 40000);
  });

  it('3. detects reconciliation discrepancies without modifying historical transactions', () => {
    const f = createFixture();
    let s = f.state;
    const tamperedInv = {
      id: 'inv-disc-1',
      orgId: f.orgId,
      branchId: f.branchId,
      receiptNo: 'RCP-TAMPER-1',
      customerId: null,
      customerName: 'عميل نقدي',
      paymentMethod: 'cash' as const,
      currency: 'SDG' as const,
      totalMinor: 10000,
      lines: [],
      journalEntryId: 'missing-je-id',
      payments: [
        {
          id: 'p-1',
          invoiceId: 'inv-disc-1',
          orgId: f.orgId,
          branchId: f.branchId,
          paymentMethod: 'cash' as const,
          bankId: null,
          amountMinor: 8000,
          currency: 'SDG' as const,
          paymentDate: '2026-07-01',
          createdBy: 'cashier1',
          status: 'posted' as const,
        },
      ],
      createdBy: 'cashier1',
      createdAt: '2026-07-01T08:00:00.000Z',
    };
    s = { ...s, sales: [tamperedInv, ...s.sales] };

    const rep = buildSalesAuditReport(
      s,
      f.orgId,
      { mode: 'monthly', year: 2026, month: 7 },
      { language: 'ar' },
    );
    assert.equal(rep.discrepancies.length, 2); // missing JE + payment sum mismatch
    assert.equal(s.sales.find((x) => x.id === 'inv-disc-1')?.totalMinor, 10000); // untouched
  });

  it('4. supports editing bank account metadata with before/after audit log & blocks unauthorized users', async () => {
    const f = createFixture();
    const added = await addBankAccount(f.state, {
      orgId: f.orgId,
      branchId: f.branchId,
      actor: 'admin',
      bankName: 'بنكك قديم',
      accountHolderName: 'الاسم القديم',
      accountNumber: '1122334455',
      paymentAppType: 'bankak',
      currency: 'SDG',
    });
    assert.equal(added.ok, true);

    // Cashier cannot edit bank accounts
    const denied = await updateBankAccount(added.state, {
      orgId: f.orgId,
      branchId: f.branchId,
      actor: 'cashier1',
      bankId: added.bank.id,
      bankName: 'بنكك جديد',
      accountNumber: '1122334455',
      currency: 'SDG',
      isActive: true,
      callerPermissions: ROLE_DEFAULT_PERMISSIONS.cashier,
      isSystemAdmin: false,
    });
    assert.equal(denied.ok, false);

    // Admin/accountant can edit and produces before/after audit entry
    const edited = await updateBankAccount(added.state, {
      orgId: f.orgId,
      branchId: f.branchId,
      actor: 'admin',
      bankId: added.bank.id,
      bankName: 'بنكك المحدث',
      accountHolderName: 'شركة صيدلية توم',
      accountNumber: '1122334455',
      paymentAppType: 'bankak',
      description: 'الحساب الرسمي',
      currency: 'SDG',
      isActive: true,
      callerPermissions: ROLE_DEFAULT_PERMISSIONS.accountant,
      isSystemAdmin: false,
    });
    assert.equal(edited.ok, true);
    assert.equal(edited.bank.accountHolderName, 'شركة صيدلية توم');
    assert.equal(edited.bank.bankName, 'بنكك المحدث');
    const latestAudit = edited.state.auditLogs[0];
    assert.equal(latestAudit.action, 'BANK_ACCOUNT_UPDATED');
    assert.ok(latestAudit.summary.includes('Before:'));
    assert.ok(latestAudit.summary.includes('After:'));
  });

  it('5. blocks permanent deletion of referenced bank account, offers archive, and allows deleting unlinked account', async () => {
    const f = createFixture();
    let s = f.state;

    const linkedRes = await addBankAccount(s, {
      orgId: f.orgId,
      branchId: f.branchId,
      actor: 'admin',
      bankName: 'بنك مرتبط',
      accountNumber: '555000111',
      paymentAppType: 'bank',
      currency: 'SDG',
    });
    assert.equal(linkedRes.ok, true);
    s = linkedRes.state;
    const linkedBank = linkedRes.bank;

    const unlinkedRes = await addBankAccount(s, {
      orgId: f.orgId,
      branchId: f.branchId,
      actor: 'admin',
      bankName: 'بنك غير مرتبط',
      accountNumber: '555000222',
      paymentAppType: 'custom',
      currency: 'SDG',
    });
    assert.equal(unlinkedRes.ok, true);
    s = unlinkedRes.state;
    const unlinkedBank = unlinkedRes.bank;

    const prod = getSellableProduct(s, f.orgId, f.branchId, 0);
    const saleRes = await postSaleTransaction(s, {
      orgId: f.orgId,
      branchId: f.branchId,
      actor: 'cashier1',
      customerId: null,
      paymentMethod: 'bank',
      bankId: linkedBank.id,
      bankReferenceNo: 'REF-LOCK-1',
      items: [{ productId: prod.id, qty: 1 }],
    });
    assert.equal(saleRes.ok, true);
    s = saleRes.state;

    assert.equal(countBankAccountReferences(s, f.orgId, linkedBank.id).total, 1);
    assert.equal(countBankAccountReferences(s, f.orgId, unlinkedBank.id).total, 0);

    // Block hard delete of linked account
    const blocked = await deleteOrDeactivateBankAccount(s, {
      orgId: f.orgId,
      branchId: f.branchId,
      actor: 'admin',
      bankId: linkedBank.id,
      mode: 'delete',
      isSystemAdmin: true,
    });
    assert.equal(blocked.ok, false);
    if (!blocked.ok) {
      assert.equal(blocked.hasReferences, true);
      assert.equal(blocked.referenceCount, 1);
    }

    // Safely archive linked account instead
    const archived = await deleteOrDeactivateBankAccount(s, {
      orgId: f.orgId,
      branchId: f.branchId,
      actor: 'admin',
      bankId: linkedBank.id,
      mode: 'deactivate',
      isSystemAdmin: true,
    });
    assert.equal(archived.ok, true);
    assert.equal(archived.state.banks.find((b) => b.id === linkedBank.id)?.isActive, false);
    // Historical sale reference remains intact
    assert.equal(countBankAccountReferences(archived.state, f.orgId, linkedBank.id).total, 1);

    // Unlinked account CAN be permanently deleted
    const deleted = await deleteOrDeactivateBankAccount(archived.state, {
      orgId: f.orgId,
      branchId: f.branchId,
      actor: 'admin',
      bankId: unlinkedBank.id,
      mode: 'delete',
      isSystemAdmin: true,
    });
    assert.equal(deleted.ok, true);
    assert.equal(deleted.state.banks.some((b) => b.id === unlinkedBank.id), false);
    assert.equal(deleted.state.auditLogs[0].action, 'BANK_ACCOUNT_DELETED');
  });

  it('6. enforces strict RBAC permissions for new audit and bank-management permissions', () => {
    const cashierPerms = ROLE_DEFAULT_PERMISSIONS.cashier;
    const pharmacistPerms = ROLE_DEFAULT_PERMISSIONS.pharmacist;
    const ownerPerms = ROLE_DEFAULT_PERMISSIONS.owner;
    const accountantPerms = ROLE_DEFAULT_PERMISSIONS.accountant;

    for (const p of ['reports.audit_period', 'reports.view_employee_tx', 'banks.edit', 'banks.deactivate', 'banks.delete'] as const) {
      assert.equal(cashierPerms.includes(p), false, `cashier must not have ${p}`);
      assert.equal(pharmacistPerms.includes(p), false, `pharmacist must not have ${p}`);
      assert.equal(ownerPerms.includes(p), true, `owner must have ${p}`);
    }
    assert.equal(accountantPerms.includes('reports.audit_period'), true);
    assert.equal(accountantPerms.includes('banks.edit'), true);
    assert.equal(accountantPerms.includes('banks.delete'), false);
  });

  it('7. filters sales report by medicine, employee, transaction number, and neutralizes CSV formula injection', async () => {
    const f = createFixture();
    let s = f.state;
    const prod = getSellableProduct(s, f.orgId, f.branchId, 0);
    const saleRes = await postSaleTransaction(s, {
      orgId: f.orgId,
      branchId: f.branchId,
      actor: 'ahmed_pos',
      customerId: null,
      paymentMethod: 'cash',
      items: [{ productId: prod.id, qty: 1 }],
    });
    assert.equal(saleRes.ok, true);
    s = saleRes.state;
    const d = new Date(saleRes.invoice.createdAt);

    const match = buildSalesAuditReport(
      s,
      f.orgId,
      {
        mode: 'monthly',
        year: d.getFullYear(),
        month: d.getMonth() + 1,
        employee: 'ahmed_pos',
        productQuery: prod.barcode,
        transactionNo: saleRes.invoice.receiptNo,
      },
      { language: 'ar' },
    );
    assert.equal(match.txCount, 1);

    const miss = buildSalesAuditReport(
      s,
      f.orgId,
      { mode: 'monthly', year: d.getFullYear(), month: d.getMonth() + 1, employee: 'other_user' },
      { language: 'ar' },
    );
    assert.equal(miss.txCount, 0);

    // Formula-injection neutralization check
    assert.equal(sanitizeCsvCell('=SUM(A1:A5)'), `"'=SUM(A1:A5)"`);
    assert.equal(sanitizeCsvCell('+cmd|calc'), `"'+cmd|calc"`);
    assert.equal(sanitizeCsvCell('@evil'), `"'@evil"`);
    const csv = buildSafeCsvContent(['Col'], [['=1+1']]);
    assert.ok(csv.startsWith('\uFEFF'));
    assert.ok(csv.includes(`"'=1+1"`));
  });

  it('8. handles period bounds, previous period rollover, label formatting, and account masking', () => {
    const jan2026 = getPeriodBounds('monthly', { year: 2026, month: 1 });
    assert.equal(jan2026.fromDate, '2026-01-01');
    assert.equal(jan2026.toDate, '2026-01-31');
    const prevDec = getPreviousPeriodBounds('monthly', { year: 2026, month: 1 });
    assert.equal(prevDec.fromDate, '2025-12-01');
    assert.equal(prevDec.toDate, '2025-12-31');

    assert.equal(maskAccountNumber('1234567890', false), '******7890');
    assert.equal(maskAccountNumber('1234567890', true), '1234567890');
    assert.equal(
      formatBankAppLabel({ bankName: 'بنك الخرطوم', paymentAppType: 'bankak' }, null, 'ar'),
      'بنكك — بنك الخرطوم',
    );
    assert.equal(
      formatBankAppLabel({ bankName: 'أم درمان', paymentAppType: 'ocash' }, null, 'ar'),
      'أوكاش — أم درمان',
    );
  });
});
