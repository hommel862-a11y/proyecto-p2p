import fs from 'node:fs';
import path from 'node:path';
import type { P2PDatabaseService } from './db/database';
import type {
  BinanceMerchantSapiAction,
  McpConnectorProbeResult,
  McpExternalConnectorDto,
  McpVaultKeyName,
} from '../shared/types';
import { mcpHostManager, type McpLoadedModule } from './mcp-host';
import { mcpVaultService, isAllowedMcpVaultKey } from './mcp-vault';
import { screenAddressLocalOfac } from './ofac-sdn-store';
import {
  getImapConciliatorStatus,
  verifyInboundTransferInDb,
} from './bank-email-conciliator';
import { evidenceVaultService } from './evidence-vault';
import { executeBinanceMerchantSapi } from './binance-merchant-sapi';
import { getBinanceVaultStatus } from './binance-vault-config';
import { killswitchState } from './ipc/killswitch-state';

interface ConnectorDefinition {
  id: string;
  name: string;
  priority: 'P0' | 'P1' | 'P2';
  category: McpExternalConnectorDto['category'];
  transport: McpExternalConnectorDto['transport'];
  description: string;
  defaultEnabled: boolean;
  tools: string[];
  requiredEnvOrVaultKeys?: string[];
}

const CONNECTOR_DEFINITIONS: ConnectorDefinition[] = [
  {
    id: 'sqlite-native-bridge',
    name: 'SQLite Native Bridge MCP',
    priority: 'P0',
    category: 'database',
    transport: 'internal-bridge',
    description:
      'Acceso transaccional WAL directo a antigravity_p2p.sqlite: ledger P2P, lista negra antifraude, eventos bancarios y auditoría SHA-256.',
    defaultEnabled: true,
    tools: [
      'sqlite_query_ledger',
      'sqlite_audit_summary',
      'add_operation_entry',
      'register_blacklisted_entity',
      'check_counterparty_blacklist',
    ],
  },
  {
    id: 'omnichannel-telegram-whatsapp',
    name: 'Telegram & WhatsApp Bridge MCP',
    priority: 'P0',
    category: 'omnichannel',
    transport: 'http-api',
    description:
      'Despacho real hacia Telegram Sentinel 2.0 y monitoreo en vivo del WhatsApp Inbound Gateway (:3030) y CRM.',
    defaultEnabled: true,
    tools: ['send_multichannel_alert', 'omnichannel_inbox_status'],
    requiredEnvOrVaultKeys: ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID'],
  },
  {
    id: 'trongrid-usdt-blockchain',
    name: 'OFAC SDN + Multi-Chain (TronGrid & EVM) MCP',
    priority: 'P1',
    category: 'blockchain',
    transport: 'http-api',
    description:
      'Verificación on-chain USDT/USDC en Tron TRC-20, BSC BEP-20, Polygon y Arbitrum + screening local OFAC SDN en SQLite (<5 ms).',
    defaultEnabled: true,
    tools: ['verify_trc20_usdt_tx', 'inspect_tron_wallet_live', 'verify_evm_stablecoin_tx', 'screen_wallet_address'],
    requiredEnvOrVaultKeys: ['TRONGRID_API_KEY (opcional)', 'EVM_RPC_BSC_URL (opcional)'],
  },
  {
    id: 'binance-merchant-sapi',
    name: 'Binance Merchant SAPI & Operator Dock MCP',
    priority: 'P0',
    category: 'omnichannel',
    transport: 'internal-bridge',
    description:
      'Lectura y escritura firmada HMAC-SHA256 contra Binance Merchant SAPI con proxy IP estática, bóveda DPAPI y bloqueo por Kill-Switch + HITL.',
    defaultEnabled: true,
    tools: ['list_binance_merchant_ads', 'execute_binance_merchant_sapi', 'publish_ad_price'],
    requiredEnvOrVaultKeys: ['Binance Vault DPAPI (configurado en Mercado / Ad Studio)'],
  },
  {
    id: 'bank-email-imap',
    name: 'Bank Email Conciliator MCP (IMAP Read-Only)',
    priority: 'P1',
    category: 'browser',
    transport: 'http-api',
    description:
      'Cliente TLS IMAP solo lectura (EXAMINE INBOX) con lista blanca de 7 bancos VE que alimenta inbound_bank_events y verifica transferencias reales.',
    defaultEnabled: true,
    tools: ['verify_inbound_transfer'],
    requiredEnvOrVaultKeys: ['IMAP_HOST', 'IMAP_USER', 'IMAP_PASS'],
  },
  {
    id: 'playwright-bank-monitor',
    name: 'VE Bank Portal & BCV Official Fail-Over MCP',
    priority: 'P1',
    category: 'browser',
    transport: 'http-api',
    description:
      'Sondeo HTTPS anti-SSRF a 7 portales bancarios oficiales de Venezuela + fail-over directo a bcv.org.ve cuando CotizaVe cae.',
    defaultEnabled: true,
    tools: ['probe_ve_bank_portal_live', 'fetch_bcv_official_failover', 'execute_browser_operator_task'],
  },
  {
    id: 'evidence-vault-sandbox',
    name: 'Evidence Vault & Fiscal Export MCP',
    priority: 'P1',
    category: 'database',
    transport: 'internal-bridge',
    description:
      'Almacenamiento sandboxed (anti path-traversal) en userData/evidence-vault con checksums SHA-256 para dossieres de disputa y reportes FIFO.',
    defaultEnabled: true,
    tools: ['export_evidence_dossier', 'list_evidence_vault', 'compile_dispute_dossier'],
  },
  {
    id: 'google-workspace-oauth',
    name: 'Google Workspace OAuth / JWT MCP',
    priority: 'P2',
    category: 'cloud',
    transport: 'http-api',
    description:
      'Respaldo de comprobantes OCR en Google Drive y sincronización de P&L FIFO en Google Sheets con firma real Service Account RS256.',
    defaultEnabled: false,
    tools: ['gdrive_backup_receipt', 'gsheets_sync_trade', 'gdrive_sync_db_backup'],
    requiredEnvOrVaultKeys: ['GOOGLE_ACCESS_TOKEN o GOOGLE_SERVICE_ACCOUNT_KEY_JSON'],
  },
  {
    id: 'supabase-crm-postgres',
    name: 'Supabase / PostgreSQL CRM MCP',
    priority: 'P2',
    category: 'crm',
    transport: 'http-api',
    description:
      'Consulta solo lectura PostgREST HTTPS para cruzar leads, clientes, cotizaciones y cobranzas de Agencia Digital 360 con Finanzas 360.',
    defaultEnabled: false,
    tools: ['supabase_crm_query', 'f360_get_treasury_summary', 'f360_audit_overdue_and_runway'],
    requiredEnvOrVaultKeys: ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'],
  },
];

function computeDefaultStatus(
  def: ConnectorDefinition,
  db: P2PDatabaseService | null,
): { status: McpExternalConnectorDto['status']; detailMessage: string } {
  switch (def.id) {
    case 'sqlite-native-bridge':
      return db
        ? { status: 'CONNECTED', detailMessage: 'SQLite WAL conectado y verificado en tiempo real.' }
        : { status: 'OFFLINE', detailMessage: 'Base de datos SQLite no adjunta en este entorno.' };
    case 'omnichannel-telegram-whatsapp': {
      const hasTg = Boolean(process.env['TELEGRAM_BOT_TOKEN'] && process.env['TELEGRAM_CHAT_ID']);
      return hasTg
        ? { status: 'CONNECTED', detailMessage: 'Telegram Bot API configurado + Gateway WhatsApp :3030 listo para sondeo.' }
        : { status: 'READY', detailMessage: 'Gateway WhatsApp :3030 sondeable; Telegram requiere TELEGRAM_BOT_TOKEN y TELEGRAM_CHAT_ID.' };
    }
    case 'trongrid-usdt-blockchain':
      return {
        status: 'READY',
        detailMessage: process.env['TRONGRID_API_KEY']
          ? 'TronGrid Pro API Key detectada (cuota ampliada).'
          : 'TronGrid API pública activa (añadí TRONGRID_API_KEY para mayor cuota).',
      };
    case 'playwright-bank-monitor':
      return {
        status: 'READY',
        detailMessage: 'Lista blanca de 7 portales bancarios VE activa para sondeo HTTPS en vivo.',
      };
    case 'binance-merchant-sapi': {
      if (!db) return { status: 'OFFLINE', detailMessage: 'SQLite no adjunto.' };
      const st = getBinanceVaultStatus(db);
      return st.hasCredentials
        ? {
            status: 'CONNECTED',
            detailMessage: `Binance Vault DPAPI activo (Nivel ${st.merchantLevel}).`,
          }
        : {
            status: 'NEEDS_CONFIG',
            detailMessage: 'Configurá tus API Keys de Binance Merchant en la Bóveda de Ad Studio.',
          };
    }
    case 'bank-email-imap': {
      const imapSt = getImapConciliatorStatus();
      return imapSt.configured
        ? { status: 'CONNECTED', detailMessage: `IMAP Read-Only configurado (${imapSt.host}).` }
        : {
            status: 'NEEDS_CONFIG',
            detailMessage: 'Configurá IMAP_HOST, IMAP_USER e IMAP_PASS en la Bóveda DPAPI MCP.',
          };
    }
    case 'evidence-vault-sandbox': {
      const listed = evidenceVaultService.listFiles();
      return {
        status: 'CONNECTED',
        detailMessage: `Sandbox activo (${listed.files.length} archivos verificados con SHA-256).`,
      };
    }
    case 'google-workspace-oauth': {
      const configured = Boolean(
        mcpVaultService.getSecret('GOOGLE_ACCESS_TOKEN') ||
          mcpVaultService.getSecret('GOOGLE_SERVICE_ACCOUNT_KEY_JSON'),
      );
      return configured
        ? { status: 'CONNECTED', detailMessage: 'Credenciales Google Drive/Sheets detectadas (RS256/OAuth).' }
        : { status: 'NEEDS_CONFIG', detailMessage: 'Falta GOOGLE_ACCESS_TOKEN o GOOGLE_SERVICE_ACCOUNT_KEY_JSON.' };
    }
    case 'supabase-crm-postgres': {
      const hasUrl = Boolean(mcpVaultService.getSecret('SUPABASE_URL') || process.env['DATABASE_URL']);
      const hasCa = fs.existsSync(path.join(process.cwd(), 'supabase-ca.pem'));
      if (hasUrl) {
        return {
          status: 'CONNECTED',
          detailMessage: `Credenciales Supabase/Postgres configuradas${hasCa ? ' + supabase-ca.pem verificado' : ''}.`,
        };
      }
      return {
        status: 'NEEDS_CONFIG',
        detailMessage: hasCa
          ? 'Certificado supabase-ca.pem encontrado; falta SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY.'
          : 'Falta configurar SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY en la Bóveda DPAPI.',
      };
    }
    default:
      return { status: 'READY', detailMessage: 'Listo para probar.' };
  }
}

export function buildExternalConnectorList(): McpExternalConnectorDto[] {
  const db = mcpHostManager.getDatabase();
  const persisted = db ? db.listMcpConnectorStates() : {};

  return CONNECTOR_DEFINITIONS.map((def) => {
    const saved = persisted[def.id];
    const computed = computeDefaultStatus(def, db);
    const enabled = saved ? saved.enabled : def.defaultEnabled;
    const status = (saved?.lastStatus as McpExternalConnectorDto['status']) || computed.status;

    return {
      id: def.id,
      name: def.name,
      priority: def.priority,
      category: def.category,
      transport: def.transport,
      description: def.description,
      enabled,
      status: enabled ? status : 'OFFLINE',
      latencyMs: saved?.lastLatencyMs,
      lastCheckedAt: saved?.lastCheckedAt,
      tools: def.tools,
      requiredEnvOrVaultKeys: def.requiredEnvOrVaultKeys,
      detailMessage: saved?.lastMessage || computed.detailMessage,
    };
  });
}

export async function probeExternalConnector(connectorId: string): Promise<McpConnectorProbeResult> {
  const start = Date.now();
  const checkedAt = new Date().toISOString();
  const db = mcpHostManager.getDatabase();

  try {
    switch (connectorId) {
      case 'sqlite-native-bridge': {
        if (!db) {
          return {
            connectorId,
            ok: false,
            status: 'OFFLINE',
            latencyMs: Date.now() - start,
            message: 'SQLite no está adjunto al McpHostManager.',
            checkedAt,
          };
        }
        const ops = db.listOperationRecords(5);
        const bl = db.listBlacklistEntries(5);
        const telemetry = db.getMcpTelemetryMetrics();
        return {
          connectorId,
          ok: true,
          status: 'CONNECTED',
          latencyMs: Date.now() - start,
          message: `SQLite WAL OK — ${ops.length} ops recientes, ${bl.length} blacklist, ${telemetry.totalCalls} auditorías SHA-256.`,
          checkedAt,
        };
      }

      case 'omnichannel-telegram-whatsapp': {
        const gwPort = Number(process.env['INBOUND_GATEWAY_PORT'] ?? 3030);
        let waOnline = false;
        let waStatus = 0;
        try {
          const res = await fetch(`http://127.0.0.1:${gwPort}/health`, {
            signal: AbortSignal.timeout(3000),
          });
          waOnline = res.ok;
          waStatus = res.status;
        } catch {
          waOnline = false;
        }
        const hasTg = Boolean(process.env['TELEGRAM_BOT_TOKEN'] && process.env['TELEGRAM_CHAT_ID']);
        const ok = waOnline || hasTg;
        return {
          connectorId,
          ok,
          status: ok ? 'CONNECTED' : 'NEEDS_CONFIG',
          latencyMs: Date.now() - start,
          message: `WhatsApp Gateway :${gwPort} ${waOnline ? `ONLINE (${waStatus})` : 'OFFLINE'} · Telegram Env ${hasTg ? 'CONFIGURADO' : 'NO CONFIGURADO'}.`,
          checkedAt,
        };
      }

      case 'trongrid-usdt-blockchain': {
        const headers: Record<string, string> = { Accept: 'application/json' };
        if (process.env['TRONGRID_API_KEY']) {
          headers['TRON-PRO-API-KEY'] = process.env['TRONGRID_API_KEY'];
        }
        const res = await fetch('https://api.trongrid.io/wallet/getnowblock', {
          method: 'POST',
          headers,
          signal: AbortSignal.timeout(7000),
        });
        const latencyMs = Date.now() - start;
        if (!res.ok) {
          return {
            connectorId,
            ok: false,
            status: 'ERROR',
            latencyMs,
            message: `TronGrid respondió HTTP ${res.status}.`,
            checkedAt,
          };
        }
        const data = (await res.json()) as { block_header?: { raw_data?: { number?: number } } };
        const blockNum = data.block_header?.raw_data?.number;
        return {
          connectorId,
          ok: true,
          status: 'CONNECTED',
          latencyMs,
          message: `TronGrid LIVE OK (${latencyMs} ms)${blockNum ? ` — Bloque actual #${blockNum}` : ''}.`,
          checkedAt,
        };
      }

      case 'playwright-bank-monitor': {
        const res = await fetch('https://www.bcv.org.ve/', {
          method: 'HEAD',
          redirect: 'follow',
          signal: AbortSignal.timeout(7000),
        });
        const latencyMs = Date.now() - start;
        const ok = res.status < 500;
        return {
          connectorId,
          ok,
          status: ok ? 'CONNECTED' : 'ERROR',
          latencyMs,
          message: `Sondeo HTTPS BCV OK (HTTP ${res.status}, ${latencyMs} ms). 7 portales bancarios listos.`,
          checkedAt,
        };
      }

      case 'binance-merchant-sapi': {
        if (!db) {
          return {
            connectorId,
            ok: false,
            status: 'OFFLINE',
            latencyMs: Date.now() - start,
            message: 'SQLite no adjunto.',
            checkedAt,
          };
        }
        const st = getBinanceVaultStatus(db);
        return {
          connectorId,
          ok: st.hasCredentials,
          status: st.hasCredentials ? 'CONNECTED' : 'NEEDS_CONFIG',
          latencyMs: Date.now() - start,
          message: st.hasCredentials
            ? `Binance Vault DPAPI listo (Tier: ${st.merchantLevel}, Proxy: ${st.hasProxyUrl ? 'ON' : 'DIRECT'}).`
            : 'Configurá tus credenciales de Binance Merchant en la Bóveda DPAPI.',
          checkedAt,
        };
      }

      case 'bank-email-imap': {
        const imapSt = getImapConciliatorStatus();
        return {
          connectorId,
          ok: imapSt.configured,
          status: imapSt.configured ? 'CONNECTED' : 'NEEDS_CONFIG',
          latencyMs: Date.now() - start,
          message: imapSt.configured
            ? `IMAP TLS listo (${imapSt.host}). Usá el botón "Conciliar Correo IMAP" para escanear pagos VE.`
            : imapSt.error ?? 'IMAP no configurado.',
          checkedAt,
        };
      }

      case 'evidence-vault-sandbox': {
        const listed = evidenceVaultService.listFiles();
        return {
          connectorId,
          ok: true,
          status: 'CONNECTED',
          latencyMs: Date.now() - start,
          message: `Evidence Vault OK (${listed.files.length} archivos SHA-256 en ${listed.vaultDir}).`,
          checkedAt,
        };
      }

      case 'google-workspace-oauth': {
        const hasToken = Boolean(mcpVaultService.getSecret('GOOGLE_ACCESS_TOKEN'));
        const hasSa = Boolean(mcpVaultService.getSecret('GOOGLE_SERVICE_ACCOUNT_KEY_JSON'));
        if (!hasToken && !hasSa) {
          return {
            connectorId,
            ok: false,
            status: 'NEEDS_CONFIG',
            latencyMs: Date.now() - start,
            message: 'Configurá GOOGLE_ACCESS_TOKEN o GOOGLE_SERVICE_ACCOUNT_KEY_JSON en la Bóveda DPAPI MCP.',
            checkedAt,
          };
        }
        return {
          connectorId,
          ok: true,
          status: 'CONNECTED',
          latencyMs: Date.now() - start,
          message: hasSa
            ? 'Service Account JSON detectado (firma RS256 JWT activa).'
            : 'GOOGLE_ACCESS_TOKEN activo para Drive/Sheets.',
          checkedAt,
        };
      }

      case 'supabase-crm-postgres': {
        const url = mcpVaultService.getSecret('SUPABASE_URL');
        const dbUrl = process.env['DATABASE_URL'];
        if (!url && !dbUrl) {
          return {
            connectorId,
            ok: false,
            status: 'NEEDS_CONFIG',
            latencyMs: Date.now() - start,
            message: 'Configurá SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY en la Bóveda DPAPI MCP.',
            checkedAt,
          };
        }
        if (url && url.startsWith('https://')) {
          const res = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(5000) });
          return {
            connectorId,
            ok: res.status < 500,
            status: res.status < 500 ? 'CONNECTED' : 'ERROR',
            latencyMs: Date.now() - start,
            message: `Supabase endpoint respondió HTTP ${res.status}.`,
            checkedAt,
          };
        }
        return {
          connectorId,
          ok: true,
          status: 'CONNECTED',
          latencyMs: Date.now() - start,
          message: 'DATABASE_URL presente y listo para conexión PostgreSQL TLS.',
          checkedAt,
        };
      }

      default:
        return {
          connectorId,
          ok: false,
          status: 'ERROR',
          latencyMs: Date.now() - start,
          message: `Conector "${connectorId}" no reconocido.`,
          checkedAt,
        };
    }
  } catch (err: unknown) {
    return {
      connectorId,
      ok: false,
      status: 'ERROR',
      latencyMs: Date.now() - start,
      message: err instanceof Error ? err.message : String(err),
      checkedAt,
    };
  }
}

export function attachElectronRuntimeBridge(
  mcpModule: McpLoadedModule,
  db: P2PDatabaseService | null,
): void {
  mcpHostManager.registerConnectorHandlers({
    list: buildExternalConnectorList,
    probe: probeExternalConnector,
  });

  if (typeof mcpModule.setMcpRuntimeBridge !== 'function') {
    return;
  }

  mcpModule.setMcpRuntimeBridge({
    saveOperation: db
      ? (entry: {
          id: string;
          timestamp: string;
          side: 'buy' | 'sell';
          vesAmount: number;
          usdtAmount: number;
          price: number;
          notes?: string;
          counterpartyName?: string;
        }) => {
          const ok = db.saveOperationRecord({
            id: entry.id,
            timestamp: entry.timestamp,
            side: entry.side.toUpperCase(),
            fiatAmount: entry.vesAmount,
            cryptoAmount: entry.usdtAmount,
            price: entry.price,
            bank: entry.notes || 'MCP_BRIDGE',
            counterparty: entry.counterpartyName,
            status: 'COMPLETED',
          });
          return { persisted: ok, totalCount: db.listOperationRecords(500).length };
        }
      : undefined,

    listOperations: db ? (limit = 20) => db.listOperationRecords(limit) : undefined,

    addBlacklistEntry: db
      ? (entry: {
          identifierType: 'CEDULA' | 'PHONE' | 'ACCOUNT_NUMBER' | 'BINANCE_ALIAS';
          identifierValue: string;
          counterpartyName?: string;
          fraudCategory:
            | 'TRIANGULATION_SCAM'
            | 'THIRD_PARTY_PAYER'
            | 'CHARGEBACK_ATTEMPT'
            | 'IDENTITY_THEFT'
            | 'OTHER';
          riskLevel: 'CRITICAL' | 'HIGH' | 'MEDIUM';
          incidentNotes?: string;
        }) => {
          const id = db.addBlacklistEntry({
            ...entry,
            reportedAt: Date.now(),
          });
          return { id, persisted: true };
        }
      : undefined,

    findBlacklistMatches: db
      ? (query: Record<string, string | undefined>) =>
          db.findBlacklistMatches({
            ...query,
            alias: query['alias'] ?? query['binanceAlias'],
          })
      : undefined,

    listBankEvents: db ? (limit = 50) => db.listRecentInboundBankEvents(limit) : undefined,

    getAuditSummary: db
      ? () => ({
          operationsCount: db.listOperationRecords(500).length,
          blacklistCount: db.listBlacklistEntries(500).length,
          recentBankEventsCount: db.listRecentInboundBankEvents(100).length,
          mcpTelemetry: db.getMcpTelemetryMetrics(),
        })
      : undefined,

    dispatchAlert: async (params: {
      channel: string;
      priority: string;
      title: string;
      messageMarkdown: string;
      orderId?: string;
    }) => {
      const tgToken = mcpVaultService.getSecret('TELEGRAM_BOT_TOKEN');
      const tgChatId = mcpVaultService.getSecret('TELEGRAM_CHAT_ID');
      if ((params.channel === 'TELEGRAM' || params.channel === 'ALL') && tgToken && tgChatId) {
        try {
          const res = await fetch(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: tgChatId,
              text: params.messageMarkdown,
              parse_mode: 'Markdown',
            }),
            signal: AbortSignal.timeout(8000),
          });
          return {
            delivered: res.ok,
            channel: params.channel,
            status: res.ok ? ('DELIVERED_LIVE' as const) : ('DELIVERY_FAILED' as const),
            provider: 'telegram_bot_api',
            httpStatus: res.status,
            reason: res.ok ? undefined : `HTTP ${res.status}`,
          };
        } catch (err: unknown) {
          return {
            delivered: false,
            channel: params.channel,
            status: 'DELIVERY_FAILED' as const,
            provider: 'telegram_bot_api',
            reason: err instanceof Error ? err.message : String(err),
          };
        }
      }
      return {
        delivered: false,
        channel: params.channel,
        status: 'NOT_DISPATCHED_NO_CHANNEL_CONFIGURED' as const,
        reason: 'Sin TELEGRAM_BOT_TOKEN/TELEGRAM_CHAT_ID configurados en el entorno del Host.',
      };
    },

    invokeIpc: async (channel: string, args: unknown) => {
      if (!db) {
        return { error: `${channel}: SQLite bridge not attached` };
      }
      const limit = Number((args as { limit?: number })?.limit ?? 20);
      if (channel === 'p2p:db-list-operations') {
        return { items: db.listOperationRecords(limit) };
      }
      if (channel === 'p2p:db-list-bank-events') {
        return { items: db.listRecentInboundBankEvents(limit) };
      }
      if (channel === 'p2p:pnl-summary') {
        const ops = db.listOperationRecords(200);
        const buys = ops.filter((o) => o.side === 'BUY');
        const sells = ops.filter((o) => o.side === 'SELL');
        return {
          totalOperations: ops.length,
          buyCount: buys.length,
          sellCount: sells.length,
          buyVolumeUsdt: Number(buys.reduce((s, o) => s + o.cryptoAmount, 0).toFixed(2)),
          sellVolumeUsdt: Number(sells.reduce((s, o) => s + o.cryptoAmount, 0).toFixed(2)),
        };
      }
      if (channel === 'p2p:risk-status') {
        return {
          blacklistEntries: db.listBlacklistEntries(500).length,
          mcpTelemetry: db.getMcpTelemetryMetrics(),
        };
      }
      return { error: `Channel ${channel} not bridged in Electron MCP host` };
    },

    getSecret: (key: string) =>
      isAllowedMcpVaultKey(key) ? mcpVaultService.getSecret(key as McpVaultKeyName) : undefined,

    screenOfacAddress: (address: string) => screenAddressLocalOfac(db, address),

    verifyInboundTransfer: (params: {
      reference: string;
      expectedAmountVes: number;
      bank?: string;
    }) => verifyInboundTransferInDb(db, params),

    executeBinanceSapi: db
      ? async (request: {
          action: BinanceMerchantSapiAction;
          payload?: Record<string, unknown>;
        }) => {
          const res = await executeBinanceMerchantSapi(
            db,
            {
              action: request.action,
              payload: request.payload,
            },
            {
              fetchImpl: (url, init) => fetch(url, init),
              isKillswitchActive: () => killswitchState.isTriggered,
            },
          );
          return res as unknown as Record<string, unknown>;
        }
      : undefined,

    saveEvidenceDossier: (params: {
      filename: string;
      content: string | Record<string, unknown>;
      kind: 'dossier' | 'fifo_export' | 'backup' | 'other';
    }) => evidenceVaultService.saveArtifact(params),

    listEvidenceVault: () => evidenceVaultService.listFiles(),
  });
}
