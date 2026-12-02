import { describe, it, expect, afterEach } from 'vitest';
import { createMcpSseHttpServer, MCP_TOOLS_BY_SERVER, type McpSseHttpServerHandle } from './index.js';

describe('MCP SSE Transport & Bridge Security', () => {
  let handle: McpSseHttpServerHandle | null = null;

  afterEach(async () => {
    if (handle) {
      await handle.closeAll();
      handle = null;
    }
  });

  async function startServer(bridgeToken?: string): Promise<string> {
    handle = createMcpSseHttpServer({ bridgeToken });
    await new Promise<void>((resolve) => {
      handle!.httpServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = handle.httpServer.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    return `http://127.0.0.1:${port}`;
  }

  it('serves /health with real counts and auth flag', async () => {
    const baseUrl = await startServer('secret-bridge-token-123');
    const res = await fetch(`${baseUrl}/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body['status']).toBe('ok');
    expect(body['authRequired']).toBe(true);
    expect(Number(body['toolsCount'])).toBeGreaterThanOrEqual(59);
    expect(body['activeSseSessions']).toBe(0);
  });

  it('rejects /sse and /messages with 401 when X-P2P-Bridge-Token is missing or invalid', async () => {
    const baseUrl = await startServer('secret-bridge-token-123');

    const sseNoToken = await fetch(`${baseUrl}/sse`);
    expect(sseNoToken.status).toBe(401);

    const msgBadToken = await fetch(`${baseUrl}/messages?sessionId=abc`, {
      method: 'POST',
      headers: { 'X-P2P-Bridge-Token': 'wrong-token' },
    });
    expect(msgBadToken.status).toBe(401);
  });

  it('validates sessionId on POST /messages with 400 (missing) and 404 (unknown)', async () => {
    const token = 'valid-token-456';
    const baseUrl = await startServer(token);

    const missing = await fetch(`${baseUrl}/messages`, {
      method: 'POST',
      headers: { 'X-P2P-Bridge-Token': token },
    });
    expect(missing.status).toBe(400);

    const unknown = await fetch(`${baseUrl}/messages?sessionId=does-not-exist`, {
      method: 'POST',
      headers: { 'X-P2P-Bridge-Token': token },
    });
    expect(unknown.status).toBe(404);
  });

  it('rejects spoofed localhost prefix origins in CORS header while allowing exact loopback', async () => {
    const baseUrl = await startServer('secret-bridge-token-123');

    const spoofed = await fetch(`${baseUrl}/health`, {
      headers: { Origin: 'http://localhost.evil.com' },
    });
    expect(spoofed.headers.get('access-control-allow-origin')).toBeNull();

    const legit = await fetch(`${baseUrl}/health`, {
      headers: { Origin: 'http://127.0.0.1:4200' },
    });
    expect(legit.headers.get('access-control-allow-origin')).toBe('http://127.0.0.1:4200');
  });

  it('registers p2p-arbitrage-engine and p2p-finance-360 in MCP_TOOLS_BY_SERVER', () => {
    expect(MCP_TOOLS_BY_SERVER['p2p-arbitrage-engine']?.length).toBeGreaterThan(0);
    expect(MCP_TOOLS_BY_SERVER['p2p-finance-360']?.length).toBe(6);
  });
});
