import type { P2PDatabaseService } from './db/database';
import type { McpFederatedServerDto, McpToolDescriptorDto } from '../shared/types';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';

const SERVER_ID_REGEX = /^[a-z0-9][a-z0-9_-]{1,31}$/;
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

interface ConnectedFederatedSession {
  client: Client;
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
  transport: 'stdio' | 'sse';
  command?: string;
  args?: string[];
  url?: string;
}

export function validateFederatedServerInput(input: AddFederatedServerInput): string | null {
  if (!input || typeof input !== 'object') return 'Configuración de servidor inválida.';
  if (!SERVER_ID_REGEX.test(input.id)) {
    return 'ID inválido: usa 2-32 caracteres en minúsculas (a-z, 0-9, -, _).';
  }
  if (!input.name || input.name.trim().length < 2 || input.name.trim().length > 80) {
    return 'Nombre inválido (2-80 caracteres).';
  }
  if (input.transport !== 'stdio' && input.transport !== 'sse') {
    return 'Transporte no soportado (solo stdio o sse).';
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

  if (input.transport === 'sse') {
    const rawUrl = (input.url ?? '').trim();
    if (!rawUrl) return 'URL requerida para transporte SSE.';
    try {
      const parsed = new URL(rawUrl);
      if (parsed.username || parsed.password) {
        return 'Credenciales embebidas en URL SSE no permitidas.';
      }
      const host = parsed.hostname.toLowerCase();
      const isLoopback = host === '127.0.0.1' || host === 'localhost';
      if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
        return 'SSE requiere HTTPS (o HTTP estrictamente en localhost/127.0.0.1).';
      }
      // Block cloud metadata / link-local / unspecified / IPv6-mapped metadata IPs (anti-SSRF)
      if (
        host === '0.0.0.0' ||
        host.startsWith('169.254.') ||
        host === 'metadata.google.internal' ||
        host === 'metadata.goog' ||
        host.startsWith('[::ffff:a9fe:') ||
        host.startsWith('[::ffff:169.254.') ||
        host.startsWith('[fe80:') ||
        host === '[fd00:ec2::254]'
      ) {
        return 'Dirección de metadatos o link-local bloqueada (anti-SSRF).';
      }
    } catch {
      return 'URL SSE malformada.';
    }
  }

  return null;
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
        command: row.command,
        args: row.args,
        url: row.url,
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

    const validationErr = validateFederatedServerInput(cfg);
    if (validationErr) return { ok: false, error: validationErr };

    await this.disconnectServer(id);

    try {
      const client = new Client(
        { name: `p2p-federation-${id}`, version: '2.0.0' },
        { capabilities: {} },
      );

      if (cfg.transport === 'stdio') {
        const transport = new StdioClientTransport({
          command: cfg.command!,
          args: cfg.args,
        });
        await client.connect(transport);
      } else {
        const transport = new SSEClientTransport(new URL(cfg.url!));
        await client.connect(transport);
      }

      const listed = await client.listTools();
      const tools = (listed.tools ?? []).map((t) => ({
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
          sourceNote: `Servidor MCP Federado (${serverId})`,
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
  ): Promise<{ ok: boolean; result?: unknown; error?: string }> {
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
        return { ok: false, error: firstText?.text ?? 'Error ejecutando tool MCP federada.' };
      }
      if (firstText?.text !== undefined) {
        try {
          return { ok: true, result: JSON.parse(firstText.text) };
        } catch {
          return { ok: true, result: firstText.text };
        }
      }
      return { ok: true, result: response };
    } catch (err: unknown) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
}

export const mcpFederationClient = new McpFederationClient();
