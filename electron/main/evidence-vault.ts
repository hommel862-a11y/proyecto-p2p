import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { EvidenceVaultFileDto } from '../shared/types';

function resolveDefaultVaultDir(): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const electronMod = require('electron') as { app?: { getPath?: (name: string) => string } };
    if (electronMod?.app?.getPath) {
      return path.join(electronMod.app.getPath('userData'), 'evidence-vault');
    }
  } catch {
    // Non-Electron test/CLI runtime
  }
  return path.join(process.cwd(), '.evidence-vault');
}

export function sanitizeVaultFilename(rawName: string): string {
  const base = path.basename(rawName).replace(/[^a-zA-Z0-9._-]/g, '_');
  const trimmed = base.replace(/^\.+/, '');
  if (!trimmed || trimmed.length > 120) {
    throw new Error('Nombre de archivo inválido para Evidence Vault.');
  }
  return trimmed;
}

export class EvidenceVaultService {
  private readonly rootDir: string;

  constructor(customDir?: string) {
    this.rootDir = path.resolve(customDir ?? resolveDefaultVaultDir());
  }

  getVaultDir(): string {
    return this.rootDir;
  }

  private ensureDir(): void {
    if (!fs.existsSync(this.rootDir)) {
      fs.mkdirSync(this.rootDir, { recursive: true });
    }
  }

  private resolveSafePath(filename: string): string {
    const safeName = sanitizeVaultFilename(filename);
    const resolved = path.resolve(this.rootDir, safeName);
    const rootWithSep = this.rootDir.endsWith(path.sep) ? this.rootDir : this.rootDir + path.sep;
    if (!resolved.startsWith(rootWithSep)) {
      throw new Error('Path traversal detectado y bloqueado por Evidence Vault.');
    }
    return resolved;
  }

  saveArtifact(params: {
    filename: string;
    content: string | Record<string, unknown>;
    kind: EvidenceVaultFileDto['kind'];
  }): EvidenceVaultFileDto {
    this.ensureDir();
    const resolved = this.resolveSafePath(params.filename);
    const body =
      typeof params.content === 'string'
        ? params.content
        : JSON.stringify(params.content, null, 2);

    fs.writeFileSync(resolved, body, 'utf8');
    const stat = fs.statSync(resolved);
    const sha256 = crypto.createHash('sha256').update(body, 'utf8').digest('hex');

    return {
      filename: path.basename(resolved),
      sizeBytes: stat.size,
      sha256,
      createdAt: stat.mtime.toISOString(),
      kind: params.kind,
    };
  }

  listFiles(): { vaultDir: string; files: EvidenceVaultFileDto[] } {
    if (!fs.existsSync(this.rootDir)) {
      return { vaultDir: this.rootDir, files: [] };
    }
    const entries = fs.readdirSync(this.rootDir);
    const files: EvidenceVaultFileDto[] = [];

    for (const entry of entries) {
      try {
        const resolved = this.resolveSafePath(entry);
        const stat = fs.lstatSync(resolved);
        if (!stat.isFile() || stat.isSymbolicLink()) continue;
        const content = fs.readFileSync(resolved);
        const sha256 = crypto.createHash('sha256').update(content).digest('hex');
        const kind: EvidenceVaultFileDto['kind'] = entry.startsWith('dossier_')
          ? 'dossier'
          : entry.startsWith('fifo_')
            ? 'fifo_export'
            : entry.startsWith('backup_')
              ? 'backup'
              : 'other';
        files.push({
          filename: entry,
          sizeBytes: stat.size,
          sha256,
          createdAt: stat.mtime.toISOString(),
          kind,
        });
      } catch {
        // skip invalid/subdirectories
      }
    }

    files.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return { vaultDir: this.rootDir, files };
  }
}

export const evidenceVaultService = new EvidenceVaultService();
