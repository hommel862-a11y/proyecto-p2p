import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, it, expect, afterEach } from 'vitest';
import {
  buildFederatedHttpHeaders,
  buildSanitizedStdioEnv,
  isMutatingFederatedToolName,
  McpFederationClient,
  validateFederatedServerInput,
} from './mcp-federation';
import { P2PDatabaseService } from './db/database';
import { resolveDynamicToolAllowlist } from './ai-core/tool-router';

const tempDirs: string[] = [];

function makeTempDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p2p-mcp-fed-'));
  tempDirs.push(dir);
  return path.join(dir, 'test.sqlite');
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore Windows sqlite handle release lag
    }
  }
});

describe('Enterprise MCP Federation Gateway (mcp-federation.ts)', () => {
  it('validates streamable-http presets (CoinGecko, FRED) and blocks SSRF / forbidden env keys', () => {
    expect(
      validateFederatedServerInput({
        id: 'coingecko',
        name: 'CoinGecko Official MCP',
        transport: 'streamable-http',
        url: 'https://mcp.api.coingecko.com/mcp',
        readOnly: true,
        authVaultKey: 'COINGECKO_API_KEY',
      }),
    ).toBeNull();

    expect(
      validateFederatedServerInput({
        id: 'fred',
        name: 'FRED St. Louis Fed',
        transport: 'streamable-http',
        url: 'https://mcp.stlouisfed.org',
        readOnly: true,
      }),
    ).toBeNull();

    expect(
      validateFederatedServerInput({
        id: 'ssrf_bad',
        name: 'Cloud Metadata',
        transport: 'streamable-http',
        url: 'http://169.254.169.254/latest/meta-data',
      }),
    ).toMatch(/HTTPS|SSRF/i);

    expect(
      validateFederatedServerInput({
        id: 'plain_http',
        name: 'Insecure Remote',
        transport: 'streamable-http',
        url: 'http://example.com/mcp',
      }),
    ).toMatch(/HTTPS/i);

    expect(
      validateFederatedServerInput({
        id: 'env_bad',
        name: 'Bad Env Binding',
        transport: 'stdio',
        command: 'npx',
        args: ['-y', 'ccxt-mcp'],
        envVaultBindings: { NODE_OPTIONS: 'COINGECKO_API_KEY' },
      }),
    ).toMatch(/restringida/i);
  });

  it('builds sanitized stdio env without leaking unrelated host secrets and enforces SAFE_MODE', () => {
    const prevSecret = process.env['SUPABASE_SERVICE_ROLE_KEY'];
    process.env['SUPABASE_SERVICE_ROLE_KEY'] = 'SHOULD_NEVER_LEAK';
    try {
      const env = buildSanitizedStdioEnv(
        true,
        { COINGECKO_PRO_API_KEY: 'COINGECKO_API_KEY' },
        (k) => (k === 'COINGECKO_API_KEY' ? 'cg-secret-123' : undefined),
      );
      expect(env['SAFE_MODE']).toBe('true');
      expect(env['MCP_READ_ONLY']).toBe('true');
      expect(env['COINGECKO_PRO_API_KEY']).toBe('cg-secret-123');
      expect(env['SUPABASE_SERVICE_ROLE_KEY']).toBeUndefined();
    } finally {
      if (prevSecret === undefined) delete process.env['SUPABASE_SERVICE_ROLE_KEY'];
      else process.env['SUPABASE_SERVICE_ROLE_KEY'] = prevSecret;
    }
  });

  it('builds authenticated HTTP headers over HTTPS/loopback and refuses plain remote HTTP', () => {
    const cgHeaders = buildFederatedHttpHeaders(
      new URL('https://mcp.api.coingecko.com/mcp'),
      'COINGECKO_API_KEY',
      () => 'cg-pro-key',
    );
    expect(cgHeaders).toEqual({ 'x-cg-pro-api-key': 'cg-pro-key' });

    const bearerHeaders = buildFederatedHttpHeaders(
      new URL('https://mcp.example.com/mcp'),
      'TAVILY_API_KEY',
      () => 'tvly-key',
    );
    expect(bearerHeaders).toEqual({ Authorization: 'Bearer tvly-key' });

    const insecureHeaders = buildFederatedHttpHeaders(
      new URL('http://evil.example.com/mcp'),
      'TAVILY_API_KEY',
      () => 'tvly-key',
    );
    expect(insecureHeaders).toEqual({});
  });

  it('blocks mutating tool names (snake_case and camelCase) under readOnly policy while allowing read/analytics/WASM tools', () => {
    expect(isMutatingFederatedToolName('create_order')).toBe(true);
    expect(isMutatingFederatedToolName('cancel_order')).toBe(true);
    expect(isMutatingFederatedToolName('withdraw')).toBe(true);
    expect(isMutatingFederatedToolName('transfer_funds')).toBe(true);
    expect(isMutatingFederatedToolName('set_leverage')).toBe(true);
    expect(isMutatingFederatedToolName('drop_table')).toBe(true);
    // camelCase CCXT / JS MCP mutations
    expect(isMutatingFederatedToolName('createOrder')).toBe(true);
    expect(isMutatingFederatedToolName('createMarketOrder')).toBe(true);
    expect(isMutatingFederatedToolName('cancelOrder')).toBe(true);
    expect(isMutatingFederatedToolName('editOrder')).toBe(true);
    expect(isMutatingFederatedToolName('setLeverage')).toBe(true);
    expect(isMutatingFederatedToolName('closePosition')).toBe(true);
    expect(isMutatingFederatedToolName('transferFunds')).toBe(true);

    expect(isMutatingFederatedToolName('fetch_order_book')).toBe(false);
    expect(isMutatingFederatedToolName('fetchOrderBook')).toBe(false);
    expect(isMutatingFederatedToolName('fetch_ticker')).toBe(false);
    expect(isMutatingFederatedToolName('get_coin_price')).toBe(false);
    expect(isMutatingFederatedToolName('convert_document')).toBe(false);
    expect(isMutatingFederatedToolName('query')).toBe(false);
    expect(isMutatingFederatedToolName('run_python_code')).toBe(false);
  });

  it('migrates legacy SQLite mcp_federated_servers table transparently and persists streamable-http + readOnly', () => {
    const dbPath = makeTempDbPath();
    // Seed a legacy schema with the old CHECK (transport IN ('stdio', 'sse')) constraint
    const raw = new DatabaseSync(dbPath);
    raw.exec(`
      CREATE TABLE mcp_federated_servers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        transport TEXT NOT NULL CHECK (transport IN ('stdio', 'sse')),
        command TEXT,
        args_json TEXT NOT NULL DEFAULT '[]',
        url TEXT,
        enabled INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      INSERT INTO mcp_federated_servers (id, name, transport, command, args_json, url, enabled, created_at, updated_at)
      VALUES ('engram', 'Engram Legacy', 'stdio', 'engram', '["mcp","--tools=agent"]', NULL, 1, 1000, 1000);
    `);
    raw.close();

    const db = new P2PDatabaseService(dbPath);
    try {
      const client = new McpFederationClient();
      client.attachDatabase(db);

      const added = client.addServer({
        id: 'fred',
        name: 'FRED Official Fed',
        transport: 'streamable-http',
        url: 'https://mcp.stlouisfed.org',
        readOnly: true,
      });
      expect(added.ok).toBe(true);

      const servers = client.listServers();
      expect(servers.map((s) => s.id)).toEqual(['engram', 'fred']);
      const fred = servers.find((s) => s.id === 'fred');
      expect(fred?.transport).toBe('streamable-http');
      expect(fred?.readOnly).toBe(true);
    } finally {
      db.close();
    }
  });

  it('routes the 6 institutional federated namespaces by domain in tool-router.ts', () => {
    const catalog = [
      'calculate_spread',
      'ext.ccxt.fetch_order_book',
      'ext.coingecko.get_simple_price',
      'ext.fred.get_series',
      'ext.docling.convert_document',
      'ext.duckdb.query',
      'ext.run_python.run_python_code',
      'ext.engram.mem_search',
    ];

    const spotSet = resolveDynamicToolAllowlist(
      'Compara orderbook spot en OKX con Binance P2P para cobertura delta',
      catalog,
    );
    expect(spotSet.has('ext.ccxt.fetch_order_book')).toBe(true);
    expect(spotSet.has('ext.engram.mem_search')).toBe(true);
    expect(spotSet.has('ext.docling.convert_document')).toBe(false);

    const macroSet = resolveDynamicToolAllowlist(
      'Revisa tasas de la Reserva Federal DXY en FRED y depeg USDT en CoinGecko',
      catalog,
    );
    expect(macroSet.has('ext.fred.get_series')).toBe(true);
    expect(macroSet.has('ext.coingecko.get_simple_price')).toBe(true);

    const docSet = resolveDynamicToolAllowlist(
      'Extrae la tabla del PDF de estado de cuenta bancario y haz analítica OLAP FIFO en DuckDB con script Python',
      catalog,
    );
    expect(docSet.has('ext.docling.convert_document')).toBe(true);
    expect(docSet.has('ext.duckdb.query')).toBe(true);
    expect(docSet.has('ext.run_python.run_python_code')).toBe(true);
  });
});
