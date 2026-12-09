import { z } from 'zod';
import { getMcpRuntimeBridge } from '../runtime-bridge.js';

const USDT_TRC20_CONTRACT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
const USDT_TRC20_CONTRACT_HEX = 'a614f803b6fd780986a42c78ec9c7f77e6ded13c';
const TRON_ADDRESS_REGEX = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;
const TRON_TX_HASH_REGEX = /^[a-fA-F0-9]{64}$/;

function normalizeTronLogContractHex(address: unknown): string {
  if (typeof address !== 'string') return '';
  const cleaned = address.trim().toLowerCase().replace(/^0x/, '');
  return cleaned.startsWith('41') && cleaned.length === 42 ? cleaned.slice(2) : cleaned;
}

const OFFICIAL_VE_BANK_PORTALS: Record<string, { name: string; url: string }> = {
  BANESCO: { name: 'Banesco', url: 'https://www.banesco.com/' },
  MERCANTIL: { name: 'Banco Mercantil', url: 'https://www.mercantilbanco.com/' },
  BDV: { name: 'Banco de Venezuela', url: 'https://www.bancodevenezuela.com/' },
  PROVINCIAL: { name: 'BBVA Provincial', url: 'https://www.provincial.com/' },
  BANCAMIGA: { name: 'Bancamiga', url: 'https://www.bancamiga.com/' },
  BNC: { name: 'Banco Nacional de Crédito', url: 'https://www.bncenlinea.com/' },
  BCV: { name: 'Banco Central de Venezuela', url: 'https://www.bcv.org.ve/' },
};

function getTronHeaders(): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  const apiKey = process.env['TRONGRID_API_KEY'];
  if (apiKey) {
    headers['TRON-PRO-API-KEY'] = apiKey;
  }
  return headers;
}

// =============================================================================
// 1. P0 — SQLite Native Bridge: Query Ledger
// =============================================================================

export const SqliteQueryLedgerInputSchema = z.object({
  limit: z.number().int().min(1).max(100).default(20).describe('Número máximo de operaciones recientes a leer'),
  sideFilter: z
    .enum(['ALL', 'BUY', 'SELL'])
    .default('ALL')
    .describe('Filtrar por lado de operación (ALL, BUY, SELL)'),
});

export const sqliteQueryLedgerTool = {
  name: 'sqlite_query_ledger',
  description:
    'Consulta operaciones reales y métricas agregadas directamente desde la base local antigravity_p2p.sqlite vía el puente SQLite nativo.',
  truthfulness: 'BRIDGE' as const,
  inputSchema: SqliteQueryLedgerInputSchema,
  execute: (input: z.infer<typeof SqliteQueryLedgerInputSchema>) => {
    const bridge = getMcpRuntimeBridge();
    if (!bridge?.listOperations) {
      return {
        connected: false,
        status: 'UNAVAILABLE_NO_SQLITE_BRIDGE' as const,
        reason: 'El servidor MCP no tiene un puente SQLite WAL adjunto. Ejecute desde el Host Electron.',
        operations: [],
      };
    }

    const rawOps = bridge.listOperations(input.limit) as Array<Record<string, unknown>>;
    const filtered =
      input.sideFilter === 'ALL'
        ? rawOps
        : rawOps.filter((op) => String(op['side'] ?? '').toUpperCase() === input.sideFilter);

    let buyUsdt = 0;
    let sellUsdt = 0;
    let totalVes = 0;
    for (const op of filtered) {
      const side = String(op['side'] ?? '').toUpperCase();
      const usdt = Number(op['cryptoAmount'] ?? op['usdtAmount'] ?? 0);
      const ves = Number(op['fiatAmount'] ?? op['vesAmount'] ?? 0);
      if (side === 'BUY') buyUsdt += usdt;
      if (side === 'SELL') sellUsdt += usdt;
      totalVes += ves;
    }

    return {
      connected: true,
      status: 'OK_SQLITE_WAL' as const,
      totalReturned: filtered.length,
      summary: {
        buyVolumeUsdt: Number(buyUsdt.toFixed(2)),
        sellVolumeUsdt: Number(sellUsdt.toFixed(2)),
        netInventoryDeltaUsdt: Number((buyUsdt - sellUsdt).toFixed(2)),
        totalVolumeVes: Number(totalVes.toFixed(2)),
      },
      operations: filtered.slice(0, input.limit),
      queriedAt: new Date().toISOString(),
    };
  },
};

// =============================================================================
// 2. P0 — SQLite Native Bridge: Audit Summary
// =============================================================================

export const SqliteAuditSummaryInputSchema = z.object({});

export const sqliteAuditSummaryTool = {
  name: 'sqlite_audit_summary',
  description:
    'Devuelve el resumen forense en tiempo real de antigravity_p2p.sqlite: conteo de operaciones, lista negra, eventos bancarios y telemetría MCP SHA-256.',
  truthfulness: 'BRIDGE' as const,
  inputSchema: SqliteAuditSummaryInputSchema,
  execute: () => {
    const bridge = getMcpRuntimeBridge();
    if (!bridge?.getAuditSummary) {
      return {
        connected: false,
        status: 'UNAVAILABLE_NO_SQLITE_BRIDGE' as const,
        reason: 'Sin puente SQLite activo.',
      };
    }

    return {
      connected: true,
      status: 'OK_SQLITE_WAL' as const,
      ...bridge.getAuditSummary(),
      queriedAt: new Date().toISOString(),
    };
  },
};

// =============================================================================
// 3. P0 — Omnichannel Status (WhatsApp Inbound Gateway + Telegram Config)
// =============================================================================

export const OmnichannelInboxStatusInputSchema = z.object({
  gatewayPort: z.number().int().min(1024).max(65535).default(3030).describe('Puerto local del WhatsApp Inbound Gateway'),
});

export const omnichannelInboxStatusTool = {
  name: 'omnichannel_inbox_status',
  description:
    'Verifica en tiempo real la conectividad del daemon local de WhatsApp Inbound Gateway (:3030) y la configuración activa de Telegram Sentinel.',
  truthfulness: 'BRIDGE' as const,
  inputSchema: OmnichannelInboxStatusInputSchema,
  execute: async (input: z.infer<typeof OmnichannelInboxStatusInputSchema>) => {
    const bridge = getMcpRuntimeBridge();
    if (bridge?.getOmnichannelStatus) {
      return bridge.getOmnichannelStatus();
    }

    const start = Date.now();
    let whatsappStatus: Record<string, unknown> = {
      online: false,
      url: `http://127.0.0.1:${input.gatewayPort}/health`,
    };
    try {
      const res = await fetch(`http://127.0.0.1:${input.gatewayPort}/health`, {
        signal: AbortSignal.timeout(3000),
      });
      const latencyMs = Date.now() - start;
      let payload: unknown = null;
      try {
        payload = await res.json();
      } catch {
        payload = null;
      }
      whatsappStatus = {
        online: res.ok,
        httpStatus: res.status,
        latencyMs,
        payload,
      };
    } catch (err: unknown) {
      whatsappStatus = {
        online: false,
        latencyMs: Date.now() - start,
        error: err instanceof Error ? err.message : String(err),
      };
    }

    const telegramConfigured = Boolean(
      process.env['TELEGRAM_BOT_TOKEN'] && process.env['TELEGRAM_CHAT_ID'],
    );

    return {
      checkedAt: new Date().toISOString(),
      whatsappGateway: whatsappStatus,
      telegram: {
        configuredViaEnv: telegramConfigured,
        status: telegramConfigured ? 'CONFIGURED' : 'NOT_CONFIGURED_IN_ENV',
      },
    };
  },
};

// =============================================================================
// 4. P1 — TronGrid Live USDT TRC-20 Transaction Verification
// =============================================================================

export const VerifyTrc20UsdtTxInputSchema = z.object({
  txHash: z
    .string()
    .trim()
    .regex(TRON_TX_HASH_REGEX, 'Debe ser un hash hexadecimal Tron de 64 caracteres')
    .describe('Hash de transacción Tron (64 hex chars)'),
  expectedAmountUsdt: z
    .number()
    .positive()
    .optional()
    .describe('Monto esperado en USDT para conciliación exacta'),
});

export const verifyTrc20UsdtTxTool = {
  name: 'verify_trc20_usdt_tx',
  description:
    'Verifica en vivo una transacción USDT TRC-20 en la blockchain de Tron vía TronGrid API (confirmaciones, estado SUCCESS, contrato oficial USDT y conciliación de monto).',
  truthfulness: 'LIVE' as const,
  requiresCredentials: ['TRONGRID_API_KEY (opcional para mayor cuota)'],
  inputSchema: VerifyTrc20UsdtTxInputSchema,
  execute: async (input: z.infer<typeof VerifyTrc20UsdtTxInputSchema>) => {
    const start = Date.now();
    try {
      const [txRes, infoRes] = await Promise.all([
        fetch(`https://api.trongrid.io/wallet/gettransactionbyid`, {
          method: 'POST',
          headers: { ...getTronHeaders(), 'Content-Type': 'application/json' },
          body: JSON.stringify({ value: input.txHash }),
          signal: AbortSignal.timeout(8000),
        }),
        fetch(`https://api.trongrid.io/wallet/gettransactioninfobyid`, {
          method: 'POST',
          headers: { ...getTronHeaders(), 'Content-Type': 'application/json' },
          body: JSON.stringify({ value: input.txHash }),
          signal: AbortSignal.timeout(8000),
        }),
      ]);

      const latencyMs = Date.now() - start;
      if (!txRes.ok || !infoRes.ok) {
        return {
          verified: false,
          status: 'UNAVAILABLE_TRONGRID_HTTP_ERROR' as const,
          httpStatus: !txRes.ok ? txRes.status : infoRes.status,
          latencyMs,
          txHash: input.txHash,
          checkedAt: new Date().toISOString(),
        };
      }

      const txJson = (await txRes.json()) as Record<string, any>;
      const infoJson = (await infoRes.json()) as Record<string, any>;

      if (!txJson['txID']) {
        return {
          verified: false,
          status: 'TX_NOT_FOUND_ON_CHAIN' as const,
          latencyMs,
          txHash: input.txHash,
          checkedAt: new Date().toISOString(),
        };
      }

      const retStatus = String(txJson['ret']?.[0]?.['contractRet'] ?? 'UNKNOWN');
      const receiptResult = String(infoJson['receipt']?.['result'] ?? retStatus);
      const blockNumber = typeof infoJson['blockNumber'] === 'number' ? infoJson['blockNumber'] : null;
      const blockTimeStamp =
        typeof infoJson['blockTimeStamp'] === 'number'
          ? new Date(infoJson['blockTimeStamp']).toISOString()
          : null;

      // Decode standard ERC-20/TRC-20 Transfer(address,address,uint256) log strictly from official USDT contract
      const logs = Array.isArray(infoJson['log']) ? (infoJson['log'] as Array<Record<string, any>>) : [];
      const transferTopic = 'ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
      const transferLog = logs.find(
        (l) =>
          Array.isArray(l['topics']) &&
          String(l['topics'][0] ?? '').toLowerCase() === transferTopic &&
          normalizeTronLogContractHex(l['address']) === USDT_TRC20_CONTRACT_HEX,
      );

      let amountUsdt: number | null = null;
      if (transferLog && typeof transferLog['data'] === 'string' && transferLog['data'].length >= 64) {
        const rawUnits = BigInt('0x' + transferLog['data'].slice(0, 64));
        amountUsdt = Number(rawUnits) / 1_000_000;
      }

      const isTxSuccess = retStatus === 'SUCCESS' && receiptResult === 'SUCCESS';
      const hasOfficialUsdtTransfer = Boolean(transferLog) && amountUsdt !== null;
      const amountMatches =
        input.expectedAmountUsdt !== undefined && amountUsdt !== null
          ? Math.abs(amountUsdt - input.expectedAmountUsdt) <= 0.01
          : null;

      const verified =
        isTxSuccess && hasOfficialUsdtTransfer && (amountMatches === null || amountMatches === true);

      const status = !isTxSuccess
        ? ('FAILED_OR_PENDING_ON_CHAIN' as const)
        : !hasOfficialUsdtTransfer
          ? ('NOT_OFFICIAL_USDT_TRC20_TRANSFER' as const)
          : amountMatches === false
            ? ('AMOUNT_MISMATCH' as const)
            : ('CONFIRMED_ON_CHAIN' as const);

      return {
        verified,
        status,
        txHash: input.txHash,
        contractRet: retStatus,
        receiptResult,
        blockNumber,
        blockTimeStamp,
        usdtContractReference: USDT_TRC20_CONTRACT,
        usdtContractVerified: hasOfficialUsdtTransfer,
        decodedAmountUsdt: amountUsdt,
        expectedAmountUsdt: input.expectedAmountUsdt ?? null,
        amountMatches,
        latencyMs,
        source: 'TRONGRID_LIVE_API',
        checkedAt: new Date().toISOString(),
      };
    } catch (err: unknown) {
      return {
        verified: false,
        status: 'UNAVAILABLE_TRONGRID_NETWORK_ERROR' as const,
        error: err instanceof Error ? err.message : String(err),
        latencyMs: Date.now() - start,
        txHash: input.txHash,
        checkedAt: new Date().toISOString(),
      };
    }
  },
};

// =============================================================================
// 5. P1 — TronGrid Live Wallet Inspection (Age, Balance, USDT Activity)
// =============================================================================

export const InspectTronWalletLiveInputSchema = z.object({
  address: z
    .string()
    .trim()
    .regex(TRON_ADDRESS_REGEX, 'Debe ser una dirección Tron TRC-20 válida (comienza con T, 34 caracteres)')
    .describe('Dirección de wallet Tron TRC-20'),
});

export const inspectTronWalletLiveTool = {
  name: 'inspect_tron_wallet_live',
  description:
    'Inspecciona en vivo una wallet Tron TRC-20 en TronGrid API: saldo real de TRX y USDT, antigüedad de la cuenta (días) y señales de riesgo por cuenta recién creada.',
  truthfulness: 'LIVE' as const,
  requiresCredentials: ['TRONGRID_API_KEY (opcional para mayor cuota)'],
  inputSchema: InspectTronWalletLiveInputSchema,
  execute: async (input: z.infer<typeof InspectTronWalletLiveInputSchema>) => {
    const start = Date.now();
    try {
      const res = await fetch(`https://api.trongrid.io/v1/accounts/${input.address}`, {
        headers: getTronHeaders(),
        signal: AbortSignal.timeout(8000),
      });
      const latencyMs = Date.now() - start;

      if (!res.ok) {
        return {
          status: 'UNAVAILABLE_TRONGRID_HTTP_ERROR' as const,
          httpStatus: res.status,
          address: input.address,
          latencyMs,
          checkedAt: new Date().toISOString(),
        };
      }

      const json = (await res.json()) as { data?: Array<Record<string, any>> };
      const account = json.data?.[0];

      if (!account) {
        return {
          status: 'WALLET_UNACTIVATED_OR_EMPTY' as const,
          address: input.address,
          trxBalance: 0,
          usdtBalance: 0,
          walletAgeDays: 0,
          riskFlags: ['WALLET_NOT_ACTIVATED_ON_CHAIN'],
          latencyMs,
          source: 'TRONGRID_LIVE_API',
          checkedAt: new Date().toISOString(),
        };
      }

      const trxBalance = Number(account['balance'] ?? 0) / 1_000_000;
      const trc20List = Array.isArray(account['trc20']) ? (account['trc20'] as Array<Record<string, string>>) : [];
      let usdtBalance = 0;
      for (const tokenObj of trc20List) {
        if (tokenObj[USDT_TRC20_CONTRACT]) {
          usdtBalance = Number(tokenObj[USDT_TRC20_CONTRACT]) / 1_000_000;
          break;
        }
      }

      const createTimeMs = typeof account['create_time'] === 'number' ? account['create_time'] : null;
      const walletAgeDays =
        createTimeMs !== null ? Math.max(0, Math.floor((Date.now() - createTimeMs) / 86_400_000)) : null;

      const riskFlags: string[] = [];
      if (walletAgeDays !== null && walletAgeDays < 7) {
        riskFlags.push('NEW_WALLET_UNDER_7_DAYS');
      }
      if (trxBalance < 1) {
        riskFlags.push('LOW_TRX_ENERGY_DUST');
      }

      return {
        status: 'VERIFIED_ON_CHAIN' as const,
        address: input.address,
        trxBalance: Number(trxBalance.toFixed(4)),
        usdtBalance: Number(usdtBalance.toFixed(2)),
        createdAt: createTimeMs ? new Date(createTimeMs).toISOString() : null,
        walletAgeDays,
        riskFlags,
        latencyMs,
        source: 'TRONGRID_LIVE_API',
        checkedAt: new Date().toISOString(),
      };
    } catch (err: unknown) {
      return {
        status: 'UNAVAILABLE_TRONGRID_NETWORK_ERROR' as const,
        address: input.address,
        error: err instanceof Error ? err.message : String(err),
        latencyMs: Date.now() - start,
        checkedAt: new Date().toISOString(),
      };
    }
  },
};

// =============================================================================
// 6. P1 — Official VE Bank Portal Live Reachability Probe (SSRF-Safe Allowlist)
// =============================================================================

export const ProbeVeBankPortalLiveInputSchema = z.object({
  bankCode: z
    .enum(['BANESCO', 'MERCANTIL', 'BDV', 'PROVINCIAL', 'BANCAMIGA', 'BNC', 'BCV'])
    .describe('Código del portal bancario oficial venezolano a sondear (lista blanca segura)'),
});

export const probeVeBankPortalLiveTool = {
  name: 'probe_ve_bank_portal_live',
  description:
    'Sondea en tiempo real la disponibilidad HTTPS y latencia del portal web oficial de un banco venezolano (lista blanca segura anti-SSRF).',
  truthfulness: 'LIVE' as const,
  inputSchema: ProbeVeBankPortalLiveInputSchema,
  execute: async (input: z.infer<typeof ProbeVeBankPortalLiveInputSchema>) => {
    const portal = OFFICIAL_VE_BANK_PORTALS[input.bankCode];
    if (!portal) {
      return {
        bankCode: input.bankCode,
        bankName: input.bankCode,
        url: '',
        reachable: false,
        latencyMs: 0,
        status: 'PORTAL_UNREACHABLE' as const,
        error: 'Portal bancario no registrado en lista blanca.',
        checkedAt: new Date().toISOString(),
      };
    }
    const start = Date.now();
    try {
      const res = await fetch(portal.url, {
        method: 'HEAD',
        redirect: 'follow',
        signal: AbortSignal.timeout(7000),
      });
      const latencyMs = Date.now() - start;
      const reachable = res.status < 500;
      return {
        bankCode: input.bankCode,
        bankName: portal.name,
        url: portal.url,
        reachable,
        httpStatus: res.status,
        latencyMs,
        status: reachable
          ? latencyMs > 3000
            ? ('DEGRADED_HIGH_LATENCY' as const)
            : ('PORTAL_REACHABLE' as const)
          : ('PORTAL_SERVER_ERROR' as const),
        caveat: 'Mide disponibilidad HTTPS del portal público; no valida pagos móviles internos ni sesión bancaria.',
        checkedAt: new Date().toISOString(),
      };
    } catch (err: unknown) {
      return {
        bankCode: input.bankCode,
        bankName: portal.name,
        url: portal.url,
        reachable: false,
        latencyMs: Date.now() - start,
        status: 'PORTAL_UNREACHABLE' as const,
        error: err instanceof Error ? err.message : String(err),
        checkedAt: new Date().toISOString(),
      };
    }
  },
};
