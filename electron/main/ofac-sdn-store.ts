import type { P2PDatabaseService } from './db/database';
import type { OfacSyncStatusDto } from '../shared/types';

export const OFAC_SDN_XML_URL = 'https://www.treasury.gov/ofac/downloads/sdn.xml';

export interface OfacCryptoEntry {
  address: string;
  currency: string;
  entityName: string;
  program: string;
}

export interface OfacLocalScreenResult {
  synced: boolean;
  sanctioned: boolean | null;
  totalIndexed: number;
  lastSyncedAt: string | null;
  match?: {
    address: string;
    currency: string;
    entityName: string;
    program: string;
  };
}

/**
 * Parses official U.S. Treasury OFAC SDN XML for `Digital Currency Address - <COIN>` entries.
 * Deterministic, zero external XML dependencies, memory-safe regex over `<sdnEntry>` blocks.
 */
export function parseOfacSdnCryptoAddresses(xml: string): OfacCryptoEntry[] {
  const results: OfacCryptoEntry[] = [];
  const seen = new Set<string>();
  const entryRegex = /<sdnEntry>([\s\S]*?)<\/sdnEntry>/g;
  const idRegex =
    /<id>[\s\S]*?<idType>\s*Digital Currency Address\s*-\s*([A-Za-z0-9_-]+)\s*<\/idType>[\s\S]*?<idNumber>\s*([^<\s]+)\s*<\/idNumber>[\s\S]*?<\/id>/gi;

  let entryMatch: RegExpExecArray | null;
  while ((entryMatch = entryRegex.exec(xml)) !== null) {
    const block = entryMatch[1];
    if (!block.includes('Digital Currency Address')) continue;

    const lastName = /<lastName>([\s\S]*?)<\/lastName>/i.exec(block)?.[1]?.trim() ?? '';
    const firstName = /<firstName>([\s\S]*?)<\/firstName>/i.exec(block)?.[1]?.trim() ?? '';
    const entityName = [firstName, lastName].filter(Boolean).join(' ') || 'OFAC SDN Listed Entity';
    const program = /<program>([\s\S]*?)<\/program>/i.exec(block)?.[1]?.trim() ?? 'SDN';

    idRegex.lastIndex = 0;
    let idMatch: RegExpExecArray | null;
    while ((idMatch = idRegex.exec(block)) !== null) {
      const currency = idMatch[1].trim().toUpperCase();
      const address = idMatch[2].trim();
      const key = address.toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      results.push({ address, currency, entityName, program });
    }
  }

  return results;
}

export function getOfacSyncStatus(db: P2PDatabaseService | null): OfacSyncStatusDto {
  if (!db) {
    return {
      ok: false,
      totalAddresses: 0,
      lastSyncedAt: null,
      source: OFAC_SDN_XML_URL,
      error: 'SQLite no adjunto.',
    };
  }
  const stats = db.getOfacSdnStats();
  return {
    ok: stats.totalAddresses > 0,
    totalAddresses: stats.totalAddresses,
    lastSyncedAt: stats.lastSyncedAt ? new Date(stats.lastSyncedAt).toISOString() : null,
    source: OFAC_SDN_XML_URL,
  };
}

export async function syncOfacSdnList(
  db: P2PDatabaseService | null,
  fetchImpl: typeof fetch = fetch,
): Promise<OfacSyncStatusDto> {
  if (!db) {
    return {
      ok: false,
      totalAddresses: 0,
      lastSyncedAt: null,
      source: OFAC_SDN_XML_URL,
      error: 'SQLite no adjunto.',
    };
  }

  try {
    const res = await fetchImpl(OFAC_SDN_XML_URL, {
      headers: { Accept: 'application/xml, text/xml' },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      return {
        ...getOfacSyncStatus(db),
        ok: false,
        error: `OFAC Treasury respondió HTTP ${res.status}.`,
      };
    }
    const xml = await res.text();
    const parsed = parseOfacSdnCryptoAddresses(xml);
    if (parsed.length === 0) {
      return {
        ...getOfacSyncStatus(db),
        ok: false,
        error: 'El XML de OFAC no contenía direcciones Digital Currency Address reconocibles.',
      };
    }

    const inserted = db.replaceOfacSdnAddresses(parsed);
    return {
      ok: true,
      totalAddresses: inserted,
      lastSyncedAt: new Date().toISOString(),
      source: OFAC_SDN_XML_URL,
    };
  } catch (err: unknown) {
    return {
      ...getOfacSyncStatus(db),
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function screenAddressLocalOfac(
  db: P2PDatabaseService | null,
  address: string,
): OfacLocalScreenResult {
  if (!db) {
    return { synced: false, sanctioned: null, totalIndexed: 0, lastSyncedAt: null };
  }
  const stats = db.getOfacSdnStats();
  if (stats.totalAddresses === 0) {
    return { synced: false, sanctioned: null, totalIndexed: 0, lastSyncedAt: null };
  }
  const hit = db.lookupOfacSdnAddress(address);
  return {
    synced: true,
    sanctioned: Boolean(hit),
    totalIndexed: stats.totalAddresses,
    lastSyncedAt: stats.lastSyncedAt ? new Date(stats.lastSyncedAt).toISOString() : null,
    match: hit
      ? {
          address: hit.address,
          currency: hit.currency,
          entityName: hit.entityName,
          program: hit.program,
        }
      : undefined,
  };
}
