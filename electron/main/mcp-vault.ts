import type { P2PDatabaseService } from './db/database';
import {
  isSecretStorageAvailable,
  encryptSecret,
  decryptSecret,
  SECRET_SCHEME,
} from './db/secret-store';
import type { McpVaultEntryStatusDto, McpVaultKeyName } from '../shared/types';

export interface McpSecretBackend {
  isEncryptionAvailable: () => boolean;
  encrypt: (plaintext: string) => string;
  decrypt: (encoded: string) => string;
}

const defaultSecretBackend: McpSecretBackend = {
  isEncryptionAvailable: isSecretStorageAvailable,
  encrypt: encryptSecret,
  decrypt: decryptSecret,
};

export interface McpVaultKeyMeta {
  key: McpVaultKeyName;
  label: string;
  group: McpVaultEntryStatusDto['group'];
}

export const MCP_VAULT_CATALOG: McpVaultKeyMeta[] = [
  { key: 'COTIZAVE_API_KEY', label: 'CotizaVe API Key (BCV / Paralelo)', group: 'market' },
  { key: 'TRONGRID_API_KEY', label: 'TronGrid Pro API Key (USDT TRC-20)', group: 'blockchain' },
  { key: 'EVM_RPC_BSC_URL', label: 'RPC EVM BSC (BEP-20 opcional)', group: 'blockchain' },
  { key: 'EVM_RPC_POLYGON_URL', label: 'RPC EVM Polygon (opcional)', group: 'blockchain' },
  { key: 'TELEGRAM_BOT_TOKEN', label: 'Telegram Sentinel Bot Token', group: 'omnichannel' },
  { key: 'TELEGRAM_CHAT_ID', label: 'Telegram Sentinel Chat ID', group: 'omnichannel' },
  { key: 'IMAP_HOST', label: 'IMAP Host Bancario (ej. imap.gmail.com)', group: 'bank_imap' },
  { key: 'IMAP_PORT', label: 'IMAP Puerto TLS (993)', group: 'bank_imap' },
  { key: 'IMAP_USER', label: 'IMAP Correo (Solo Lectura)', group: 'bank_imap' },
  { key: 'IMAP_PASS', label: 'IMAP App Password (DPAPI)', group: 'bank_imap' },
  { key: 'GOOGLE_ACCESS_TOKEN', label: 'Google OAuth Access Token', group: 'cloud' },
  { key: 'GOOGLE_SERVICE_ACCOUNT_KEY_JSON', label: 'Google Service Account JSON (RS256)', group: 'cloud' },
  { key: 'SUPABASE_URL', label: 'Supabase Project URL (Agencia 360)', group: 'cloud' },
  { key: 'SUPABASE_SERVICE_ROLE_KEY', label: 'Supabase API / Service Key', group: 'cloud' },
  { key: 'COINGECKO_API_KEY', label: 'CoinGecko Pro/Demo API Key (Opcional)', group: 'market' },
  { key: 'BRAVE_API_KEY', label: 'Brave Search API Key (Web MCP)', group: 'cloud' },
  { key: 'TAVILY_API_KEY', label: 'Tavily AI Search API Key (Web MCP)', group: 'cloud' },
  { key: 'NOTION_API_TOKEN', label: 'Notion Integration Token (ntn_...)', group: 'cloud' },
];

const ALLOWED_KEY_SET = new Set<string>(MCP_VAULT_CATALOG.map((k) => k.key));

export function isAllowedMcpVaultKey(key: unknown): key is McpVaultKeyName {
  return typeof key === 'string' && ALLOWED_KEY_SET.has(key);
}

export class McpVaultService {
  private db: P2PDatabaseService | null = null;
  private backend: McpSecretBackend;
  private readonly memoryOverlay = new Map<McpVaultKeyName, string>();

  constructor(backend: McpSecretBackend = defaultSecretBackend) {
    this.backend = backend;
  }

  attachDatabase(db: P2PDatabaseService): void {
    this.db = db;
    this.hydrateIntoRuntime();
  }

  setBackend(backend: McpSecretBackend): void {
    this.backend = backend;
  }

  isEncryptionAvailable(): boolean {
    return this.backend.isEncryptionAvailable();
  }

  /**
   * Decrypts stored vault secrets into an in-memory map + process.env overlay
   * so embedded MCP tools consume vault keys transparently without plaintext `.env`.
   */
  hydrateIntoRuntime(): void {
    if (!this.db || !this.backend.isEncryptionAvailable()) return;
    const meta = this.db.listMcpVaultSecretMeta();
    for (const key of Object.keys(meta)) {
      if (!isAllowedMcpVaultKey(key)) continue;
      const rec = this.db.getMcpVaultSecret(key);
      if (!rec || rec.scheme !== SECRET_SCHEME) continue;
      try {
        const plain = this.backend.decrypt(rec.ciphertext);
        this.memoryOverlay.set(key, plain);
        if (!process.env[key]) {
          process.env[key] = plain;
        }
      } catch {
        // Fail closed on corrupted or machine-mismatched DPAPI ciphertext
      }
    }
  }

  getSecret(key: McpVaultKeyName): string | undefined {
    const fromMem = this.memoryOverlay.get(key);
    if (fromMem) return fromMem;

    if (this.db && this.backend.isEncryptionAvailable()) {
      const rec = this.db.getMcpVaultSecret(key);
      if (rec && rec.scheme === SECRET_SCHEME) {
        try {
          const plain = this.backend.decrypt(rec.ciphertext);
          this.memoryOverlay.set(key, plain);
          return plain;
        } catch {
          // fail closed
        }
      }
    }

    const fromEnv = process.env[key];
    return fromEnv && fromEnv.trim().length > 0 ? fromEnv.trim() : undefined;
  }

  setSecret(key: McpVaultKeyName, rawValue: string): { ok: boolean; error?: string } {
    if (!isAllowedMcpVaultKey(key)) {
      return { ok: false, error: `Clave de bóveda MCP no permitida: "${String(key)}".` };
    }
    const trimmed = rawValue.trim();
    if (!trimmed) {
      return { ok: false, error: 'El valor del secreto no puede estar vacío.' };
    }
    if (!this.backend.isEncryptionAvailable()) {
      return {
        ok: false,
        error:
          'Cifrado nativo del sistema operativo (DPAPI/safeStorage) no disponible. Persistencia rechazada (fail-closed).',
      };
    }
    if (!this.db) {
      return { ok: false, error: 'Base de datos SQLite no adjunta a McpVaultService.' };
    }

    const ciphertext = this.backend.encrypt(trimmed);
    this.db.saveMcpVaultSecret(key, SECRET_SCHEME, ciphertext);
    this.memoryOverlay.set(key, trimmed);
    process.env[key] = trimmed;
    return { ok: true };
  }

  deleteSecret(key: McpVaultKeyName): { ok: boolean; error?: string } {
    if (!isAllowedMcpVaultKey(key)) {
      return { ok: false, error: `Clave de bóveda MCP no permitida: "${String(key)}".` };
    }
    if (this.db) {
      this.db.deleteMcpVaultSecret(key);
    }
    this.memoryOverlay.delete(key);
    delete process.env[key];
    return { ok: true };
  }

  /**
   * Returns a decrypted secret strictly inside the Electron main process for
   * ephemeral injection into authenticated federated MCP transports.
   * NEVER expose this result over IPC or logs.
   */
  getSecretPlaintext(key: McpVaultKeyName): string | undefined {
    if (!isAllowedMcpVaultKey(key)) return undefined;
    const overlay = this.memoryOverlay.get(key);
    if (overlay && overlay.trim().length > 0) return overlay.trim();
    const envVal = process.env[key];
    if (envVal && envVal.trim().length > 0) return envVal.trim();
    if (this.db && this.backend.isEncryptionAvailable()) {
      const rec = this.db.getMcpVaultSecret(key);
      if (rec && rec.scheme === SECRET_SCHEME) {
        try {
          const plain = this.backend.decrypt(rec.ciphertext).trim();
          if (plain) {
            this.memoryOverlay.set(key, plain);
            return plain;
          }
        } catch {
          return undefined;
        }
      }
    }
    return undefined;
  }

  /**
   * Lists metadata only (NEVER returns decrypted values to the renderer).
   */
  listStatus(): McpVaultEntryStatusDto[] {
    const dbMeta = this.db ? this.db.listMcpVaultSecretMeta() : {};
    return MCP_VAULT_CATALOG.map((item) => {
      const saved = dbMeta[item.key];
      const hasVault = Boolean(saved && saved.scheme === SECRET_SCHEME);
      const hasEnv = Boolean(process.env[item.key] && process.env[item.key]!.trim().length > 0);
      const source: McpVaultEntryStatusDto['source'] = hasVault
        ? 'VAULT_DPAPI'
        : hasEnv
          ? 'ENV'
          : 'NONE';

      return {
        key: item.key,
        label: item.label,
        group: item.group,
        configured: hasVault || hasEnv,
        source,
        updatedAt: saved?.updatedAt ? new Date(saved.updatedAt).toISOString() : undefined,
      };
    });
  }
}

export const mcpVaultService = new McpVaultService();
