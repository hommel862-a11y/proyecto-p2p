import { z } from 'zod';
import { getMcpRuntimeBridge } from '../runtime-bridge.js';

const EVM_TX_HASH_REGEX = /^0x[a-fA-F0-9]{64}$/;
const ERC20_TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

const EVM_CHAINS: Record<
  'bsc' | 'polygon' | 'arbitrum',
  {
    name: string;
    defaultRpc: string;
    envKey: string;
    tokens: Record<'USDT' | 'USDC', { contract: string; decimals: number }>;
  }
> = {
  bsc: {
    name: 'BNB Smart Chain (BEP-20)',
    defaultRpc: 'https://bsc-dataseed.binance.org/',
    envKey: 'EVM_RPC_BSC_URL',
    tokens: {
      USDT: { contract: '0x55d398326f99059ff775485246999027b3197955', decimals: 18 },
      USDC: { contract: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d', decimals: 18 },
    },
  },
  polygon: {
    name: 'Polygon PoS',
    defaultRpc: 'https://polygon-rpc.com/',
    envKey: 'EVM_RPC_POLYGON_URL',
    tokens: {
      USDT: { contract: '0xc2132d05d31c914a87c6611c10748aeb04b58e8f', decimals: 6 },
      USDC: { contract: '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359', decimals: 6 },
    },
  },
  arbitrum: {
    name: 'Arbitrum One',
    defaultRpc: 'https://arb1.arbitrum.io/rpc',
    envKey: 'EVM_RPC_ARBITRUM_URL',
    tokens: {
      USDT: { contract: '0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9', decimals: 6 },
      USDC: { contract: '0xaf88d065e77c8cc2239327c5edb3a432268e5831', decimals: 6 },
    },
  },
};

function resolveSecret(key: string): string | undefined {
  const fromBridge = getMcpRuntimeBridge()?.getSecret?.(key);
  if (fromBridge) return fromBridge;
  const fromEnv = process.env[key];
  return fromEnv && fromEnv.trim().length > 0 ? fromEnv.trim() : undefined;
}

// =============================================================================
// 1. Fase B — Binance Merchant SAPI Real Bridge (List Ads + Signed Write)
// =============================================================================

export const ListBinanceMerchantAdsInputSchema = z.object({
  page: z.number().int().min(1).max(50).default(1),
  rows: z.number().int().min(1).max(50).default(20),
});

export const listBinanceMerchantAdsTool = {
  name: 'list_binance_merchant_ads',
  description:
    'Consulta los anuncios activos del comerciante en Binance P2P vía el puente firmado BinanceSapiMerchantPublisher (HMAC-SHA256 + proxy IP estática + bóveda DPAPI).',
  truthfulness: 'BRIDGE' as const,
  inputSchema: ListBinanceMerchantAdsInputSchema,
  execute: async (input: z.infer<typeof ListBinanceMerchantAdsInputSchema>) => {
    const bridge = getMcpRuntimeBridge();
    if (!bridge?.executeBinanceSapi) {
      return {
        ok: false,
        status: 'UNAVAILABLE_NO_ELECTRON_SAPI_BRIDGE' as const,
        reason: 'El publicador Binance Merchant SAPI solo opera desde el Host Electron con bóveda DPAPI.',
      };
    }
    return bridge.executeBinanceSapi({
      action: 'LIST_ADS',
      payload: { page: input.page, rows: input.rows },
      humanConfirm: true,
    });
  },
};

export const ExecuteBinanceMerchantSapiInputSchema = z.object({
  action: z.enum(['UPDATE_AD', 'POST_AD', 'UPDATE_STATUS']).describe('Operación SAPI de escritura en Binance P2P'),
  advNo: z.string().min(4).optional().describe('Número de anuncio en Binance P2P'),
  price: z.number().positive().optional().describe('Nuevo precio del anuncio'),
  expectedPreviousPrice: z.number().positive().optional().describe('Precio anterior para guardarraíl anti-fat-finger'),
  maxDeviationPct: z.number().min(0.1).max(15).default(3.0).describe('Desvío porcentual máximo permitido'),
  advStatus: z.number().int().optional().describe('Estado del anuncio (1=online, 3=offline, 4=closed)'),
  humanConfirm: z.boolean().default(false).describe('Confirmación humana explícita HITL requerida para escribir en Binance'),
});

export const executeBinanceMerchantSapiTool = {
  name: 'execute_binance_merchant_sapi',
  description:
    'Ejecuta operaciones firmadas reales contra Binance Merchant SAPI (UPDATE_AD, POST_AD, UPDATE_STATUS) con guardarraíl anti-fat-finger, verificación de kill-switch y aprobación humana HITL obligatoria.',
  truthfulness: 'BRIDGE' as const,
  inputSchema: ExecuteBinanceMerchantSapiInputSchema,
  execute: async (input: z.infer<typeof ExecuteBinanceMerchantSapiInputSchema>) => {
    if (input.price && input.expectedPreviousPrice && input.expectedPreviousPrice > 0) {
      const devPct = (Math.abs(input.price - input.expectedPreviousPrice) / input.expectedPreviousPrice) * 100;
      if (devPct > input.maxDeviationPct) {
        return {
          ok: false,
          status: 'REJECTED_FAT_FINGER_GUARD' as const,
          deviationPct: Number(devPct.toFixed(2)),
          maxDeviationPct: input.maxDeviationPct,
          reason: `Desvío de ${devPct.toFixed(2)}% supera el límite de seguridad (${input.maxDeviationPct}%).`,
        };
      }
    }

    if (!input.humanConfirm) {
      return {
        ok: false,
        status: 'HITL_CONFIRMATION_REQUIRED' as const,
        action: input.action,
        advNo: input.advNo ?? null,
        proposedPrice: input.price ?? null,
        reason: 'Operación real de escritura en Binance Merchant SAPI bloqueada hasta recibir humanConfirm: true.',
      };
    }

    const bridge = getMcpRuntimeBridge();
    if (!bridge?.executeBinanceSapi) {
      return {
        ok: false,
        status: 'UNAVAILABLE_NO_ELECTRON_SAPI_BRIDGE' as const,
        reason: 'Sin puente Electron Binance Merchant SAPI conectado.',
      };
    }

    const payload: Record<string, unknown> = {};
    if (input.advNo) payload['advNo'] = input.advNo;
    if (input.price !== undefined) payload['price'] = input.price;
    if (input.advStatus !== undefined) payload['advStatus'] = input.advStatus;

    return bridge.executeBinanceSapi({
      action: input.action,
      payload,
      humanConfirm: true,
    });
  },
};

// =============================================================================
// 2. Fase B — Multi-Chain EVM Stablecoin Verification (BSC / Polygon / Arbitrum)
// =============================================================================

export const VerifyEvmStablecoinTxInputSchema = z.object({
  chain: z.enum(['bsc', 'polygon', 'arbitrum']).describe('Red EVM destino (bsc, polygon, arbitrum)'),
  token: z.enum(['USDT', 'USDC']).default('USDT').describe('Stablecoin oficial a verificar'),
  txHash: z.string().trim().regex(EVM_TX_HASH_REGEX, 'Hash EVM inválido (debe empezar por 0x + 64 hex)'),
  expectedAmount: z.number().positive().optional().describe('Monto esperado en stablecoin para conciliación exacta'),
});

export const verifyEvmStablecoinTxTool = {
  name: 'verify_evm_stablecoin_tx',
  description:
    'Verifica en vivo una transacción USDT/USDC en BSC (BEP-20), Polygon o Arbitrum vía JSON-RPC, validando contrato oficial del token, recibo status 0x1 y monto exacto.',
  truthfulness: 'LIVE' as const,
  inputSchema: VerifyEvmStablecoinTxInputSchema,
  execute: async (input: z.infer<typeof VerifyEvmStablecoinTxInputSchema>) => {
    const chainCfg = EVM_CHAINS[input.chain];
    const tokenCfg = chainCfg.tokens[input.token];
    const rpcUrl = resolveSecret(chainCfg.envKey) ?? chainCfg.defaultRpc;
    const start = Date.now();

    try {
      const res = await fetch(rpcUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'eth_getTransactionReceipt',
          params: [input.txHash],
        }),
        signal: AbortSignal.timeout(9000),
      });

      const latencyMs = Date.now() - start;
      if (!res.ok) {
        return {
          verified: false,
          status: 'UNAVAILABLE_RPC_HTTP_ERROR' as const,
          chain: input.chain,
          httpStatus: res.status,
          latencyMs,
          checkedAt: new Date().toISOString(),
        };
      }

      const json = (await res.json()) as { result?: Record<string, any> | null; error?: { message?: string } };
      if (json.error) {
        return {
          verified: false,
          status: 'RPC_ERROR' as const,
          chain: input.chain,
          error: json.error.message ?? 'Unknown RPC error',
          latencyMs,
          checkedAt: new Date().toISOString(),
        };
      }

      const receipt = json.result;
      if (!receipt) {
        return {
          verified: false,
          status: 'TX_NOT_FOUND_OR_PENDING' as const,
          chain: input.chain,
          txHash: input.txHash,
          latencyMs,
          checkedAt: new Date().toISOString(),
        };
      }

      const txSuccess = String(receipt['status'] ?? '').toLowerCase() === '0x1';
      const logs = Array.isArray(receipt['logs']) ? (receipt['logs'] as Array<Record<string, any>>) : [];
      const officialTransfer = logs.find(
        (l) =>
          String(l['address'] ?? '').toLowerCase() === tokenCfg.contract &&
          Array.isArray(l['topics']) &&
          String(l['topics'][0] ?? '').toLowerCase() === ERC20_TRANSFER_TOPIC,
      );

      let decodedAmount: number | null = null;
      if (officialTransfer && typeof officialTransfer['data'] === 'string' && officialTransfer['data'].startsWith('0x')) {
        const rawHex = officialTransfer['data'].slice(2, 66);
        if (rawHex.length > 0) {
          const rawUnits = BigInt('0x' + rawHex);
          const divisor = 10n ** BigInt(tokenCfg.decimals);
          const whole = rawUnits / divisor;
          const frac = rawUnits % divisor;
          decodedAmount = Number(whole) + Number(frac) / Number(divisor);
          decodedAmount = Number(decodedAmount.toFixed(4));
        }
      }

      const contractVerified = Boolean(officialTransfer) && decodedAmount !== null;
      const amountMatches =
        input.expectedAmount !== undefined && decodedAmount !== null
          ? Math.abs(decodedAmount - input.expectedAmount) <= 0.01
          : null;

      const verified = txSuccess && contractVerified && (amountMatches === null || amountMatches === true);
      const status = !txSuccess
        ? ('TX_REVERTED_ON_CHAIN' as const)
        : !contractVerified
          ? ('NOT_OFFICIAL_STABLECOIN_TRANSFER' as const)
          : amountMatches === false
            ? ('AMOUNT_MISMATCH' as const)
            : ('CONFIRMED_ON_CHAIN' as const);

      return {
        verified,
        status,
        chain: input.chain,
        chainName: chainCfg.name,
        token: input.token,
        officialContract: tokenCfg.contract,
        contractVerified,
        txHash: input.txHash,
        blockNumber: receipt['blockNumber'] ? parseInt(String(receipt['blockNumber']), 16) : null,
        decodedAmount,
        expectedAmount: input.expectedAmount ?? null,
        amountMatches,
        latencyMs,
        checkedAt: new Date().toISOString(),
      };
    } catch (err: unknown) {
      return {
        verified: false,
        status: 'UNAVAILABLE_RPC_NETWORK_ERROR' as const,
        chain: input.chain,
        error: err instanceof Error ? err.message : String(err),
        latencyMs: Date.now() - start,
        checkedAt: new Date().toISOString(),
      };
    }
  },
};

// =============================================================================
// 3. Fase C — BCV Official Website Direct Fail-Over Parser (bcv.org.ve)
// =============================================================================

export function parseBcvOfficialHtml(html: string): { usdRate: number | null; eurRate: number | null } {
  const extract = (id: string): number | null => {
    const blockRe = new RegExp(`id=["']${id}["'][\\s\\S]{0,600}?<strong>\\s*([0-9.,]+)\\s*<\\/strong>`, 'i');
    const m = blockRe.exec(html);
    if (!m || !m[1]) return null;
    const norm = m[1].replace(/\./g, '').replace(',', '.');
    const val = Number(norm);
    return Number.isFinite(val) && val > 0 ? Number(val.toFixed(4)) : null;
  };
  return {
    usdRate: extract('dolar'),
    eurRate: extract('euro'),
  };
}

export const FetchBcvOfficialFailoverInputSchema = z.object({});

export const fetchBcvOfficialFailoverTool = {
  name: 'fetch_bcv_official_failover',
  description:
    'Plan de contingencia oficial: consulta directamente https://www.bcv.org.ve/ para extraer las tasas oficiales USD y EUR publicadas por el BCV cuando CotizaVe está sin cuota o caído.',
  truthfulness: 'LIVE' as const,
  inputSchema: FetchBcvOfficialFailoverInputSchema,
  execute: async () => {
    const start = Date.now();
    try {
      const res = await fetch('https://www.bcv.org.ve/', {
        headers: { 'User-Agent': 'P2P-Decisor-BCV-Failover/2.0' },
        signal: AbortSignal.timeout(9000),
      });
      const latencyMs = Date.now() - start;
      if (!res.ok) {
        return {
          ok: false,
          status: 'UNAVAILABLE_BCV_HTTP_ERROR' as const,
          httpStatus: res.status,
          latencyMs,
          checkedAt: new Date().toISOString(),
        };
      }
      const html = await res.text();
      const { usdRate, eurRate } = parseBcvOfficialHtml(html);
      if (!usdRate && !eurRate) {
        return {
          ok: false,
          status: 'PARSE_FAILED_BCV_HTML' as const,
          latencyMs,
          checkedAt: new Date().toISOString(),
        };
      }
      return {
        ok: true,
        status: 'LIVE_BCV_OFFICIAL' as const,
        source: 'https://www.bcv.org.ve/',
        usdRateVes: usdRate,
        eurRateVes: eurRate,
        latencyMs,
        checkedAt: new Date().toISOString(),
      };
    } catch (err: unknown) {
      return {
        ok: false,
        status: 'UNAVAILABLE_BCV_NETWORK_ERROR' as const,
        error: err instanceof Error ? err.message : String(err),
        latencyMs: Date.now() - start,
        checkedAt: new Date().toISOString(),
      };
    }
  },
};

// =============================================================================
// 4. Fase D — Sandboxed Evidence Vault Tools
// =============================================================================

export const ExportEvidenceDossierInputSchema = z.object({
  filename: z
    .string()
    .min(3)
    .max(100)
    .describe('Nombre de archivo seguro dentro del Evidence Vault (ej. dossier_ORD123.json)'),
  kind: z.enum(['dossier', 'fifo_export', 'backup', 'other']).default('dossier'),
  payload: z.record(z.string(), z.unknown()).describe('Contenido estructurado del expediente forense'),
});

export const exportEvidenceDossierTool = {
  name: 'export_evidence_dossier',
  description:
    'Guarda un expediente de disputa o exportación fiscal FIFO con checksum SHA-256 en el Evidence Vault aislado de Electron (anti path-traversal).',
  truthfulness: 'BRIDGE' as const,
  inputSchema: ExportEvidenceDossierInputSchema,
  execute: (input: z.infer<typeof ExportEvidenceDossierInputSchema>) => {
    const bridge = getMcpRuntimeBridge();
    if (!bridge?.saveEvidenceDossier) {
      return {
        saved: false,
        status: 'UNAVAILABLE_NO_EVIDENCE_VAULT_BRIDGE' as const,
        reason: 'Evidence Vault solo está disponible dentro del Host Electron.',
      };
    }
    const saved = bridge.saveEvidenceDossier({
      filename: input.filename,
      content: input.payload,
      kind: input.kind,
    });
    return {
      saved: true,
      status: 'SAVED_WITH_SHA256' as const,
      file: saved,
    };
  },
};

export const ListEvidenceVaultInputSchema = z.object({});

export const listEvidenceVaultTool = {
  name: 'list_evidence_vault',
  description:
    'Lista todos los dossieres forenses, exportaciones FIFO y respaldos almacenados en el Evidence Vault sandboxed con sus checksums SHA-256.',
  truthfulness: 'BRIDGE' as const,
  inputSchema: ListEvidenceVaultInputSchema,
  execute: () => {
    const bridge = getMcpRuntimeBridge();
    if (!bridge?.listEvidenceVault) {
      return {
        connected: false,
        status: 'UNAVAILABLE_NO_EVIDENCE_VAULT_BRIDGE' as const,
        files: [],
      };
    }
    const data = bridge.listEvidenceVault();
    return {
      connected: true,
      status: 'OK' as const,
      ...data,
    };
  },
};

// =============================================================================
// 5. Fase D — Supabase / PostgREST Read-Only CRM Query (Agencia Digital 360)
// =============================================================================

const ALLOWED_CRM_TABLES = ['leads', 'clients', 'quotes', 'payments', 'invoices', 'workspaces'] as const;

export const SupabaseCrmQueryInputSchema = z.object({
  table: z.enum(ALLOWED_CRM_TABLES).describe('Tabla CRM permitida (lista blanca solo lectura)'),
  limit: z.number().int().min(1).max(50).default(20).describe('Límite máximo de registros'),
});

export const supabaseCrmQueryTool = {
  name: 'supabase_crm_query',
  description:
    'Consulta solo lectura (PostgREST HTTPS) sobre las tablas permitidas del CRM de Agencia Digital 360 usando SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY desde la Bóveda DPAPI.',
  truthfulness: 'LIVE' as const,
  requiresCredentials: ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'],
  inputSchema: SupabaseCrmQueryInputSchema,
  execute: async (input: z.infer<typeof SupabaseCrmQueryInputSchema>) => {
    const rawUrl = resolveSecret('SUPABASE_URL');
    const apiKey = resolveSecret('SUPABASE_SERVICE_ROLE_KEY');

    if (!rawUrl || !apiKey) {
      return {
        ok: false,
        status: 'UNCONFIGURED_SUPABASE_VAULT' as const,
        reason: 'Configurá SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY en la Bóveda DPAPI MCP.',
        rows: [],
      };
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
      if (parsedUrl.protocol !== 'https:') {
        return {
          ok: false,
          status: 'INVALID_SUPABASE_URL_HTTPS_REQUIRED' as const,
          reason: 'SUPABASE_URL debe usar HTTPS.',
          rows: [],
        };
      }
    } catch {
      return {
        ok: false,
        status: 'INVALID_SUPABASE_URL' as const,
        rows: [],
      };
    }

    const start = Date.now();
    const endpoint = `${parsedUrl.origin}/rest/v1/${input.table}?select=*&limit=${input.limit}`;
    try {
      const res = await fetch(endpoint, {
        headers: {
          apikey: apiKey,
          Authorization: `Bearer ${apiKey}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(8000),
      });
      const latencyMs = Date.now() - start;
      if (!res.ok) {
        return {
          ok: false,
          status: 'SUPABASE_HTTP_ERROR' as const,
          httpStatus: res.status,
          latencyMs,
          rows: [],
        };
      }
      const rows = (await res.json()) as unknown[];
      return {
        ok: true,
        status: 'LIVE_SUPABASE_CRM' as const,
        table: input.table,
        count: Array.isArray(rows) ? rows.length : 0,
        latencyMs,
        rows: Array.isArray(rows) ? rows : [],
        queriedAt: new Date().toISOString(),
      };
    } catch (err: unknown) {
      return {
        ok: false,
        status: 'UNAVAILABLE_SUPABASE_NETWORK_ERROR' as const,
        error: err instanceof Error ? err.message : String(err),
        latencyMs: Date.now() - start,
        rows: [],
      };
    }
  },
};
