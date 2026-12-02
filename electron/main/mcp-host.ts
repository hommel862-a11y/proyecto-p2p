import crypto from 'node:crypto';
import type { P2PDatabaseService } from './db/database';
import type {
  McpAuditLogDto,
  McpConnectorProbeResult,
  McpExternalConnectorDto,
  McpPromptDto,
  McpResourceDto,
  McpServerRuntimeInfo,
  McpStatusDto,
  McpTelemetryDto,
  McpToolDescriptorDto,
  McpToolTruthfulness,
} from '../shared/types';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { mcpFederationClient } from './mcp-federation';

export interface McpLoadedModule {
  createP2PMcpServer: (options?: { serverId?: string; name?: string }) => {
    connect: (transport: unknown) => Promise<void>;
    close: () => Promise<void>;
  };
  createMcpSseHttpServer?: (options?: { serverId?: string; bridgeToken?: string }) => {
    httpServer: {
      listen: (port: number, host: string, cb?: () => void) => void;
      listening: boolean;
      address: () => { port: number } | string | null;
      on: (event: string, cb: (err: Error) => void) => void;
    };
    getActiveSessionCount: () => number;
    closeAll: () => Promise<void>;
  };
  ALL_MCP_TOOLS: Array<{
    name: string;
    description: string;
    truthfulness?: McpToolTruthfulness;
    requiresCredentials?: string[];
    sourceNote?: string;
    inputSchema: {
      parse: (input: unknown) => unknown;
      shape?: Record<string, unknown>;
    };
    execute: (input: unknown) => unknown;
  }>;
  MCP_TOOLS_BY_SERVER?: Record<string, Array<{ name: string; description: string }>>;
  ALL_MCP_RESOURCES?: Array<{
    name: string;
    uri: string;
    mimeType: string;
    description?: string;
    backing?: 'LIVE' | 'SQLITE' | 'BRIDGE';
    read: () => Promise<unknown>;
  }>;
  ALL_MCP_PROMPTS?: Array<{
    name: string;
    description: string;
    content: string;
  }>;
  setMcpRuntimeBridge?: (bridge: unknown) => void;
}

export interface ServerCatalogMeta {
  id: string;
  name: string;
  category: McpServerRuntimeInfo['category'];
}

export const SERVER_DOMAIN_CATALOG: ServerCatalogMeta[] = [
  { id: 'p2p-decisor', name: 'P2P Decisor — Gateway Maestro', category: 'master' },
  { id: 'p2p-multi-exchange', name: 'Market Microstructure & Multi-Exchange', category: 'mercado' },
  { id: 'p2p-macro-predictor', name: 'Mesa BCV & Macro Predictor', category: 'tasas' },
  { id: 'p2p-finance-360', name: 'Finanzas 360 & Tesorería Pyme', category: 'finanzas' },
  { id: 'p2p-ad-automaker', name: 'Ad Auto-Maker & Merchant SAPI', category: 'operaciones' },
  { id: 'p2p-portfolio-risk', name: 'Portfolio Risk & Hedging Quant', category: 'portafolio' },
  { id: 'p2p-aml-forensics', name: 'AML Forensics & Blockchain Intel', category: 'seguridad' },
  { id: 'p2p-bank-sentinel', name: 'Bank Sentinel & OCR Forense', category: 'bancos' },
  { id: 'p2p-omnichannel', name: 'Omnichannel Bot (Telegram & WhatsApp)', category: 'operaciones' },
  { id: 'p2p-sudeban-radar', name: 'SUDEBAN Saturation Radar', category: 'compliance' },
  { id: 'p2p-dispute-dossier', name: 'Dispute Dossier & Legal Evidence', category: 'legal' },
  { id: 'p2p-counterparty-mesh', name: 'Counterparty Mesh & Yield', category: 'seguridad' },
  { id: 'p2p-google-workspace', name: 'Google Workspace Cloud (Drive/Sheets)', category: 'cloud' },
  { id: 'p2p-arbitrage-engine', name: 'Arbitrage Engine (Synthetic & L2)', category: 'mercado' },
];

const DEFAULT_TRUTHFULNESS_MAP: Record<string, McpToolTruthfulness> = {
  // LIVE network tools
  get_binance_p2p_orderbook: 'LIVE',
  get_parallel_rates: 'LIVE',
  detect_usdt_depeg: 'LIVE',
  get_bcv_rates: 'LIVE',
  fetch_cross_exchange_spread: 'LIVE',
  verify_trc20_usdt_tx: 'LIVE',
  inspect_tron_wallet_live: 'LIVE',
  probe_ve_bank_portal_live: 'LIVE',
  verify_evm_stablecoin_tx: 'LIVE',
  fetch_bcv_official_failover: 'LIVE',
  supabase_crm_query: 'LIVE',
  // BRIDGE (SQLite / Omnichannel / Cloud / Electron)
  add_operation_entry: 'BRIDGE',
  register_blacklisted_entity: 'BRIDGE',
  check_counterparty_blacklist: 'BRIDGE',
  send_multichannel_alert: 'BRIDGE',
  gdrive_backup_receipt: 'BRIDGE',
  gsheets_sync_trade: 'BRIDGE',
  gdrive_sync_db_backup: 'BRIDGE',
  sqlite_query_ledger: 'BRIDGE',
  sqlite_audit_summary: 'BRIDGE',
  omnichannel_inbox_status: 'BRIDGE',
  trigger_killswitch: 'BRIDGE',
  list_binance_merchant_ads: 'BRIDGE',
  execute_binance_merchant_sapi: 'BRIDGE',
  export_evidence_dossier: 'BRIDGE',
  list_evidence_vault: 'BRIDGE',
  // FAIL_CLOSED guardrails / unverified without external feeds
  screen_wallet_address: 'FAIL_CLOSED',
  inspect_tx_taint: 'FAIL_CLOSED',
  verify_inbound_transfer: 'FAIL_CLOSED',
  check_bank_operational_status: 'FAIL_CLOSED',
  publish_ad_price: 'FAIL_CLOSED',
  toggle_ad_status: 'FAIL_CLOSED',
  query_otc_darkpool_spread: 'FAIL_CLOSED',
  consult_zk_market_mesh: 'FAIL_CLOSED',
  execute_browser_operator_task: 'FAIL_CLOSED',
  dispatch_order_instructions: 'FAIL_CLOSED',
  compile_dispute_dossier: 'FAIL_CLOSED',
  process_remote_sentinel_command: 'FAIL_CLOSED',
  lookup_counterparty_reputation: 'FAIL_CLOSED',
};

export function resolveToolTruthfulness(
  toolName: string,
  explicit?: McpToolTruthfulness,
): McpToolTruthfulness {
  if (explicit) return explicit;
  return DEFAULT_TRUTHFULNESS_MAP[toolName] ?? 'CALC';
}

export function computeSha256Hex(payload: unknown): string {
  const serialized = typeof payload === 'string' ? payload : JSON.stringify(payload ?? null);
  return crypto.createHash('sha256').update(serialized, 'utf8').digest('hex');
}

function unwrapZodType(node: any): {
  type: string;
  optional: boolean;
  defaultValue?: unknown;
  description?: string;
  enumValues?: unknown[];
  min?: number;
  max?: number;
} {
  let current = node;
  let optional = false;
  let defaultValue: unknown = undefined;
  let description: string | undefined = current?.description;

  for (let depth = 0; depth < 6 && current; depth++) {
    const def = current?._zod?.def ?? current?._def;
    if (!def) break;
    if (!description && typeof current?.description === 'string') {
      description = current.description;
    }
    const kind = String(def.type ?? def.typeName ?? '').toLowerCase();
    if (kind.includes('optional') || kind.includes('nullable')) {
      optional = true;
      current = def.innerType;
      continue;
    }
    if (kind.includes('default')) {
      optional = true;
      defaultValue =
        typeof def.defaultValue === 'function' ? def.defaultValue() : def.defaultValue;
      current = def.innerType;
      continue;
    }
    if (kind.includes('enum')) {
      const vals = Array.isArray(def.values)
        ? def.values
        : def.entries && typeof def.entries === 'object'
          ? Object.values(def.entries)
          : undefined;
      return { type: 'string', optional, defaultValue, description, enumValues: vals };
    }
    if (kind.includes('number') || kind.includes('int')) {
      return { type: 'number', optional, defaultValue, description };
    }
    if (kind.includes('boolean')) {
      return { type: 'boolean', optional, defaultValue, description };
    }
    if (kind.includes('array')) {
      return { type: 'array', optional, defaultValue, description };
    }
    if (kind.includes('object') || kind.includes('record')) {
      return { type: 'object', optional, defaultValue, description };
    }
    if (kind.includes('string')) {
      return { type: 'string', optional, defaultValue, description };
    }
    break;
  }

  return { type: 'string', optional, defaultValue, description };
}

export function extractJsonSchemaFromZod(schema: unknown): Record<string, unknown> {
  const properties: Record<string, Record<string, unknown>> = {};
  const required: string[] = [];

  const shape = (schema as { shape?: Record<string, unknown> })?.shape;
  if (shape && typeof shape === 'object') {
    for (const [key, fieldSchema] of Object.entries(shape)) {
      const info = unwrapZodType(fieldSchema);
      const prop: Record<string, unknown> = { type: info.type };
      if (info.description) prop['description'] = info.description;
      if (info.enumValues && info.enumValues.length > 0) prop['enum'] = info.enumValues;
      if (info.defaultValue !== undefined) prop['default'] = info.defaultValue;
      properties[key] = prop;
      if (!info.optional) {
        required.push(key);
      }
    }
  }

  return {
    type: 'object',
    properties,
    required,
  };
}

export class McpHostManager {
  private db: P2PDatabaseService | null = null;
  private client: Client | null = null;
  private serverInstance: { close: () => Promise<void> } | null = null;
  private sseHandle: {
    httpServer: { listening: boolean; address: () => { port: number } | string | null };
    getActiveSessionCount: () => number;
    closeAll: () => Promise<void>;
  } | null = null;
  private ssePort = Number(process.env['MCP_SSE_PORT'] ?? 51858);
  private sseRunning = false;
  private bridgeToken = crypto.randomBytes(24).toString('hex');
  private hostRunning = false;
  private startTime = Date.now();
  private inMemoryLogs: McpAuditLogDto[] = [];
  private loadedModule: McpLoadedModule | null = null;
  private connectorProbeFn:
    | ((connectorId: string) => Promise<McpConnectorProbeResult>)
    | null = null;
  private connectorListFn: (() => McpExternalConnectorDto[]) | null = null;

  attachDatabase(db: P2PDatabaseService): void {
    this.db = db;
  }

  getDatabase(): P2PDatabaseService | null {
    return this.db;
  }

  registerConnectorHandlers(handlers: {
    list: () => McpExternalConnectorDto[];
    probe: (connectorId: string) => Promise<McpConnectorProbeResult>;
  }): void {
    this.connectorListFn = handlers.list;
    this.connectorProbeFn = handlers.probe;
  }

  isRunning(): boolean {
    return this.hostRunning;
  }

  isSseRunning(): boolean {
    return this.sseRunning;
  }

  getSsePort(): number {
    return this.ssePort;
  }

  getBridgeToken(): string {
    return this.bridgeToken;
  }

  getStartTime(): number {
    return this.startTime;
  }

  async start(mcpModule: McpLoadedModule, options?: { enableSse?: boolean; ssePort?: number }): Promise<void> {
    this.loadedModule = mcpModule;

    // Close existing protocol session cleanly before re-connecting
    if (this.client || this.serverInstance) {
      await this.stopProtocolOnly();
    }

    const server = mcpModule.createP2PMcpServer();
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client(
      { name: 'p2p-decisor-electron-host', version: '2.0.0' },
      { capabilities: {} },
    );

    await server.connect(serverTransport);
    await client.connect(clientTransport);

    this.serverInstance = server;
    this.client = client;
    this.hostRunning = true;
    this.startTime = Date.now();

    if (options?.enableSse) {
      await this.startSse(mcpModule, options.ssePort ?? this.ssePort);
    }
  }

  async startSse(mcpModule: McpLoadedModule, port = this.ssePort): Promise<void> {
    if (this.sseRunning && this.sseHandle) {
      return;
    }
    if (typeof mcpModule.createMcpSseHttpServer !== 'function') {
      throw new Error('Compiled MCP bundle does not export createMcpSseHttpServer.');
    }

    const handle = mcpModule.createMcpSseHttpServer({
      bridgeToken: this.bridgeToken,
    });

    await new Promise<void>((resolve, reject) => {
      const onError = (err: Error) => {
        reject(err);
      };
      handle.httpServer.on('error', onError);
      handle.httpServer.listen(port, '127.0.0.1', () => {
        const addr = handle.httpServer.address();
        if (addr && typeof addr === 'object' && 'port' in addr) {
          this.ssePort = addr.port;
        } else {
          this.ssePort = port;
        }
        this.sseHandle = handle;
        this.sseRunning = true;
        resolve();
      });
    });
  }

  async stopSse(): Promise<void> {
    if (this.sseHandle) {
      await this.sseHandle.closeAll().catch(() => undefined);
    }
    this.sseHandle = null;
    this.sseRunning = false;
  }

  private async stopProtocolOnly(): Promise<void> {
    if (this.client) {
      await this.client.close().catch(() => undefined);
    }
    if (this.serverInstance) {
      await this.serverInstance.close().catch(() => undefined);
    }
    this.client = null;
    this.serverInstance = null;
    this.hostRunning = false;
  }

  async stop(): Promise<void> {
    await this.stopSse();
    await this.stopProtocolOnly();
  }

  private findPrimaryServerId(toolName: string): string {
    const map = this.loadedModule?.MCP_TOOLS_BY_SERVER;
    if (map) {
      for (const [serverId, tools] of Object.entries(map)) {
        if (serverId === 'p2p-decisor') continue;
        if (tools.some((t) => t.name === toolName)) {
          return serverId;
        }
      }
    }
    return 'p2p-decisor';
  }

  private recordAudit(entry: McpAuditLogDto): void {
    this.inMemoryLogs.unshift(entry);
    if (this.inMemoryLogs.length > 200) {
      this.inMemoryLogs.pop();
    }
    if (this.db) {
      try {
        this.db.recordMcpAudit({
          timestamp: entry.timestamp,
          toolName: entry.toolName,
          serverId: entry.serverId ?? 'p2p-decisor',
          caller: entry.caller ?? 'Playground',
          inputHash: entry.inputHash,
          outputHash: entry.outputHash,
          latencyMs: entry.latencyMs ?? 0,
          success: entry.success,
          error: entry.error,
        });
      } catch {
        // Never break tool execution if audit write fails
      }
    }
  }

  async executeTool(
    mcpModule: McpLoadedModule,
    toolName: string,
    args: unknown,
    caller = 'Playground',
  ): Promise<{
    success: boolean;
    result?: unknown;
    error?: string;
    executionTimeMs: number;
    inputHash: string;
    outputHash: string;
    truthfulness: McpToolTruthfulness;
  }> {
    this.loadedModule = mcpModule;
    const start = Date.now();
    const matchedTool = (mcpModule.ALL_MCP_TOOLS ?? []).find((t) => t.name === toolName);
    const truthfulness = resolveToolTruthfulness(toolName, matchedTool?.truthfulness);
    const serverId = this.findPrimaryServerId(toolName);
    const inputHash = computeSha256Hex(args ?? {});

    // Route external federated MCP tools (`ext.<serverId>.<toolName>`) with full SHA-256 audit
    if (mcpFederationClient.isFederatedTool(toolName)) {
      const safeArgs =
        args && typeof args === 'object' && !Array.isArray(args)
          ? (args as Record<string, unknown>)
          : {};
      const fedRes = await mcpFederationClient.callFederatedTool(toolName, safeArgs);
      const elapsed = Date.now() - start;
      const outputHash = computeSha256Hex(fedRes.ok ? fedRes.result : { error: fedRes.error });
      const fedServerId = toolName.split('.')[1] ? `ext:${toolName.split('.')[1]}` : 'ext:federated';
      this.recordAudit({
        timestamp: new Date().toISOString(),
        toolName,
        serverId: fedServerId,
        caller,
        inputHash,
        outputHash,
        latencyMs: elapsed,
        success: fedRes.ok,
        error: fedRes.error,
      });
      return {
        success: fedRes.ok,
        result: fedRes.result,
        error: fedRes.error,
        executionTimeMs: elapsed,
        inputHash,
        outputHash,
        truthfulness: 'LIVE',
      };
    }

    if (!matchedTool) {
      const errorMsg = `Herramienta "${toolName}" no encontrada en el catálogo MCP compilado.`;
      const elapsed = Date.now() - start;
      const outputHash = computeSha256Hex({ error: errorMsg });
      this.recordAudit({
        timestamp: new Date().toISOString(),
        toolName,
        serverId,
        caller,
        inputHash,
        outputHash,
        latencyMs: elapsed,
        success: false,
        error: errorMsg,
      });
      return {
        success: false,
        error: errorMsg,
        executionTimeMs: elapsed,
        inputHash,
        outputHash,
        truthfulness,
      };
    }

    // Lazily ensure real MCP protocol host is connected
    if (!this.hostRunning || !this.client) {
      await this.start(mcpModule);
    }

    try {
      const safeArgs =
        args && typeof args === 'object' && !Array.isArray(args)
          ? (args as Record<string, unknown>)
          : {};

      // Validate input with Zod first so errors match strict schema contract
      const validatedArgs = matchedTool.inputSchema.parse(safeArgs) as Record<string, unknown>;

      let parsedResult: unknown;
      if (this.client) {
        const response = await this.client.callTool({
          name: toolName,
          arguments: validatedArgs,
        });
        const contentItems = Array.isArray(response?.content) ? response.content : [];
        const firstText = contentItems.find(
          (c: unknown) =>
            Boolean(c) && typeof c === 'object' && (c as { type?: string }).type === 'text',
        ) as { text?: string } | undefined;

        if (response?.isError) {
          let errDetail = firstText?.text ?? 'MCP tool returned error';
          try {
            const parsedErr = JSON.parse(errDetail) as { details?: string; message?: string };
            errDetail = parsedErr.details ?? parsedErr.message ?? errDetail;
          } catch {
            // keep raw error text
          }
          throw new Error(errDetail);
        }

        if (firstText?.text !== undefined) {
          try {
            parsedResult = JSON.parse(firstText.text);
          } catch {
            parsedResult = firstText.text;
          }
        } else {
          parsedResult = response;
        }
      } else {
        parsedResult = await Promise.resolve(matchedTool.execute(validatedArgs));
      }

      const elapsed = Date.now() - start;
      const outputHash = computeSha256Hex(parsedResult ?? null);

      this.recordAudit({
        timestamp: new Date().toISOString(),
        toolName,
        serverId,
        caller,
        inputHash,
        outputHash,
        latencyMs: elapsed,
        success: true,
      });

      return {
        success: true,
        result: parsedResult,
        executionTimeMs: elapsed,
        inputHash,
        outputHash,
        truthfulness,
      };
    } catch (err: unknown) {
      const elapsed = Date.now() - start;
      const msg = err instanceof Error ? err.message : String(err);
      const outputHash = computeSha256Hex({ error: msg });

      this.recordAudit({
        timestamp: new Date().toISOString(),
        toolName,
        serverId,
        caller,
        inputHash,
        outputHash,
        latencyMs: elapsed,
        success: false,
        error: msg,
      });

      return {
        success: false,
        error: msg,
        executionTimeMs: elapsed,
        inputHash,
        outputHash,
        truthfulness,
      };
    }
  }

  listToolsWithSchemas(mcpModule: McpLoadedModule | null): McpToolDescriptorDto[] {
    const mod = mcpModule ?? this.loadedModule;
    if (!mod?.ALL_MCP_TOOLS) return [];

    const byServer = mod.MCP_TOOLS_BY_SERVER ?? {};
    const internalTools = mod.ALL_MCP_TOOLS.map((tool) => {
      const serverIds = Object.entries(byServer)
        .filter(([, list]) => list.some((t) => t.name === tool.name))
        .map(([id]) => id);

      return {
        name: tool.name,
        description: tool.description,
        truthfulness: resolveToolTruthfulness(tool.name, tool.truthfulness),
        serverIds: serverIds.length > 0 ? serverIds : ['p2p-decisor'],
        inputSchema: extractJsonSchemaFromZod(tool.inputSchema),
        requiresCredentials: tool.requiresCredentials,
        sourceNote: tool.sourceNote,
      };
    });
    return [...internalTools, ...mcpFederationClient.listFederatedToolDescriptors()];
  }

  async listResources(mcpModule: McpLoadedModule): Promise<McpResourceDto[]> {
    this.loadedModule = mcpModule;
    const raw = mcpModule.ALL_MCP_RESOURCES ?? [];
    return raw.map((r) => ({
      uri: r.uri,
      name: r.name,
      description: r.description,
      mimeType: r.mimeType,
      backing: r.backing ?? (r.uri.includes('crypto') || r.uri.includes('rates') ? 'LIVE' : 'SQLITE'),
    }));
  }

  async readResource(mcpModule: McpLoadedModule, uri: string): Promise<unknown> {
    this.loadedModule = mcpModule;
    if (this.client && this.hostRunning) {
      const res = await this.client.readResource({ uri });
      const first = res.contents?.[0];
      if (first && 'text' in first && typeof first.text === 'string') {
        try {
          return JSON.parse(first.text);
        } catch {
          return first.text;
        }
      }
      return res;
    }
    const found = (mcpModule.ALL_MCP_RESOURCES ?? []).find((r) => r.uri === uri);
    if (!found) {
      throw new Error(`Recurso MCP "${uri}" no encontrado.`);
    }
    return found.read();
  }

  async listPrompts(mcpModule: McpLoadedModule): Promise<McpPromptDto[]> {
    this.loadedModule = mcpModule;
    return (mcpModule.ALL_MCP_PROMPTS ?? []).map((p) => ({
      name: p.name,
      description: p.description,
      content: p.content,
    }));
  }

  async getPrompt(mcpModule: McpLoadedModule, name: string): Promise<McpPromptDto | null> {
    this.loadedModule = mcpModule;
    const found = (mcpModule.ALL_MCP_PROMPTS ?? []).find((p) => p.name === name);
    return found ? { name: found.name, description: found.description, content: found.content } : null;
  }

  getTelemetry(): McpTelemetryDto {
    if (this.db) {
      try {
        return this.db.getMcpTelemetryMetrics();
      } catch {
        // fall through to in-memory telemetry
      }
    }

    const totalCalls = this.inMemoryLogs.length;
    const successCount = this.inMemoryLogs.filter((l) => l.success).length;
    const errorCount = totalCalls - successCount;
    const latencies = this.inMemoryLogs
      .map((l) => l.latencyMs ?? 0)
      .sort((a, b) => a - b);
    const avgLatencyMs =
      totalCalls > 0
        ? Math.round(latencies.reduce((acc, v) => acc + v, 0) / totalCalls)
        : 0;
    const pct = (p: number) =>
      latencies.length > 0
        ? Math.round(latencies[Math.min(latencies.length - 1, Math.floor((latencies.length - 1) * p))] ?? 0)
        : 0;

    const cutoff = Date.now() - 60_000;
    const callsLastMinute = this.inMemoryLogs.filter(
      (l) => Date.parse(l.timestamp) >= cutoff,
    ).length;

    const perServerLatency: Record<string, { avgMs: number; calls: number; errors: number }> = {};
    for (const log of this.inMemoryLogs) {
      const id = log.serverId ?? 'p2p-decisor';
      const entry = perServerLatency[id] ?? { avgMs: 0, calls: 0, errors: 0 };
      const sum = entry.avgMs * entry.calls + (log.latencyMs ?? 0);
      entry.calls += 1;
      entry.avgMs = Math.round(sum / entry.calls);
      if (!log.success) entry.errors += 1;
      perServerLatency[id] = entry;
    }

    return {
      totalCalls,
      successCount,
      errorCount,
      avgLatencyMs,
      p50LatencyMs: pct(0.5),
      p95LatencyMs: pct(0.95),
      callsLastMinute,
      rateLimitPerMinute: 60,
      perServerLatency,
    };
  }

  getRecentAuditLogs(limit = 50): McpAuditLogDto[] {
    if (this.db) {
      try {
        return this.db.listMcpAuditLogs(limit);
      } catch {
        // fallback to memory
      }
    }
    return this.inMemoryLogs.slice(0, limit);
  }

  buildFullStatus(
    mcpModule: McpLoadedModule | null,
    fallbackRegistry: McpServerRuntimeInfo[],
    runtimeDistPath: string,
  ): McpStatusDto {
    const mod = mcpModule ?? this.loadedModule;
    const telemetry = this.getTelemetry();
    const recentAuditLogs = this.getRecentAuditLogs(50);
    const uptimeSeconds = this.hostRunning ? Math.floor((Date.now() - this.startTime) / 1000) : 0;

    const truthfulnessTotals: Record<McpToolTruthfulness, number> = {
      LIVE: 0,
      CALC: 0,
      BRIDGE: 0,
      FAIL_CLOSED: 0,
    };

    let servers: McpServerRuntimeInfo[];
    if (mod?.ALL_MCP_TOOLS && mod?.MCP_TOOLS_BY_SERVER) {
      const toolByName = new Map(mod.ALL_MCP_TOOLS.map((t) => [t.name, t]));
      for (const t of mod.ALL_MCP_TOOLS) {
        const kind = resolveToolTruthfulness(t.name, t.truthfulness);
        truthfulnessTotals[kind] += 1;
      }

      const resourcesList = (mod.ALL_MCP_RESOURCES ?? []).map((r) => ({
        uri: r.uri,
        name: r.name,
      }));

      servers = SERVER_DOMAIN_CATALOG.filter((meta) => Boolean(mod.MCP_TOOLS_BY_SERVER?.[meta.id])).map(
        (meta) => {
          const domainTools = mod.MCP_TOOLS_BY_SERVER?.[meta.id] ?? [];
          const breakdown: Record<McpToolTruthfulness, number> = {
            LIVE: 0,
            CALC: 0,
            BRIDGE: 0,
            FAIL_CLOSED: 0,
          };
          const mappedTools = domainTools.map((dt) => {
            const full = toolByName.get(dt.name);
            const truthfulness = resolveToolTruthfulness(dt.name, full?.truthfulness);
            breakdown[truthfulness] += 1;
            return {
              name: dt.name,
              description: full?.description ?? dt.description,
              truthfulness,
            };
          });

          const perf = telemetry.perServerLatency[meta.id];
          return {
            id: meta.id,
            name: meta.name,
            category: meta.category,
            status: this.hostRunning ? 'ONLINE' : 'STANDBY',
            transport: this.sseRunning ? 'sse' : 'in-memory',
            toolCount: mappedTools.length,
            resourceCount: meta.id === 'p2p-decisor' ? resourcesList.length : 0,
            uptimeSeconds,
            avgLatencyMs: perf?.avgMs ?? 0,
            callsServed: perf?.calls ?? 0,
            errorCount: perf?.errors ?? 0,
            truthfulnessBreakdown: breakdown,
            tools: mappedTools,
            resources: meta.id === 'p2p-decisor' ? resourcesList : [],
          };
        },
      );
    } else {
      servers = fallbackRegistry.map((s) => ({
        ...s,
        status: this.hostRunning ? 'ONLINE' : 'STANDBY',
        uptimeSeconds,
      }));
    }

    const connectors = this.connectorListFn ? this.connectorListFn() : [];

    return {
      servers,
      recentAuditLogs,
      totalCallsServed: telemetry.totalCalls,
      activeTransport: this.sseRunning
        ? `MCP Protocol + SSE :${this.ssePort}`
        : this.hostRunning
          ? 'MCP Protocol (In-Memory JSON-RPC)'
          : 'STANDBY',
      hostRunning: this.hostRunning,
      sseRunning: this.sseRunning,
      ssePort: this.ssePort,
      sseUrl: this.sseRunning ? `http://127.0.0.1:${this.ssePort}/sse` : undefined,
      bridgeTokenConfigured: Boolean(this.bridgeToken),
      runtimeDistPath,
      protocolMode: this.hostRunning ? 'MCP_INMEMORY_PROTOCOL' : 'STANDBY',
      truthfulnessTotals,
      telemetry,
      connectors,
    };
  }

  getConnectors(): McpExternalConnectorDto[] {
    return this.connectorListFn ? this.connectorListFn() : [];
  }

  async toggleConnector(id: string, enabled: boolean): Promise<McpExternalConnectorDto[]> {
    const known = this.getConnectors();
    if (!known.some((c) => c.id === id)) {
      throw new Error(`Conector MCP desconocido: "${id}".`);
    }
    if (this.db) {
      this.db.upsertMcpConnectorState({ id, enabled });
    }
    return this.getConnectors();
  }

  async probeConnector(id: string): Promise<McpConnectorProbeResult> {
    if (!this.connectorProbeFn) {
      return {
        connectorId: id,
        ok: false,
        status: 'OFFLINE',
        latencyMs: 0,
        message: 'Connector probe handler not registered.',
        checkedAt: new Date().toISOString(),
      };
    }
    const result = await this.connectorProbeFn(id);
    if (this.db) {
      const states = this.db.listMcpConnectorStates();
      const enabled = states[id]?.enabled ?? true;
      this.db.upsertMcpConnectorState({
        id,
        enabled,
        lastStatus: result.status,
        lastLatencyMs: result.latencyMs,
        lastMessage: result.message,
        lastCheckedAt: result.checkedAt,
      });
    }
    return result;
  }
}

export const mcpHostManager = new McpHostManager();
