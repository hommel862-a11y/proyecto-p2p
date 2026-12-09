import { Component, inject, signal, computed, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { McpService } from '../../core/mcp.service';
import type {
  McpServerRuntimeInfo,
  McpToolTruthfulness,
  McpToolDescriptorDto,
  McpConnectorProbeResult,
  McpVaultKeyName,
  McpFederatedTransport,
  McpHostRuntimesDto,
} from '../../../../electron/shared/types';

export interface McpFederationPreset {
  id: string;
  label: string;
  group: 'mercado' | 'analitica' | 'operaciones';
  name: string;
  transport: McpFederatedTransport;
  command?: string;
  argsText?: string;
  url?: string;
  readOnly: boolean;
  authVaultKey?: McpVaultKeyName;
  runtimeReq: keyof McpHostRuntimesDto | 'remote';
  hint: string;
}

export const MCP_FEDERATION_PRESETS: readonly McpFederationPreset[] = [
  {
    id: 'ccxt',
    label: 'CCXT Spot/Perp (100+ Exchanges)',
    group: 'mercado',
    name: 'CCXT Multi-Exchange Spot/Perp (Read-Only)',
    transport: 'stdio',
    command: 'npx',
    argsText: '-y ccxt-mcp',
    readOnly: true,
    runtimeReq: 'npx',
    hint: 'Orderbooks Spot/Perp y funding rates reales en Binance, Bybit, OKX y Kraken con SAFE_MODE=true.',
  },
  {
    id: 'coingecko',
    label: 'CoinGecko Macro & Depeg',
    group: 'mercado',
    name: 'CoinGecko Official MCP (Remoto)',
    transport: 'streamable-http',
    url: 'https://mcp.api.coingecko.com/mcp',
    readOnly: true,
    authVaultKey: 'COINGECKO_API_KEY',
    runtimeReq: 'remote',
    hint: 'Liquidez global, DEX y alerta temprana de depeg USDT/USDC/FDUSD vía Streamable HTTP (clave Pro opcional).',
  },
  {
    id: 'fred',
    label: 'FRED Fed St. Louis (Macro USD)',
    group: 'mercado',
    name: 'FRED Official Economic Data (St. Louis Fed)',
    transport: 'streamable-http',
    url: 'https://mcp.stlouisfed.org',
    readOnly: true,
    runtimeReq: 'remote',
    hint: 'Tasas Fed, DXY, CPI y rendimientos del Tesoro oficial sin API Key vía Streamable HTTP.',
  },
  {
    id: 'docling',
    label: 'Docling PDF/OCR Local (IBM)',
    group: 'analitica',
    name: 'Docling Local PDF & Bank Statement Parser',
    transport: 'stdio',
    command: 'uvx',
    argsText: 'docling-mcp',
    readOnly: true,
    runtimeReq: 'uvx',
    hint: 'Extrae tablas de estados de cuenta PDF, planillas SENIAT y contratos 100% local sin subir datos.',
  },
  {
    id: 'duckdb',
    label: 'DuckDB OLAP Local (MotherDuck)',
    group: 'analitica',
    name: 'DuckDB Local OLAP Analytics (Read-Only)',
    transport: 'stdio',
    command: 'uvx',
    argsText: 'mcp-server-motherduck --db-path :memory:',
    readOnly: true,
    runtimeReq: 'uvx',
    hint: 'Consultas SQL analíticas en milisegundos sobre CSVs de Binance, Parquet e históricos FIFO.',
  },
  {
    id: 'run_python',
    label: 'Python WASM Sandbox (Pydantic)',
    group: 'analitica',
    name: 'Pydantic Run Python (Pyodide/Deno WASM)',
    transport: 'stdio',
    command: 'uvx',
    argsText: 'mcp-run-python',
    readOnly: true,
    runtimeReq: 'uvx',
    hint: 'Ejecución matemática exacta en sandbox WebAssembly aislado para Monte Carlo, Cashea e IGTF.',
  },
  {
    id: 'engram',
    label: 'Engram Memory (FTS5)',
    group: 'operaciones',
    name: 'Engram Persistent Memory (FTS5)',
    transport: 'stdio',
    command: 'engram',
    argsText: 'mcp --tools=agent',
    readOnly: false,
    runtimeReq: 'engram',
    hint: 'Memoria persistente FTS5 del host sincronizada con el Copiloto híbrido.',
  },
  {
    id: 'playwright',
    label: 'Playwright Browser',
    group: 'operaciones',
    name: 'Playwright Browser MCP',
    transport: 'stdio',
    command: 'npx',
    argsText: '-y @playwright/mcp',
    readOnly: false,
    runtimeReq: 'npx',
    hint: 'Automatización de navegador bajo demanda para auditoría visual y portales.',
  },
];

export type McpHubTab =
  | 'servers'
  | 'tools'
  | 'connectors'
  | 'resources'
  | 'audit'
  | 'intelligence'
  | 'config';

export interface McpSchemaField {
  key: string;
  type: 'string' | 'number' | 'boolean' | 'enum' | 'json';
  required: boolean;
  description?: string;
  enumValues?: string[];
  defaultValue?: unknown;
}

export interface McpPlaygroundTool {
  name: string;
  description: string;
  serverName: string;
  serverId: string;
  truthfulness: McpToolTruthfulness;
  inputSchema?: Record<string, unknown>;
}

export const PAYLOAD_SAMPLES: Record<string, unknown> = {
  calculate_spread: { buyPrice: 112.5, sellPrice: 115.2, makerFeePct: 0.1, takerFeePct: 0 },
  evaluate_trade_risk: {
    tradeAmountUsdt: 500,
    fiatCurrency: 'VES',
    counterpartyScore: 88,
    currentCapitalUsdt: 5000,
    currentSpreadPct: 1.4,
    openOps: 1,
    dailyLossPct: 0,
    consecutiveErrors: 0,
  },
  simulate_trade_impact: {
    proposedTradeAmountUsdt: 500,
    currentExposureUsdt: 400,
    maxDailyExposureLimitUsdt: 2500,
    consecutiveLosses: 0,
  },
  consult_zk_market_mesh: { rawIdentifier: 'V-18456789' },
  forecast_volatility_window: {
    parallelRate: 114.2,
    bcvRate: 105.4,
    bidDepthUsdt: 9500,
    askDepthUsdt: 8200,
  },
  calculate_delta_neutral_hedge: {
    vesBalance: 120000,
    usdtReferencePrice: 114.2,
    targetHedgePct: 100,
  },
  trigger_killswitch: { reason: 'Auditoría de emergencia desde MCP Hub', source: 'Playground', humanConfirm: false },
  add_operation_entry: {
    side: 'buy',
    vesAmount: 56250,
    usdtAmount: 500,
    price: 112.5,
    notes: 'Banesco',
    humanConfirm: false,
  },
  get_bcv_rates: { cacheFallback: true },
  get_parallel_rates: { includeSources: ['enparalelovzla', 'cotizave'] },
  calculate_rate_gap: { parallelRate: 114.2, bcvRate: 105.4 },
  check_bcv_intervention_window: {},
  autofill_trade_reference: { side: 'BUY', targetMarginPct: 1.2, fallbackRate: 114.2 },
  evaluate_fx_desk_plan: {
    capitalVes: 500000,
    bcvOfficialRateVes: 105.4,
    p2pSellRateVes: 114.2,
    modality: 'MENUDEO_BCV',
    igtfPct: 3.0,
  },
  get_binance_p2p_orderbook: { asset: 'USDT', fiat: 'VES', rows: 10 },
  detect_usdt_depeg: { spotUsdtPrice: 0.9996, thresholdPct: 0.2 },
  recommend_competitive_pricing: {
    side: 'SELL',
    strategy: 'TOP_2',
    stepVes: 0.05,
    targetMarginPct: 1.15,
    currentMarketMid: 114.2,
    breakEvenPrice: 112.5,
  },
  analyze_orderbook_pressure: { fiat: 'VES', bidDepthUsdt: 14200, askDepthUsdt: 9800, includeSpoofCheck: true },
  stress_test_portfolio: {
    usdtCapital: 5000,
    vesCapital: 150000,
    referenceRate: 114.2,
    devaluationScenariosPct: [5, 10, 20],
    hedgedPct: 25,
  },
  rebalance_capital_allocation: { totalCapitalUsdt: 10000, referenceRate: 114.2, riskMode: 'BALANCED' },
  audit_counterparty_exposure: { counterpartyAlias: 'Comercio_VIP', historicalTradesCount: 25 },
  project_compound_runway: {
    initialCapitalUsdt: 5000,
    netMarginPctPerCycle: 0.85,
    cyclesPerDay: 2,
    operationalDays: 60,
    reinvestmentRatePct: 100,
    monthlyFixedExpensesUsdt: 300,
    dailyBankLimitVes: 1500000,
    referenceRateVes: 114.2,
  },
  gdrive_backup_receipt: { tradeId: 'ORD-2026-01', counterparty: 'Comercio_VIP', imageData: 'base64-preview' },
  gsheets_sync_trade: {
    sheetName: 'Operaciones P2P',
    trade: { id: 'ORD-2026-01', side: 'SELL', rate: 114.8, vesAmount: 57400, usdtAmount: 500, netProfitUsdt: 6.5 },
  },
  gdrive_sync_db_backup: { backupType: 'ledger_json', dataPayload: '{"operations":[]}', encrypt: false },
  screen_wallet_address: {
    address: 'TNPeeaaFB7K9cmo4uQpcU32zGK8G1NYqeL',
    network: 'TRC20',
  },
  inspect_tx_taint: { txHash: '0000000000000000000000000000000000000000000000000000000000000000', chain: 'TRON' },
  fetch_cross_exchange_spread: { fiat: 'VES', asset: 'USDT' },
  verify_inbound_transfer: { referenceNumber: '98765432', amountVes: 25000, bankCode: '0134' },
  compile_dispute_dossier: {
    orderId: 'ORD-2026-99102',
    disputeReason: 'THIRD_PARTY_PAYMENT',
    amountVes: 55000,
    amountUsdt: 500,
    counterpartyNick: 'Counterparty_Sample',
    bankReference: '99887766',
  },
  evaluate_account_saturation: {
    bankId: 'banesco_01',
    currentDailyVes: 350000,
    dailyLimitVes: 500000,
    hourlyTransactionCount: 4,
    incomingAmountVes: 45000,
  },
  dispatch_order_instructions: {
    orderId: 'ORD-55182',
    channel: 'TELEGRAM',
    recipientContact: '@TraderVIP',
    bankName: 'Banesco',
    accountHolder: 'Titular Mesa P2P',
    accountNumberOrPhone: '0134-0000-00-0000000000',
    amountVes: 55000,
  },
  lookup_counterparty_reputation: { documentId: 'V-20123456' },
  check_bank_operational_status: { bankCodes: ['0134', '0105', '0102'], includePaymentNetworks: true },
  check_counterparty_blacklist: { cedula: 'V-28999888' },
  register_blacklisted_entity: {
    identifierType: 'CEDULA',
    identifierValue: 'V-28999888',
    counterpartyName: 'Ejemplo Fraude',
    fraudCategory: 'TRIANGULATION_SCAM',
    humanConfirm: false,
  },
  send_multichannel_alert: {
    channel: 'TELEGRAM',
    priority: 'ALERT',
    title: 'Spread Favorable USDT/VES',
    messageMarkdown: 'Spread neto supera 1.8% en Banesco.',
  },
  process_remote_sentinel_command: {
    rawText: 'Registra compra de 500 USDT a 112.50 en Banesco',
    channel: 'TELEGRAM',
    humanConfirm: false,
  },
  audit_payment_proof_ocr: {
    ocrRawText: 'BANESCO Pago Movil Ref: 987654 Bs 56.250,00 CI V18450123',
    expectedAmountVes: 56250,
    expectedBank: 'BANESCO',
    orderId: 'ORD-P2P-101',
  },
  audit_and_risk_analytics: {
    timeframeDays: 7,
    minSpreadThresholdPct: 0.5,
    focusArea: 'ALL',
    sampleEvents: [],
    sampleOperations: [],
  },
  evaluate_ad_repricing: {
    side: 'SELL',
    targetRank: 'TOP_2',
    stepVes: 0.05,
    minSpreadPct: 0.5,
    breakEvenFloorPrice: 112.5,
    competitorOrders: [{ advertiserName: 'DeskA', price: 114.6, finishRate: 98, surplusAmount: 1500 }],
  },
  publish_ad_price: {
    adId: 'AD-1001',
    exchange: 'BINANCE_P2P',
    newPrice: 114.55,
    dryRun: true,
    rationale: 'Prueba guardarraíl',
  },
  toggle_ad_status: { adId: 'AD-1001', exchange: 'BINANCE_P2P', action: 'PAUSE', reason: 'MANUAL_OVERRIDE' },
  audit_ad_competitiveness: {
    adId: 'AD-1001',
    side: 'SELL',
    myCurrentPrice: 114.8,
    desiredRank: 'TOP_2',
    competitors: [
      { merchantName: 'DeskA', price: 114.5 },
      { merchantName: 'DeskB', price: 114.9 },
    ],
  },
  scan_synthetic_stable_arbitrage: {
    minNetSpreadPct: 0.15,
    pairs: [
      { pairId: 'USDC/VES', spotUsdPrice: 1.0, p2pRateVes: 115.0, baseUsdtVes: 114.2, fiatCurrency: 'VES' },
    ],
  },
  audit_distressed_liquidity_sniper: {
    fairMarketRate: 114.2,
    minDislocationPct: 0.8,
    maxTakerFeePct: 0.25,
    ads: [],
  },
  query_otc_darkpool_spread: { volumeUsd: 10000, minNetSpreadPct: 1.2, quotes: [] },
  route_fintech_payroll_settlement: {
    platform: 'DEEL',
    grossAmountUsd: 1500,
    payoutRail: 'VES_PAGO_MOVIL',
    vesRatePerUsd: 114.2,
    clientTier: 'STANDARD',
    isVerifiedContractor: false,
  },
  recommend_counterparty_yield_price: {
    counterpartyId: 'CP-VIP-1',
    baseMarketRate: 114.2,
    orderType: 'BUY',
    requestedAmountUsd: 1500,
  },
  process_concierge_inquiry: {
    customerMessage: 'Hola, a cuánto me cambias 300 USDT a Pago Móvil Banesco?',
    deskRatePerUsd: 114.2,
    bankName: 'Banesco',
  },
  predict_bcv_macro_regime: {
    bcvOfficialRate: 105.4,
    parallelMarketRate: 114.2,
    daysSinceLastIntervention: 3,
  },
  optimize_treasury_idle_yield: {
    totalUsdtInventory: 12000,
    currentlyCommittedUsdt: 4000,
    marketVelocity: 'LOW_OFFPEAK',
    flexibleApyPct: 10.5,
    minimumSafetyBufferUsd: 2500,
  },
  execute_browser_operator_task: {
    targetSite: 'BANESCO_PANAMA',
    action: 'VERIFY_TRANSFER_REFERENCE',
    referenceToVerify: 'REF-998877',
    expectedAmount: 1250,
    headless: true,
  },
  f360_get_treasury_summary: {
    bcvRate: 105.4,
    parallelRate: 114.2,
    vaults: [
      { id: 'v1', name: 'Binance USDT', currency: 'USD', balance: 2400, scope: 'business', liquidityTier: 'liquid' },
    ],
    liabilities: [],
  },
  f360_analyze_cashea_capacity: {
    productPriceUsd: 400,
    level: 3,
    creditLine: 'principal',
    installmentsCount: 3,
    creditLimitUsd: 600,
    usedCreditUsd: 120,
  },
  f360_simulate_cashea_ally_margin: {
    salePriceUsd: 350,
    costOfGoodsUsd: 220,
    mdrPercent: 4,
    bcvRate: 105.4,
    parallelRate: 114.2,
  },
  f360_check_pyme_drawers_and_stock: {
    businessIncomes: [{ amountUsd: 1200 }],
    businessExpenses: [{ amountUsd: 450, category: 'inventory' }],
    inventory: [
      { id: 'sku-1', name: 'Insumo Base', currentStock: 8, minimumStock: 5, unitCostUsd: 18, daysSinceLastSale: 12 },
    ],
    providers: [],
  },
  f360_generate_quote_estimate: {
    industry: 'workshop',
    lineItems: [{ category: 'material', name: 'Material Principal', quantity: 2, unit: 'und', unitCostUsd: 80 }],
    includeTechnicalWaste: true,
    profitMarginPercent: 25,
    applyIva: false,
    applyIgtf: false,
  },
  f360_audit_overdue_and_runway: {
    liquidAssetsUsd: 3200,
    liabilities: [],
    casheaInstallments: [],
    expenses: [{ date: '2026-12-01', amountUsd: 800, category: 'rent' }],
    burnWindowDays: 30,
  },
  sqlite_query_ledger: { limit: 15, sideFilter: 'ALL' },
  sqlite_audit_summary: {},
  omnichannel_inbox_status: { gatewayPort: 3030 },
  verify_trc20_usdt_tx: {
    txHash: '0000000000000000000000000000000000000000000000000000000000000000',
    expectedAmountUsdt: 100,
  },
  inspect_tron_wallet_live: { address: 'TNPeeaaFB7K9cmo4uQpcU32zGK8G1NYqeL' },
  probe_ve_bank_portal_live: { bankCode: 'BANESCO' },
  list_binance_merchant_ads: { page: 1, rows: 10 },
  execute_binance_merchant_sapi: {
    action: 'UPDATE_AD',
    advNo: '1234567890',
    price: 114.5,
    expectedPreviousPrice: 114.0,
    maxDeviationPct: 3.0,
    humanConfirm: false,
  },
  verify_evm_stablecoin_tx: {
    chain: 'bsc',
    token: 'USDT',
    txHash: '0x0000000000000000000000000000000000000000000000000000000000000000',
    expectedAmount: 100,
  },
  fetch_bcv_official_failover: {},
  export_evidence_dossier: {
    filename: 'dossier_sample.json',
    kind: 'dossier',
    payload: { orderId: 'ORD-SAMPLE', notes: 'Evidencia de prueba' },
  },
  list_evidence_vault: {},
  supabase_crm_query: { table: 'leads', limit: 10 },
};

@Component({
  selector: 'app-mcp-hub',
  imports: [CommonModule, FormsModule],
  templateUrl: './mcp-hub.html',
  styleUrl: './mcp-hub.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class McpHub {
  readonly mcpService = inject(McpService);

  readonly activeTab = signal<McpHubTab>('servers');
  readonly selectedCategory = signal<string>('all');
  readonly toolSearchQuery = signal<string>('');
  readonly truthfulnessFilter = signal<'ALL' | McpToolTruthfulness>('ALL');
  readonly playgroundMode = signal<'form' | 'json'>('form');
  readonly selectedConfigClient = signal<'antigravity' | 'claude' | 'cli' | 'sse'>('antigravity');

  readonly selectedTool = signal<{ name: string; description: string; truthfulness?: McpToolTruthfulness } | null>(null);
  readonly toolArgsJson = signal<string>('{\n  "buyPrice": 112.5,\n  "sellPrice": 115.2,\n  "exchangeFeePct": 0.1\n}');
  readonly formValues = signal<Record<string, unknown>>({});
  readonly testExecutionResult = signal<{
    success: boolean;
    result?: unknown;
    error?: string;
    executionTimeMs: number;
    inputHash?: string;
    outputHash?: string;
    truthfulness?: McpToolTruthfulness;
  } | null>(null);
  readonly isExecuting = signal<boolean>(false);
  readonly copySuccess = signal<string | null>(null);

  // Connectors, Vault, OFAC, IMAP & Federation state
  readonly probingConnectorId = signal<string | null>(null);
  readonly lastProbeResults = signal<Record<string, McpConnectorProbeResult>>({});
  readonly vaultSelectedKey = signal<McpVaultKeyName>('COTIZAVE_API_KEY');
  readonly vaultSecretDraft = signal<string>('');
  readonly vaultMessage = signal<string | null>(null);
  readonly syncingOfac = signal<boolean>(false);
  readonly syncingImap = signal<boolean>(false);
  readonly federationPresets = MCP_FEDERATION_PRESETS;
  readonly fedId = signal<string>('');
  readonly fedName = signal<string>('');
  readonly fedTransport = signal<McpFederatedTransport>('streamable-http');
  readonly fedCommand = signal<string>('npx');
  readonly fedArgsText = signal<string>('-y ccxt-mcp');
  readonly fedUrl = signal<string>('https://mcp.api.coingecko.com/mcp');
  readonly fedReadOnly = signal<boolean>(true);
  readonly fedAuthVaultKey = signal<McpVaultKeyName | ''>('');
  readonly fedMessage = signal<string | null>(null);
  readonly fedBusyId = signal<string | null>(null);

  // Resources & Prompts state
  readonly selectedResourceUri = signal<string | null>(null);
  readonly resourceContent = signal<unknown>(null);
  readonly readingResource = signal<boolean>(false);
  readonly selectedPromptName = signal<string | null>(null);

  // Audit search filter
  readonly auditSearchQuery = signal<string>('');

  // Financial Copilot Strategist state (kept compatible with existing specs)
  readonly copilotPrompt = signal<string>(
    'Audita el spread actual USDT/VES y evalúa si conviene operar ahora bajo nuestras reglas de riesgo.',
  );
  readonly copilotExecuting = signal<boolean>(false);
  readonly copilotMemoResult = signal<{
    executiveSummary: string;
    marketRegime: string;
    recommendedAction: string;
    actionPlan: string[];
    toolsExecuted: { toolName: string; executionTimeMs: number; status: string }[];
    timestamp: string;
  } | null>(null);

  readonly categories = [
    { id: 'all', label: 'Todos' },
    { id: 'master', label: 'Maestro' },
    { id: 'mercado', label: 'Mercado L2' },
    { id: 'tasas', label: 'BCV & Macro' },
    { id: 'finanzas', label: 'Finanzas 360' },
    { id: 'portafolio', label: 'Riesgo' },
    { id: 'seguridad', label: 'AML & On-Chain' },
    { id: 'bancos', label: 'Bancos & OCR' },
    { id: 'operaciones', label: 'Omnicanal & SAPI' },
    { id: 'cloud', label: 'Cloud' },
  ];

  readonly filteredServers = computed<McpServerRuntimeInfo[]>(() => {
    const cat = this.selectedCategory();
    const list = this.mcpService.servers();
    if (cat === 'all') return list;
    return list.filter((s) => s.category === cat);
  });

  readonly allTools = computed<McpPlaygroundTool[]>(() => {
    const schemaCatalog = this.mcpService.toolsCatalog();
    const schemaMap = new Map<string, McpToolDescriptorDto>(schemaCatalog.map((t) => [t.name, t]));
    const serverNameMap = new Map<string, string>(
      this.mcpService.servers().map((s) => [s.id, s.name]),
    );

    const seen = new Set<string>();
    const list: McpPlaygroundTool[] = [];

    for (const s of this.mcpService.servers()) {
      for (const t of s.tools) {
        if (seen.has(t.name)) continue;
        seen.add(t.name);
        const desc = schemaMap.get(t.name);
        list.push({
          name: t.name,
          description: desc?.description ?? t.description,
          serverName: s.name,
          serverId: s.id,
          truthfulness: desc?.truthfulness ?? t.truthfulness ?? 'CALC',
          inputSchema: desc?.inputSchema,
        });
      }
    }

    // Include any dynamically discovered tools from compiled MCP server not present in static fallback
    for (const d of schemaCatalog) {
      if (seen.has(d.name)) continue;
      seen.add(d.name);
      const primaryServer = d.serverIds[0] ?? 'p2p-decisor';
      list.push({
        name: d.name,
        description: d.description,
        serverName: serverNameMap.get(primaryServer) ?? primaryServer,
        serverId: primaryServer,
        truthfulness: d.truthfulness,
        inputSchema: d.inputSchema,
      });
    }

    return list;
  });

  readonly filteredTools = computed<McpPlaygroundTool[]>(() => {
    const q = this.toolSearchQuery().trim().toLowerCase();
    const tf = this.truthfulnessFilter();
    return this.allTools().filter((t) => {
      if (tf !== 'ALL' && t.truthfulness !== tf) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.serverName.toLowerCase().includes(q)
      );
    });
  });

  readonly selectedToolSchemaFields = computed<McpSchemaField[]>(() => {
    const sel = this.selectedTool();
    if (!sel) return [];
    const match = this.allTools().find((t) => t.name === sel.name);
    const props = (match?.inputSchema?.['properties'] ?? {}) as Record<string, Record<string, unknown>>;
    const reqList = Array.isArray(match?.inputSchema?.['required'])
      ? (match!.inputSchema!['required'] as string[])
      : [];

    return Object.entries(props).map(([key, def]) => {
      const enumValues = Array.isArray(def['enum']) ? (def['enum'] as string[]) : undefined;
      const rawType = String(def['type'] ?? 'string');
      let fieldType: McpSchemaField['type'] = 'string';
      if (enumValues && enumValues.length > 0) fieldType = 'enum';
      else if (rawType === 'number' || rawType === 'integer') fieldType = 'number';
      else if (rawType === 'boolean') fieldType = 'boolean';
      else if (rawType === 'array' || rawType === 'object') fieldType = 'json';

      return {
        key,
        type: fieldType,
        required: reqList.includes(key),
        description: typeof def['description'] === 'string' ? def['description'] : undefined,
        enumValues,
        defaultValue: def['default'],
      };
    });
  });

  readonly filteredAuditLogs = computed(() => {
    const q = this.auditSearchQuery().trim().toLowerCase();
    const logs = this.mcpService.recentAuditLogs();
    if (!q) return logs;
    return logs.filter(
      (l) =>
        l.toolName.toLowerCase().includes(q) ||
        (l.caller ?? '').toLowerCase().includes(q) ||
        (l.serverId ?? '').toLowerCase().includes(q) ||
        l.inputHash.toLowerCase().includes(q),
    );
  });

  readonly p95LatencyMs = computed(() => this.mcpService.telemetry()?.p95LatencyMs ?? 0);
  readonly p50LatencyMs = computed(() => this.mcpService.telemetry()?.p50LatencyMs ?? 0);
  readonly avgLatencyMs = computed(() => this.mcpService.telemetry()?.avgLatencyMs ?? 0);
  readonly callsLastMinute = computed(() => this.mcpService.telemetry()?.callsLastMinute ?? 0);
  readonly errorCount = computed(() => this.mcpService.telemetry()?.errorCount ?? 0);

  readonly activeConfigSnippet = computed(() =>
    this.mcpService.generateConfigSnippet(this.selectedConfigClient()),
  );

  setTab(tab: McpHubTab): void {
    this.activeTab.set(tab);
    if (tab === 'resources') {
      void this.mcpService.loadResources();
      void this.mcpService.loadPrompts();
    } else if (tab === 'connectors') {
      void this.mcpService.loadConnectors();
      void this.mcpService.loadVault();
      void this.mcpService.loadFederation();
      void this.mcpService.loadOfacStatus();
      void this.mcpService.loadImapStatus();
      void this.mcpService.loadEvidenceVault();
    } else if (tab === 'tools' && !this.selectedTool()) {
      const first = this.allTools()[0];
      if (first) this.selectTool(first);
    }
  }

  setCategory(cat: string): void {
    this.selectedCategory.set(cat);
  }

  selectTool(tool: { name: string; description: string; truthfulness?: McpToolTruthfulness }): void {
    const full = this.allTools().find((t) => t.name === tool.name);
    this.selectedTool.set({
      name: tool.name,
      description: full?.description ?? tool.description,
      truthfulness: full?.truthfulness ?? tool.truthfulness ?? 'CALC',
    });
    this.testExecutionResult.set(null);

    const sample = PAYLOAD_SAMPLES[tool.name] ?? this.buildDefaultPayloadFromSchema(full?.inputSchema);
    this.formValues.set(
      sample && typeof sample === 'object' && !Array.isArray(sample)
        ? { ...(sample as Record<string, unknown>) }
        : {},
    );
    this.toolArgsJson.set(JSON.stringify(sample, null, 2));
    this.activeTab.set('tools');
  }

  private buildDefaultPayloadFromSchema(
    schema?: Record<string, unknown>,
  ): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    const props = (schema?.['properties'] ?? {}) as Record<string, Record<string, unknown>>;
    for (const [key, def] of Object.entries(props)) {
      if (def['default'] !== undefined) {
        result[key] = def['default'];
      } else if (Array.isArray(def['enum']) && def['enum'].length > 0) {
        result[key] = def['enum'][0];
      } else if (def['type'] === 'number') {
        result[key] = 0;
      } else if (def['type'] === 'boolean') {
        result[key] = false;
      } else if (def['type'] === 'array') {
        result[key] = [];
      } else if (def['type'] === 'object') {
        result[key] = {};
      } else {
        result[key] = '';
      }
    }
    return result;
  }

  updateFormField(key: string, value: unknown, fieldType: McpSchemaField['type']): void {
    let parsed: unknown = value;
    if (fieldType === 'number') {
      const n = Number(value);
      parsed = Number.isFinite(n) ? n : 0;
    } else if (fieldType === 'boolean') {
      parsed = Boolean(value);
    } else if (fieldType === 'json' && typeof value === 'string') {
      try {
        parsed = JSON.parse(value);
      } catch {
        parsed = value;
      }
    }

    const next = { ...this.formValues(), [key]: parsed };
    this.formValues.set(next);
    this.toolArgsJson.set(JSON.stringify(next, null, 2));
  }

  getFormFieldDisplayValue(key: string, fieldType: McpSchemaField['type']): string {
    const val = this.formValues()[key];
    if (val === undefined || val === null) return '';
    if (fieldType === 'json') {
      return typeof val === 'string' ? val : JSON.stringify(val);
    }
    return String(val);
  }

  getFormFieldBooleanValue(key: string): boolean {
    return Boolean(this.formValues()[key]);
  }

  onRawJsonChange(raw: string): void {
    this.toolArgsJson.set(raw);
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        this.formValues.set(parsed as Record<string, unknown>);
      }
    } catch {
      // Allow user to finish typing valid JSON
    }
  }

  async runToolTest(): Promise<void> {
    const tool = this.selectedTool();
    if (!tool) return;

    let parsedArgs: unknown;
    try {
      parsedArgs = JSON.parse(this.toolArgsJson());
    } catch {
      this.testExecutionResult.set({
        success: false,
        error: 'JSON de argumentos inválido. Revisá la sintaxis.',
        executionTimeMs: 0,
      });
      return;
    }

    this.isExecuting.set(true);
    try {
      const res = await this.mcpService.testTool(tool.name, parsedArgs, 'Playground');
      this.testExecutionResult.set(res);
    } finally {
      this.isExecuting.set(false);
    }
  }

  async triggerLifecycle(action: 'start' | 'stop' | 'restart' | 'toggle-sse'): Promise<void> {
    await this.mcpService.lifecycle(action);
  }

  async onToggleConnector(id: string, enabled: boolean): Promise<void> {
    await this.mcpService.toggleConnector(id, enabled);
  }

  async onProbeConnector(id: string): Promise<void> {
    this.probingConnectorId.set(id);
    try {
      const result = await this.mcpService.probeConnector(id);
      if (result) {
        this.lastProbeResults.update((map) => ({ ...map, [id]: result }));
      }
    } finally {
      this.probingConnectorId.set(null);
    }
  }

  async onSaveVaultSecret(): Promise<void> {
    const key = this.vaultSelectedKey();
    const val = this.vaultSecretDraft().trim();
    if (!val) {
      this.vaultMessage.set('Ingresá un valor antes de guardar en la Bóveda DPAPI.');
      return;
    }
    const res = await this.mcpService.setVaultSecret(key, val);
    this.vaultSecretDraft.set('');
    this.vaultMessage.set(
      res.ok ? `Secreto ${key} cifrado y guardado vía DPAPI.` : (res.error ?? 'Error guardando secreto.'),
    );
  }

  async onDeleteVaultSecret(key: McpVaultKeyName): Promise<void> {
    const res = await this.mcpService.deleteVaultSecret(key);
    this.vaultMessage.set(res.ok ? `Secreto ${key} eliminado de la Bóveda.` : (res.error ?? 'Error eliminando.'));
  }

  async onSyncOfac(): Promise<void> {
    this.syncingOfac.set(true);
    try {
      await this.mcpService.syncOfac();
    } finally {
      this.syncingOfac.set(false);
    }
  }

  async onSyncImap(): Promise<void> {
    this.syncingImap.set(true);
    try {
      await this.mcpService.syncImap(2);
    } finally {
      this.syncingImap.set(false);
    }
  }

  isPresetRuntimeReady(req: McpFederationPreset['runtimeReq']): boolean {
    if (req === 'remote') return true;
    const rt = this.mcpService.hostRuntimes();
    return rt ? Boolean(rt[req]) : true;
  }

  applyFederationPreset(presetId: string): void {
    const preset = this.federationPresets.find((p) => p.id === presetId);
    if (!preset) return;
    this.fedId.set(preset.id);
    this.fedName.set(preset.name);
    this.fedTransport.set(preset.transport);
    this.fedReadOnly.set(preset.readOnly);
    this.fedAuthVaultKey.set(preset.authVaultKey ?? '');
    if (preset.transport === 'stdio') {
      this.fedCommand.set(preset.command ?? 'npx');
      this.fedArgsText.set(preset.argsText ?? '');
    } else {
      this.fedUrl.set(preset.url ?? '');
    }
    this.fedMessage.set(
      `Preset "${preset.label}" cargado (${preset.readOnly ? 'READ-ONLY' : 'ESTÁNDAR'}). ${preset.hint} Hacé clic en "+ Registrar Servidor" y luego "Conectar".`,
    );
  }

  async onAddFederatedServer(): Promise<void> {
    const transport = this.fedTransport();
    const args = this.fedArgsText()
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const authKey = this.fedAuthVaultKey();
    const res = await this.mcpService.addFederatedServer({
      id: this.fedId().trim(),
      name: this.fedName().trim(),
      transport,
      command: transport === 'stdio' ? this.fedCommand().trim() : undefined,
      args: transport === 'stdio' ? args : undefined,
      url: transport !== 'stdio' ? this.fedUrl().trim() : undefined,
      readOnly: this.fedReadOnly(),
      authVaultKey: authKey ? (authKey as McpVaultKeyName) : undefined,
    });
    if (res.ok) {
      this.fedId.set('');
      this.fedName.set('');
      this.fedMessage.set('Servidor MCP federado registrado. Hacé clic en "Conectar" para descubrir sus tools.');
    } else {
      this.fedMessage.set(res.error ?? 'No se pudo registrar el servidor.');
    }
  }

  async onFederatedAction(action: 'connect' | 'disconnect' | 'remove', id: string): Promise<void> {
    this.fedBusyId.set(id);
    try {
      const res = await this.mcpService.federatedAction(action, id);
      if (!res.ok && res.error) {
        this.fedMessage.set(res.error);
      }
    } finally {
      this.fedBusyId.set(null);
    }
  }

  async onReadResource(uri: string): Promise<void> {
    this.selectedResourceUri.set(uri);
    this.readingResource.set(true);
    try {
      const res = await this.mcpService.readResource(uri);
      this.resourceContent.set(res.error ? { error: res.error } : res.content);
    } finally {
      this.readingResource.set(false);
    }
  }

  selectPrompt(name: string): void {
    this.selectedPromptName.set(name);
  }

  usePromptInCopilot(content: string): void {
    this.copilotPrompt.set(content);
    this.activeTab.set('intelligence');
  }

  async runCopilotStrategy(): Promise<void> {
    const prompt = this.copilotPrompt().trim();
    if (!prompt) return;

    this.copilotExecuting.set(true);
    this.copilotMemoResult.set(null);

    try {
      const electronBridge = typeof window !== 'undefined' ? window.electron : undefined;
      if (!electronBridge?.copilot?.sendMessage) {
        this.copilotMemoResult.set({
          executiveSummary:
            'El Estratega IA requiere el puente Electron IPC (Gemini + MCP Host) activo. En modo navegador web no se fabrican lecturas de mercado ni planes sintéticos.',
          marketRegime: 'SIN_PUENTE_ELECTRON_IPC',
          recommendedAction: 'ABRIR EN ELECTRON DESKTOP',
          actionPlan: [
            '1. Ejecutá la aplicación en Electron Desktop para conectar el Copiloto con herramientas MCP reales.',
            '2. Configurá la API key de Gemini en Bóveda Segura y verificá el feed en vivo.',
          ],
          toolsExecuted: [],
          timestamp: new Date().toISOString(),
        });
        return;
      }

      const response = await electronBridge.copilot.sendMessage({ prompt });
      const traces = (response.toolTraces ?? []).map((t) => ({
        toolName: t.toolName,
        executionTimeMs: t.durationMs ?? 0,
        status: t.status === 'ok' ? 'OK' : 'ERROR',
      }));
      const sourceLabel = response.provenance?.liveMarketFeedConnected
        ? `EN VIVO (${response.provenance.model ?? response.provenance.source})`
        : `SIN FEED EN VIVO (${response.provenance?.source ?? 'local'})`;

      const maybePlan = (response as { plan?: { title?: string }; suggestedPlan?: { title?: string } });
      const planTitle = maybePlan.suggestedPlan?.title ?? maybePlan.plan?.title;

      this.copilotMemoResult.set({
        executiveSummary: response.reply,
        marketRegime: sourceLabel,
        recommendedAction: planTitle ?? 'REVISAR MEMO ESTRATÉGICO',
        actionPlan: [response.reply],
        toolsExecuted: traces,
        timestamp: new Date().toISOString(),
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.copilotMemoResult.set({
        executiveSummary: `No se pudo ejecutar el Estratega IA: ${msg}`,
        marketRegime: 'ERROR_EJECUCION',
        recommendedAction: 'REINTENTAR',
        actionPlan: [msg],
        toolsExecuted: [],
        timestamp: new Date().toISOString(),
      });
    } finally {
      this.copilotExecuting.set(false);
    }
  }

  async copyConfig(client: 'antigravity' | 'claude' | 'cli' | 'sse'): Promise<void> {
    const snippet = this.mcpService.generateConfigSnippet(client);
    await this.copyText(snippet, client);
  }

  async copyText(text: string, key: string): Promise<void> {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(text);
      }
      this.copySuccess.set(key);
      setTimeout(() => this.copySuccess.set(null), 2200);
    } catch {
      this.copySuccess.set(null);
    }
  }

  formatHash(hash: string): string {
    if (!hash) return '—';
    if (hash.length <= 14) return hash;
    return `${hash.slice(0, 8)}…${hash.slice(-6)}`;
  }

  formatJson(data: unknown): string {
    try {
      return JSON.stringify(data, null, 2);
    } catch {
      return String(data);
    }
  }

  getConnectorLatency(id: string, fallback?: number): number | undefined {
    const probe = this.lastProbeResults()[id];
    return probe ? probe.latencyMs : fallback;
  }

  getConnectorDetail(id: string, fallback?: string): string {
    const probe = this.lastProbeResults()[id];
    return probe ? probe.message : (fallback ?? '');
  }

  truthfulnessLabel(t?: McpToolTruthfulness): string {
    switch (t) {
      case 'LIVE':
        return 'LIVE';
      case 'BRIDGE':
        return 'BRIDGE';
      case 'FAIL_CLOSED':
        return 'GUARD';
      default:
        return 'CALC';
    }
  }
}
