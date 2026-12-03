/**
 * Runtime Bridge for @p2p/mcp-server.
 * Allows Electron main (with live SQLite WAL + Telegram/WhatsApp daemons + Vault)
 * or standalone Node hosts to inject real persistence and omnichannel adapters
 * so MCP tools and resources never silently fall back to ephemeral in-memory stubs.
 */

export interface McpRuntimeOperationInput {
  id: string;
  timestamp: string;
  side: 'buy' | 'sell';
  vesAmount: number;
  usdtAmount: number;
  price: number;
  notes?: string;
  counterpartyName?: string;
}

export interface McpRuntimeBlacklistInput {
  identifierType: 'CEDULA' | 'PHONE' | 'ACCOUNT_NUMBER' | 'BINANCE_ALIAS';
  identifierValue: string;
  counterpartyName?: string;
  fraudCategory:
    | 'TRIANGULATION_SCAM'
    | 'THIRD_PARTY_PAYER'
    | 'CHARGEBACK_ATTEMPT'
    | 'IDENTITY_THEFT'
    | 'OTHER';
  riskLevel: 'CRITICAL' | 'HIGH' | 'MEDIUM';
  incidentNotes?: string;
}

export interface McpRuntimeBlacklistMatch {
  id?: number | string;
  identifierType: string;
  identifierValue: string;
  counterpartyName?: string;
  fraudCategory: string;
  riskLevel: string;
  incidentNotes?: string;
  reportedAt: number;
}

export interface McpRuntimeAlertDispatchResult {
  delivered: boolean;
  channel: string;
  status: 'DELIVERED_LIVE' | 'NOT_DISPATCHED_NO_CHANNEL_CONFIGURED' | 'DELIVERY_FAILED';
  provider?: string;
  reason?: string;
  httpStatus?: number;
}

export interface McpRuntimeBridge {
  saveOperation?: (entry: McpRuntimeOperationInput) => { persisted: boolean; totalCount?: number };
  listOperations?: (limit?: number) => unknown[];
  addBlacklistEntry?: (entry: McpRuntimeBlacklistInput) => { id: number | string; persisted: boolean };
  findBlacklistMatches?: (query: {
    cedula?: string;
    phone?: string;
    accountNumber?: string;
    binanceAlias?: string;
    alias?: string;
  }) => McpRuntimeBlacklistMatch[];
  listBankEvents?: (limit?: number) => unknown[];
  getAuditSummary?: () => Record<string, unknown>;
  dispatchAlert?: (params: {
    channel: string;
    priority: string;
    title: string;
    messageMarkdown: string;
    orderId?: string;
  }) => Promise<McpRuntimeAlertDispatchResult>;
  getOmnichannelStatus?: () => Promise<Record<string, unknown>>;
  invokeIpc?: (channel: string, args: unknown) => Promise<Record<string, unknown>>;
  getSecret?: (key: string) => string | undefined;
  screenOfacAddress?: (address: string) => {
    synced: boolean;
    sanctioned: boolean | null;
    totalIndexed: number;
    lastSyncedAt: string | null;
    match?: { address: string; currency: string; entityName: string; program: string };
  };
  verifyInboundTransfer?: (params: {
    reference: string;
    expectedAmountVes: number;
    bank?: string;
  }) => {
    found: boolean;
    amountMatches: boolean;
    totalEventsInDb: number;
    event?: {
      id?: number;
      bank: string;
      reference: string;
      amountFiat: number;
      payerName?: string;
      payerIdDoc?: string;
      receivedAt?: number;
    };
  };
  executeBinanceSapi?: (request: {
    action: 'LIST_ADS' | 'UPDATE_AD' | 'POST_AD' | 'UPDATE_STATUS';
    payload?: Record<string, unknown>;
    humanConfirm?: boolean;
  }) => Promise<Record<string, unknown>>;
  saveEvidenceDossier?: (params: {
    filename: string;
    content: string | Record<string, unknown>;
    kind: 'dossier' | 'fifo_export' | 'backup' | 'other';
  }) => { filename: string; sizeBytes: number; sha256: string; createdAt: string; kind: string };
  listEvidenceVault?: () => {
    vaultDir: string;
    files: Array<{ filename: string; sizeBytes: number; sha256: string; createdAt: string; kind: string }>;
  };
}

let activeBridge: McpRuntimeBridge | null = null;

export function setMcpRuntimeBridge(bridge: McpRuntimeBridge | null): void {
  activeBridge = bridge;
}

export function getMcpRuntimeBridge(): McpRuntimeBridge | null {
  return activeBridge;
}
