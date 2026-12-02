import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  sqliteQueryLedgerTool,
  sqliteAuditSummaryTool,
  verifyTrc20UsdtTxTool,
  inspectTronWalletLiveTool,
  probeVeBankPortalLiveTool,
  omnichannelInboxStatusTool,
} from './external_connectors_tools.js';
import { setMcpRuntimeBridge } from '../runtime-bridge.js';

describe('External & Native Bridge MCP Tools (P0 + P1)', () => {
  afterEach(() => {
    setMcpRuntimeBridge(null);
    vi.restoreAllMocks();
  });

  it('sqlite_query_ledger fails closed without bridge and aggregates live rows when bridged', () => {
    const unbridged = sqliteQueryLedgerTool.execute({ limit: 10, sideFilter: 'ALL' });
    expect(unbridged.connected).toBe(false);
    expect(unbridged.status).toBe('UNAVAILABLE_NO_SQLITE_BRIDGE');

    setMcpRuntimeBridge({
      listOperations: () => [
        { id: '1', side: 'BUY', cryptoAmount: 500, fiatAmount: 56000 },
        { id: '2', side: 'SELL', cryptoAmount: 300, fiatAmount: 34200 },
      ],
    });
    const live = sqliteQueryLedgerTool.execute({ limit: 10, sideFilter: 'ALL' });
    expect(live.connected).toBe(true);
    expect(live.status).toBe('OK_SQLITE_WAL');
    expect(live.summary?.buyVolumeUsdt).toBe(500);
    expect(live.summary?.sellVolumeUsdt).toBe(300);
    expect(live.summary?.netInventoryDeltaUsdt).toBe(200);
  });

  it('sqlite_audit_summary returns real bridged counts', () => {
    setMcpRuntimeBridge({
      getAuditSummary: () => ({ operationsCount: 42, blacklistCount: 3 }),
    });
    const res = sqliteAuditSummaryTool.execute({});
    expect(res.connected).toBe(true);
    expect((res as Record<string, unknown>)['operationsCount']).toBe(42);
  });

  it('verify_trc20_usdt_tx decodes confirmed USDT TRC-20 Transfer log from TronGrid', async () => {
    const txHash = 'a'.repeat(64);
    // 250.50 USDT = 250_500_000 units = 0x0eee5390
    const hexAmount = (250_500_000n).toString(16).padStart(64, '0');
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ txID: txHash, ret: [{ contractRet: 'SUCCESS' }] }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            blockNumber: 68_000_123,
            blockTimeStamp: 1_750_000_000_000,
            receipt: { result: 'SUCCESS' },
            log: [
              {
                address: '41a614f803b6fd780986a42c78ec9c7f77e6ded13c',
                topics: ['ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'],
                data: hexAmount,
              },
            ],
          }),
          { status: 200 },
        ),
      );

    const res = await verifyTrc20UsdtTxTool.execute({ txHash, expectedAmountUsdt: 250.5 });
    expect(res.verified).toBe(true);
    expect(res.status).toBe('CONFIRMED_ON_CHAIN');
    expect(res.usdtContractVerified).toBe(true);
    expect(res.decodedAmountUsdt).toBe(250.5);
    expect(res.amountMatches).toBe(true);
  });

  it('verify_trc20_usdt_tx rejects spoofed TRC-20 token contracts and mismatched amounts', async () => {
    const txHash = 'b'.repeat(64);
    const hexAmount = (100_000_000n).toString(16).padStart(64, '0');

    // 1. Spoofed token contract address
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ txID: txHash, ret: [{ contractRet: 'SUCCESS' }] }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            receipt: { result: 'SUCCESS' },
            log: [
              {
                address: '41deadbeefdeadbeefdeadbeefdeadbeefdeadbeef',
                topics: ['ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'],
                data: hexAmount,
              },
            ],
          }),
          { status: 200 },
        ),
      );

    const spoofed = await verifyTrc20UsdtTxTool.execute({ txHash, expectedAmountUsdt: 100 });
    expect(spoofed.verified).toBe(false);
    expect(spoofed.status).toBe('NOT_OFFICIAL_USDT_TRC20_TRANSFER');

    // 2. Official USDT contract but wrong amount
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ txID: txHash, ret: [{ contractRet: 'SUCCESS' }] }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            receipt: { result: 'SUCCESS' },
            log: [
              {
                address: 'a614f803b6fd780986a42c78ec9c7f77e6ded13c',
                topics: ['ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'],
                data: hexAmount, // 100 USDT
              },
            ],
          }),
          { status: 200 },
        ),
      );

    const wrongAmt = await verifyTrc20UsdtTxTool.execute({ txHash, expectedAmountUsdt: 500 });
    expect(wrongAmt.verified).toBe(false);
    expect(wrongAmt.status).toBe('AMOUNT_MISMATCH');
    expect(wrongAmt.amountMatches).toBe(false);
  });

  it('inspect_tron_wallet_live parses TRX/USDT balance and flags newly created wallets', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [
            {
              balance: 500_000, // 0.5 TRX
              create_time: Date.now() - 2 * 86_400_000, // 2 days old
              trc20: [{ TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t: '1250000000' }], // 1250 USDT
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const res = await inspectTronWalletLiveTool.execute({
      address: 'TNPeeaaFB7K9cmo4uQpcU32zGK8G1NYqeL',
    });
    expect(res.status).toBe('VERIFIED_ON_CHAIN');
    expect(res.usdtBalance).toBe(1250);
    expect(res.riskFlags).toContain('NEW_WALLET_UNDER_7_DAYS');
    expect(res.riskFlags).toContain('LOW_TRX_ENERGY_DUST');
  });

  it('probe_ve_bank_portal_live measures reachability against official allowlist only', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(null, { status: 200 }));
    const res = await probeVeBankPortalLiveTool.execute({ bankCode: 'BANESCO' });
    expect(res.reachable).toBe(true);
    expect(res.bankName).toBe('Banesco');
    expect(res.httpStatus).toBe(200);
  });

  it('omnichannel_inbox_status reports offline gateway cleanly without throwing', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('ECONNREFUSED'));
    const res = await omnichannelInboxStatusTool.execute({ gatewayPort: 3030 });
    expect((res as { whatsappGateway: { online: boolean } }).whatsappGateway.online).toBe(false);
  });
});
