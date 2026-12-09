/**
 * Lightweight, zero-dependency MCP catalog constants synced with
 * `packages/mcp-server/src/tools/index.ts` (`ALL_MCP_TOOLS` & `MCP_TOOLS_BY_SERVER`)
 * and `electron/main/mcp-host.ts` (`SERVER_DOMAIN_CATALOG`).
 *
 * Kept dependency-free so shell components (`App`, `CommandPalette`, `ProductTourModal`)
 * can display accurate live counts without pulling `McpService` or `mcp-fallbacks` into
 * the initial bundle.
 */
export const MCP_MASTER_SERVER_COUNT = 14 as const;
export const MCP_MASTER_TOOL_COUNT = 72 as const;
