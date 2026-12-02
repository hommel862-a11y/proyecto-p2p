import fs from 'node:fs';
import path from 'node:path';
import type {
  McpStatusDto,
  McpServerRuntimeInfo,
  McpToolDescriptorDto,
  McpResourceDto,
  McpPromptDto,
  McpExternalConnectorDto,
  McpConnectorProbeResult,
  McpToolTruthfulness,
} from '../shared/types';
import type { P2PDatabaseService } from './db/database';
import { refreshFinancialSkillMarketData } from './gemini-skills';
import { mcpHostManager, type McpLoadedModule } from './mcp-host';
import { attachElectronRuntimeBridge } from './mcp-connectors';
import { mcpVaultService, isAllowedMcpVaultKey } from './mcp-vault';
import {
  mcpFederationClient,
  detectHostRuntimes,
  type AddFederatedServerInput,
} from './mcp-federation';
import { getOfacSyncStatus, syncOfacSdnList } from './ofac-sdn-store';
import { getImapConciliatorStatus, syncBankEmailsViaImap } from './bank-email-conciliator';
import { evidenceVaultService } from './evidence-vault';

export interface McpBootstrapStatus {
  enabled: boolean;
  started: boolean;
  startTime: number;
  totalCalls: number;
  error?: string;
}

const mcpStatus: McpBootstrapStatus = {
  enabled: false,
  started: false,
  startTime: Date.now(),
  totalCalls: 0,
};

/**
 * Static catalog metadata of the 4 strategic categories plus the master server.
 */
export const MCP_SERVER_REGISTRY: McpServerRuntimeInfo[] = [
  {
    id: 'p2p-decisor',
    name: 'P2P Decisor — Gateway Maestro',
    category: 'master',
    status: 'ONLINE',
    transport: 'stdio',
    toolCount: 15,
    resourceCount: 5,
    uptimeSeconds: 0,
    tools: [
      {
        name: 'calculate_spread',
        description: 'Calcula el spread bruto, comisiones deducibles y spread neto porcentual.',
      },
      {
        name: 'evaluate_trade_risk',
        description:
          'Evalúa la propuesta contra las 6 reglas institucionales de control de capital.',
      },
      {
        name: 'simulate_trade_impact',
        description: 'Simula el impacto de la orden en la liquidez y límites diarios.',
      },
      {
        name: 'forecast_volatility_window',
        description: 'Predice dinámica de spread a 2h con ciclos de intervención del BCV.',
      },
      {
        name: 'trigger_killswitch',
        description: 'Detiene inmediatamente todas las operaciones (Human-in-the-Loop).',
      },
      {
        name: 'add_operation_entry',
        description: 'Asienta una nueva operación en el Ledger contable (Human-in-the-Loop).',
      },
      {
        name: 'scan_synthetic_stable_arbitrage',
        description: 'Rastrea oportunidades de arbitraje sintético entre curvas de stablecoins y libros P2P locales.',
      },
      {
        name: 'audit_distressed_liquidity_sniper',
        description: 'Audita y absorbe liquidez distressed o fat-fingers descalzados en libros P2P.',
      },
      {
        name: 'query_otc_darkpool_spread',
        description: 'Compara arbitrajes entre exchanges retail y taquillas OTC de efectivo físico.',
      },
      {
        name: 'route_fintech_payroll_settlement',
        description: 'Enruta liquidaciones de nóminas remotas internacionales (Deel, Wise, Payoneer) a USDT o VES.',
      },
      {
        name: 'recommend_counterparty_yield_price',
        description: 'Personaliza spreads y cotizaciones según tiempo de liberación y volumen de la contraparte.',
      },
      {
        name: 'process_concierge_inquiry',
        description: 'Atiende consultas conversacionales de WhatsApp/Telegram y genera cotizaciones garantizadas.',
      },
      {
        name: 'predict_bcv_macro_regime',
        description: 'Predice regímenes de intervención del BCV y directivas de desvalorización de inventarios.',
      },
      {
        name: 'optimize_treasury_idle_yield',
        description: 'Optimiza el barrido de capital ocioso a bóvedas de rendimiento flexible en horas bajas.',
      },
      {
        name: 'execute_browser_operator_task',
        description: 'Compila tareas de navegación web para conciliación bancaria y extracción de estados.',
      },
    ],
    resources: [
      { uri: 'p2p://risk/live-status', name: 'Estado del Kill-Switch y Modo Seguro' },
      { uri: 'p2p://risk/rules', name: 'Catálogo de Reglas Institucionales' },
      { uri: 'p2p://ledger/recent', name: 'Últimas Operaciones del Ledger' },
      { uri: 'p2p://market/cotizave/rates', name: 'Tasas Oficiales y Brecha CotizaVe' },
      { uri: 'p2p://risk/zk-mesh/stats', name: 'Estadísticas de la Red Federada ZK' },
    ],
  },
  {
    id: 'p2p-aml-forensics',
    name: 'AML & On-Chain Forensics 🔍',
    category: 'seguridad',
    status: 'ONLINE',
    transport: 'stdio',
    toolCount: 5,
    resourceCount: 2,
    uptimeSeconds: 0,
    tools: [
      {
        name: 'screen_wallet_address',
        description: 'Evalúa el riesgo AML on-chain de una dirección cripto (TRC20, ERC20, BEP20).',
      },
      {
        name: 'inspect_tx_taint',
        description:
          'Inspecciona el grado de contaminación y saltos a mixers en hashes blockchain.',
      },
      {
        name: 'check_counterparty_blacklist',
        description:
          'Consulta listas negras locales SQLite por cédula, teléfono o cuenta ante estafas de triangulación.',
      },
      {
        name: 'register_blacklisted_entity',
        description:
          'Registra entidades sospechosas o fraudulentas en la lista negra local (Human-in-the-Loop).',
      },
      {
        name: 'audit_and_risk_analytics',
        description:
          'Audita expediente forense integral de riesgo y genera dictamen institucional de cumplimiento.',
      },
    ],
    resources: [
      { uri: 'p2p://aml/sanctions-db', name: 'Base de Billeteras y Direcciones Sancionadas' },
      { uri: 'p2p://aml/taint-thresholds', name: 'Umbrales Institucionales de Contaminación' },
    ],
  },
  {
    id: 'p2p-multi-exchange',
    name: 'Multi-Exchange P2P & Arbitraje 🌐',
    category: 'mercado',
    status: 'ONLINE',
    transport: 'stdio',
    toolCount: 5,
    resourceCount: 2,
    uptimeSeconds: 0,
    tools: [
      {
        name: 'get_binance_p2p_orderbook',
        description: 'Profundidad en vivo del libro P2P de Binance para VES/USDT.',
      },
      {
        name: 'fetch_cross_exchange_spread',
        description: 'Compara precios P2P en tiempo real entre Binance, Bybit y El Dorado.',
      },
      {
        name: 'detect_usdt_depeg',
        description: 'Detección de despegue de paridad de USDT (< 0.998 o > 1.002).',
      },
      {
        name: 'recommend_competitive_pricing',
        description: 'Precios óptimos para situarse en el Top 3 con margen objetivo.',
      },
      {
        name: 'analyze_orderbook_pressure',
        description: 'Presión compradora vs vendedora a nivel de microestructura.',
      },
    ],
    resources: [
      { uri: 'p2p://market/cross-exchange/depth', name: 'Profundidad Multi-Mercado Unificada' },
      { uri: 'p2p://market/arbitrage-matrix', name: 'Matriz de Oportunidades Cruzadas' },
    ],
  },
  {
    id: 'p2p-bank-sentinel',
    name: 'Conciliación Bancaria & Webhook 🏦',
    category: 'bancos',
    status: 'ONLINE',
    transport: 'stdio',
    toolCount: 3,
    resourceCount: 2,
    uptimeSeconds: 0,
    tools: [
      {
        name: 'verify_inbound_transfer',
        description:
          'Concilia instantáneamente transferencias o PagoMóvil verificando referencia y monto.',
      },
      {
        name: 'check_bank_operational_status',
        description:
          'Monitorea en tiempo real fallas bancarias locales y emite órdenes de PAUSA preventiva.',
      },
      {
        name: 'audit_payment_proof_ocr',
        description:
          'Audita comprobantes de pago mediante OCR y verifica titularidad y monto exacto contra la orden.',
      },
    ],
    resources: [
      { uri: 'p2p://banking/clearing-feed', name: 'Cámara de Compensación y Pagos Entrantes' },
      { uri: 'p2p://banking/accounts-status', name: 'Disponibilidad de Canales Bancarios' },
    ],
  },
  {
    id: 'p2p-dispute-dossier',
    name: 'Dossier Forense & Apelaciones AI ⚖️',
    category: 'legal',
    status: 'ONLINE',
    transport: 'stdio',
    toolCount: 1,
    resourceCount: 2,
    uptimeSeconds: 0,
    tools: [
      {
        name: 'compile_dispute_dossier',
        description:
          'Genera un expediente forense en PDF con sellos SHA-256 para ganar apelaciones.',
      },
    ],
    resources: [
      { uri: 'p2p://legal/appeal-templates', name: 'Plantillas de Argumentación Legal P2P' },
      { uri: 'p2p://legal/dispute-archive', name: 'Historial de Apelaciones Resueltas' },
    ],
  },
  {
    id: 'p2p-sudeban-radar',
    name: 'Radar Anti-SUDEBAN & Velocidad 🛡️',
    category: 'compliance',
    status: 'ONLINE',
    transport: 'stdio',
    toolCount: 1,
    resourceCount: 2,
    uptimeSeconds: 0,
    tools: [
      {
        name: 'evaluate_account_saturation',
        description:
          'Monitorea la velocidad transaccional y cupos bancarios para prevenir bloqueos.',
      },
    ],
    resources: [
      {
        uri: 'p2p://compliance/sudeban-limits',
        name: 'Límites Regulatorios y Circulares Vigentes',
      },
      { uri: 'p2p://compliance/account-scores', name: 'Scoring de Salud de Cuentas Bancarias' },
    ],
  },
  {
    id: 'p2p-portfolio-risk',
    name: 'Gestión de Portafolio & Coberturas 💼',
    category: 'portafolio',
    status: 'ONLINE',
    transport: 'stdio',
    toolCount: 5,
    resourceCount: 2,
    uptimeSeconds: 0,
    tools: [
      {
        name: 'calculate_delta_neutral_hedge',
        description: 'Calcula la cobertura corta sintética para inventarios en bolívares.',
      },
      {
        name: 'stress_test_portfolio',
        description: 'Simula escenarios de devaluación y caída de solvencia.',
      },
      {
        name: 'rebalance_capital_allocation',
        description: 'Distribución óptima de capital entre operadores y prevención de pitufeo.',
      },
      {
        name: 'audit_counterparty_exposure',
        description: 'Audita concentración por contraparte y patrones de triangulación.',
      },
      {
        name: 'project_compound_runway',
        description: 'Proyección de crecimiento con interés compuesto y límites bancarios.',
      },
    ],
    resources: [
      { uri: 'p2p://portfolio/stress-scenarios', name: 'Escenarios de Stress Testing' },
      { uri: 'p2p://portfolio/allocation', name: 'Distribución de Capital' },
    ],
  },
  {
    id: 'p2p-omnichannel',
    name: 'Concierge Omnicanal & OTC 💬',
    category: 'operaciones',
    status: 'ONLINE',
    transport: 'stdio',
    toolCount: 3,
    resourceCount: 2,
    uptimeSeconds: 0,
    tools: [
      {
        name: 'dispatch_order_instructions',
        description:
          'Despacha coordenadas bancarias e instrucciones seguras vía Telegram o WhatsApp.',
      },
      {
        name: 'send_multichannel_alert',
        description: 'Despacha alertas proactivas a Telegram/WhatsApp con botones interactivos.',
      },
      {
        name: 'process_remote_sentinel_command',
        description:
          'Procesa instrucciones de texto o voz asentando compras/ventas directamente en el Ledger.',
      },
    ],
    resources: [
      { uri: 'p2p://omnichannel/active-chats', name: 'Sesiones de Chat con Contrapartes VIP' },
      { uri: 'p2p://omnichannel/dispatch-logs', name: 'Bitácora de Notificaciones Enviadas' },
    ],
  },
  {
    id: 'p2p-macro-predictor',
    name: 'Monitor Macro & Dólar Venezuela 🇻🇪',
    category: 'tasas',
    status: 'ONLINE',
    transport: 'stdio',
    toolCount: 5,
    resourceCount: 3,
    uptimeSeconds: 0,
    tools: [
      {
        name: 'get_bcv_rates',
        description: 'Tasas oficiales BCV (USD, EUR) y fecha de valor efectiva.',
      },
      {
        name: 'get_parallel_rates',
        description: 'Cotizaciones de EnParaleloVzla, CotizaVe y CriptoNoticias.',
      },
      {
        name: 'calculate_rate_gap',
        description: 'Brecha oficial vs. paralelo y riesgo de distorsión cambiaria.',
      },
      {
        name: 'check_bcv_intervention_window',
        description: 'Estado de la ventana de subastas del BCV (09:00 - 13:00 VET).',
      },
      {
        name: 'autofill_trade_reference',
        description: 'Precio sugerido de apertura optimizado según punto medio y margen.',
      },
    ],
    resources: [
      { uri: 'p2p://rates/bcv', name: 'Tasas Oficiales BCV' },
      { uri: 'p2p://rates/parallel', name: 'Monitores Paralelos Consolidados' },
      { uri: 'p2p://rates/gap-analysis', name: 'Análisis de Brecha y Ciclo BCV' },
    ],
  },
  {
    id: 'p2p-google-workspace',
    name: 'Google Workspace & Cloud Vault ☁️',
    category: 'cloud',
    status: 'ONLINE',
    transport: 'stdio',
    toolCount: 3,
    resourceCount: 2,
    uptimeSeconds: 0,
    tools: [
      {
        name: 'gdrive_backup_receipt',
        description: 'Respalda y organiza comprobantes de pago escaneados en Google Drive.',
      },
      {
        name: 'gsheets_sync_trade',
        description: 'Sincroniza una operación del Ledger en tiempo real en Google Sheets.',
      },
      {
        name: 'gdrive_sync_db_backup',
        description: 'Genera y respalda un snapshot contable en Google Drive.',
      },
    ],
    resources: [
      { uri: 'p2p://cloud/gdrive/receipts', name: 'Directorio de Comprobantes en Drive' },
      { uri: 'p2p://cloud/gsheets/ledger', name: 'Hoja Maestra de Operaciones P2P' },
    ],
  },
  {
    id: 'p2p-counterparty-mesh',
    name: 'Inteligencia ZK & Lista Negra 🛡️',
    category: 'seguridad',
    status: 'ONLINE',
    transport: 'stdio',
    toolCount: 2,
    resourceCount: 2,
    uptimeSeconds: 0,
    tools: [
      {
        name: 'consult_zk_market_mesh',
        description: 'Consulta listas negras federadas con hashes ciegos (Zero-Knowledge).',
      },
      {
        name: 'lookup_counterparty_reputation',
        description: 'Consulta reputación y antecedentes de fraude de cédulas/cuentas.',
      },
    ],
    resources: [
      { uri: 'p2p://mesh/reputation-index', name: 'Índice de Reputación Federada ZK' },
      { uri: 'p2p://mesh/blacklist-feed', name: 'Lista Negra Consensuada' },
    ],
  },
  {
    id: 'p2p-ad-automaker',
    name: 'P2P Ad Automaker / Repricer 🚀',
    category: 'mercado',
    status: 'ONLINE',
    transport: 'stdio',
    toolCount: 4,
    resourceCount: 1,
    uptimeSeconds: 0,
    tools: [
      {
        name: 'evaluate_ad_repricing',
        description:
          'Evalúa microestructura, anti-spoofing, Regla de Oro y circuit breakers para calcular el precio óptimo del anuncio.',
      },
      {
        name: 'publish_ad_price',
        description:
          'Publica o actualiza precio en Binance/Bybit con guardarraíles anti-fat-finger y modo Dry-Run.',
      },
      {
        name: 'toggle_ad_status',
        description:
          'Conmuta estado de anuncios P2P (PAUSE, RESUME, CLOSE) ante saturación bancaria o intervención BCV.',
      },
      {
        name: 'audit_ad_competitiveness',
        description:
          'Audita posición competitiva, detecta undercutting y evalúa brecha respecto al TOP objetivo.',
      },
    ],
    resources: [
      {
        uri: 'p2p://ads/repricer-status',
        name: 'Estado del Repricer y Guardarraíles de Publicación',
      },
    ],
  },
];

/**
 * Resolves the path to the bundled MCP server (packages/mcp-server/dist/index.js).
 * Supports both development mode and packaged Electron (.asar) mode via asarUnpack.
 */
export function resolveMcpDistPath(): string {
  const fromCompiled = path.resolve(__dirname, '../../../packages/mcp-server/dist/index.js');
  const fromSource = path.resolve(__dirname, '../../packages/mcp-server/dist/index.js');

  const candidates = [
    ...(fromCompiled.includes('app.asar') ? [fromCompiled.replace('app.asar', 'app.asar.unpacked')] : []),
    ...(fromSource.includes('app.asar') ? [fromSource.replace('app.asar', 'app.asar.unpacked')] : []),
    fromCompiled,
    fromSource,
  ];

  if (typeof process !== 'undefined' && process.resourcesPath) {
    candidates.push(
      path.join(process.resourcesPath, 'app.asar.unpacked', 'packages', 'mcp-server', 'dist', 'index.js'),
      path.join(process.resourcesPath, 'packages', 'mcp-server', 'dist', 'index.js'),
    );
  }

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return fromCompiled;
}

let cachedMcpModule: any = null;

export async function loadMcpModule(): Promise<any> {
  if (cachedMcpModule) {
    return cachedMcpModule;
  }
  process.env['MCP_EMBEDDED_IMPORT'] = 'true';
  const mcpDistPath = resolveMcpDistPath();
  if (!fs.existsSync(mcpDistPath)) {
    throw new Error(
      `MCP Server bundle not found at: ${mcpDistPath}. Ensure packages/mcp-server is compiled and included in release.`,
    );
  }
  const fileUrl = new URL(`file:///${mcpDistPath.replace(/\\/g, '/')}`).href;
  try {
    // Native ESM import directly supported in Node 16+ / Vitest
    cachedMcpModule = await import(/* @vite-ignore */ fileUrl);
  } catch {
    try {
      // eslint-disable-next-line @typescript-eslint/no-implied-eval
      cachedMcpModule = await (0, eval)(`import(${JSON.stringify(fileUrl)})`);
    } catch {
      const importEsm = new Function('specifier', 'return import(specifier)');
      cachedMcpModule = await importEsm(fileUrl);
    }
  }
  return cachedMcpModule;
}

let cachedToolSchemaMap: Map<string, unknown> | null = null;

/**
 * Returns a cached map of MCP tool names -> compiled Zod inputSchema objects
 * from `ALL_MCP_TOOLS` so AI orchestrators can export real JSON Schemas.
 */
export async function getMcpToolSchemaMap(): Promise<Map<string, unknown>> {
  if (cachedToolSchemaMap) return cachedToolSchemaMap;
  const map = new Map<string, unknown>();
  try {
    process.env['MCP_EMBEDDED_IMPORT'] = 'true';
    const mcpModule = await loadMcpModule();
    const tools: { name: string; inputSchema?: unknown }[] = mcpModule?.ALL_MCP_TOOLS || [];
    for (const t of tools) {
      if (t?.name && t?.inputSchema) {
        map.set(t.name, t.inputSchema);
      }
    }
    if (map.size > 0) {
      cachedToolSchemaMap = map;
    }
  } catch {
    // Non-fatal when compiled MCP bundle is absent in isolated environments.
  }
  return map;
}

export function attachMcpDatabase(db: P2PDatabaseService): void {
  mcpHostManager.attachDatabase(db);
  mcpVaultService.attachDatabase(db);
  mcpFederationClient.attachDatabase(db);
  if (cachedMcpModule) {
    attachElectronRuntimeBridge(cachedMcpModule as McpLoadedModule, db);
  }
}

/**
 * Initializes the embedded P2P MCP host over real MCP In-Memory JSON-RPC protocol.
 * Enabled by default in desktop runtime unless MCP_ENABLED=0 is explicitly passed.
 * Optional local SSE server starts when MCP_ENABLE_SSE=true or toggled via UI lifecycle.
 */
export async function bootstrapMcpServer(): Promise<McpBootstrapStatus> {
  const explicitlyDisabled = process.env['MCP_ENABLED'] === '0';
  const isEnabled = !explicitlyDisabled;
  mcpStatus.enabled = isEnabled;

  if (!isEnabled) {
    return mcpStatus;
  }

  try {
    const mcpModule = (await loadMcpModule()) as McpLoadedModule;
    attachElectronRuntimeBridge(mcpModule, mcpHostManager.getDatabase());

    if (mcpModule && typeof mcpModule.createP2PMcpServer === 'function') {
      const enableSse = process.env['MCP_ENABLE_SSE'] === 'true';
      await mcpHostManager.start(mcpModule, { enableSse });
      mcpStatus.started = mcpHostManager.isRunning();
      mcpStatus.startTime = mcpHostManager.getStartTime();
      mcpStatus.error = undefined;
      console.log(
        `🚀 [MCP Bootstrap] P2P MCP Host started via real MCP protocol (${mcpModule.ALL_MCP_TOOLS?.length ?? 0} tools${enableSse ? `, SSE :${mcpHostManager.getSsePort()}` : ''}).`,
      );
      void refreshFinancialSkillMarketData()
        .then((r) => console.log(`📡 [MCP Bootstrap] ${r.message}`))
        .catch(() => undefined);
    } else {
      throw new Error('createP2PMcpServer not found in bundle');
    }
    return mcpStatus;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn('⚠️ [MCP Bootstrap] Could not initialize embedded MCP server:', msg);
    mcpStatus.error = msg;
    mcpStatus.started = false;
    return mcpStatus;
  }
}

export async function shutdownMcpHost(): Promise<void> {
  await mcpFederationClient.disconnectAll();
  await mcpHostManager.stop();
  mcpStatus.started = false;
}

export function getMcpStatus(): McpBootstrapStatus {
  return {
    ...mcpStatus,
    started: mcpHostManager.isRunning(),
    totalCalls: mcpHostManager.getTelemetry().totalCalls || mcpStatus.totalCalls,
  };
}

export function getMcpFullStatus(): McpStatusDto {
  return mcpHostManager.buildFullStatus(
    cachedMcpModule as McpLoadedModule | null,
    MCP_SERVER_REGISTRY,
    resolveMcpDistPath(),
  );
}

export async function handleMcpLifecycle(
  action: 'start' | 'stop' | 'restart' | 'toggle-sse',
  ssePort?: number,
): Promise<McpStatusDto> {
  const mcpModule = (await loadMcpModule()) as McpLoadedModule;
  if (action === 'start') {
    await mcpHostManager.start(mcpModule);
    mcpStatus.started = mcpHostManager.isRunning();
  } else if (action === 'stop') {
    await mcpHostManager.stop();
    mcpStatus.started = false;
  } else if (action === 'restart') {
    const wasSse = mcpHostManager.isSseRunning();
    await mcpHostManager.stop();
    await mcpHostManager.start(mcpModule, { enableSse: wasSse, ssePort });
    mcpStatus.started = mcpHostManager.isRunning();
  } else if (action === 'toggle-sse') {
    if (mcpHostManager.isSseRunning()) {
      await mcpHostManager.stopSse();
    } else {
      if (!mcpHostManager.isRunning()) {
        await mcpHostManager.start(mcpModule);
      }
      await mcpHostManager.startSse(mcpModule, ssePort);
    }
  }
  return getMcpFullStatus();
}

export async function listMcpToolsWithSchemas(): Promise<McpToolDescriptorDto[]> {
  try {
    const mcpModule = (await loadMcpModule()) as McpLoadedModule;
    return mcpHostManager.listToolsWithSchemas(mcpModule);
  } catch {
    return [];
  }
}

export async function handleMcpResources(
  action: 'list' | 'read',
  uri?: string,
): Promise<{ resources?: McpResourceDto[]; content?: unknown; error?: string }> {
  try {
    const mcpModule = (await loadMcpModule()) as McpLoadedModule;
    if (action === 'list') {
      return { resources: await mcpHostManager.listResources(mcpModule) };
    }
    if (!uri) {
      return { error: 'URI requerida para leer el recurso MCP.' };
    }
    const content = await mcpHostManager.readResource(mcpModule, uri);
    return { content };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

export async function handleMcpPrompts(
  action: 'list' | 'get',
  name?: string,
): Promise<{ prompts?: McpPromptDto[]; prompt?: McpPromptDto | null; error?: string }> {
  try {
    const mcpModule = (await loadMcpModule()) as McpLoadedModule;
    if (action === 'list') {
      return { prompts: await mcpHostManager.listPrompts(mcpModule) };
    }
    if (!name) {
      return { error: 'Nombre de prompt requerido.' };
    }
    const prompt = await mcpHostManager.getPrompt(mcpModule, name);
    return { prompt };
  } catch (err: unknown) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

export async function handleMcpConnectors(
  action: 'list' | 'toggle' | 'probe',
  id?: string,
  enabled?: boolean,
): Promise<{ connectors: McpExternalConnectorDto[]; probeResult?: McpConnectorProbeResult }> {
  try {
    const mcpModule = (await loadMcpModule()) as McpLoadedModule;
    attachElectronRuntimeBridge(mcpModule, mcpHostManager.getDatabase());
  } catch {
    // Allow listing/probing connectors even if compiled bundle is not yet loaded
  }
  if (action === 'toggle' && id && typeof enabled === 'boolean') {
    const connectors = await mcpHostManager.toggleConnector(id, enabled);
    return { connectors };
  }
  if (action === 'probe' && id) {
    const probeResult = await mcpHostManager.probeConnector(id);
    return { connectors: mcpHostManager.getConnectors(), probeResult };
  }
  return { connectors: mcpHostManager.getConnectors() };
}

export async function handleMcpVault(
  action: 'list' | 'set' | 'delete',
  key?: string,
  value?: string,
) {
  if (action === 'set') {
    if (!isAllowedMcpVaultKey(key) || typeof value !== 'string') {
      return {
        ok: false,
        encryptionAvailable: mcpVaultService.isEncryptionAvailable(),
        entries: mcpVaultService.listStatus(),
        error: 'Clave o valor inválido para la bóveda MCP.',
      };
    }
    const res = mcpVaultService.setSecret(key, value);
    return {
      ok: res.ok,
      encryptionAvailable: mcpVaultService.isEncryptionAvailable(),
      entries: mcpVaultService.listStatus(),
      error: res.error,
    };
  }
  if (action === 'delete') {
    if (!isAllowedMcpVaultKey(key)) {
      return {
        ok: false,
        encryptionAvailable: mcpVaultService.isEncryptionAvailable(),
        entries: mcpVaultService.listStatus(),
        error: 'Clave de bóveda MCP inválida.',
      };
    }
    const res = mcpVaultService.deleteSecret(key);
    return {
      ok: res.ok,
      encryptionAvailable: mcpVaultService.isEncryptionAvailable(),
      entries: mcpVaultService.listStatus(),
      error: res.error,
    };
  }
  return {
    ok: true,
    encryptionAvailable: mcpVaultService.isEncryptionAvailable(),
    entries: mcpVaultService.listStatus(),
  };
}

export async function handleMcpFederation(
  action: 'list' | 'add' | 'remove' | 'connect' | 'disconnect',
  params?: { id?: string; server?: AddFederatedServerInput },
) {
  const runtimes = detectHostRuntimes();
  if (action === 'add') {
    if (!params?.server) {
      return {
        ok: false,
        servers: mcpFederationClient.listServers(),
        runtimes,
        error: 'Falta configuración de servidor.',
      };
    }
    const res = mcpFederationClient.addServer(params.server);
    return { ok: res.ok, servers: mcpFederationClient.listServers(), runtimes, error: res.error };
  }
  if (action === 'remove' && params?.id) {
    await mcpFederationClient.removeServer(params.id);
    return { ok: true, servers: mcpFederationClient.listServers(), runtimes };
  }
  if (action === 'connect' && params?.id) {
    const res = await mcpFederationClient.connectServer(params.id);
    return { ok: res.ok, servers: mcpFederationClient.listServers(), runtimes, error: res.error };
  }
  if (action === 'disconnect' && params?.id) {
    await mcpFederationClient.disconnectServer(params.id);
    return { ok: true, servers: mcpFederationClient.listServers(), runtimes };
  }
  return { ok: true, servers: mcpFederationClient.listServers(), runtimes };
}

export async function handleMcpOfac(action: 'status' | 'sync') {
  const db = mcpHostManager.getDatabase();
  if (action === 'sync') {
    return syncOfacSdnList(db);
  }
  return getOfacSyncStatus(db);
}

export async function handleMcpImap(action: 'status' | 'sync', lookbackDays?: number) {
  const db = mcpHostManager.getDatabase();
  if (action === 'sync') {
    return syncBankEmailsViaImap(db, lookbackDays);
  }
  return getImapConciliatorStatus();
}

export function handleMcpEvidence() {
  return evidenceVaultService.listFiles();
}

export async function executeMcpToolTest(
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
  mcpStatus.totalCalls += 1;
  try {
    const mcpModule = (await loadMcpModule()) as McpLoadedModule;
    return await mcpHostManager.executeTool(mcpModule, toolName, args, caller);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      error: msg,
      executionTimeMs: 0,
    };
  }
}
