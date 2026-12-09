import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  OperationLog,
  buildOperationsCsv,
  buildExtendedOperationsCsv,
  CSV_HEADER,
  EXTENDED_CSV_HEADER,
} from './operation-log';
import { P2P_STORAGE } from '../../core/storage';
import { MemoryStorage } from '../../core/memory-storage';
import { type Operation } from '@p2p/core';
import { OperationFormComponent, type OpDraft } from './operation-form.component';
import { OperationTableComponent } from './operation-table.component';

function op(over: Partial<Operation> = {}): Operation {
  return {
    id: Math.random().toString(36).slice(2),
    timestamp: '2026-01-01T00:00:00.000Z',
    type: 'buy',
    pair: 'USDT',
    vesAmount: 0,
    usdtAmount: 0,
    price: 0,
    merchantNote: '',
    fees: 0,
    notes: '',
    errorFree: false,
    ...over,
  };
}

describe('OperationLog', () => {
  let fixture: ComponentFixture<OperationLog>;
  let mem: MemoryStorage;

  beforeEach(() => {
    mem = new MemoryStorage();
    TestBed.configureTestingModule({
      imports: [OperationLog],
      providers: [{ provide: P2P_STORAGE, useValue: mem }],
    });
  });

  function create(): ComponentFixture<OperationLog> {
    return TestBed.createComponent(OperationLog);
  }

  it('Scenario B: buy 20,000 VES / 25 USDT @800 then sell 25 USDT @820 => PnL +500 VES', () => {
    const f = create();
    const c = f.componentInstance;
    c.operations.set([
      op({ id: 'a', type: 'buy', vesAmount: 20000, usdtAmount: 25, price: 800 }),
      op({ id: 'b', type: 'sell', usdtAmount: 25, price: 820 }),
    ]);
    f.detectChanges();
    expect(c.summary().pnlVes).toBe(500);
    expect(f.nativeElement.textContent).toContain('500');
  });

  it('zero-error streak updates on error-free tagging', () => {
    const f = create();
    const c = f.componentInstance;
    c.operations.set([op({ errorFree: true }), op({ errorFree: true }), op({ errorFree: false })]);
    expect(c.summary().zeroErrorStreak).toBe(0);
    c.operations.set([op({ errorFree: true }), op({ errorFree: true })]);
    expect(c.summary().zeroErrorStreak).toBe(2);
  });

  it('exposure (net USDT) and capital deployed (net VES) panel values', () => {
    const f = create();
    const c = f.componentInstance;
    c.operations.set([
      op({ id: 'a', type: 'buy', vesAmount: 20000, usdtAmount: 25, price: 800 }),
      op({ id: 'b', type: 'sell', usdtAmount: 25, price: 820 }),
    ]);
    expect(c.summary().exposure).toBe(0);
    expect(c.summary().capitalDeployed).toBe(-500);
  });

  it('export → import is lossless (state identical)', () => {
    const f = create();
    const c = f.componentInstance;
    c.form.set({
      type: 'buy',
      pair: 'USDT',
      vesAmount: 20000,
      usdtAmount: 25,
      price: 800,
      merchantNote: 'mercado',
      fees: 0,
      notes: '',
      errorFree: true,
    });
    c.add();
    const saved = c.operations()[0];
    const json = c.serializeBackup();
    const parsed = c.parseBackup(json);
    expect(parsed.length).toBe(1);
    expect(parsed[0]).toEqual(saved);
  });

  it('parseBackup rejects malformed backups', () => {
    const f = create();
    const c = f.componentInstance;
    expect(() => c.parseBackup('{"foo":1}')).toThrow();
    expect(() => c.parseBackup('not json')).toThrow();
  });

  it('add() appends an operation and persists it', () => {
    const f = create();
    const c = f.componentInstance;
    c.form.set({
      type: 'buy',
      pair: 'USDT',
      vesAmount: 20000,
      usdtAmount: 25,
      price: 800,
      merchantNote: 'mercado',
      fees: 0,
      notes: '',
      errorFree: false,
    });
    c.add();
    expect(c.operations().length).toBe(1);
    expect(c.operations()[0].vesAmount).toBe(20000);
    // persisted: a fresh component reading the same storage sees it
    const f2 = TestBed.createComponent(OperationLog);
    expect(f2.componentInstance.operations().length).toBe(1);
  });

  it('add() never stores NaN/negative money into the ledger', () => {
    const f = create();
    const c = f.componentInstance;
    c.form.set({
      type: 'buy',
      pair: 'USDT',
      vesAmount: Number.NaN,
      usdtAmount: -25,
      price: Number.POSITIVE_INFINITY,
      fees: Number.NEGATIVE_INFINITY,
      merchantNote: '',
      notes: '',
      errorFree: false,
    });
    c.add();
    const saved = c.operations()[0];
    expect(saved.vesAmount).toBe(0);
    expect(saved.usdtAmount).toBe(0);
    expect(saved.price).toBe(0);
    expect(saved.fees).toBe(0);
    // no NaN/Infinity leaks into the summary/PnL
    expect(Number.isFinite(c.summary().pnlVes)).toBe(true);
    expect(Number.isFinite(c.summary().pnlUsdt)).toBe(true);
  });

  it('clampMoney template helper collapses invalid money to 0', () => {
    const f = create();
    const c = f.componentInstance;
    expect(c.clampMoney(Number.NaN)).toBe(0);
    expect(c.clampMoney(-5)).toBe(0);
    expect(c.clampMoney(1200)).toBe(1200);
  });

  it('add() on a throwing storage still updates operations and sets the error signal (does not throw)', () => {
    const throwing: Storage = new MemoryStorage() as Storage;
    vi.spyOn(throwing, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    TestBed.overrideProvider(P2P_STORAGE, { useValue: throwing });
    const f = create();
    const c = f.componentInstance;
    c.form.set({
      type: 'buy',
      pair: 'USDT',
      vesAmount: 1000,
      usdtAmount: 1,
      price: 1000,
      merchantNote: '',
      fees: 0,
      notes: '',
      errorFree: false,
    });
    expect(() => c.add()).not.toThrow();
    expect(c.operations().length).toBe(1);
    expect(c.operations()[0].vesAmount).toBe(1000);
    expect(c.error()).toContain('No se pudo guardar');
    // a success path clears the error again
    c.error.set(null);
    vi.mocked(throwing.setItem).mockRestore();
    c.add();
    expect(c.error()).toBeNull();
  });

  it('addAssign appends a treasury assign operation and persists it through the same ledger', () => {
    const f = create();
    const c = f.componentInstance;
    c.assignDraft.set({
      vesAmount: 50000,
      bankAccountId: 'banesco-pm-1',
      notes: 'fondo',
      errorFree: true,
    });
    c.addAssign();
    expect(c.operations().length).toBe(1);
    const saved = c.operations()[0];
    expect(saved.type).toBe('assign');
    expect(saved.vesAmount).toBe(50000);
    expect(saved.bankAccountId).toBe('banesco-pm-1');
    // a fresh component reading the same storage sees it (same ledger key)
    const f2 = TestBed.createComponent(OperationLog);
    expect(f2.componentInstance.operations()).toHaveLength(1);
  });

  it('addAssign rejects invalid input and does not persist', () => {
    const f = create();
    const c = f.componentInstance;
    c.assignDraft.set({ vesAmount: 0, bankAccountId: '', notes: '', errorFree: true });
    c.addAssign();
    expect(c.operations().length).toBe(0);
  });

  describe('pair filter', () => {
    it('setPairFilter narrows visibleOps to the selected pair', () => {
      const f = create();
      const c = f.componentInstance;
      c.operations.set([
        op({ id: 'u1', pair: 'USDT' }),
        op({ id: 'e1', pair: 'EUR' }),
        op({ id: 'u2', pair: 'USDT' }),
      ]);
      expect(c.visibleOps().length).toBe(3);
      c.setPairFilter('EUR');
      expect(c.visibleOps().map((o) => o.id)).toEqual(['e1']);
      c.setPairFilter('USDT');
      expect(c.visibleOps().map((o) => o.id)).toEqual(['u1', 'u2']);
      c.setPairFilter('all');
      expect(c.visibleOps().length).toBe(3);
    });

    it('summary reflects only the filtered subset', () => {
      const f = create();
      const c = f.componentInstance;
      c.operations.set([
        op({ id: 'u1', type: 'buy', pair: 'USDT', vesAmount: 20000, usdtAmount: 25, price: 800 }),
        op({ id: 'u2', type: 'sell', pair: 'USDT', vesAmount: 20500, usdtAmount: 25, price: 820 }),
        op({ id: 'e1', type: 'buy', pair: 'EUR', vesAmount: 10000, usdtAmount: 10, price: 1000 }),
        op({ id: 'e2', type: 'sell', pair: 'EUR', vesAmount: 10200, usdtAmount: 10, price: 1020 }),
      ]);
      c.setPairFilter('EUR');
      expect(c.summary().operations).toBe(2);
      expect(c.summary().pnlVes).toBe(200);
      expect(c.summary().exposure).toBe(0);
      c.setPairFilter('all');
      expect(c.summary().operations).toBe(4);
      expect(c.summary().pnlVes).toBe(700);
    });

    it('filter control stays visible when the filtered list is empty so the user can switch back', () => {
      const f = create();
      const c = f.componentInstance;
      c.operations.set([op({ id: 'u1', pair: 'USDT' })]);
      f.detectChanges();
      c.setPairFilter('EUR');
      f.detectChanges();
      expect(c.visibleOps().length).toBe(0);
      // 5 selects: Tipo + Par + Contraparte CRM + Cuenta Bancaria in the form grid + the pair filter
      expect(f.nativeElement.querySelectorAll('select')).toHaveLength(5);
      expect(f.nativeElement.textContent).toContain('Aún no hay operaciones registradas.');
    });
  });
});

describe('buildOperationsCsv (CSV ledger export)', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [OperationLog],
      providers: [{ provide: P2P_STORAGE, useValue: new MemoryStorage() }],
    });
  });

  it('starts with a UTF-8 BOM and emits the es-VE header row', () => {
    const csv = buildOperationsCsv([]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain(CSV_HEADER);
    expect(csv.split('\r\n')[0].replace('\uFEFF', '')).toBe(
      'Fecha/Hora;Tipo;Par;Monto VES;Monto USDT;Precio;Comisiones;Sin errores;Comercio;Notas',
    );
  });

  it('serializes a full row with ; delimiters and CRLF endings', () => {
    const csv = buildOperationsCsv([
      {
        id: 'x',
        timestamp: '2026-08-29T10:00:00.000Z',
        type: 'buy',
        pair: 'USDT',
        vesAmount: 20000,
        usdtAmount: 25,
        price: 800,
        merchantNote: 'mercado X',
        fees: 5,
        notes: '',
        errorFree: true,
      },
    ]);
    const body = csv.replace('\uFEFF', '');
    const lines = body.split('\r\n');
    expect(lines).toHaveLength(3); // header + 1 row + trailing empty after final CRLF
    expect(lines[1]).toBe('2026-08-29T10:00:00.000Z;compra;USDT;20000;25;800;5;sí;mercado X;');
  });

  it('quotes fields containing ; or " and doubles embedded quotes', () => {
    const csv = buildOperationsCsv([
      {
        id: 'x',
        timestamp: '2026-08-29T10:00:00.000Z',
        type: 'sell',
        pair: 'EUR',
        vesAmount: 0,
        usdtAmount: 10,
        price: 1000,
        merchantNote: 'Hola; "amigo"',
        fees: 0,
        notes: 'l\u00ednea 1\nl\u00ednea 2',
        errorFree: false,
      },
    ]);
    const body = csv.replace('\uFEFF', '');
    const dataLine = body.split('\r\n')[1];
    expect(dataLine).toContain('"Hola; ""amigo"""');
    expect(dataLine).toContain('"l\u00ednea 1\nl\u00ednea 2"');
    expect(dataLine).toContain('venta;EUR');
    expect(dataLine).toContain(';no;');
  });

  it('export reflects the current pair filter (visibleOps)', () => {
    const f = TestBed.createComponent(OperationLog);
    const c = f.componentInstance;
    c.operations.set([
      op({ id: 'u1', pair: 'USDT', timestamp: 't' }),
      op({ id: 'e1', pair: 'EUR', timestamp: 't' }),
      op({ id: 'u2', pair: 'USDT', timestamp: 't' }),
    ]);
    c.setPairFilter('EUR');
    const csv = buildOperationsCsv(c.visibleOps());
    // EUR rows only — count occurrences of ';EUR;' plus check no USDT rows
    expect((csv.match(/;EUR;/g) ?? []).length).toBe(1);
    expect(csv).not.toContain(';USDT;');
  });

  it('buildExtendedOperationsCsv includes bank, payerName, counterparty and duration', () => {
    const csv = buildExtendedOperationsCsv(
      [
        op({
          id: 'ext1',
          timestamp: '2026-10-19T10:00:00.000Z',
          type: 'sell',
          pair: 'USDT',
          vesAmount: 100000,
          usdtAmount: 100,
          price: 1000,
          fees: 300,
          bankAccountId: 'banesco-pm-1',
          payerName: 'V-18452123',
          counterpartyId: 'cp-1',
          durationMs: 120000,
          errorFree: true,
          merchantNote: 'Ref: 998877',
        }),
      ],
      (accId) => (accId === 'banesco-pm-1' ? 'Banesco Pago Móvil' : ''),
      (cpId) => (cpId === 'cp-1' ? 'CriptoVzla_VIP' : ''),
    );
    expect(csv).toContain(EXTENDED_CSV_HEADER);
    expect(csv).toContain('Banesco Pago Móvil;V-18452123;CriptoVzla_VIP;120;sí;Ref: 998877;');
  });

  it('parseBackup preserves bankAccountId, counterpartyId, payerName, durationMs and sessionId', () => {
    const f = TestBed.createComponent(OperationLog);
    const c = f.componentInstance;
    const richOp = op({
      id: 'rich-1',
      bankAccountId: 'mercantil-pm-1',
      counterpartyId: 'cp-2',
      payerName: 'V-21334556',
      durationMs: 95000,
      sessionId: 'sess-123',
      vesAmount: 50000,
      usdtAmount: 50,
      price: 1000,
    });
    c.operations.set([richOp]);
    const json = c.serializeBackup();
    const parsed = c.parseBackup(json);
    expect(parsed[0]).toEqual(richOp);
  });

  it('detects duplicate bank references (Anti-Replay Guard) and supports cloning/editing operations', () => {
    const f = TestBed.createComponent(OperationLog);
    const c = f.componentInstance;
    const initial = op({
      id: 'op-1',
      type: 'buy',
      vesAmount: 50000,
      usdtAmount: 50,
      price: 1000,
      merchantNote: 'Ref: 77665544',
    });
    c.operations.set([initial]);

    // Typing the same reference triggers duplicateRefWarning
    c.patchForm({ merchantNote: 'Pago Movil Ref: 77665544' });
    expect(c.duplicateRefWarning()).toContain('77665544');

    // Editing the existing operation itself does not self-trigger duplicate warning
    c.startEditOperation(initial);
    expect(c.duplicateRefWarning()).toBeNull();
    c.patchForm({ vesAmount: 55000, usdtAmount: 55 });
    c.submitFromUi();
    expect(c.operations()[0].vesAmount).toBe(55000);
    expect(c.editingOpId()).toBeNull();

    // Cloning loads data into form without setting editingOpId
    c.cloneOperation(c.operations()[0]);
    expect(c.editingOpId()).toBeNull();
    expect(c.form().vesAmount).toBe(55000);
  });

  it('switches tabbed FIFO & SLA dock panels and expands backup drawer on demand', () => {
    const f = TestBed.createComponent(OperationLog);
    f.detectChanges();
    const c = f.componentInstance;
    const el = f.nativeElement as HTMLElement;

    expect(c.fifoControlTab()).toBe('lots');
    expect(el.textContent).toContain('Lotes (');
    expect(el.textContent).toContain('No tienes inventario abierto pendiente de liquidación.');

    c.fifoControlTab.set('cycles');
    f.detectChanges();
    expect(el.textContent).toContain('Win Rate Histórico');

    c.fifoControlTab.set('desk');
    f.detectChanges();
    expect(el.textContent).toContain('Capital Comprometido');
    expect(el.textContent).toContain('Profit Factor');
    expect(el.textContent).toContain('Barrer Utilidad Hoy a Finanzas 360');

    // Backup panel starts collapsed and expands on button click
    const toggleBtn = el.querySelector('app-backup-panel button[aria-expanded]') as HTMLButtonElement;
    expect(toggleBtn).toBeTruthy();
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
    toggleBtn.click();
    f.detectChanges();
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');
    expect(el.textContent).toContain('Exportar CSV (Excel)');
  });

  it('reports LOCAL_ONLY vs NATIVE_SYNCED honestly on mcpLedgerSyncState', async () => {
    const f = TestBed.createComponent(OperationLog);
    const c = f.componentInstance;

    const addSpy = vi.spyOn(c.mcpService, 'addOperationEntry').mockResolvedValueOnce({
      success: true,
      result: { recorded: true, simulated: true },
    } as Awaited<ReturnType<typeof c.mcpService.addOperationEntry>>);

    c.patchForm({ type: 'buy', pair: 'USDT', vesAmount: 20000, usdtAmount: 25, price: 800, errorFree: true });
    c.submitFromUi();
    await new Promise((r) => setTimeout(r, 0));
    expect(c.mcpLedgerSyncState()).toBe('LOCAL_ONLY');
    expect(c.mcpLedgerSynced()).toBe(false);

    addSpy.mockResolvedValueOnce({
      success: true,
      result: { recorded: true, simulated: false },
    } as Awaited<ReturnType<typeof c.mcpService.addOperationEntry>>);

    c.patchForm({ type: 'sell', pair: 'USDT', vesAmount: 20500, usdtAmount: 25, price: 820, errorFree: true });
    c.submitFromUi();
    await new Promise((r) => setTimeout(r, 0));
    expect(c.mcpLedgerSyncState()).toBe('NATIVE_SYNCED');
    expect(c.mcpLedgerSynced()).toBe(true);
  });

  it('audits pre-trade risk via runPreTradeMcpGate (blacklist block vs clean account)', async () => {
    const f = TestBed.createComponent(OperationLog);
    const c = f.componentInstance;
    const firstAcc = c.accountsService.accounts()[0];

    // Blacklisted cedula from fallback (V-28999888) must trigger BLOCK
    c.patchForm({
      type: 'sell',
      pair: 'USDT',
      vesAmount: 10000,
      usdtAmount: 12.5,
      price: 800,
      payerName: 'Pedro V-28999888',
      bankAccountId: firstAcc.id,
    });
    await c.runPreTradeMcpGate();
    expect(c.preTradeMcpAudit()?.verdict).toBe('BLOCK');
    expect(c.preTradeMcpAudit()?.blacklistFlagged).toBe(true);

    // Clean order with valid price/account returns GO with measured saturation %
    c.patchForm({
      type: 'buy',
      pair: 'USDT',
      vesAmount: 8000,
      usdtAmount: 10,
      price: 800,
      payerName: 'Carlos Limpio V-12345678',
      bankAccountId: firstAcc.id,
    });
    await c.runPreTradeMcpGate();
    expect(c.preTradeMcpAudit()?.blacklistFlagged).toBe(false);
    expect(c.preTradeMcpAudit()?.saturationPct).not.toBeNull();
    expect(['GO', 'CAUTION']).toContain(c.preTradeMcpAudit()?.verdict);
  });

  it('sweeps today realized P2P profit to Finanzas 360 in 1 click', () => {
    const f = TestBed.createComponent(OperationLog);
    const c = f.componentInstance;

    c.patchForm({ type: 'buy', pair: 'USDT', vesAmount: 20000, usdtAmount: 25, price: 800, errorFree: true });
    c.submitFromUi();
    c.patchForm({ type: 'sell', pair: 'USDT', vesAmount: 20500, usdtAmount: 25, price: 820, errorFree: true });
    c.submitFromUi();

    c.sweepTodayProfitToFinance360();
    const res = c.lastF360SweepResult();
    expect(res?.success).toBe(true);
    expect(res?.profitVes).toBe(500);
    expect(res?.profitUsd).toBeGreaterThan(0);
  });

  it('persists 3-slot transit drafts in StorageService and paginates large operation tables', () => {
    const emptyDraft: OpDraft = {
      type: 'buy',
      pair: 'USDT',
      vesAmount: 0,
      usdtAmount: 0,
      price: 0,
      merchantNote: '',
      fees: 0,
      notes: '',
      errorFree: false,
      bankAccountId: '',
      counterpartyId: '',
      payerName: '',
    };

    const formFixture1 = TestBed.createComponent(OperationFormComponent);
    formFixture1.componentRef.setInput('form', {
      ...emptyDraft,
      vesAmount: 42000,
      usdtAmount: 50,
      price: 840,
      payerName: 'Slot 1 Trader',
    });
    formFixture1.detectChanges();
    formFixture1.componentInstance.selectSlot(1);

    const formFixture2 = TestBed.createComponent(OperationFormComponent);
    formFixture2.componentRef.setInput('form', { ...emptyDraft });
    formFixture2.detectChanges();
    expect(formFixture2.componentInstance.getSlotDraft(0).vesAmount).toBe(42000);
    expect(formFixture2.componentInstance.getSlotDraft(0).payerName).toBe('Slot 1 Trader');

    // Pagination over 60 rows defaults to 50 rows on page 1 and 10 on page 2
    const rows60: Operation[] = Array.from({ length: 60 }, (_, idx) =>
      op({ id: `pg-${idx}`, vesAmount: 1000 + idx, usdtAmount: 2, price: 500 }),
    );
    const tableFixture = TestBed.createComponent(OperationTableComponent);
    tableFixture.componentRef.setInput('operations', rows60);
    tableFixture.componentRef.setInput('visibleOps', rows60);
    tableFixture.detectChanges();

    const table = tableFixture.componentInstance;
    expect(table.pageSize()).toBe(50);
    expect(table.totalPages()).toBe(2);
    expect(table.paginatedOps().length).toBe(50);
    table.nextPage();
    expect(table.clampedPage()).toBe(2);
    expect(table.paginatedOps().length).toBe(10);
  });

  it('hydrates active Binance SAPI in-transit order to form and triggers Pre-Trade MCP Gate', async () => {
    const f = TestBed.createComponent(OperationLog);
    const c = f.componentInstance;
    const gateSpy = vi.spyOn(c, 'runPreTradeMcpGate').mockResolvedValue();

    c.hydrateActiveSapiOrderToSlot({
      orderNumber: '20998877665544',
      tradeType: 'SELL',
      asset: 'USDT',
      totalPrice: 24600,
      amount: 30,
      unitPrice: 820,
      counterpartyNickname: 'CompradorRapidoVE',
      orderStatus: 'BUYER_PAYED',
      advNo: 'ADV-77',
    });

    expect(c.form().type).toBe('sell');
    expect(c.form().vesAmount).toBe(24600);
    expect(c.form().usdtAmount).toBe(30);
    expect(c.form().binanceOrderNumber).toBe('20998877665544');
    expect(gateSpy).toHaveBeenCalledTimes(1);
  });

  it('compiles dispute dossier and stamps real Evidence Vault SHA-256 onto operation', async () => {
    const f = TestBed.createComponent(OperationLog);
    const c = f.componentInstance;

    const targetOp = op({
      id: 'op-dispute-1',
      type: 'sell',
      vesAmount: 16400,
      usdtAmount: 20,
      price: 820,
      merchantNote: 'Ref: 44556677',
      payerName: 'Usuario Disputa',
    });
    c.operations.set([targetOp]);

    vi.spyOn(c.mcpService, 'exportEvidenceDossier').mockResolvedValue({
      success: true,
      result: {
        filename: 'dispute-OP-OP-DISP-2026-01-01.json',
        sha256: 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90',
        simulated: false,
      },
    } as Awaited<ReturnType<typeof c.mcpService.exportEvidenceDossier>>);

    await c.generateDisputeDossierForOp(targetOp);

    expect(c.activeDisputeDossier()?.evidenceSha256).toContain('a1b2c3d4e5f60718');
    expect(c.operations()[0].evidenceSha256).toContain('a1b2c3d4e5f60718');
    expect(c.operations()[0].evidenceFilename).toBe('dispute-OP-OP-DISP-2026-01-01.json');
  });

  it('blocks duplicate inbound bank payment via anti-replay and loads clean payment into form', () => {
    const f = TestBed.createComponent(OperationLog);
    const c = f.componentInstance;
    vi.spyOn(c, 'runPreTradeMcpGate').mockResolvedValue();

    c.operations.set([
      op({ id: 'op-ref-1', vesAmount: 10000, usdtAmount: 12.5, price: 800, merchantNote: 'Ref: 77889900' }),
    ]);

    c.inboundQueue.clearAll();
    c.inboundQueue.enqueue({
      source: 'IMAP_SQLITE',
      bank: 'BANESCO',
      reference: '77889900',
      amountVes: 10000,
      receivedAt: Date.now(),
    });
    const dupEntry = c.pendingInboundPayments()[0];
    expect(dupEntry.duplicateOp?.id).toBe('op-ref-1');
    c.applyInboundPaymentToSlot(dupEntry.item);
    // Still pending because anti-replay blocked applying it
    expect(c.inboundQueue.pendingCount()).toBe(1);

    c.inboundQueue.enqueue({
      source: 'IMAP_SQLITE',
      bank: 'BANESCO',
      reference: '11223399',
      amountVes: 16400,
      payerName: 'Pagador Nuevo',
      receivedAt: Date.now(),
    });
    const cleanEntry = c.pendingInboundPayments().find((e) => e.item.reference === '11223399')!;
    expect(cleanEntry.duplicateOp).toBeNull();
    c.applyInboundPaymentToSlot(cleanEntry.item);
    expect(c.form().vesAmount).toBe(16400);
    expect(c.form().receiptReference).toBe('11223399');
  });

  it('hydrates and mirrors operations to Electron SQLite WAL bridge when available', async () => {
    const sqliteSaved: unknown[] = [];
    const sqliteDeleted: string[] = [];
    const existingSqliteOp = op({
      id: 'sqlite-op-1',
      timestamp: '2026-12-09T09:00:00.000Z',
      type: 'buy',
      vesAmount: 40000,
      usdtAmount: 50,
      price: 800,
      errorFree: true,
    });

    const prevElectron = (window as unknown as { electron?: unknown }).electron;
    (window as unknown as { electron?: unknown }).electron = {
      db: {
        listOperationRecords: vi.fn().mockResolvedValue([
          { id: existingSqliteOp.id, rawJson: JSON.stringify(existingSqliteOp) },
        ]),
        saveOperationRecord: vi.fn().mockImplementation(async (rec: unknown) => {
          sqliteSaved.push(rec);
          return true;
        }),
        deleteOperationRecord: vi.fn().mockImplementation(async (id: string) => {
          sqliteDeleted.push(id);
          return true;
        }),
      },
    };

    try {
      const f = TestBed.createComponent(OperationLog);
      const c = f.componentInstance;
      await c.hydrateFromSqliteWal();

      expect(c.sqliteWalHydrated()).toBe(true);
      expect(c.operations().some((o) => o.id === 'sqlite-op-1')).toBe(true);

      c.patchForm({ type: 'sell', pair: 'USDT', vesAmount: 20500, usdtAmount: 25, price: 820, errorFree: true });
      c.submitFromUi();
      await new Promise((r) => setTimeout(r, 0));
      expect(sqliteSaved.length).toBeGreaterThanOrEqual(1);
      expect(c.mcpLedgerSyncState()).toBe('NATIVE_SYNCED');

      c.remove('sqlite-op-1');
      await new Promise((r) => setTimeout(r, 0));
      expect(sqliteDeleted).toContain('sqlite-op-1');
    } finally {
      (window as unknown as { electron?: unknown }).electron = prevElectron;
    }
  });

  it('generates an immutable SHA-256 ShiftClosureReport when closing an active shift session', async () => {
    const f = TestBed.createComponent(OperationLog);
    const c = f.componentInstance;

    c.startShiftSession();
    c.patchForm({ type: 'buy', pair: 'USDT', vesAmount: 20000, usdtAmount: 25, price: 800, errorFree: true });
    c.submitFromUi();
    c.patchForm({ type: 'sell', pair: 'USDT', vesAmount: 20600, usdtAmount: 25, price: 824, errorFree: true });
    c.submitFromUi();

    await c.closeShiftSession();
    const report = c.activeShiftClosureReport();
    expect(report).not.toBeNull();
    expect(report!.operationsCount).toBe(2);
    expect(report!.realizedPnlVes).toBe(600);
    expect(report!.sha256Fingerprint.length).toBeGreaterThanOrEqual(16);
    expect(report!.bankBalances.length).toBeGreaterThan(0);
  });
});

