import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import type { P2PDatabaseService } from './db/database';
import type {
  McpFederatedServerDto,
  McpFederatedTransport,
  McpHostRuntimesDto,
  McpToolDescriptorDto,
  McpVaultKeyName,
} from '../shared/types';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { isAllowedMcpVaultKey, mcpVaultService } from './mcp-vault';

const SERVER_ID_REGEX = /^[a-z0-9][a-z0-9_-]{1,31}$/;
const ENV_VAR_NAME_REGEX = /^[A-Z][A-Z0-9_]{1,63}$/;
export const MAX_TOOLS_PER_FEDERATED_SERVER = 24;

const ALLOWED_STDIO_COMMANDS = new Set([
  'node',
  'npx',
  'python',
  'python3',
  'uvx',
  'docker',
  'bun',
  'deno',
  'engram',
]);

const FORBIDDEN_ENV_KEYS = new Set([
  'PATH',
  'NODE_OPTIONS',
  'NODE_EXTRA_CA_CERTS',
  'ELECTRON_RUN_AS_NODE',
  'LD_PRELOAD',
  'LD_LIBRARY_PATH',
  'DYLD_INSERT_LIBRARIES',
  'PYTHONPATH',
  'PYTHONSTARTUP',
  'COMSPEC',
  'SHELL',
  'SAFE_MODE',
  'MCP_READ_ONLY',
]);

const BASE_SAFE_ENV_KEYS = [
  'PATH',
  'Path',
  'PATHEXT',
  'SystemRoot',
  'SYSTEMROOT',
  'WINDIR',
  'COMSPEC',
  'TEMP',
  'TMP',
  'HOME',
  'USERPROFILE',
  'HOMEDRIVE',
  'HOMEPATH',
  'APPDATA',
  'LOCALAPPDATA',
  'NODE_ENV',
  'LANG',
  'LC_ALL',
];

const MUTATING_TOOL_NAME_REGEX =
  /(^|[._-])(create|place|cancel|edit|modify|delete|remove|drop|truncate|insert|update|write|withdraw|transfer|deposit|send|post|publish|execute_order|set_leverage|set_margin|close_position)([._-]|$)/i;

interface ConnectedFederatedSession {
  client: Client;
  resolvedTransport: McpFederatedTransport;
  readOnly: boolean;
  tools: Array<{
    namespacedName: string;
    originalName: string;
    description: string;
    inputSchema?: Record<string, unknown>;
  }>;
  connectedAt: string;
}

export interface AddFederatedServerInput {
  id: string;
  name: string;
  transport: McpFederatedTransport;
  command?: string;
  args?: string[];
  url?: string;
  readOnly?: boolean;
  authVaultKey?: McpVaultKeyName;
  envVaultBindings?: Record<string, McpVaultKeyName>;
}

export function isMutatingFederatedToolName(originalName: string): boolean {
  // Normalize camelCase / PascalCase boundaries (e.g. createOrder -> create_Order, setLeverage -> set_Leverage)
  const normalized = originalName
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2');
  return MUTATING_TOOL_NAME_REGEX.test(normalized);
}

/**
 * Builds a minimal, sanitized environment for federated `stdio` MCP subprocesses.
 * Prevents unrelated host or DPAPI secrets hydrated into `process.env` (e.g. Binance SAPI,
 * IMAP, Supabase keys) from leaking to third-party MCP binaries.
 */
export function buildSanitizedStdioEnv(
  readOnly: boolean,
  envVaultBindings?: Record<string, string>,
  secretResolver: (key: McpVaultKeyName) => string | undefined = (k) =>
    mcpVaultService.getSecretPlaintext(k),
): Record<string, string> {
  const sanitized: Record<string, string> = {};
  for (const key of BASE_SAFE_ENV_KEYS) {
    const val = process.env[key];
    if (typeof val === 'string' && val.length > 0) {
      sanitized[key] = val;
    }
  }
  if (envVaultBindings) {
    for (const [envName, vaultKey] of Object.entries(envVaultBindings)) {
      if (
        !ENV_VAR_NAME_REGEX.test(envName) ||
        FORBIDDEN_ENV_KEYS.has(envName.toUpperCase()) ||
        !isAllowedMcpVaultKey(vaultKey)
      ) {
        continue;
      }
      const secret = secretResolver(vaultKey);
      if (secret) {
        sanitized[envName] = secret;
      }
    }
  }
  if (readOnly) {
    sanitized['SAFE_MODE'] = 'true';
    sanitized['MCP_READ_ONLY'] = 'true';
  }
  return sanitized;
}

/**
 * Builds authenticated HTTP headers for remote Streamable HTTP / SSE transports
 * strictly over HTTPS or loopback HTTP.
 */
export function buildFederatedHttpHeaders(
  targetUrl: URL,
  authVaultKey?: string,
  secretResolver: (key: McpVaultKeyName) => string | undefined = (k) =>
    mcpVaultService.getSecretPlaintext(k),
): Record<string, string> {
  if (!authVaultKey || !isAllowedMcpVaultKey(authVaultKey)) {
    return {};
  }
  const host = targetUrl.hostname.toLowerCase();
  const isSafeChannel =
    targetUrl.protocol === 'https:' ||
    (targetUrl.protocol === 'http:' && (host === '127.0.0.1' || host === 'localhost'));
  if (!isSafeChannel) {
    return {};
  }
  const secret = secretResolver(authVaultKey);
  if (!secret) {
    return {};
  }
  if (authVaultKey === 'COINGECKO_API_KEY') {
    return { 'x-cg-pro-api-key': secret };
  }
  if (authVaultKey === 'NOTION_API_TOKEN') {
    return {
      Authorization: `Bearer ${secret}`,
      'Notion-Version': '2022-06-28',
    };
  }
  return { Authorization: `Bearer ${secret}` };
}

export function validateFederatedServerInput(input: AddFederatedServerInput): string | null {
  if (!input || typeof input !== 'object') return 'Configuración de servidor inválida.';
  if (!SERVER_ID_REGEX.test(input.id)) {
    return 'ID inválido: usa 2-32 caracteres en minúsculas (a-z, 0-9, -, _).';
  }
  if (!input.name || input.name.trim().length < 2 || input.name.trim().length > 80) {
    return 'Nombre inválido (2-80 caracteres).';
  }
  if (
    input.transport !== 'stdio' &&
    input.transport !== 'sse' &&
    input.transport !== 'streamable-http'
  ) {
    return 'Transporte no soportado (solo stdio, streamable-http o sse).';
  }

  if (input.authVaultKey !== undefined && input.authVaultKey !== ('' as unknown)) {
    if (!isAllowedMcpVaultKey(input.authVaultKey)) {
      return `Clave de bóveda authVaultKey no permitida: "${String(input.authVaultKey)}".`;
    }
  }

  if (input.envVaultBindings !== undefined) {
    if (
      !input.envVaultBindings ||
      typeof input.envVaultBindings !== 'object' ||
      Array.isArray(input.envVaultBindings)
    ) {
      return 'envVaultBindings inválido.';
    }
    const entries = Object.entries(input.envVaultBindings);
    if (entries.length > 10) {
      return 'Máximo 10 variables envVaultBindings por servidor federado.';
    }
    for (const [envName, vaultKey] of entries) {
      if (!ENV_VAR_NAME_REGEX.test(envName)) {
        return `Nombre de variable de entorno inválido: "${envName}".`;
      }
      if (FORBIDDEN_ENV_KEYS.has(envName.toUpperCase())) {
        return `Variable de entorno restringida por seguridad: "${envName}".`;
      }
      if (!isAllowedMcpVaultKey(vaultKey)) {
        return `Clave de bóveda DPAPI no permitida para "${envName}": "${String(vaultKey)}".`;
      }
    }
  }

  if (input.transport === 'stdio') {
    const cmd = (input.command ?? '').trim();
    if (!cmd) return 'Comando requerido para transporte stdio.';
    if (/[/\\:\s]/.test(cmd)) {
      return `Comando "${cmd}" rechazado: debe ser un binario bare sin rutas ni espacios.`;
    }
    if (!ALLOWED_STDIO_COMMANDS.has(cmd.toLowerCase())) {
      return `Comando "${cmd}" no permitido por política de seguridad. Permitidos: ${[...ALLOWED_STDIO_COMMANDS].join(', ')}.`;
    }
    // Strict subcommand fence for `engram`: ONLY exact `engram mcp [...]` with no `..` traversal
    if (cmd.toLowerCase() === 'engram') {
      const firstArg = input.args?.[0];
      if (firstArg !== 'mcp') {
        return 'El binario "engram" en federación solo permite el subcomando exacto "mcp" (ej. engram mcp --tools=agent).';
      }
      if (input.args?.some((a) => a.includes('..'))) {
        return 'Los argumentos de "engram mcp" no pueden contener traversal de directorios ("..").';
      }
    }
    if (input.args && (!Array.isArray(input.args) || input.args.length > 20)) {
      return 'Lista de argumentos inválida (máximo 20).';
    }
    if (input.args?.some((a) => typeof a !== 'string' || /[;&|`$<>\r\n\0%^]/.test(a))) {
      return 'Los argumentos contienen metacaracteres de shell prohibidos.';
    }
  }

  if (input.transport === 'sse' || input.transport === 'streamable-http') {
    const rawUrl = (input.url ?? '').trim();
    if (!rawUrl) return 'URL requerida para transporte HTTP/SSE.';
    try {
      const parsed = new URL(rawUrl);
      if (parsed.username || parsed.password) {
        return 'Credenciales embebidas en URL remota no permitidas.';
      }
      const host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
      const isLoopback = host === '127.0.0.1' || host === 'localhost';
      if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
        return 'El transporte remoto requiere HTTPS (o HTTP estrictamente en localhost/127.0.0.1).';
      }
      // Block cloud metadata / link-local / unspecified / IPv6-mapped metadata IPs (anti-SSRF)
      if (
        host === '0.0.0.0' ||
        host === '[::]' ||
        host.startsWith('169.254.') ||
        host === 'metadata.google.internal' ||
        host === 'metadata.goog' ||
        host.startsWith('[::ffff:a9fe:') ||
        host.startsWith('[::ffff:169.254.') ||
        /^\[fe[89ab][0-9a-f]:/.test(host) ||
        host === '[fd00:ec2::254]'
      ) {
        return 'Dirección de metadatos o link-local bloqueada (anti-SSRF).';
      }
    } catch {
      return 'URL remota malformada.';
    }
  }

  return null;
}

let cachedRuntimes: { value: McpHostRuntimesDto; expiresAt: number } | null = null;

function isBinaryOnPath(bin: string): boolean {
  const probeCmd = process.platform === 'win32' ? 'where.exe' : 'which';
  try {
    execFileSync(probeCmd, [bin], { stdio: 'ignore', timeout: 1500 });
    return true;
  } catch {
    return false;
  }
}

export function detectHostRuntimes(forceRefresh = false): McpHostRuntimesDto {
  const now = Date.now();
  if (!forceRefresh && cachedRuntimes && now < cachedRuntimes.expiresAt) {
    return cachedRuntimes.value;
  }
  const value: McpHostRuntimesDto = {
    npx: isBinaryOnPath('npx'),
    uvx: isBinaryOnPath('uvx'),
    python: isBinaryOnPath('python') || isBinaryOnPath('python3'),
    deno: isBinaryOnPath('deno'),
    engram: isBinaryOnPath('engram'),
  };
  cachedRuntimes = { value, expiresAt: now + 60_000 };
  return value;
}

function sha256Hex(payload: unknown): string {
  try {
    return crypto.createHash('sha256').update(JSON.stringify(payload ?? null)).digest('hex');
  } catch {
    return crypto.createHash('sha256').update(String(payload)).digest('hex');
  }
}

export class McpFederationClient {
  private db: P2PDatabaseService | null = null;
  private readonly sessions = new Map<string, ConnectedFederatedSession>();
  private readonly lastErrors = new Map<string, string>();

  attachDatabase(db: P2PDatabaseService): void {
    this.db = db;
  }

  listServers(): McpFederatedServerDto[] {
    const rows = this.db ? this.db.listMcpFederatedServers() : [];
    return rows.map((row) => {
      const active = this.sessions.get(row.id);
      const lastError = this.lastErrors.get(row.id);
      return {
        id: row.id,
        name: row.name,
        transport: row.transport,
        resolvedTransport: active?.resolvedTransport,
        command: row.command,
        args: row.args,
        url: row.url,
        readOnly: row.readOnly,
        authVaultKey: row.authVaultKey as McpVaultKeyName | undefined,
        envVaultBindings: row.envVaultBindings as Record<string, McpVaultKeyName>,
        enabled: row.enabled,
        status: active ? 'CONNECTED' : lastError ? 'ERROR' : 'DISCONNECTED',
        toolCount: active ? active.tools.length : 0,
        tools: active
          ? active.tools.map((t) => ({
              namespacedName: t.namespacedName,
              originalName: t.originalName,
              description: t.description,
            }))
          : [],
        lastError,
        lastConnectedAt: active?.connectedAt,
      };
    });
  }

  addServer(input: AddFederatedServerInput): { ok: boolean; error?: string } {
    const err = validateFederatedServerInput(input);
    if (err) return { ok: false, error: err };
    if (!this.db) return { ok: false, error: 'SQLite no adjunto a McpFederationClient.' };

    this.db.upsertMcpFederatedServer({
      id: input.id.trim(),
      name: input.name.trim(),
      transport: input.transport,
      command: input.command?.trim(),
      args: input.args ?? [],
      url: input.url?.trim(),
      readOnly: input.readOnly !== false,
      authVaultKey: input.authVaultKey,
      envVaultBindings: input.envVaultBindings ?? {},
      enabled: true,
    });
    this.lastErrors.delete(input.id.trim());
    return { ok: true };
  }

  async removeServer(id: string): Promise<{ ok: boolean }> {
    await this.disconnectServer(id);
    if (this.db) {
      this.db.deleteMcpFederatedServer(id);
    }
    this.lastErrors.delete(id);
    return { ok: true };
  }

  async connectServer(id: string): Promise<{ ok: boolean; error?: string }> {
    if (!this.db) return { ok: false, error: 'SQLite no adjunto.' };
    const cfg = this.db.listMcpFederatedServers().find((s) => s.id === id);
    if (!cfg) return { ok: false, error: `Servidor federado "${id}" no encontrado.` };

    const validationErr = validateFederatedServerInput({
      ...cfg,
      authVaultKey: cfg.authVaultKey as McpVaultKeyName | undefined,
      envVaultBindings: cfg.envVaultBindings as Record<string, McpVaultKeyName>,
    });
    if (validationErr) return { ok: false, error: validationErr };

    await this.disconnectServer(id);

    try {
      let client = new Client(
        { name: `p2p-federation-${id}`, version: '2.1.0' },
        { capabilities: {} },
      );
      let resolvedTransport: McpFederatedTransport = cfg.transport;

      if (cfg.transport === 'stdio') {
        const sanitizedEnv = buildSanitizedStdioEnv(cfg.readOnly, cfg.envVaultBindings);
        const transport = new StdioClientTransport({
          command: cfg.command!,
          args: cfg.args,
          env: sanitizedEnv,
        });
        await client.connect(transport);
      } else if (cfg.transport === 'streamable-http') {
        const targetUrl = new URL(cfg.url!);
        const headers = buildFederatedHttpHeaders(targetUrl, cfg.authVaultKey);
        const requestInit = Object.keys(headers).length > 0 ? { headers } : undefined;
        try {
          const transport = new StreamableHTTPClientTransport(targetUrl, { requestInit });
          await client.connect(transport);
          resolvedTransport = 'streamable-http';
        } catch {
          // Graceful fallback to legacy SSE transport on older hosted MCP servers
          client = new Client(
            { name: `p2p-federation-${id}`, version: '2.1.0' },
            { capabilities: {} },
          );
          const sseTransport = new SSEClientTransport(targetUrl, { requestInit });
          await client.connect(sseTransport);
          resolvedTransport = 'sse';
        }
      } else {
        const targetUrl = new URL(cfg.url!);
        const headers = buildFederatedHttpHeaders(targetUrl, cfg.authVaultKey);
        const requestInit = Object.keys(headers).length > 0 ? { headers } : undefined;
        const transport = new SSEClientTransport(targetUrl, { requestInit });
        await client.connect(transport);
        resolvedTransport = 'sse';
      }

      const listed = await client.listTools();
      const rawTools = listed.tools ?? [];
      // Under readOnly policy, exclude obviously mutating tools from declaration surface & cap count
      const filteredTools = cfg.readOnly
        ? rawTools.filter((t) => !isMutatingFederatedToolName(t.name))
        : rawTools;
      const cappedTools = filteredTools.slice(0, MAX_TOOLS_PER_FEDERATED_SERVER);

      const tools = cappedTools.map((t) => ({
        namespacedName: `ext.${id}.${t.name}`,
        originalName: t.name,
        description: t.description ?? `Tool externa de ${cfg.name}`,
        inputSchema: (t.inputSchema as Record<string, unknown> | undefined) ?? {
          type: 'object',
          properties: {},
          required: [],
        },
      }));

      this.sessions.set(id, {
        client,
        resolvedTransport,
        readOnly: cfg.readOnly,
        tools,
        connectedAt: new Date().toISOString(),
      });
      this.lastErrors.delete(id);
      return { ok: true };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.lastErrors.set(id, msg);
      return { ok: false, error: msg };
    }
  }

  async disconnectServer(id: string): Promise<void> {
    const active = this.sessions.get(id);
    this.sessions.delete(id);
    if (active) {
      await active.client.close().catch(() => undefined);
    }
  }

  async disconnectAll(): Promise<void> {
    for (const id of [...this.sessions.keys()]) {
      await this.disconnectServer(id);
    }
  }

  listFederatedToolDescriptors(): McpToolDescriptorDto[] {
    const out: McpToolDescriptorDto[] = [];
    for (const [serverId, session] of this.sessions.entries()) {
      for (const t of session.tools) {
        out.push({
          name: t.namespacedName,
          description: t.description,
          truthfulness: 'LIVE',
          serverIds: [`ext:${serverId}`],
          inputSchema: t.inputSchema,
          sourceNote: `Servidor MCP Federado (${serverId} · ${session.resolvedTransport}${session.readOnly ? ' · READ-ONLY' : ''})`,
        });
      }
    }
    return out;
  }

  isFederatedTool(toolName: string): boolean {
    return toolName.startsWith('ext.');
  }

  async callFederatedTool(
    namespacedName: string,
    args: Record<string, unknown>,
    directAuditCaller?: string,
  ): Promise<{ ok: boolean; result?: unknown; error?: string }> {
    const startedAt = Date.now();
    const recordDirectAudit = (
      serverId: string,
      ok: boolean,
      resultOrError: unknown,
    ): void => {
      if (!directAuditCaller || !this.db) return;
      try {
        this.db.recordMcpAudit({
          timestamp: new Date().toISOString(),
          toolName: namespacedName,
          serverId: `ext:${serverId}`,
          caller: directAuditCaller,
          inputHash: sha256Hex(args),
          outputHash: sha256Hex(resultOrError),
          latencyMs: Math.max(1, Date.now() - startedAt),
          success: ok,
          error: ok ? undefined : String(resultOrError),
        });
      } catch {
        // Non-fatal on minimal DB mocks
      }
    };

    const match = /^ext\.([a-z0-9_-]+)\.(.+)$/.exec(namespacedName);
    if (!match) {
      return { ok: false, error: `Nombre de tool federada inválido: "${namespacedName}".` };
    }
    const [, serverId, originalName] = match;
    const session = this.sessions.get(serverId);
    if (!session) {
      return {
        ok: false,
        error: `Servidor MCP federado "${serverId}" no está conectado.`,
      };
    }

    if (session.readOnly && isMutatingFederatedToolName(originalName)) {
      const blockedMsg = `READ_ONLY_POLICY_BLOCKED: La herramienta mutadora "${originalName}" está bloqueada en el servidor "${serverId}" (modo READ-ONLY activo).`;
      recordDirectAudit(serverId, false, blockedMsg);
      return { ok: false, error: blockedMsg };
    }

    if (!session.tools.some((t) => t.originalName === originalName)) {
      const unknownMsg = `FEDERATED_TOOL_NOT_ALLOWED: La herramienta "${originalName}" no está habilitada en el catálogo activo del servidor "${serverId}".`;
      recordDirectAudit(serverId, false, unknownMsg);
      return { ok: false, error: unknownMsg };
    }

    try {
      const response = await session.client.callTool({
        name: originalName,
        arguments: args,
      });
      const contentItems = Array.isArray(response?.content) ? response.content : [];
      const firstText = contentItems.find(
        (c: unknown) =>
          Boolean(c) && typeof c === 'object' && (c as { type?: string }).type === 'text',
      ) as { text?: string } | undefined;

      if (response?.isError) {
        const errMsg = firstText?.text ?? 'Error ejecutando tool MCP federada.';
        recordDirectAudit(serverId, false, errMsg);
        return { ok: false, error: errMsg };
      }
      if (firstText?.text !== undefined) {
        let parsedVal: unknown = firstText.text;
        try {
          parsedVal = JSON.parse(firstText.text);
        } catch {
          parsedVal = firstText.text;
        }
        recordDirectAudit(serverId, true, parsedVal);
        return { ok: true, result: parsedVal };
      }
      recordDirectAudit(serverId, true, response);
      return { ok: true, result: response };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      recordDirectAudit(serverId, false, msg);
      return { ok: false, error: msg };
    }
  }
}

export const mcpFederationClient = new McpFederationClient();
