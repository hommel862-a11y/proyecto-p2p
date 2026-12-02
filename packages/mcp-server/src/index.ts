/**
 * P2P Decisor — MCP Server Entry Point
 * Conecta createP2PMcpServer() con transporte stdio (por defecto) + SSE opcional
 * con sesiones independientes por cliente, POST /messages y protección X-P2P-Bridge-Token.
 */

import crypto from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createP2PMcpServer } from './server.js';
import { ALL_MCP_TOOLS, MCP_TOOLS_BY_SERVER } from './tools/index.js';
import { ALL_MCP_RESOURCES } from './resources/index.js';
import { ALL_MCP_PROMPTS } from './prompts/index.js';
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

const SSE_PORT = Number(process.env.MCP_SSE_PORT ?? 51858);
const ENABLE_SSE = process.env.MCP_ENABLE_SSE === 'true';

export interface McpSseHttpServerOptions {
  serverId?: string;
  bridgeToken?: string;
}

export interface McpSseHttpServerHandle {
  httpServer: Server;
  getActiveSessionCount: () => number;
  closeAll: () => Promise<void>;
}

function isOriginAllowed(origin: string | undefined): string | null {
  if (!origin) return null;
  try {
    const parsed = new URL(origin);
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
    ) {
      return origin;
    }
  } catch {
    return null;
  }
  return null;
}

function verifyBridgeToken(req: IncomingMessage, expectedToken?: string): boolean {
  if (!expectedToken) return true;
  const headerToken = req.headers['x-p2p-bridge-token'];
  const provided = Array.isArray(headerToken) ? headerToken[0] : headerToken;
  if (!provided || typeof provided !== 'string') return false;
  const expectedBuf = Buffer.from(expectedToken, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

/**
 * Creates a compliant MCP SSE HTTP server with per-session McpServer instances,
 * full `GET /sse` + `POST /messages?sessionId=...` handling, and optional fail-closed
 * `X-P2P-Bridge-Token` authentication.
 */
export function createMcpSseHttpServer(
  options: McpSseHttpServerOptions = {},
): McpSseHttpServerHandle {
  const { serverId, bridgeToken } = options;
  const sessions = new Map<string, { server: McpServer; transport: SSEServerTransport }>();

  const httpServer = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const allowedOrigin = isOriginAllowed(req.headers.origin);
      if (allowedOrigin) {
        res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
        res.setHeader('Vary', 'Origin');
      }
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-P2P-Bridge-Token');

      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      const parsedUrl = new URL(req.url ?? '/', 'http://127.0.0.1');

      if (parsedUrl.pathname === '/health' && req.method === 'GET') {
        const selectedTools = serverId ? (MCP_TOOLS_BY_SERVER[serverId] ?? ALL_MCP_TOOLS) : ALL_MCP_TOOLS;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            status: 'ok',
            server: serverId ?? 'p2p-decisor',
            version: '2.0.0',
            activeSseSessions: sessions.size,
            toolsCount: selectedTools.length,
            resourcesCount: ALL_MCP_RESOURCES.length,
            promptsCount: ALL_MCP_PROMPTS.length,
            authRequired: Boolean(bridgeToken),
          }),
        );
        return;
      }

      if (!verifyBridgeToken(req, bridgeToken)) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'UNAUTHORIZED', message: 'Invalid or missing X-P2P-Bridge-Token' }));
        return;
      }

      if (parsedUrl.pathname === '/sse' && req.method === 'GET') {
        const sessionServer = createP2PMcpServer({ serverId });
        const transport = new SSEServerTransport('/messages', res);
        const sessionId = transport.sessionId;
        sessions.set(sessionId, { server: sessionServer, transport });

        res.on('close', () => {
          const active = sessions.get(sessionId);
          sessions.delete(sessionId);
          if (active) {
            void active.server.close().catch(() => undefined);
          }
        });

        await sessionServer.connect(transport);
        return;
      }

      if (parsedUrl.pathname === '/messages' && req.method === 'POST') {
        const sessionId = parsedUrl.searchParams.get('sessionId');
        if (!sessionId) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'MISSING_SESSION_ID' }));
          return;
        }
        const session = sessions.get(sessionId);
        if (!session) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'SESSION_NOT_FOUND', sessionId }));
          return;
        }
        await session.transport.handlePostMessage(req, res);
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'NOT_FOUND' }));
    } catch (err: unknown) {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            error: 'INTERNAL_SSE_ERROR',
            message: err instanceof Error ? err.message : String(err),
          }),
        );
      }
    }
  });

  const closeAll = async () => {
    for (const [id, session] of sessions.entries()) {
      sessions.delete(id);
      await session.server.close().catch(() => undefined);
    }
    await new Promise<void>((resolve) => {
      if (!httpServer.listening) {
        resolve();
        return;
      }
      httpServer.close(() => resolve());
    });
  };

  return {
    httpServer,
    getActiveSessionCount: () => sessions.size,
    closeAll,
  };
}

async function main() {
  const serverId =
    process.env.MCP_SERVER_ID || process.argv.find((a) => a.startsWith('--server='))?.split('=')[1];
  const server = createP2PMcpServer({ serverId });

  // ─── Transporte stdio (siempre activo, es el canal principal) ───
  const { StdioServerTransport } = await import('@modelcontextprotocol/sdk/server/stdio.js');
  const stdioTransport = new StdioServerTransport();
  await server.connect(stdioTransport);
  console.error(`[MCP] ${serverId ?? 'p2p-decisor (master)'} connected via stdio`);

  // ─── Transporte SSE opcional (para Inspector / clientes HTTP) ───
  let sseHandle: McpSseHttpServerHandle | null = null;
  if (ENABLE_SSE) {
    sseHandle = createMcpSseHttpServer({
      serverId,
      bridgeToken: process.env.MCP_BRIDGE_TOKEN || undefined,
    });
    sseHandle.httpServer.listen(SSE_PORT, '127.0.0.1', () => {
      console.error(`[MCP] SSE server listening on http://127.0.0.1:${SSE_PORT}`);
    });
  }

  const shutdown = async () => {
    console.error('[MCP] Shutting down...');
    await server.close().catch(() => undefined);
    if (sseHandle) {
      await sseHandle.closeAll();
    }
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

export { createP2PMcpServer } from './server.js';
export { ALL_MCP_TOOLS, MCP_TOOLS_BY_SERVER } from './tools/index.js';
export { ALL_MCP_RESOURCES } from './resources/index.js';
export { ALL_MCP_PROMPTS } from './prompts/index.js';
export { auditService } from './policy/audit.js';
export { rateLimiter } from './policy/permissions.js';
export { setMcpRuntimeBridge, getMcpRuntimeBridge, type McpRuntimeBridge } from './runtime-bridge.js';

// Allow running directly: tsx src/index.ts (unless imported embedded inside Electron)
if (process.env['MCP_EMBEDDED_IMPORT'] !== 'true') {
  main().catch((err) => {
    console.error('[MCP] Fatal error:', err);
    process.exit(1);
  });
}
