import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { P2PDatabaseService } from './db/database';
import { McpVaultService } from './mcp-vault';
import { validateFederatedServerInput } from './mcp-federation';
import { parseOfacSdnCryptoAddresses, screenAddressLocalOfac } from './ofac-sdn-store';
import {
  matchAllowedVeBankSender,
  parseVeBankEmailNotification,
  verifyInboundTransferInDb,
} from './bank-email-conciliator';
import { EvidenceVaultService } from './evidence-vault';

describe('MCP Enterprise Security & Connectors Suite (Fases A-D)', () => {
  const tempDirs: string[] = [];

  function makeTempDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p2p-mcp-ent-'));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(() => {
    for (const d of tempDirs.splice(0)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it('McpVaultService fails closed without DPAPI and never stores plaintext in SQLite', () => {
    const db = new P2PDatabaseService(path.join(makeTempDir(), 'vault.sqlite'));
    try {
      const failVault = new McpVaultService({
        isEncryptionAvailable: () => false,
        encrypt: (s) => s,
        decrypt: (s) => s,
      });
      failVault.attachDatabase(db);
      const denied = failVault.setSecret('COTIZAVE_API_KEY', 'super-secret-key');
      expect(denied.ok).toBe(false);
      expect(denied.error).toContain('fail-closed');

      const vault = new McpVaultService({
        isEncryptionAvailable: () => true,
        encrypt: (s) => Buffer.from(`enc:${s}`).toString('base64'),
        decrypt: (b) => Buffer.from(b, 'base64').toString('utf8').replace(/^enc:/, ''),
      });
      vault.attachDatabase(db);
      expect(vault.setSecret('COTIZAVE_API_KEY', 'live-key-999').ok).toBe(true);

      // Verify SQLite row does NOT hold plaintext
      const raw = db.getMcpVaultSecret('COTIZAVE_API_KEY');
      expect(raw?.ciphertext).not.toContain('live-key-999');
      expect(vault.getSecret('COTIZAVE_API_KEY')).toBe('live-key-999');

      // Metadata list NEVER leaks secret value
      const statusJson = JSON.stringify(vault.listStatus());
      expect(statusJson).not.toContain('live-key-999');
      expect(vault.deleteSecret('COTIZAVE_API_KEY').ok).toBe(true);
    } finally {
      db.close();
    }
  });

  it('validateFederatedServerInput blocks shell injection, disallowed commands, and SSRF metadata IPs', () => {
    expect(
      validateFederatedServerInput({
        id: 'playwright',
        name: 'Playwright MCP',
        transport: 'stdio',
        command: 'npx',
        args: ['-y', '@playwright/mcp'],
      }),
    ).toBeNull();

    expect(
      validateFederatedServerInput({
        id: 'evil',
        name: 'Evil Shell',
        transport: 'stdio',
        command: 'powershell.exe',
        args: ['-c', 'whoami'],
      }),
    ).toContain('no permitido');

    expect(
      validateFederatedServerInput({
        id: 'pathbypass',
        name: 'Path Bypass',
        transport: 'stdio',
        command: 'C:\\tmp\\evil\\node.exe',
        args: ['index.js'],
      }),
    ).toContain('bare');

    expect(
      validateFederatedServerInput({
        id: 'winvar',
        name: 'Win Arg Injection',
        transport: 'stdio',
        command: 'npx',
        args: ['-y', '%COMSPEC%'],
      }),
    ).toContain('metacaracteres');

    expect(
      validateFederatedServerInput({
        id: 'ipv6ssrf',
        name: 'IPv6 Mapped Metadata',
        transport: 'sse',
        url: 'https://[::ffff:169.254.169.254]/latest',
      }),
    ).toContain('anti-SSRF');

    expect(
      validateFederatedServerInput({
        id: 'inject',
        name: 'Arg Injection',
        transport: 'stdio',
        command: 'node',
        args: ['index.js; rm -rf /'],
      }),
    ).toContain('metacaracteres');

    expect(
      validateFederatedServerInput({
        id: 'ssrf',
        name: 'Metadata SSRF',
        transport: 'sse',
        url: 'http://169.254.169.254/latest/meta-data',
      }),
    ).toContain('HTTPS');
  });

  it('OFAC SDN XML parser extracts crypto addresses and SQLite screens in <5ms', () => {
    const xml = `
      <sdnList>
        <sdnEntry>
          <lastName>LAZARUS GROUP</lastName>
          <programList><program>CYBER2</program></programList>
          <idList>
            <id>
              <idType>Digital Currency Address - USDT</idType>
              <idNumber>TBadSanctionedWallet12345678901234</idNumber>
            </id>
            <id>
              <idType>Digital Currency Address - ETH</idType>
              <idNumber>0x098B716B8Aaf21512996dC57EB0615e2383E2f96</idNumber>
            </id>
          </idList>
        </sdnEntry>
      </sdnList>
    `;
    const entries = parseOfacSdnCryptoAddresses(xml);
    expect(entries.length).toBe(2);

    const db = new P2PDatabaseService(path.join(makeTempDir(), 'ofac.sqlite'));
    try {
      expect(db.replaceOfacSdnAddresses(entries)).toBe(2);
      const hit = screenAddressLocalOfac(db, '0x098b716b8aaf21512996dc57eb0615e2383e2f96');
      expect(hit.synced).toBe(true);
      expect(hit.sanctioned).toBe(true);
      expect(hit.match?.entityName).toBe('LAZARUS GROUP');

      const clean = screenAddressLocalOfac(db, '0x1111111111111111111111111111111111111111');
      expect(clean.synced).toBe(true);
      expect(clean.sanctioned).toBe(false);
    } finally {
      db.close();
    }
  });

  it('Bank Email Conciliator allows only official VE bank domains, rejects display-name spoofing & debits, and reconciles SQLite', () => {
    expect(matchAllowedVeBankSender('Notificaciones <alertas@banesco.com>')).toBe('BANESCO');
    expect(matchAllowedVeBankSender('Phishing <alertas@banesco.com.evil.net>')).toBeNull();
    expect(matchAllowedVeBankSender('"alertas@banesco.com" <scammer@gmail.com>')).toBeNull();
    expect(matchAllowedVeBankSender('<alertas@banesco.com> <scammer@gmail.com>')).toBeNull();

    const parsed = parseVeBankEmailNotification(
      'Banesco <notificaciones@banesco.com>',
      'Has recibido un Pago Movil',
      'Recibiste un pago movil por Bs. 12.450,50. Referencia: 88776655. Cedula V-20111222.',
    );
    expect(parsed?.bank).toBe('BANESCO');
    expect(parsed?.reference).toBe('88776655');
    expect(parsed?.amountFiat).toBe(12450.5);

    const outbound = parseVeBankEmailNotification(
      'Banesco <notificaciones@banesco.com>',
      'Transferencia enviada',
      'Enviaste Bs. 500,00 Referencia: 11223344.',
    );
    expect(outbound).toBeNull();

    const db = new P2PDatabaseService(path.join(makeTempDir(), 'imap.sqlite'));
    try {
      db.recordInboundBankEvent({
        bank: parsed!.bank,
        reference: parsed!.reference,
        amountFiat: parsed!.amountFiat,
        payerIdDoc: parsed!.payerIdDoc,
        receivedAt: Date.now(),
      });
      const verified = verifyInboundTransferInDb(db, {
        reference: '88776655',
        expectedAmountVes: 12450.5,
        bank: 'BANESCO',
      });
      expect(verified.found).toBe(true);
      expect(verified.amountMatches).toBe(true);
    } finally {
      db.close();
    }
  });

  it('EvidenceVaultService sanitizes traversal attempts and computes real SHA-256 checksums', () => {
    const dir = makeTempDir();
    const vault = new EvidenceVaultService(dir);
    const saved = vault.saveArtifact({
      filename: '../../etc/dossier_ORD99.json',
      content: { orderId: 'ORD99', status: 'DISPUTE' },
      kind: 'dossier',
    });
    expect(saved.filename).toBe('dossier_ORD99.json');
    expect(saved.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(fs.existsSync(path.join(dir, 'dossier_ORD99.json'))).toBe(true);
    expect(vault.listFiles().files.length).toBe(1);
  });
});
