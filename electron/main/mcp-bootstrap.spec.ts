import { describe, it, expect, afterAll } from 'vitest';
import path from 'node:path';
import {
  resolveMcpDistPath,
  getMcpStatus,
  getMcpFullStatus,
  executeMcpToolTest,
  handleMcpLifecycle,
  listMcpToolsWithSchemas,
  shutdownMcpHost,
} from './mcp-bootstrap';

describe('mcp-bootstrap', () => {
  afterAll(async () => {
    await shutdownMcpHost();
  });

  it('resolves mcp bundle path correctly', () => {
    const resolved = resolveMcpDistPath();
    expect(resolved).toBeTruthy();
    expect(resolved.endsWith(path.join('packages', 'mcp-server', 'dist', 'index.js'))).toBe(true);
  });

  it('provides valid initial status', () => {
    const status = getMcpStatus();
    expect(status).toHaveProperty('enabled');
    expect(status).toHaveProperty('started');
    expect(status).toHaveProperty('startTime');
    expect(status).toHaveProperty('totalCalls');
  });

  it('provides full status with registered MCP servers', () => {
    const full = getMcpFullStatus();
    expect(full.servers.length).toBeGreaterThanOrEqual(5);
    const serverIds = full.servers.map((s) => s.id);
    expect(serverIds).toContain('p2p-decisor');
    expect(serverIds).toContain('p2p-aml-forensics');
    expect(serverIds).toContain('p2p-multi-exchange');
    expect(serverIds).toContain('p2p-bank-sentinel');
    expect(serverIds).toContain('p2p-portfolio-risk');
  });

  it('executes calculate_spread over real MCP protocol with SHA-256 64-hex hashes', async () => {
    const res = await executeMcpToolTest('calculate_spread', {
      buyPrice: 800,
      sellPrice: 810,
      exchangeFeePct: 0.1,
    });
    expect(res.success).toBe(true);
    expect(res.executionTimeMs).toBeGreaterThanOrEqual(0);
    expect(res.result).toBeDefined();
    expect(res.inputHash).toMatch(/^[a-f0-9]{64}$/);
    expect(res.outputHash).toMatch(/^[a-f0-9]{64}$/);
    expect(res.truthfulness).toBe('CALC');

    const full = getMcpFullStatus();
    expect(full.hostRunning).toBe(true);
    expect(full.protocolMode).toBe('MCP_INMEMORY_PROTOCOL');
    expect(full.servers.map((s) => s.id)).toContain('p2p-finance-360');
  }, 30000);

  it('extracts JSON schemas and truthfulness metadata for Playground auto-forms', async () => {
    const tools = await listMcpToolsWithSchemas();
    expect(tools.length).toBeGreaterThanOrEqual(59);
    const spread = tools.find((t) => t.name === 'calculate_spread');
    expect(spread?.truthfulness).toBe('CALC');
    const props = (spread?.inputSchema?.['properties'] ?? {}) as Record<string, unknown>;
    expect(props).toHaveProperty('buyPrice');
    expect(props).toHaveProperty('sellPrice');
  }, 30000);

  it('supports real SSE lifecycle toggle on ephemeral port and clean stop', async () => {
    const started = await handleMcpLifecycle('toggle-sse', 0);
    expect(started.sseRunning).toBe(true);
    expect(started.sseUrl).toContain('http://127.0.0.1:');

    const stopped = await handleMcpLifecycle('stop');
    expect(stopped.hostRunning).toBe(false);
    expect(stopped.sseRunning).toBe(false);
  }, 30000);

  it('returns appropriate error when tool is not found', async () => {
    const res = await executeMcpToolTest('non_existent_tool_xyz', {});
    expect(res.success).toBe(false);
    expect(res.error).toContain('no encontrada');
  }, 30000);
});
