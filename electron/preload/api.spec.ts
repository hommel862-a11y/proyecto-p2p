import { describe, it, expect } from 'vitest';
import { createP2PApi, EXPOSED_API_KEYS, ALLOWED_CHANNELS } from './api';

describe('Electron preload bridge (secure IPC)', () => {
  it('exposes only the narrow allow-listed API surface', () => {
    const api = createP2PApi(() => Promise.resolve('1.0.0'));
    expect(Object.keys(api).sort()).toEqual([...EXPOSED_API_KEYS].sort());
    // No raw ipcRenderer / node primitives are ever exposed to the renderer.
    expect(Object.keys(api)).not.toContain('ipcRenderer');
  });

  it('forwards getVersion to the app:get-version channel only', async () => {
    const calls: string[] = [];
    const api = createP2PApi((channel) => {
      calls.push(channel);
      return Promise.resolve('9.9.9');
    });
    const version = await api.getVersion();
    expect(calls).toEqual(['app:get-version']);
    expect(version).toBe('9.9.9');
  });

  it('forwards fetchBinanceP2p to the p2p:fetch-binance channel', async () => {
    const calls: { channel: string; args: unknown[] }[] = [];
    const api = createP2PApi((channel, ...args) => {
      calls.push({ channel, args });
      return Promise.resolve({ data: [] });
    });
    const res = await api.fetchBinanceP2p({ asset: 'USDT', fiat: 'VES', tradeType: 'BUY' });
    expect(calls).toEqual([
      { channel: 'p2p:fetch-binance', args: [{ asset: 'USDT', fiat: 'VES', tradeType: 'BUY' }] },
    ]);
    expect(res).toEqual({ data: [] });
  });

  it('forwards fetchBinanceSpotTicker to the p2p:fetch-binance-spot channel', async () => {
    const calls: { channel: string; args: unknown[] }[] = [];
    const api = createP2PApi((channel, ...args) => {
      calls.push({ channel, args });
      return Promise.resolve({ symbol: 'USDCUSDT', bidPrice: '0.9998', askPrice: '1.0000' });
    });
    const res = await api.fetchBinanceSpotTicker('USDCUSDT');
    expect(calls).toEqual([
      { channel: 'p2p:fetch-binance-spot', args: ['USDCUSDT'] },
    ]);
    expect(res).toEqual({ symbol: 'USDCUSDT', bidPrice: '0.9998', askPrice: '1.0000' });
  });

  it('forwards fetchBinanceC2cOrders to the p2p:fetch-binance-c2c-orders channel', async () => {
    const calls: { channel: string; args: unknown[] }[] = [];
    const api = createP2PApi((channel, ...args) => {
      calls.push({ channel, args });
      return Promise.resolve({ data: [] });
    });
    const req = { apiKey: 'bk', apiSecret: 'bs', tradeType: 'BUY' as const };
    const res = await api.fetchBinanceC2cOrders(req);
    expect(calls).toEqual([
      { channel: 'p2p:fetch-binance-c2c-orders', args: [req] },
    ]);
    expect(res).toEqual({ data: [] });
  });

  it('forwards fetchBybitP2p to the p2p:fetch-bybit-p2p channel', async () => {
    const calls: { channel: string; args: unknown[] }[] = [];
    const api = createP2PApi((channel, ...args) => {
      calls.push({ channel, args });
      return Promise.resolve({ result: { items: [] } });
    });
    const res = await api.fetchBybitP2p({
      apiKey: 'key',
      apiSecret: 'secret',
      tokenId: 'USDT',
      currencyId: 'VES',
      side: 1,
    });
    expect(calls).toEqual([
      {
        channel: 'p2p:fetch-bybit-p2p',
        args: [{ apiKey: 'key', apiSecret: 'secret', tokenId: 'USDT', currencyId: 'VES', side: 1 }],
      },
    ]);
    expect((res as { result: { items: unknown[] } }).result.items).toEqual([]);
  });

  it('forwards fetchElDoradoQuote to the p2p:fetch-eldorado-quote channel', async () => {
    const calls: { channel: string; args: unknown[] }[] = [];
    const api = createP2PApi((channel, ...args) => {
      calls.push({ channel, args });
      return Promise.resolve({ quote: { rate: 4380 } });
    });
    const res = await api.fetchElDoradoQuote({
      clientId: 'client',
      referralId: 'ref',
      direction: 'buy',
    });
    expect(calls).toEqual([
      {
        channel: 'p2p:fetch-eldorado-quote',
        args: [{ clientId: 'client', referralId: 'ref', direction: 'buy' }],
      },
    ]);
    expect((res as { quote: { rate: number } }).quote.rate).toBe(4380);
  });

  it('forwards crypto & vault methods and blocks crypto:decrypt oracle exposure', async () => {
    const calls: { channel: string; args: unknown[] }[] = [];
    const api = createP2PApi((channel, ...args) => {
      calls.push({ channel, args });
      if (channel === 'crypto:is-available') return Promise.resolve(true);
      if (channel === 'crypto:encrypt') return Promise.resolve('encrypted_base64');
      if (channel === 'vault:set') return Promise.resolve(true);
      if (channel === 'vault:get') return Promise.resolve('vault_secret');
      if (channel === 'vault:has') return Promise.resolve(true);
      if (channel === 'vault:delete') return Promise.resolve(true);
      return Promise.resolve(null);
    });

    const isAvail = await api.crypto.isAvailable();
    const encrypted = await api.crypto.encrypt('my_api_key');
    const stored = await api.crypto.vaultSet?.('gemini_api_key', 'AIza-secret');
    const fetched = await api.crypto.vaultGet?.('gemini_api_key');
    const has = await api.crypto.vaultHas?.('gemini_api_key');
    const deleted = await api.crypto.vaultDelete?.('gemini_api_key');

    expect((api.crypto as Record<string, unknown>)['decrypt']).toBeUndefined();
    expect(ALLOWED_CHANNELS as readonly string[]).not.toContain('crypto:decrypt');
    expect(isAvail).toBe(true);
    expect(encrypted).toBe('encrypted_base64');
    expect(stored).toBe(true);
    expect(fetched).toBe('vault_secret');
    expect(has).toBe(true);
    expect(deleted).toBe(true);
    expect(calls).toEqual([
      { channel: 'crypto:is-available', args: [] },
      { channel: 'crypto:encrypt', args: ['my_api_key'] },
      { channel: 'vault:set', args: [{ key: 'gemini_api_key', secret: 'AIza-secret' }] },
      { channel: 'vault:get', args: [{ key: 'gemini_api_key' }] },
      { channel: 'vault:has', args: [{ key: 'gemini_api_key' }] },
      { channel: 'vault:delete', args: [{ key: 'gemini_api_key' }] },
    ]);
  });

  it('forwards db and killswitch methods to their respective IPC channels', async () => {
    const calls: { channel: string; args: unknown[] }[] = [];
    const api = createP2PApi((channel, ...args) => {
      calls.push({ channel, args });
      if (channel === 'p2p:db-save-order') return Promise.resolve(true);
      if (channel === 'p2p:killswitch-trigger') return Promise.resolve(true);
      if (channel === 'p2p:killswitch-reset') {
        return Promise.resolve({ ok: true, isTriggered: false });
      }
      return Promise.resolve(null);
    });

    await api.db.saveOrder({ orderId: 'ORD-1' });
    await api.killswitch.trigger({ reason: 'Emergencia' });
    const resetRes = await api.killswitch.reset?.({
      confirmPhrase: 'CONFIRMAR-RESET',
      source: 'RiskRulesUI',
    });

    expect(ALLOWED_CHANNELS as readonly string[]).toContain('p2p:killswitch-reset');
    expect(resetRes).toEqual({ ok: true, isTriggered: false });
    expect(calls).toEqual([
      { channel: 'p2p:db-save-order', args: [{ orderId: 'ORD-1' }] },
      { channel: 'p2p:killswitch-trigger', args: [{ reason: 'Emergencia' }] },
      {
        channel: 'p2p:killswitch-reset',
        args: [{ confirmPhrase: 'CONFIRMAR-RESET', source: 'RiskRulesUI' }],
      },
    ]);
  });

  it('forwards copilot methods to copilot:* IPC channels', async () => {
    const calls: { channel: string; args: unknown[] }[] = [];
    const api = createP2PApi((channel, ...args) => {
      calls.push({ channel, args });
      if (channel === 'copilot:send-message') return Promise.resolve({ reply: 'ok' });
      if (channel === 'copilot:execute-plan') return Promise.resolve({ success: true });
      return Promise.resolve([]);
    });

    await api.copilot.sendMessage({ prompt: 'analizar mercado' });
    await api.copilot.executePlan({ planId: 'PLAN-123' });
    await api.copilot.getWatcherStatus();
    await api.copilot.setWatcherConfig({ enabled: false, minNetSpreadPct: 1.5 });
    await (api.copilot as any).runMonteCarlo({ offers: [], config: {} });

    expect(calls).toEqual([
      { channel: 'copilot:send-message', args: [{ prompt: 'analizar mercado' }] },
      { channel: 'copilot:execute-plan', args: [{ planId: 'PLAN-123' }] },
      { channel: 'copilot:get-watcher-status', args: [] },
      { channel: 'copilot:set-watcher-config', args: [{ enabled: false, minNetSpreadPct: 1.5 }] },
      { channel: 'copilot:run-monte-carlo', args: [{ offers: [], config: {} }] },
    ]);
  });

  it('forwards screenPipe methods to p2p:screen-pipe-* channels', async () => {
    const calls: { channel: string; args: unknown[] }[] = [];
    const api = createP2PApi((channel, ...args) => {
      calls.push({ channel, args });
      if (channel === 'p2p:screen-pipe-sources')
        return Promise.resolve([{ id: 'src-1', name: 'Screen 1' }]);
      if (channel === 'p2p:screen-pipe-capture')
        return Promise.resolve({ dataUrl: 'data:...', timestampMs: 12345 });
      return Promise.resolve(null);
    });

    const sources = await api.screenPipe.getSources();
    const capture = await api.screenPipe.capture('src-1');

    expect(sources).toEqual([{ id: 'src-1', name: 'Screen 1' }]);
    expect(capture).toEqual({ dataUrl: 'data:...', timestampMs: 12345 });
    expect(calls).toEqual([
      { channel: 'p2p:screen-pipe-sources', args: [] },
      { channel: 'p2p:screen-pipe-capture', args: [{ sourceId: 'src-1' }] },
    ]);
  });

  it('forwards mcp methods to p2p:mcp-* channels', async () => {
    const calls: { channel: string; args: unknown[] }[] = [];
    const api = createP2PApi((channel, ...args) => {
      calls.push({ channel, args });
      if (channel === 'p2p:mcp-status') {
        return Promise.resolve({
          servers: [],
          recentAuditLogs: [],
          totalCallsServed: 0,
          activeTransport: 'stdio',
        });
      }
      if (channel === 'p2p:mcp-test-tool') {
        return Promise.resolve({ success: true, executionTimeMs: 12 });
      }
      return Promise.resolve(null);
    });

    const status = await api.mcp.getStatus();
    const testResult = await api.mcp.testTool('calculate_spread', {
      buyPrice: 100,
      sellPrice: 101,
    });

    expect(status.activeTransport).toBe('stdio');
    expect(testResult.success).toBe(true);
    expect(calls).toEqual([
      { channel: 'p2p:mcp-status', args: [] },
      {
        channel: 'p2p:mcp-test-tool',
        args: [{ toolName: 'calculate_spread', args: { buyPrice: 100, sellPrice: 101 } }],
      },
    ]);
  });

  it('forwards clipboard methods and registers payment listeners', async () => {
    const calls: { channel: string; args: unknown[] }[] = [];
    const listenCalls: { channel: string; listener: unknown }[] = [];

    const api = createP2PApi(
      (channel, ...args) => {
        calls.push({ channel, args });
        if (channel === 'p2p:clipboard-watcher-toggle') return Promise.resolve(true);
        if (channel === 'p2p:clipboard-watcher-status')
          return Promise.resolve({ enabled: true, pollIntervalMs: 900 });
        return Promise.resolve(null);
      },
      (channel, listener) => {
        listenCalls.push({ channel, listener });
        return () => {};
      },
    );

    const toggled = await api.clipboard.toggleWatcher(true);
    const status = await api.clipboard.getWatcherStatus();

    let receivedPayload: unknown = null;
    const unsub = api.clipboard.onPaymentDetected((p) => {
      receivedPayload = p;
    });

    expect(toggled).toBe(true);
    expect(status.enabled).toBe(true);
    expect(calls).toEqual([
      { channel: 'p2p:clipboard-watcher-toggle', args: [{ enabled: true }] },
      { channel: 'p2p:clipboard-watcher-status', args: [] },
    ]);
    expect(listenCalls.length).toBe(1);
    expect(listenCalls[0].channel).toBe('p2p:clipboard-payment-detected');
    expect(typeof unsub).toBe('function');
  });

  it('forwards db audit and operation record methods to their IPC channels', async () => {
    const calls: { channel: string; args: unknown[] }[] = [];
    const api = createP2PApi((channel, ...args) => {
      calls.push({ channel, args });
      if (channel === 'p2p:db-save-audit-log') return Promise.resolve(true);
      if (channel === 'p2p:db-save-operation-record') return Promise.resolve(true);
      return Promise.resolve([]);
    });

    const savedAudit = await api.db.saveAuditLog({ eventType: 'login', timestamp: 1710000000 });
    const auditLogs = await api.db.listAuditLogs({ limit: 10, offset: 0 });
    const savedOperation = await api.db.saveOperationRecord({
      operation: 'sync-orders',
      timestamp: 1710000001,
    });
    const operationRecords = await api.db.listOperationRecords({ limit: 5, offset: 0 });

    expect(savedAudit).toBe(true);
    expect(savedOperation).toBe(true);
    expect(auditLogs).toEqual([]);
    expect(operationRecords).toEqual([]);
    expect(calls).toEqual([
      {
        channel: 'p2p:db-save-audit-log',
        args: [{ eventType: 'login', timestamp: 1710000000 }],
      },
      { channel: 'p2p:db-list-audit-logs', args: [{ limit: 10, offset: 0 }] },
      {
        channel: 'p2p:db-save-operation-record',
        args: [{ operation: 'sync-orders', timestamp: 1710000001 }],
      },
      { channel: 'p2p:db-list-operation-records', args: [{ limit: 5, offset: 0 }] },
    ]);
  });

  it('allow-lists the db audit and operation record channels', () => {
    const auditAndOperationChannels = [
      'p2p:db-save-audit-log',
      'p2p:db-list-audit-logs',
      'p2p:db-save-operation-record',
      'p2p:db-list-operation-records',
    ];
    for (const channel of auditAndOperationChannels) {
      expect(ALLOWED_CHANNELS as readonly string[]).toContain(channel);
    }
  });

  it('forwards bank account db operations over IPC and allow-lists their channels', async () => {
    const calls: { channel: string; args: unknown[] }[] = [];
    const api = createP2PApi((channel, ...args) => {
      calls.push({ channel, args });
      if (channel === 'p2p:db-save-bank-account') return Promise.resolve(true);
      if (channel === 'p2p:db-delete-bank-account') return Promise.resolve(true);
      if (channel === 'p2p:db-get-bank-account') return Promise.resolve({ id: 'acc-1' });
      return Promise.resolve([]);
    });

    const account = { id: 'acc-1', bankName: 'Banesco' };
    const saved = await api.db.saveBankAccount(account);
    const retrieved = await api.db.getBankAccount('acc-1');
    const listed = await api.db.listBankAccounts({ status: 'ACTIVE' });
    const deleted = await api.db.deleteBankAccount('acc-1');

    expect(saved).toBe(true);
    expect(retrieved).toEqual({ id: 'acc-1' });
    expect(listed).toEqual([]);
    expect(deleted).toBe(true);

    expect(calls).toEqual([
      { channel: 'p2p:db-save-bank-account', args: [account] },
      { channel: 'p2p:db-get-bank-account', args: ['acc-1'] },
      { channel: 'p2p:db-list-bank-accounts', args: [{ status: 'ACTIVE' }] },
      { channel: 'p2p:db-delete-bank-account', args: ['acc-1'] },
    ]);

    const bankAccountChannels = [
      'p2p:db-save-bank-account',
      'p2p:db-get-bank-account',
      'p2p:db-list-bank-accounts',
      'p2p:db-delete-bank-account',
    ];
    for (const ch of bankAccountChannels) {
      expect(ALLOWED_CHANNELS as readonly string[]).toContain(ch);
    }
  });

  it('keeps domain math out of IPC (consumed directly from @p2p/core in the web bundle)', () => {
    // No channel carries spread/income/rules payloads — those live in core.
    expect(
      (ALLOWED_CHANNELS as readonly string[]).filter((c) => c.startsWith('core:')),
    ).toHaveLength(0);
  });

  it('forwards decision journal ops over the single allow-listed channel', async () => {
    const calls: { channel: string; args: unknown[] }[] = [];
    const api = createP2PApi((channel, ...args) => {
      calls.push({ channel, args });
      if (channel === 'p2p:db-decision-journal') return Promise.resolve({ id: 1 });
      return Promise.resolve(null);
    });

    const snapshot = await api.decisionJournal.invoke('appendMarketSnapshot', {
      obi: 0.4,
      bidUsd: 26.1,
      askUsd: 26.4,
      nBids: 7,
      nAsks: 9,
      stale: false,
    });

    expect(snapshot).toEqual({ id: 1 });
    expect(calls).toEqual([
      {
        channel: 'p2p:db-decision-journal',
        args: [
          {
            op: 'appendMarketSnapshot',
            payload: { obi: 0.4, bidUsd: 26.1, askUsd: 26.4, nBids: 7, nAsks: 9, stale: false },
          },
        ],
      },
    ]);
  });

  it('sends the uniform { op, payload } wire shape, including for argument-less ops', async () => {
    const calls: { channel: string; args: unknown[] }[] = [];
    const api = createP2PApi((channel, ...args) => {
      calls.push({ channel, args });
      return Promise.resolve(null);
    });

    // No payload at all: the key must still be present and undefined, never omitted,
    // so the main process can narrow on `op` and read `payload` uniformly.
    await api.decisionJournal.invoke('getVerificationSummary');

    expect(calls).toEqual([
      {
        channel: 'p2p:db-decision-journal',
        args: [{ op: 'getVerificationSummary', payload: undefined }],
      },
    ]);
  });

  it('allow-lists the decision journal channel exactly once', () => {
    const occurrences = (ALLOWED_CHANNELS as readonly string[]).filter(
      (c) => c === 'p2p:db-decision-journal',
    );
    expect(occurrences).toHaveLength(1);
  });

  it('never leaks a raw ipc primitive through the journal bridge', () => {
    const api = createP2PApi(() => Promise.resolve(null));
    // The journal seam exposes exactly one function and nothing else: no channel
    // string, no ipcRenderer, no direct send/invoke.
    expect(Object.keys(api.decisionJournal)).toEqual(['invoke']);
    expect((api.decisionJournal as unknown as Record<string, unknown>).ipcRenderer).toBeUndefined();
  });

  it('exposes the ARM multi-workspace channels strictly in ALLOWED_CHANNELS', async () => {
    const calls: { channel: string; args: unknown[] }[] = [];
    const api = createP2PApi((channel, ...args) => {
      calls.push({ channel, args });
      return Promise.resolve([]);
    });

    await api.arm?.listLeads('ARM_B2B');
    await api.arm?.resolveApproval({
      id: 'app-1',
      status: 'APPROVED',
    });

    expect(calls[0]).toEqual({ channel: 'arm:list-leads', args: ['ARM_B2B'] });
    expect(calls[1].channel).toBe('arm:resolve-approval');
    expect(ALLOWED_CHANNELS as readonly string[]).toContain('arm:list-leads');
    expect(ALLOWED_CHANNELS as readonly string[]).toContain('arm:resolve-approval');
    expect(ALLOWED_CHANNELS as readonly string[]).toContain('arm:list-shadow-examples');
  });

  it('forwards ARM bank rail, payment receipt, and treasury settlement channels via ALLOWED_CHANNELS', async () => {
    const calls: { channel: string; args: unknown[] }[] = [];
    const api = createP2PApi((channel, ...args) => {
      calls.push({ channel, args });
      if (channel === 'arm:list-bank-rails') {
        return Promise.resolve([{ id: 'rail-1', workspaceId: 'P2P_DESK', bankName: 'Banesco' }]);
      }
      if (channel === 'arm:record-payment-receipt') {
        return Promise.resolve({ recorded: false, collision: true, existingDealId: 'DEAL-1' });
      }
      if (channel === 'arm:record-treasury-settlement') {
        return Promise.resolve({
          recorded: true,
          duplicate: false,
          settlement: {
            id: 'SETTLE-1',
            sourceWorkspace: 'P2P_DESK',
            targetWorkspace: 'FINANCE_360',
            idempotencyKey: 'k1',
            netProfitUsdt: 150,
            settlementDate: '2026-11-18',
            createdAt: 1700000000000,
          },
        });
      }
      return Promise.resolve({ id: 'rail-1' });
    });

    const railPayload = {
      id: 'rail-1',
      workspaceId: 'P2P_DESK' as const,
      bankName: 'Banesco',
      currency: 'VES',
      holderDetails: 'Titular',
      currentBalanceFiat: 50000,
      maxDailyCapFiat: 200000,
      status: 'AVAILABLE',
    };
    await api.arm?.upsertBankRail(railPayload);
    const listed = await api.arm?.listBankRails('P2P_DESK');
    const receiptRes = await api.arm?.recordPaymentReceipt({
      workspaceId: 'P2P_DESK',
      bankRailId: 'rail-1',
      referenceCode: '99887766',
      amountFiat: 12000,
      dealId: 'DEAL-2',
    });
    const settlementRes = await api.arm?.recordTreasurySettlement({
      id: 'SETTLE-1',
      sourceWorkspace: 'P2P_DESK',
      targetWorkspace: 'FINANCE_360',
      idempotencyKey: 'k1',
      netProfitUsdt: 150,
      settlementDate: '2026-11-18',
    });

    expect(listed).toHaveLength(1);
    expect(receiptRes).toEqual({ recorded: false, collision: true, existingDealId: 'DEAL-1' });
    expect(settlementRes?.recorded).toBe(true);
    expect(calls).toEqual([
      { channel: 'arm:upsert-bank-rail', args: [railPayload] },
      { channel: 'arm:list-bank-rails', args: ['P2P_DESK'] },
      {
        channel: 'arm:record-payment-receipt',
        args: [
          {
            workspaceId: 'P2P_DESK',
            bankRailId: 'rail-1',
            referenceCode: '99887766',
            amountFiat: 12000,
            dealId: 'DEAL-2',
          },
        ],
      },
      {
        channel: 'arm:record-treasury-settlement',
        args: [
          {
            id: 'SETTLE-1',
            sourceWorkspace: 'P2P_DESK',
            targetWorkspace: 'FINANCE_360',
            idempotencyKey: 'k1',
            netProfitUsdt: 150,
            settlementDate: '2026-11-18',
          },
        ],
      },
    ]);

    for (const ch of [
      'arm:upsert-bank-rail',
      'arm:list-bank-rails',
      'arm:record-payment-receipt',
      'arm:record-treasury-settlement',
    ]) {
      expect(ALLOWED_CHANNELS as readonly string[]).toContain(ch);
    }
  });

  it('exposes the finance360 fail-closed channels and forwards all 4 operations accurately', async () => {
    const calls: { channel: string; args: unknown[] }[] = [];
    const api = createP2PApi((channel, ...args) => {
      calls.push({ channel, args });
      if (channel === 'f360:get-snapshot') {
        return Promise.resolve({
          workspaceId: 'FINANCE_360',
          version: 3,
          schemaVersion: 2,
          checksum: 'abc123',
          updatedAt: 1700000000000,
          snapshot: {
            version: 2,
            assets: [],
            liabilities: [],
            incomes: [],
            expenses: [],
            casheaPlans: [],
            providers: [],
            inventory: [],
            quotes: [],
            lastUpdated: '2026-11-18T12:00:00-04:00',
          },
        });
      }
      if (channel === 'f360:save-snapshot') {
        return Promise.resolve({
          ok: true,
          workspaceId: 'FINANCE_360',
          version: 4,
          checksum: 'def456',
          updatedAt: 1700000001000,
          counts: {
            vaults: 0,
            ledgerEntries: 0,
            liabilities: 0,
            casheaPlans: 0,
            quotes: 0,
            providers: 0,
            inventoryItems: 0,
            goals: 0,
            recurringRules: 0,
            casheaMerchantSales: 0,
          },
        });
      }
      if (channel === 'f360:ai-analyze') {
        return Promise.resolve({ ok: true, text: '{"amount": 25}', model: 'gemini-2.5-flash' });
      }
      if (channel === 'f360:export-pdf') {
        return Promise.resolve({ ok: true, base64: 'JVBERi0xLjQ=', filename: 'quote.pdf' });
      }
      return Promise.resolve(null);
    });

    expect(EXPOSED_API_KEYS as readonly string[]).toContain('finance360');
    const f360Channels = [
      'f360:get-snapshot',
      'f360:save-snapshot',
      'f360:ai-analyze',
      'f360:export-pdf',
    ];
    for (const ch of f360Channels) {
      expect(ALLOWED_CHANNELS as readonly string[]).toContain(ch);
    }

    const snap = await api.finance360.getSnapshot();
    const savePayload = {
      version: 2,
      assets: [],
      liabilities: [],
      incomes: [],
      expenses: [],
      casheaPlans: [],
      providers: [],
      inventory: [],
      quotes: [],
      lastUpdated: '2026-11-18T12:00:00-04:00',
    };
    const saved = await api.finance360.saveSnapshot(savePayload);
    const aiRes = await api.finance360.aiAnalyze({
      prompt: 'Extrae datos',
      temperature: 0.1,
      responseMimeType: 'application/json',
    });
    const pdfRes = await api.finance360.exportPdf({
      html: '<h1>Presupuesto</h1>',
      filename: 'quote.pdf',
    });

    expect(snap?.version).toBe(3);
    expect(saved.ok).toBe(true);
    expect(aiRes.model).toBe('gemini-2.5-flash');
    expect(pdfRes.base64).toBe('JVBERi0xLjQ=');
    expect(calls).toEqual([
      { channel: 'f360:get-snapshot', args: [] },
      { channel: 'f360:save-snapshot', args: [savePayload] },
      {
        channel: 'f360:ai-analyze',
        args: [{ prompt: 'Extrae datos', temperature: 0.1, responseMimeType: 'application/json' }],
      },
      {
        channel: 'f360:export-pdf',
        args: [{ html: '<h1>Presupuesto</h1>', filename: 'quote.pdf' }],
      },
    ]);
  });

  it('forwards new copilot threads, cancelTurn, rejectPlan, reviewEngram, usageSummary, and push listeners', async () => {
    const calls: { channel: string; args: unknown[] }[] = [];
    const listenChannels: string[] = [];
    const api = createP2PApi(
      (channel, ...args) => {
        calls.push({ channel, args });
        return Promise.resolve({ ok: true });
      },
      (channel) => {
        listenChannels.push(channel);
        return () => {};
      },
    );

    await api.copilot.cancelTurn?.({ requestId: 'REQ-1' });
    await api.copilot.listThreads?.({ limit: 10 });
    await api.copilot.createThread?.({ title: 'Nuevo hilo' });
    await api.copilot.getThreadMessages?.({ threadId: 'THR-1', limit: 20 });
    await api.copilot.deleteThread?.({ threadId: 'THR-1' });
    await api.copilot.rejectPlan?.({ planId: 'PLAN-1', reason: 'Cupo lleno' });
    await api.copilot.reviewEngramObservation?.({ id: 5, action: 'approve' });
    await api.copilot.getUsageSummary?.({ windowHours: 24 });

    api.copilot.onAlphaOpportunity?.(() => {});
    api.copilot.onProactiveAlert?.(() => {});
    api.copilot.onStreamEvent?.(() => {});

    expect(calls.map((c) => c.channel)).toEqual([
      'copilot:cancel-turn',
      'copilot:list-threads',
      'copilot:create-thread',
      'copilot:get-thread-messages',
      'copilot:delete-thread',
      'copilot:reject-plan',
      'copilot:review-engram',
      'copilot:get-usage-summary',
    ]);
    expect(listenChannels).toEqual([
      'copilot:alpha-opportunity-detected',
      'copilot:proactive-event-alert',
      'copilot:stream-event',
    ]);
  });

  it('forwards binanceDock IPC methods and dock-state-changed listener', async () => {
    const calls: { channel: string; args: unknown[] }[] = [];
    const listenChannels: string[] = [];
    const api = createP2PApi(
      (channel, ...args) => {
        calls.push({ channel, args });
        return Promise.resolve({ isOpen: true, currentUrl: 'https://p2p.binance.com/es-LA/myads', widthPx: 480, mode: 'MY_ADS' });
      },
      (channel) => {
        listenChannels.push(channel);
        return () => {};
      },
    );

    const openReq = { url: 'https://c2c.binance.com/es-LA/adv?code=11218246497340923904', mode: 'AD' as const };
    await api.binanceDock.open(openReq);
    await api.binanceDock.getState();
    await api.binanceDock.toggle(openReq);
    await api.binanceDock.close();
    await api.binanceDock.openExternal('https://p2p.binance.com/es-LA/myads');
    api.binanceDock.onStateChanged(() => {});

    expect(calls).toEqual([
      { channel: 'p2p:dock-open', args: [openReq] },
      { channel: 'p2p:dock-state', args: [] },
      { channel: 'p2p:dock-toggle', args: [openReq] },
      { channel: 'p2p:dock-close', args: [] },
      { channel: 'p2p:open-external', args: ['https://p2p.binance.com/es-LA/myads'] },
    ]);
    expect(listenChannels).toEqual(['p2p:dock-state-changed']);
  });

  it('forwards binanceVault config and order sync methods cleanly', async () => {
    const calls: { channel: string; args: unknown[] }[] = [];
    const api = createP2PApi((channel, ...args) => {
      calls.push({ channel, args });
      return Promise.resolve({});
    });

    await api.binanceVault.getStatus();
    await api.binanceVault.saveConfig({ merchantLevel: 'GOLD', apiKey: 'k', apiSecret: 's' });
    await api.binanceVault.clearConfig();
    await api.binanceVault.syncOrders({ rows: 50 });
    await api.binanceVault.invokeMerchantSapi({ action: 'UPDATE_AD', payload: { advNo: '123', price: 93 } });

    expect(calls).toEqual([
      { channel: 'p2p:binance-config-get', args: [] },
      {
        channel: 'p2p:binance-config-save',
        args: [{ merchantLevel: 'GOLD', apiKey: 'k', apiSecret: 's' }],
      },
      { channel: 'p2p:binance-config-clear', args: [] },
      { channel: 'p2p:binance-sync-orders', args: [{ rows: 50 }] },
      {
        channel: 'p2p:binance-merchant-sapi',
        args: [{ action: 'UPDATE_AD', payload: { advNo: '123', price: 93 } }],
      },
    ]);
  });
});
