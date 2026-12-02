import tls from 'node:tls';
import type { P2PDatabaseService, InboundBankEventRecord } from './db/database';
import type { ImapSyncResultDto } from '../shared/types';
import { mcpVaultService } from './mcp-vault';

/**
 * Strict allowlist of official Venezuelan banking notification sender domains.
 * Prevents untrusted phishing emails from injecting fake payment events into SQLite.
 */
export const ALLOWED_VE_BANK_DOMAINS: Array<{ domain: string; bank: string }> = [
  { domain: 'banesco.com', bank: 'BANESCO' },
  { domain: 'mercantilbanco.com', bank: 'MERCANTIL' },
  { domain: 'bancodevenezuela.com', bank: 'BDV' },
  { domain: 'bancamiga.com', bank: 'BANCAMIGA' },
  { domain: 'provincial.com', bank: 'PROVINCIAL' },
  { domain: 'bncenlinea.com', bank: 'BNC' },
  { domain: 'bnc.com.ve', bank: 'BNC' },
];

export interface ParsedVeBankEmail {
  bank: string;
  reference: string;
  amountFiat: number;
  payerIdDoc?: string;
  payerName?: string;
  rawExcerpt: string;
}

export function matchAllowedVeBankSender(fromHeader: string): string | null {
  const trimmed = fromHeader.trim();
  if (!trimmed) return null;

  let candidateAddr: string;
  const angleMatches = trimmed.match(/<([^<>]+)>/g);
  if (angleMatches) {
    // Reject spoofed headers with multiple angle-addr blocks
    if (angleMatches.length !== 1) return null;
    candidateAddr = angleMatches[0].slice(1, -1).trim().toLowerCase();
  } else {
    // Plain addr-spec without display name
    candidateAddr = trimmed.toLowerCase();
  }

  const strictAddr = /^[a-z0-9._%+-]+@([a-z0-9-]+(?:\.[a-z0-9-]+)+)$/.exec(candidateAddr);
  if (!strictAddr) return null;

  const senderDomain = strictAddr[1];
  for (const entry of ALLOWED_VE_BANK_DOMAINS) {
    if (senderDomain === entry.domain || senderDomain.endsWith(`.${entry.domain}`)) {
      return entry.bank;
    }
  }
  return null;
}

function parseVesAmount(raw: string): number | null {
  const cleaned = raw.replace(/[^\d.,]/g, '').trim();
  if (!cleaned) return null;
  // Venezuelan format: 12.345,67 -> 12345.67
  let normalized = cleaned;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    normalized =
      cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')
        ? cleaned.replace(/\./g, '').replace(',', '.')
        : cleaned.replace(/,/g, '');
  } else if (cleaned.includes(',')) {
    const parts = cleaned.split(',');
    normalized = parts[parts.length - 1].length <= 2 ? cleaned.replace(',', '.') : cleaned.replace(/,/g, '');
  }
  const value = Number(normalized);
  return Number.isFinite(value) && value > 0 ? Number(value.toFixed(2)) : null;
}

/**
 * Deterministically parses official VE bank notification emails (Pago Móvil / Transferencia).
 */
export function parseVeBankEmailNotification(
  fromHeader: string,
  subject: string,
  body: string,
): ParsedVeBankEmail | null {
  const bank = matchAllowedVeBankSender(fromHeader);
  if (!bank) return null;

  const combined = `${subject}\n${body}`;

  // Require an inbound credit indicator so outbound debits are not falsely ingested as received payments
  if (/(enviaste|transferencia enviada|pago realizado|débito|debito|compra pos)/i.test(combined)) {
    return null;
  }

  const refMatch =
    /(?:referencia|ref\.?|nro\.?\s*operaci[oó]n|comprobante)[:\s#-]*([0-9]{6,16})/i.exec(combined);
  const amtMatch =
    /(?:bs\.?|ves|monto)[:\s]*([0-9]{1,3}(?:[.,][0-9]{3})*(?:[.,][0-9]{1,2})?|[0-9]+(?:[.,][0-9]{1,2})?)/i.exec(
      combined,
    );

  if (!refMatch || !amtMatch) return null;
  const reference = refMatch[1].trim();
  const amountFiat = parseVesAmount(amtMatch[1]);
  if (!amountFiat) return null;

  const idDocMatch = /\b([VEJGP]-?\d{6,10})\b/i.exec(combined);
  const payerNameMatch = /(?:ordenante|remitente|titular|de)[:\s]+([A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñ\s]{3,48})/i.exec(
    combined,
  );

  return {
    bank,
    reference,
    amountFiat,
    payerIdDoc: idDocMatch ? idDocMatch[1].toUpperCase() : undefined,
    payerName: payerNameMatch ? payerNameMatch[1].trim() : undefined,
    rawExcerpt: combined.slice(0, 320),
  };
}

export interface ImapReadOnlyConfig {
  host: string;
  port: number;
  user: string;
  pass: string;
}

export function resolveImapConfigFromVault(): ImapReadOnlyConfig | null {
  const host = mcpVaultService.getSecret('IMAP_HOST');
  const user = mcpVaultService.getSecret('IMAP_USER');
  const pass = mcpVaultService.getSecret('IMAP_PASS');
  const portRaw = mcpVaultService.getSecret('IMAP_PORT');
  const port = portRaw ? Number(portRaw) : 993;

  if (!host || !user || !pass) return null;
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  // Block loopback / metadata / link-local hosts (anti-SSRF)
  const lowerHost = host.toLowerCase();
  if (
    lowerHost === 'localhost' ||
    lowerHost === '0.0.0.0' ||
    lowerHost.startsWith('127.') ||
    lowerHost === '::1' ||
    lowerHost === '[::1]' ||
    lowerHost.startsWith('169.254.') ||
    lowerHost === 'metadata.google.internal' ||
    lowerHost === 'metadata.goog'
  ) {
    return null;
  }

  return { host, port, user, pass };
}

class MinimalTlsImapClient {
  private socket: tls.TLSSocket | null = null;
  private buffer = '';
  private tagCounter = 0;

  async connect(host: string, port: number): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const sock = tls.connect(
        { host, port, servername: host, rejectUnauthorized: true, timeout: 10_000 },
        () => {
          this.socket = sock;
        },
      );
      const onData = (chunk: Buffer) => {
        this.buffer += chunk.toString('utf8');
        if (this.buffer.includes('\r\n')) {
          sock.off('data', onData);
          this.buffer = '';
          resolve();
        }
      };
      sock.on('data', onData);
      sock.once('error', reject);
      sock.once('timeout', () => {
        sock.destroy();
        reject(new Error('IMAP TLS timeout'));
      });
    });
  }

  async command(cmd: string): Promise<string> {
    if (!this.socket) throw new Error('IMAP socket not connected');
    this.tagCounter += 1;
    const tag = `A${String(this.tagCounter).padStart(4, '0')}`;
    return new Promise<string>((resolve, reject) => {
      let acc = '';
      const sock = this.socket!;
      const doneRe = new RegExp(`^${tag} (OK|NO|BAD)`, 'm');
      const onData = (chunk: Buffer) => {
        acc += chunk.toString('utf8');
        if (doneRe.test(acc)) {
          sock.off('data', onData);
          sock.off('error', onErr);
          const status = doneRe.exec(acc)?.[1];
          if (status !== 'OK') {
            reject(new Error(`IMAP ${tag} failed: ${status}`));
          } else {
            resolve(acc);
          }
        }
      };
      const onErr = (err: Error) => {
        sock.off('data', onData);
        reject(err);
      };
      sock.on('data', onData);
      sock.once('error', onErr);
      sock.write(`${tag} ${cmd}\r\n`);
    });
  }

  close(): void {
    if (this.socket) {
      try {
        this.socket.write('AZZZ LOGOUT\r\n');
      } catch {
        // ignore
      }
      this.socket.destroy();
      this.socket = null;
    }
  }
}

function escapeImapQuoted(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]/g, '');
}

function formatImapDate(daysBack: number): string {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dt = new Date(Date.now() - Math.max(0, daysBack) * 86_400_000);
  return `${String(dt.getUTCDate()).padStart(2, '0')}-${months[dt.getUTCMonth()]}-${dt.getUTCFullYear()}`;
}

export function getImapConciliatorStatus(): ImapSyncResultDto {
  const cfg = resolveImapConfigFromVault();
  return {
    ok: Boolean(cfg),
    configured: Boolean(cfg),
    host: cfg?.host,
    scannedMessages: 0,
    ingestedEvents: 0,
    duplicatesSkipped: 0,
    bankBreakdown: {},
    error: cfg ? undefined : 'Configurá IMAP_HOST, IMAP_USER e IMAP_PASS en la Bóveda DPAPI MCP.',
    checkedAt: new Date().toISOString(),
  };
}

/**
 * Connects strictly Read-Only (`EXAMINE INBOX`) to the user's mailbox,
 * scans recent messages from official VE bank domains, and ingests deduplicated
 * payment events into SQLite `inbound_bank_events`.
 */
export async function syncBankEmailsViaImap(
  db: P2PDatabaseService | null,
  lookbackDays = 2,
): Promise<ImapSyncResultDto> {
  const checkedAt = new Date().toISOString();
  const cfg = resolveImapConfigFromVault();
  if (!cfg) {
    return getImapConciliatorStatus();
  }
  if (!db) {
    return {
      ok: false,
      configured: true,
      host: cfg.host,
      scannedMessages: 0,
      ingestedEvents: 0,
      duplicatesSkipped: 0,
      bankBreakdown: {},
      error: 'SQLite no adjunto.',
      checkedAt,
    };
  }

  const client = new MinimalTlsImapClient();
  const bankBreakdown: Record<string, number> = {};
  let scannedMessages = 0;
  let ingestedEvents = 0;
  let duplicatesSkipped = 0;

  try {
    await client.connect(cfg.host, cfg.port);
    await client.command(`LOGIN "${escapeImapQuoted(cfg.user)}" "${escapeImapQuoted(cfg.pass)}"`);
    // Strictly read-only mailbox selection
    await client.command('EXAMINE INBOX');
    const sinceDate = formatImapDate(Math.min(14, Math.max(1, lookbackDays)));
    const searchOut = await client.command(`SEARCH SINCE ${sinceDate}`);
    const idsLine = searchOut.split('\r\n').find((l) => l.startsWith('* SEARCH')) ?? '';
    const msgIds = idsLine
      .replace('* SEARCH', '')
      .trim()
      .split(/\s+/)
      .filter((id) => /^\d+$/.test(id))
      .slice(-40);

    for (const seq of msgIds) {
      scannedMessages += 1;
      const fetched = await client.command(`FETCH ${seq} (BODY.PEEK[HEADER.FIELDS (FROM SUBJECT)] BODY.PEEK[TEXT]<0.2048>)`);
      const headerSplitIdx = fetched.indexOf('\r\n\r\n');
      const headerSection = headerSplitIdx >= 0 ? fetched.slice(0, headerSplitIdx) : fetched;
      const bodySection = headerSplitIdx >= 0 ? fetched.slice(headerSplitIdx + 4) : '';
      const fromMatch = /^From:\s*(.+)$/im.exec(headerSection);
      const subjectMatch = /^Subject:\s*(.+)$/im.exec(headerSection);
      const from = fromMatch?.[1]?.trim() ?? '';
      const subject = subjectMatch?.[1]?.trim() ?? '';
      const parsed = parseVeBankEmailNotification(from, subject, bodySection);
      if (!parsed) continue;

      const rec = db.recordInboundBankEvent({
        bank: parsed.bank,
        reference: parsed.reference,
        amountFiat: parsed.amountFiat,
        payerIdDoc: parsed.payerIdDoc,
        payerName: parsed.payerName,
        rawText: parsed.rawExcerpt,
        status: 'PENDING',
        receivedAt: Date.now(),
      });
      if (rec.isDuplicate) {
        duplicatesSkipped += 1;
      } else {
        ingestedEvents += 1;
        bankBreakdown[parsed.bank] = (bankBreakdown[parsed.bank] ?? 0) + 1;
      }
    }

    return {
      ok: true,
      configured: true,
      host: cfg.host,
      scannedMessages,
      ingestedEvents,
      duplicatesSkipped,
      bankBreakdown,
      checkedAt,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      configured: true,
      host: cfg.host,
      scannedMessages,
      ingestedEvents,
      duplicatesSkipped,
      bankBreakdown,
      error: err instanceof Error ? err.message : String(err),
      checkedAt,
    };
  } finally {
    client.close();
  }
}

export function verifyInboundTransferInDb(
  db: P2PDatabaseService | null,
  params: { reference: string; expectedAmountVes: number; bank?: string },
): {
  found: boolean;
  amountMatches: boolean;
  event?: InboundBankEventRecord;
  totalEventsInDb: number;
} {
  if (!db) return { found: false, amountMatches: false, totalEventsInDb: 0 };
  const events = db.listRecentInboundBankEvents(200);
  const cleanRef = params.reference.replace(/\D/g, '');
  const matched = events.find((e) => {
    const eRef = e.reference.replace(/\D/g, '');
    const refOk = cleanRef.length >= 6 && (eRef === cleanRef || eRef.endsWith(cleanRef));
    const bankOk = !params.bank || e.bank.toLowerCase().includes(params.bank.toLowerCase());
    return refOk && bankOk;
  });

  if (!matched) {
    return { found: false, amountMatches: false, totalEventsInDb: events.length };
  }

  const amountMatches = Math.abs(matched.amountFiat - params.expectedAmountVes) <= 0.05;
  return { found: true, amountMatches, event: matched, totalEventsInDb: events.length };
}
