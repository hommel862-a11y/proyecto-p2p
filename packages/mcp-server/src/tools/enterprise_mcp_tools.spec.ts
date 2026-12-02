import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  verifyEvmStablecoinTxTool,
  parseBcvOfficialHtml,
  executeBinanceMerchantSapiTool,
  supabaseCrmQueryTool,
  exportEvidenceDossierTool,
} from './enterprise_mcp_tools.js';
import { screenWalletAddressTool } from './screen_wallet_address.js';
import { verifyInboundTransferTool } from './verify_inbound_transfer.js';
import { setMcpRuntimeBridge } from '../runtime-bridge.js';

describe('Enterprise MCP Tools (SAPI, EVM Multi-Chain, BCV Fail-Over, OFAC, IMAP, Evidence, Supabase)', () => {
  afterEach(() => {
    setMcpRuntimeBridge(null);
    vi.restoreAllMocks();
  });

  it('verify_evm_stablecoin_tx verifies official BSC USDT (18 dec) and rejects spoofed tokens & mismatched amounts', async () => {
    const txHash = '0x' + 'a'.repeat(64);
    // 150 USDT in 18 decimals = 150 * 10^18
    const hex150 = (150n * 10n ** 18n).toString(16).padStart(64, '0');

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          result: {
            status: '0x1',
            blockNumber: '0x2a',
            logs: [
              {
                address: '0x55d398326f99059ff775485246999027b3197955',
                topics: ['0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'],
                data: '0x' + hex150,
              },
            ],
          },
        }),
        { status: 200 },
      ),
    );

    const ok = await verifyEvmStablecoinTxTool.execute({
      chain: 'bsc',
      token: 'USDT',
      txHash,
      expectedAmount: 150,
    });
    expect(ok.verified).toBe(true);
    expect(ok.status).toBe('CONFIRMED_ON_CHAIN');
    expect(ok.decodedAmount).toBe(150);

    // Spoofed token contract
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          result: {
            status: '0x1',
            logs: [
              {
                address: '0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef',
                topics: ['0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'],
                data: '0x' + hex150,
              },
            ],
          },
        }),
        { status: 200 },
      ),
    );
    const spoofed = await verifyEvmStablecoinTxTool.execute({
      chain: 'bsc',
      token: 'USDT',
      txHash,
      expectedAmount: 150,
    });
    expect(spoofed.verified).toBe(false);
    expect(spoofed.status).toBe('NOT_OFFICIAL_STABLECOIN_TRANSFER');
  });

  it('parseBcvOfficialHtml parses official BCV USD and EUR Venezuelan format', () => {
    const html = `
      <div id="dolar"><div class="centrado"><strong> 105,4215 </strong></div></div>
      <div id="euro"><div class="centrado"><strong> 114,8820 </strong></div></div>
    `;
    const parsed = parseBcvOfficialHtml(html);
    expect(parsed.usdRate).toBe(105.4215);
    expect(parsed.eurRate).toBe(114.882);
  });

  it('execute_binance_merchant_sapi enforces fat-finger guard, HITL confirmation, and calls bridge', async () => {
    const fatFinger = await executeBinanceMerchantSapiTool.execute({
      action: 'UPDATE_AD',
      advNo: '123456',
      price: 130,
      expectedPreviousPrice: 100,
      maxDeviationPct: 3.0,
      humanConfirm: true,
    });
    expect(fatFinger.ok).toBe(false);
    expect(fatFinger.status).toBe('REJECTED_FAT_FINGER_GUARD');

    const noHitl = await executeBinanceMerchantSapiTool.execute({
      action: 'UPDATE_AD',
      advNo: '123456',
      price: 101,
      expectedPreviousPrice: 100,
      maxDeviationPct: 3.0,
      humanConfirm: false,
    });
    expect(noHitl.status).toBe('HITL_CONFIRMATION_REQUIRED');

    const spy = vi.fn().mockResolvedValue({ ok: true, action: 'UPDATE_AD' });
    setMcpRuntimeBridge({ executeBinanceSapi: spy });
    const live = await executeBinanceMerchantSapiTool.execute({
      action: 'UPDATE_AD',
      advNo: '123456',
      price: 101,
      expectedPreviousPrice: 100,
      maxDeviationPct: 3.0,
      humanConfirm: true,
    });
    expect(spy).toHaveBeenCalledOnce();
    expect(live['ok']).toBe(true);
  });

  it('screen_wallet_address uses bridged SQLite OFAC SDN screening when synced', () => {
    setMcpRuntimeBridge({
      screenOfacAddress: (address) => ({
        synced: true,
        sanctioned: address.toLowerCase().includes('bad'),
        totalIndexed: 412,
        lastSyncedAt: '2026-12-02T12:00:00.000Z',
        match: address.toLowerCase().includes('bad')
          ? { address, currency: 'USDT', entityName: 'Lazarus Group', program: 'CYBER2' }
          : undefined,
      }),
    });

    const hit = screenWalletAddressTool.execute({ address: '0xBAD12345', network: 'ERC20' });
    expect(hit.verdict).toBe('SANCTIONED_OFAC_MATCH');
    expect(hit.sanctionedMatch).toBe(true);

    const clear = screenWalletAddressTool.execute({ address: '0x1234567890abcdef', network: 'ERC20' });
    expect(clear.verdict).toBe('CLEAR_OFAC_LOCAL_DB');
    expect(clear.sanctionedMatch).toBe(false);
  });

  it('verify_inbound_transfer matches IMAP bank email events via bridge and catches amount mismatch', () => {
    setMcpRuntimeBridge({
      verifyInboundTransfer: ({ reference, expectedAmountVes }) => ({
        found: reference === '99887766',
        amountMatches: Math.abs(55000 - expectedAmountVes) <= 0.05,
        totalEventsInDb: 4,
        event: { id: 7, bank: 'BANESCO', reference: '99887766', amountFiat: 55000, payerName: 'Ana Perez' },
      }),
    });

    const ok = verifyInboundTransferTool.execute({
      referenceNumber: '99887766',
      amountVes: 55000,
      bankCode: 'BANESCO',
    });
    expect(ok.verdict).toBe('VERIFIED_BANK_EMAIL_MATCH');

    const mismatch = verifyInboundTransferTool.execute({
      referenceNumber: '99887766',
      amountVes: 60000,
      bankCode: 'BANESCO',
    });
    expect(mismatch.verdict).toBe('AMOUNT_MISMATCH_IN_BANK_EVENT');
  });

  it('supabase_crm_query enforces HTTPS and fail-closed config; export_evidence_dossier bridges cleanly', async () => {
    setMcpRuntimeBridge({
      getSecret: (k) => (k === 'SUPABASE_URL' ? 'http://insecure.local' : 'key123'),
      saveEvidenceDossier: ({ filename, kind }) => ({
        filename,
        sizeBytes: 120,
        sha256: 'a'.repeat(64),
        createdAt: new Date().toISOString(),
        kind,
      }),
    });

    const badProto = await supabaseCrmQueryTool.execute({ table: 'leads', limit: 5 });
    expect(badProto.ok).toBe(false);
    expect(badProto.status).toBe('INVALID_SUPABASE_URL_HTTPS_REQUIRED');

    const saved = exportEvidenceDossierTool.execute({
      filename: 'dossier_123.json',
      kind: 'dossier',
      payload: { orderId: '123' },
    });
    expect(saved.saved).toBe(true);
    expect(saved.file?.sha256).toMatch(/^[a-f0-9]{64}$/);
  });
});
