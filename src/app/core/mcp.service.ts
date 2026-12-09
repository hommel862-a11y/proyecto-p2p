import { Injectable, signal, computed } from '@angular/core';
import type {
  McpStatusDto,
  McpAuditLogDto,
  McpToolDescriptorDto,
  McpResourceDto,
  McpPromptDto,
  McpExternalConnectorDto,
  McpConnectorProbeResult,
  McpToolTruthfulness,
  McpVaultKeyName,
  McpVaultEntryStatusDto,
  McpFederatedServerDto,
  McpFederatedTransport,
  McpHostRuntimesDto,
  OfacSyncStatusDto,
  ImapSyncResultDto,
  EvidenceVaultFileDto,
} from '../../../electron/shared/types';
import { FALLBACK_MCP_SERVERS } from './mcp/mcp-catalog';

export { FALLBACK_MCP_SERVERS };

const WEB_FALLBACK_CONNECTORS: McpExternalConnectorDto[] = [
  {
    id: 'sqlite-native-bridge',
    name: 'SQLite Native Bridge MCP',
    priority: 'P0',
    category: 'database',
    transport: 'internal-bridge',
    description: 'Acceso transaccional WAL a antigravity_p2p.sqlite (requiere Electron Desktop).',
    enabled: false,
    status: 'OFFLINE',
    tools: ['sqlite_query_ledger', 'sqlite_audit_summary', 'add_operation_entry', 'register_blacklisted_entity'],
    detailMessage: 'Modo Web detectado: ejecuta la app de escritorio Electron para conectar SQLite WAL.',
  },
  {
    id: 'omnichannel-telegram-whatsapp',
    name: 'Telegram & WhatsApp Bridge MCP',
    priority: 'P0',
    category: 'omnichannel',
    transport: 'http-api',
    description: 'Despacho real hacia Telegram Sentinel 2.0 y WhatsApp Inbound Gateway (:3030).',
    enabled: false,
    status: 'OFFLINE',
    tools: ['send_multichannel_alert', 'omnichannel_inbox_status'],
    requiredEnvOrVaultKeys: ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID'],
    detailMessage: 'Disponible en Electron Desktop con el puente local activo.',
  },
  {
    id: 'trongrid-usdt-blockchain',
    name: 'TronGrid / EVM Blockchain MCP',
    priority: 'P1',
    category: 'blockchain',
    transport: 'http-api',
    description: 'Verificación on-chain en vivo de TX USDT TRC-20, saldo real y edad de wallet.',
    enabled: true,
    status: 'READY',
    tools: ['verify_trc20_usdt_tx', 'inspect_tron_wallet_live'],
    requiredEnvOrVaultKeys: ['TRONGRID_API_KEY (opcional)'],
    detailMessage: 'Listo en Electron Desktop para verificación on-chain en TronGrid.',
  },
  {
    id: 'playwright-bank-monitor',
    name: 'VE Bank Portal & Browser Probe MCP',
    priority: 'P1',
    category: 'browser',
    transport: 'http-api',
    description: 'Sondeo HTTPS anti-SSRF a 7 portales bancarios oficiales de Venezuela.',
    enabled: true,
    status: 'READY',
    tools: ['probe_ve_bank_portal_live', 'execute_browser_operator_task'],
    detailMessage: 'Lista blanca de 7 portales bancarios VE activa en Electron Desktop.',
  },
  {
    id: 'google-workspace-oauth',
    name: 'Google Workspace OAuth / JWT MCP',
    priority: 'P2',
    category: 'cloud',
    transport: 'http-api',
    description: 'Drive Recibos OCR + Sheets P&L FIFO con firma Service Account RS256.',
    enabled: false,
    status: 'NEEDS_CONFIG',
    tools: ['gdrive_backup_receipt', 'gsheets_sync_trade', 'gdrive_sync_db_backup'],
    requiredEnvOrVaultKeys: ['GOOGLE_ACCESS_TOKEN o GOOGLE_SERVICE_ACCOUNT_KEY_JSON'],
    detailMessage: 'Configura credenciales Google OAuth/Service Account en el entorno.',
  },
  {
    id: 'supabase-crm-postgres',
    name: 'Supabase / PostgreSQL CRM MCP',
    priority: 'P2',
    category: 'crm',
    transport: 'http-api',
    description: 'Sincronización CRM Agencia Digital 360 y tesorería multi-sede.',
    enabled: false,
    status: 'NEEDS_CONFIG',
    tools: ['f360_get_treasury_summary', 'f360_audit_overdue_and_runway', 'supabase_crm_query'],
    requiredEnvOrVaultKeys: ['SUPABASE_URL', 'DATABASE_URL'],
    detailMessage: 'Opcional: configura SUPABASE_URL o DATABASE_URL.',
  },
];

export const MCP_COMPETITIVE_PRICING_STRATEGIES = {
  TOP_1: 'TOP_1',
  TOP_2: 'TOP_2',
  TOP_3: 'TOP_3',
  MATCH: 'MATCH',
} as const;

export type McpCompetitivePricingStrategy =
  (typeof MCP_COMPETITIVE_PRICING_STRATEGIES)[keyof typeof MCP_COMPETITIVE_PRICING_STRATEGIES];

@Injectable({
  providedIn: 'root',
})
export class McpService {
  private readonly _status = signal<McpStatusDto>({
    servers: FALLBACK_MCP_SERVERS,
    recentAuditLogs: [],
    totalCallsServed: 0,
    activeTransport: 'Web Fallback (Sin Electron)',
    hostRunning: false,
    sseRunning: false,
    protocolMode: 'STANDBY',
    connectors: WEB_FALLBACK_CONNECTORS,
  });

  private readonly _loading = signal<boolean>(false);
  private readonly _lastError = signal<string | null>(null);
  private readonly _toolsCatalog = signal<McpToolDescriptorDto[]>([]);
  private readonly _resources = signal<McpResourceDto[]>([]);
  private readonly _prompts = signal<McpPromptDto[]>([]);
  private readonly _connectors = signal<McpExternalConnectorDto[]>(WEB_FALLBACK_CONNECTORS);
  private readonly _vaultEntries = signal<McpVaultEntryStatusDto[]>([]);
  private readonly _vaultEncryptionAvailable = signal<boolean>(false);
  private readonly _federatedServers = signal<McpFederatedServerDto[]>([]);
  private readonly _hostRuntimes = signal<McpHostRuntimesDto | null>(null);
  private readonly _ofacStatus = signal<OfacSyncStatusDto | null>(null);
  private readonly _imapStatus = signal<ImapSyncResultDto | null>(null);
  private readonly _evidenceFiles = signal<EvidenceVaultFileDto[]>([]);
  private readonly _evidenceVaultDir = signal<string>('');

  readonly status = computed(() => this._status());
  readonly servers = computed(() => this._status().servers);
  readonly recentAuditLogs = computed(() => this._status().recentAuditLogs);
  readonly totalCallsServed = computed(() => this._status().totalCallsServed);
  readonly activeTransport = computed(() => this._status().activeTransport);
  readonly hostRunning = computed(() => Boolean(this._status().hostRunning));
  readonly sseRunning = computed(() => Boolean(this._status().sseRunning));
  readonly sseUrl = computed(() => this._status().sseUrl ?? null);
  readonly telemetry = computed(() => this._status().telemetry ?? null);
  readonly truthfulnessTotals = computed<Record<McpToolTruthfulness, number>>(() => {
    const totals = this._status().truthfulnessTotals;
    if (totals) return totals;
    const computedTotals: Record<McpToolTruthfulness, number> = {
      LIVE: 0,
      CALC: 0,
      BRIDGE: 0,
      FAIL_CLOSED: 0,
    };
    const seen = new Set<string>();
    for (const s of this.servers()) {
      for (const t of s.tools) {
        if (seen.has(t.name)) continue;
        seen.add(t.name);
        const kind = t.truthfulness ?? 'CALC';
        computedTotals[kind] += 1;
      }
    }
    return computedTotals;
  });
  readonly toolsCatalog = computed(() => this._toolsCatalog());
  readonly resources = computed(() => this._resources());
  readonly prompts = computed(() => this._prompts());
  readonly connectors = computed(() =>
    this._status().connectors && this._status().connectors!.length > 0
      ? this._status().connectors!
      : this._connectors(),
  );
  readonly isLoading = computed(() => this._loading());
  readonly lastError = computed(() => this._lastError());
  readonly vaultEntries = computed(() => this._vaultEntries());
  readonly vaultEncryptionAvailable = computed(() => this._vaultEncryptionAvailable());
  readonly federatedServers = computed(() => this._federatedServers());
  readonly hostRuntimes = computed(() => this._hostRuntimes());
  readonly ofacStatus = computed(() => this._ofacStatus());
  readonly imapStatus = computed(() => this._imapStatus());
  readonly evidenceFiles = computed(() => this._evidenceFiles());
  readonly evidenceVaultDir = computed(() => this._evidenceVaultDir());

  readonly onlineCount = computed(() => this.servers().filter((s) => s.status === 'ONLINE').length);

  hasNativeTransport(): boolean {
    return typeof window !== 'undefined' && Boolean(window.electron?.mcp?.testTool);
  }

  readonly totalToolsCount = computed(() => {
    const catalog = this._toolsCatalog();
    if (catalog.length > 0) return catalog.length;
    const unique = new Set<string>();
    for (const s of this.servers()) {
      for (const t of s.tools) unique.add(t.name);
    }
    return unique.size;
  });

  constructor() {
    void this.loadStatus();
  }

  async loadStatus(): Promise<void> {
    this._loading.set(true);
    this._lastError.set(null);

    try {
      if (typeof window !== 'undefined' && window.electron?.mcp?.getStatus) {
        const dto = await window.electron.mcp.getStatus();
        this._status.set(dto);
        if (dto.connectors && dto.connectors.length > 0) {
          this._connectors.set(dto.connectors);
        }
        if (window.electron.mcp.listTools && this._toolsCatalog().length === 0) {
          const catalog = await window.electron.mcp.listTools();
          this._toolsCatalog.set(catalog);
        }
      } else {
        this._status.update((cur) => ({
          ...cur,
          servers: FALLBACK_MCP_SERVERS,
          connectors: cur.connectors?.length ? cur.connectors : WEB_FALLBACK_CONNECTORS,
        }));
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this._lastError.set(msg);
    } finally {
      this._loading.set(false);
    }
  }

  async lifecycle(
    action: 'start' | 'stop' | 'restart' | 'toggle-sse',
    ssePort?: number,
  ): Promise<void> {
    if (typeof window === 'undefined' || !window.electron?.mcp?.lifecycle) {
      this._lastError.set('El control de ciclo de vida MCP requiere Electron Desktop.');
      return;
    }
    this._loading.set(true);
    this._lastError.set(null);
    try {
      const dto = await window.electron.mcp.lifecycle(action, ssePort);
      this._status.set(dto);
      if (window.electron.mcp.listTools) {
        const catalog = await window.electron.mcp.listTools();
        this._toolsCatalog.set(catalog);
      }
    } catch (err: unknown) {
      this._lastError.set(err instanceof Error ? err.message : String(err));
    } finally {
      this._loading.set(false);
    }
  }

  async loadResources(): Promise<void> {
    if (typeof window !== 'undefined' && window.electron?.mcp?.resources) {
      const res = await window.electron.mcp.resources('list');
      if (res.resources) {
        this._resources.set(res.resources);
      }
    }
  }

  async readResource(uri: string): Promise<{ content?: unknown; error?: string }> {
    if (typeof window !== 'undefined' && window.electron?.mcp?.resources) {
      return window.electron.mcp.resources('read', uri);
    }
    return { error: 'Lectura de recursos MCP en vivo disponible solo en Electron Desktop.' };
  }

  async loadPrompts(): Promise<void> {
    if (typeof window !== 'undefined' && window.electron?.mcp?.prompts) {
      const res = await window.electron.mcp.prompts('list');
      if (res.prompts) {
        this._prompts.set(res.prompts);
      }
    }
  }

  async loadConnectors(): Promise<void> {
    if (typeof window !== 'undefined' && window.electron?.mcp?.connectors) {
      const res = await window.electron.mcp.connectors('list');
      this._connectors.set(res.connectors);
      this._status.update((cur) => ({ ...cur, connectors: res.connectors }));
    }
  }

  async toggleConnector(id: string, enabled: boolean): Promise<void> {
    if (typeof window !== 'undefined' && window.electron?.mcp?.connectors) {
      const res = await window.electron.mcp.connectors('toggle', id, enabled);
      this._connectors.set(res.connectors);
      this._status.update((cur) => ({ ...cur, connectors: res.connectors }));
      return;
    }
    this._connectors.update((list) =>
      list.map((c) => (c.id === id ? { ...c, enabled, status: enabled ? 'READY' : 'OFFLINE' } : c)),
    );
    const updated = this._connectors();
    this._status.update((cur) => ({ ...cur, connectors: updated }));
  }

  async probeConnector(id: string): Promise<McpConnectorProbeResult | null> {
    if (typeof window !== 'undefined' && window.electron?.mcp?.connectors) {
      const res = await window.electron.mcp.connectors('probe', id);
      this._connectors.set(res.connectors);
      this._status.update((cur) => ({ ...cur, connectors: res.connectors }));
      return res.probeResult ?? null;
    }
    return {
      connectorId: id,
      ok: false,
      status: 'OFFLINE',
      latencyMs: 0,
      message: 'Sondeo en vivo disponible solo en Electron Desktop.',
      checkedAt: new Date().toISOString(),
    };
  }

  async loadVault(): Promise<void> {
    if (typeof window !== 'undefined' && window.electron?.mcp?.vault) {
      const res = await window.electron.mcp.vault('list');
      this._vaultEncryptionAvailable.set(res.encryptionAvailable);
      this._vaultEntries.set(res.entries);
    }
  }

  async setVaultSecret(key: McpVaultKeyName, value: string): Promise<{ ok: boolean; error?: string }> {
    if (typeof window === 'undefined' || !window.electron?.mcp?.vault) {
      return { ok: false, error: 'Bóveda DPAPI disponible solo en Electron Desktop.' };
    }
    const res = await window.electron.mcp.vault('set', key, value);
    this._vaultEncryptionAvailable.set(res.encryptionAvailable);
    this._vaultEntries.set(res.entries);
    await this.loadConnectors();
    return { ok: res.ok, error: res.error };
  }

  async deleteVaultSecret(key: McpVaultKeyName): Promise<{ ok: boolean; error?: string }> {
    if (typeof window === 'undefined' || !window.electron?.mcp?.vault) {
      return { ok: false, error: 'Bóveda DPAPI disponible solo en Electron Desktop.' };
    }
    const res = await window.electron.mcp.vault('delete', key);
    this._vaultEncryptionAvailable.set(res.encryptionAvailable);
    this._vaultEntries.set(res.entries);
    await this.loadConnectors();
    return { ok: res.ok, error: res.error };
  }

  async loadFederation(): Promise<void> {
    if (typeof window !== 'undefined' && window.electron?.mcp?.federation) {
      const res = await window.electron.mcp.federation('list');
      this._federatedServers.set(res.servers);
      if (res.runtimes) this._hostRuntimes.set(res.runtimes);
    }
  }

  async addFederatedServer(server: {
    id: string;
    name: string;
    transport: McpFederatedTransport;
    command?: string;
    args?: string[];
    url?: string;
    readOnly?: boolean;
    authVaultKey?: McpVaultKeyName;
    envVaultBindings?: Record<string, McpVaultKeyName>;
  }): Promise<{ ok: boolean; error?: string }> {
    if (typeof window === 'undefined' || !window.electron?.mcp?.federation) {
      return { ok: false, error: 'Federación MCP externa disponible solo en Electron Desktop.' };
    }
    const res = await window.electron.mcp.federation('add', { server });
    this._federatedServers.set(res.servers);
    if (res.runtimes) this._hostRuntimes.set(res.runtimes);
    return { ok: res.ok, error: res.error };
  }

  async federatedAction(
    action: 'remove' | 'connect' | 'disconnect',
    id: string,
  ): Promise<{ ok: boolean; error?: string }> {
    if (typeof window === 'undefined' || !window.electron?.mcp?.federation) {
      return { ok: false, error: 'Federación MCP disponible solo en Electron Desktop.' };
    }
    const res = await window.electron.mcp.federation(action, { id });
    this._federatedServers.set(res.servers);
    if (res.runtimes) this._hostRuntimes.set(res.runtimes);
    if (action === 'connect' || action === 'disconnect') {
      if (window.electron.mcp.listTools) {
        this._toolsCatalog.set(await window.electron.mcp.listTools());
      }
    }
    return { ok: res.ok, error: res.error };
  }

  async loadOfacStatus(): Promise<void> {
    if (typeof window !== 'undefined' && window.electron?.mcp?.ofac) {
      this._ofacStatus.set(await window.electron.mcp.ofac('status'));
    }
  }

  async syncOfac(): Promise<OfacSyncStatusDto | null> {
    if (typeof window === 'undefined' || !window.electron?.mcp?.ofac) return null;
    const res = await window.electron.mcp.ofac('sync');
    this._ofacStatus.set(res);
    return res;
  }

  async loadImapStatus(): Promise<void> {
    if (typeof window !== 'undefined' && window.electron?.mcp?.imap) {
      this._imapStatus.set(await window.electron.mcp.imap('status'));
    }
  }

  async syncImap(lookbackDays = 2): Promise<ImapSyncResultDto | null> {
    if (typeof window === 'undefined' || !window.electron?.mcp?.imap) return null;
    const res = await window.electron.mcp.imap('sync', lookbackDays);
    this._imapStatus.set(res);
    return res;
  }

  async loadEvidenceVault(): Promise<void> {
    if (typeof window !== 'undefined' && window.electron?.mcp?.evidence) {
      const res = await window.electron.mcp.evidence('list');
      this._evidenceVaultDir.set(res.vaultDir);
      this._evidenceFiles.set(res.files);
    }
  }

  async testTool(
    toolName: string,
    args: unknown,
    caller = 'Playground',
  ): Promise<{
    success: boolean;
    result?: unknown;
    error?: string;
    executionTimeMs: number;
    inputHash?: string;
    outputHash?: string;
    truthfulness?: McpToolTruthfulness;
  }> {
    if (typeof window !== 'undefined' && window.electron?.mcp?.testTool) {
      try {
        const res = await window.electron.mcp.testTool(toolName, args, caller);
        await this.loadStatus();
        return res;
      } catch (err: unknown) {
        return {
          success: false,
          error: err instanceof Error ? err.message : String(err),
          executionTimeMs: 0,
        };
      }
    }

    // Web simulation fallback (clearly marked as non-native)
    const start = Date.now();
    await new Promise((r) => setTimeout(r, 60));
    const executionTimeMs = Date.now() - start;

    const dummyLog: McpAuditLogDto = {
      timestamp: new Date().toISOString(),
      toolName,
      caller: 'WebSim',
      latencyMs: executionTimeMs,
      inputHash: 'sim_web_' + Math.random().toString(36).substring(2, 10),
      outputHash: 'sim_out_' + Math.random().toString(36).substring(2, 10),
      success: true,
    };

    this._status.update((cur) => ({
      ...cur,
      totalCallsServed: cur.totalCallsServed + 1,
      recentAuditLogs: [dummyLog, ...cur.recentAuditLogs.slice(0, 49)],
    }));

    const { simulateMcpTool } = await import('./mcp/mcp-fallbacks');
    const simulatedResult = simulateMcpTool(toolName, args, executionTimeMs);

    return {
      success: true,
      result: simulatedResult,
      executionTimeMs,
      inputHash: dummyLog.inputHash,
      outputHash: dummyLog.outputHash,
    };
  }

  // ─── High-Level Typed MCP Tool Invocations ─────────────────────────

  async calculateSpread(input: {
    buyPrice: number;
    sellPrice: number;
    makerFeePct?: number;
    takerFeePct?: number;
  }) {
    return this.testTool('calculate_spread', input);
  }

  async evaluateTradeRisk(input: {
    tradeAmountUsdt: number;
    fiatCurrency?: string;
    counterpartyScore?: number;
    currentCapitalUsdt: number;
    currentSpreadPct?: number;
    openOps?: number;
    dailyLossPct?: number;
    consecutiveErrors?: number;
  }) {
    return this.testTool('evaluate_trade_risk', input);
  }

  async simulateTradeImpact(input: {
    proposedTradeAmountUsdt: number;
    currentExposureUsdt: number;
    maxDailyExposureLimitUsdt: number;
    consecutiveLosses?: number;
  }) {
    return this.testTool('simulate_trade_impact', input);
  }

  async consultZkMarketMesh(input: { rawIdentifier: string; saltDomain?: string }) {
    return this.testTool('consult_zk_market_mesh', input);
  }

  async forecastVolatilityWindow(input: {
    parallelRate: number;
    bcvRate: number;
    currentSpreadPct?: number;
    askDepthUsdt?: number;
    bidDepthUsdt?: number;
  }) {
    return this.testTool('forecast_volatility_window', input);
  }

  async calculateDeltaNeutralHedge(input: {
    vesBalance: number;
    usdtReferencePrice: number;
    targetHedgePct?: number;
  }) {
    return this.testTool('calculate_delta_neutral_hedge', input);
  }

  async triggerKillswitch(input: { reason: string; source?: string; humanConfirm: boolean }) {
    return this.testTool('trigger_killswitch', input);
  }

  async addOperationEntry(input: {
    side: 'buy' | 'sell';
    vesAmount: number;
    usdtAmount: number;
    price: number;
    notes?: string;
    humanConfirm: boolean;
  }) {
    return this.testTool('add_operation_entry', input);
  }

  async getBcvRates(input?: { cacheFallback?: boolean }) {
    return this.testTool('get_bcv_rates', input ?? {});
  }

  async getParallelRates(input?: { includeSources?: string[] }) {
    return this.testTool('get_parallel_rates', input ?? {});
  }

  async calculateRateGap(input: { parallelRate: number; bcvRate: number }) {
    return this.testTool('calculate_rate_gap', input);
  }

  async checkBcvInterventionWindow(input?: { testTimestamp?: string }) {
    return this.testTool('check_bcv_intervention_window', input ?? {});
  }

  async autofillTradeReference(input: {
    side: 'BUY' | 'SELL';
    targetMarginPct: number;
    fallbackRate?: number;
  }) {
    return this.testTool('autofill_trade_reference', input);
  }

  async getBinanceP2pOrderbook(input: { fiat: string; asset?: string; rows?: number }) {
    return this.testTool('get_binance_p2p_orderbook', input);
  }

  async detectUsdtDepeg(input: { spotUsdtPrice: number; thresholdPct?: number }) {
    return this.testTool('detect_usdt_depeg', input);
  }

  async recommendCompetitivePricing(input: {
    side: 'BUY' | 'SELL';
    strategy?: McpCompetitivePricingStrategy;
    stepVes?: number;
    targetMarginPct?: number;
    breakEvenPrice?: number;
    currentMarketMid?: number;
  }) {
    return this.testTool('recommend_competitive_pricing', input);
  }

  async analyzeOrderbookPressure(input: {
    fiat: string;
    bidDepthUsdt: number;
    askDepthUsdt: number;
    includeSpoofCheck?: boolean;
  }) {
    return this.testTool('analyze_orderbook_pressure', input);
  }

  async stressTestPortfolio(input: {
    usdtCapital: number;
    vesCapital: number;
    referenceRate: number;
    devaluationScenariosPct?: number[];
    hedgedPct?: number;
  }) {
    return this.testTool('stress_test_portfolio', input);
  }

  async rebalanceCapitalAllocation(input: {
    totalCapitalUsdt: number;
    referenceRate?: number;
    riskMode?: 'CONSERVATIVE' | 'AGGRESSIVE' | 'BALANCED';
    hourOfDay?: number;
  }) {
    return this.testTool('rebalance_capital_allocation', input);
  }

  async auditCounterpartyExposure(input: {
    counterpartyAlias?: string;
    historicalTradesCount?: number;
    disputeThresholdPct?: number;
    maxConcentrationPct?: number;
    operations?: {
      counterparty: string;
      usdtAmount: number;
      disputed?: boolean;
      titularMismatch?: boolean;
    }[];
  }) {
    return this.testTool('audit_counterparty_exposure', input);
  }

  async projectCompoundRunway(input: {
    initialCapitalUsdt: number;
    netMarginPctPerCycle: number;
    cyclesPerDay: number;
    operationalDays: number;
    reinvestmentRatePct: number;
    monthlyFixedExpensesUsdt?: number;
    dailyBankLimitVes?: number;
    referenceRateVes?: number;
  }) {
    return this.testTool('project_compound_runway', input);
  }

  async gdriveBackupReceipt(input: {
    tradeId: string;
    counterparty?: string;
    imageData: string;
    fileName?: string;
    mimeType?: 'image/png' | 'image/jpeg' | 'image/webp' | 'application/pdf';
    folderId?: string;
    amountVes?: number;
    amountUsdt?: number;
    bank?: string;
    timestamp?: string;
  }) {
    return this.testTool('gdrive_backup_receipt', input);
  }

  async gsheetsSyncTrade(input: {
    spreadsheetId?: string;
    sheetName?: string;
    trade: {
      id: string;
      timestamp?: string;
      side: 'BUY' | 'SELL';
      bank?: string;
      rate: number;
      vesAmount: number;
      usdtAmount: number;
      grossSpreadPct?: number;
      netProfitUsdt?: number;
      counterparty?: string;
      referenceNumber?: string;
      status?: 'COMPLETED' | 'DISPUTED' | 'CANCELLED';
    };
  }) {
    return this.testTool('gsheets_sync_trade', input);
  }

  async gdriveSyncDbBackup(input: {
    backupType?: 'ledger_json' | 'sqlite_dump' | 'audit_snapshot';
    dataPayload: string;
    folderId?: string;
    encrypt?: boolean;
  }) {
    return this.testTool('gdrive_sync_db_backup', input);
  }

  // ─── Institutional 10 MCP Servers: Typed Wrappers ──────────────────

  async screenWalletAddress(input: {
    address: string;
    network?: 'TRC20' | 'ERC20' | 'BEP20' | 'POLYGON' | 'SOL';
    expectedAmountUsdt?: number;
  }) {
    return this.testTool('screen_wallet_address', input);
  }

  async inspectTxTaint(input: { txHash: string; chain?: 'TRON' | 'ETHEREUM' | 'BSC' | 'POLYGON' }) {
    return this.testTool('inspect_tx_taint', input);
  }

  async fetchCrossExchangeSpread(input: {
    fiat?: 'VES' | 'COP' | 'USD';
    asset?: 'USDT' | 'BTC';
    paymentMethod?: string;
    minMerchantTrades?: number;
  }) {
    return this.testTool('fetch_cross_exchange_spread', input);
  }

  async verifyInboundTransfer(input: {
    referenceNumber: string;
    amountVes: number;
    bankCode?: string;
    senderPhone?: string;
    senderCedula?: string;
  }) {
    return this.testTool('verify_inbound_transfer', input);
  }

  async compileDisputeDossier(input: {
    orderId: string;
    disputeReason:
      'THIRD_PARTY_PAYMENT' | 'UNRELEASED_CRYPTO' | 'FAKE_RECEIPT' | 'INCORRECT_AMOUNT';
    bankReference?: string;
    amountUsdt: number;
    amountVes: number;
    counterpartyNick: string;
    chatLogSummary?: string;
  }) {
    return this.testTool('compile_dispute_dossier', input);
  }

  async evaluateAccountSaturation(input: {
    bankId: string;
    currentDailyVes: number;
    dailyLimitVes: number;
    hourlyTransactionCount?: number;
    incomingAmountVes?: number;
  }) {
    return this.testTool('evaluate_account_saturation', input);
  }

  async dispatchOrderInstructions(input: {
    orderId: string;
    channel?: 'TELEGRAM' | 'WHATSAPP' | 'BINANCE_CHAT';
    recipientContact: string;
    bankName: string;
    accountHolder: string;
    accountNumberOrPhone: string;
    amountVes: number;
    termsNote?: string;
  }) {
    return this.testTool('dispatch_order_instructions', input);
  }

  async lookupCounterpartyReputation(input: {
    documentId: string;
    phoneNumber?: string;
    bankAccountNumber?: string;
  }) {
    return this.testTool('lookup_counterparty_reputation', input);
  }

  // ─── Compliance, Multichannel & Proof Reader: Typed Wrappers ───────

  async checkBankOperationalStatus(input?: {
    bankCodes?: string[];
    includePaymentNetworks?: boolean;
  }) {
    return this.testTool('check_bank_operational_status', input ?? {});
  }

  async checkCounterpartyBlacklist(input: {
    cedula?: string;
    phone?: string;
    accountNumber?: string;
    alias?: string;
  }) {
    return this.testTool('check_counterparty_blacklist', input);
  }

  async registerBlacklistedEntity(input: {
    identifierType: 'CEDULA' | 'PHONE' | 'ACCOUNT_NUMBER' | 'BINANCE_ALIAS';
    identifierValue: string;
    counterpartyName?: string;
    fraudCategory:
      | 'TRIANGULATION_SCAM'
      | 'THIRD_PARTY_PAYER'
      | 'CHARGEBACK_ATTEMPT'
      | 'IDENTITY_THEFT'
      | 'OTHER';
    incidentNotes?: string;
    riskLevel?: 'CRITICAL' | 'HIGH' | 'MEDIUM';
    humanConfirm: boolean;
    confirmToken?: string;
  }) {
    return this.testTool('register_blacklisted_entity', input);
  }

  async sendMultichannelAlert(input: {
    channel?: 'TELEGRAM' | 'WHATSAPP' | 'PUSH' | 'ALL';
    priority?: 'INFO' | 'ALERT' | 'CRITICAL_ACTION';
    title: string;
    messageMarkdown: string;
    actionButtons?: { label: string; callbackAction: string }[];
    orderId?: string;
  }) {
    return this.testTool('send_multichannel_alert', input);
  }

  async processRemoteSentinelCommand(input: {
    rawText: string;
    senderId?: string;
    channel?: 'TELEGRAM' | 'WHATSAPP' | 'VOICE_TRANSCRIPTION';
    humanConfirm?: boolean;
  }) {
    return this.testTool('process_remote_sentinel_command', input);
  }

  async auditPaymentProofOcr(input: {
    ocrRawText: string;
    expectedAmountVes: number;
    expectedBank?: string;
    expectedPayerName?: string;
    expectedPayerIdDoc?: string;
    orderId: string;
  }) {
    return this.testTool('audit_payment_proof_ocr', input);
  }

  // ─── Quant Skills, Finanzas 360, FX Desk & Live Connectors ───────

  async evaluateFxDeskPlan(input: {
    bcvOfficialRateVes?: number;
    p2pSellRateVes?: number;
    capitalVes?: number;
    modality?: 'MENUDEO_BCV' | 'MESA_CAMBIO_PACTO' | 'TAQUILLA_EFECTIVO_OTC';
    igtfPct?: number;
    allocationMode?: 'PER_BANK' | 'DISTRIBUTE_TOTAL';
  }) {
    return this.testTool('evaluate_fx_desk_plan', input);
  }

  async auditAndRiskAnalytics(input: {
    timeframeDays?: number;
    minSpreadThresholdPct?: number;
    focusArea?: 'ALL' | 'RISK_HOURS' | 'SPREAD_COMPLIANCE';
    sampleEvents?: unknown[];
    sampleOperations?: unknown[];
  }) {
    return this.testTool('audit_and_risk_analytics', input);
  }

  async evaluateAdRepricing(input: {
    side: 'BUY' | 'SELL';
    targetRank?: 'TOP_1' | 'TOP_2' | 'TOP_3';
    stepVes?: number;
    minSpreadPct?: number;
    breakEvenFloorPrice?: number;
    competitorOrders?: unknown[];
  }) {
    return this.testTool('evaluate_ad_repricing', input);
  }

  async publishAdPrice(input: {
    adId: string;
    exchange?: string;
    newPrice: number;
    dryRun?: boolean;
    rationale?: string;
  }) {
    return this.testTool('publish_ad_price', input);
  }

  async toggleAdStatus(input: {
    adId: string;
    exchange?: string;
    action: 'PAUSE' | 'RESUME' | 'CLOSE';
    reason?: string;
  }) {
    return this.testTool('toggle_ad_status', input);
  }

  async auditAdCompetitiveness(input: {
    adId: string;
    side?: 'BUY' | 'SELL';
    myCurrentPrice: number;
    desiredRank?: 'TOP_1' | 'TOP_2' | 'TOP_3';
    competitors: unknown[];
  }) {
    return this.testTool('audit_ad_competitiveness', input);
  }

  async scanSyntheticStableArbitrage(input: { pairs?: unknown[]; minNetSpreadPct?: number }) {
    return this.testTool('scan_synthetic_stable_arbitrage', input);
  }

  async auditDistressedLiquiditySniper(input: {
    ads: unknown[];
    fairMarketRate: number;
    minDislocationPct?: number;
    maxTakerFeePct?: number;
  }) {
    return this.testTool('audit_distressed_liquidity_sniper', input);
  }

  async queryOtcDarkpoolSpread(input: {
    quotes?: unknown[];
    volumeUsd?: number;
    minNetSpreadPct?: number;
  }) {
    return this.testTool('query_otc_darkpool_spread', input);
  }

  async routeFintechPayrollSettlement(input: {
    platform?: 'DEEL' | 'WISE' | 'PAYONEER' | 'STRIPE' | 'PAYPAL';
    grossAmountUsd: number;
    payoutRail?: 'USDT_TRC20' | 'VES_PAGO_MOVIL' | 'VES_TRANSFERENCIA' | 'USD_CASH_DELIVERY';
    vesRatePerUsd?: number;
    clientTier?: 'STANDARD' | 'RECURRENT_REMOTE' | 'CORPORATE_AGENCY';
    isVerifiedContractor?: boolean;
  }) {
    return this.testTool('route_fintech_payroll_settlement', input);
  }

  async recommendCounterpartyYieldPrice(input: {
    counterpartyId: string;
    baseMarketRate: number;
    orderType: 'BUY' | 'SELL';
    requestedAmountUsd?: number;
  }) {
    return this.testTool('recommend_counterparty_yield_price', input);
  }

  async processConciergeInquiry(input: {
    customerMessage: string;
    deskRatePerUsd?: number;
    bankName?: string;
    bankAccountDetails?: string;
  }) {
    return this.testTool('process_concierge_inquiry', input);
  }

  async predictBcvMacroRegime(input: {
    bcvOfficialRate: number;
    parallelMarketRate: number;
    daysSinceLastIntervention?: number;
  }) {
    return this.testTool('predict_bcv_macro_regime', input);
  }

  async optimizeTreasuryIdleYield(input: {
    totalUsdtInventory: number;
    currentlyCommittedUsdt?: number;
    marketVelocity?: 'LOW_OFFPEAK' | 'NORMAL_FLOW' | 'HIGH_SURGE';
    flexibleApyPct?: number;
    minimumSafetyBufferUsd?: number;
  }) {
    return this.testTool('optimize_treasury_idle_yield', input);
  }

  async executeBrowserOperatorTask(input: {
    targetSite: 'BANESCO_PANAMA' | 'FACEBANK' | 'SIMLY' | 'MERCANTIL_PANAMA' | 'BINANCE_P2P';
    action:
      | 'FETCH_RECENT_TRANSACTIONS'
      | 'DOWNLOAD_ACCOUNT_STATEMENT'
      | 'VERIFY_TRANSFER_REFERENCE'
      | 'CHECK_BALANCE';
    referenceToVerify?: string;
    expectedAmount?: number;
  }) {
    return this.testTool('execute_browser_operator_task', input);
  }

  async f360GetTreasurySummary(input: {
    vaults?: unknown[];
    liabilities?: unknown[];
    bcvRate?: number;
    parallelRate?: number;
    scope?: 'all' | 'personal' | 'business';
  }) {
    return this.testTool('f360_get_treasury_summary', input);
  }

  async f360AnalyzeCasheaCapacity(input: {
    productPriceUsd: number;
    level?: number;
    creditLine?: 'principal' | 'cotidiana' | 'vehicular';
    installmentsCount?: number;
    creditLimitUsd?: number;
    usedCreditUsd?: number;
  }) {
    return this.testTool('f360_analyze_cashea_capacity', input);
  }

  async f360SimulateCasheaAllyMargin(input: {
    salePriceUsd: number;
    costOfGoodsUsd: number;
    mdrPercent?: number;
    bcvRate?: number;
    parallelRate?: number;
  }) {
    return this.testTool('f360_simulate_cashea_ally_margin', input);
  }

  async f360CheckPymeDrawersAndStock(input: {
    businessIncomes?: unknown[];
    businessExpenses?: unknown[];
    inventory?: unknown[];
    providers?: unknown[];
  }) {
    return this.testTool('f360_check_pyme_drawers_and_stock', input);
  }

  async f360GenerateQuoteEstimate(input: {
    industry?: 'workshop' | 'construction' | 'services';
    lineItems: unknown[];
    profitMarginPercent?: number;
  }) {
    return this.testTool('f360_generate_quote_estimate', input);
  }

  async f360AuditOverdueAndRunway(input: {
    liquidAssetsUsd: number;
    liabilities?: unknown[];
    casheaInstallments?: unknown[];
    expenses?: unknown[];
  }) {
    return this.testTool('f360_audit_overdue_and_runway', input);
  }

  async sqliteQueryLedger(input?: { limit?: number; sideFilter?: 'ALL' | 'BUY' | 'SELL' }) {
    return this.testTool('sqlite_query_ledger', input ?? {});
  }

  async sqliteAuditSummary() {
    return this.testTool('sqlite_audit_summary', {});
  }

  async omnichannelInboxStatus(input?: { gatewayPort?: number }) {
    return this.testTool('omnichannel_inbox_status', input ?? {});
  }

  async verifyTrc20UsdtTx(input: { txHash: string; expectedAmountUsdt?: number }) {
    return this.testTool('verify_trc20_usdt_tx', input);
  }

  async inspectTronWalletLive(input: { address: string }) {
    return this.testTool('inspect_tron_wallet_live', input);
  }

  async probeVeBankPortalLive(input: {
    bankCode: 'BANESCO' | 'MERCANTIL' | 'BDV' | 'PROVINCIAL' | 'BANCAMIGA' | 'BNC' | 'BCV';
  }) {
    return this.testTool('probe_ve_bank_portal_live', input);
  }

  async listBinanceMerchantAds(input?: { page?: number; rows?: number }) {
    return this.testTool('list_binance_merchant_ads', input ?? {});
  }

  async executeBinanceMerchantSapi(input: {
    action: 'UPDATE_AD' | 'POST_AD' | 'UPDATE_STATUS';
    advNo?: string;
    price?: number;
    humanConfirm: boolean;
  }) {
    return this.testTool('execute_binance_merchant_sapi', input);
  }

  async verifyEvmStablecoinTx(input: {
    chain: 'bsc' | 'polygon' | 'arbitrum';
    token?: 'USDT' | 'USDC';
    txHash: string;
    expectedAmount?: number;
  }) {
    return this.testTool('verify_evm_stablecoin_tx', input);
  }

  async fetchBcvOfficialFailover() {
    return this.testTool('fetch_bcv_official_failover', {});
  }

  async exportEvidenceDossier(input: {
    filename: string;
    kind?: 'dossier' | 'fifo_export' | 'backup' | 'other';
    payload: Record<string, unknown>;
  }) {
    return this.testTool('export_evidence_dossier', input);
  }

  async listEvidenceVault() {
    return this.testTool('list_evidence_vault', {});
  }

  async supabaseCrmQuery(input: {
    table: 'leads' | 'clients' | 'quotes' | 'payments' | 'invoices' | 'workspaces';
    limit?: number;
  }) {
    return this.testTool('supabase_crm_query', input);
  }

  generateConfigSnippet(client: 'antigravity' | 'claude' | 'cli' | 'sse'): string {
    const rawPath = this._status().runtimeDistPath || 'packages/mcp-server/dist/index.js';
    const serverPath = rawPath.replace(/\\/g, '/');
    const ssePort = this._status().ssePort ?? 51858;

    if (client === 'cli') {
      return `node "${serverPath}"`;
    }

    if (client === 'sse') {
      return JSON.stringify(
        {
          mcpServers: {
            'p2p-decisor-sse': {
              transport: 'sse',
              url: `http://127.0.0.1:${ssePort}/sse`,
              headers: {
                'X-P2P-Bridge-Token': '<TOKEN_DEL_HOST_ELECTRON>',
              },
            },
          },
        },
        null,
        2,
      );
    }

    const configObj = {
      mcpServers: {
        'p2p-decisor': {
          command: 'node',
          args: [serverPath],
          env: {
            NODE_ENV: 'production',
          },
        },
      },
    };

    return JSON.stringify(configObj, null, 2);
  }
}
