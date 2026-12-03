import { Injectable, inject, signal } from '@angular/core';
import { StorageService } from './storage';
import { AuditLoggerService } from './audit-logger.service';
import { type Counterparty, normalizeName } from '@p2p/core';

const CRM_STORAGE_KEY = 'p2p.counterparties';

const DEFAULT_COUNTERPARTIES: Counterparty[] = [];

@Injectable({ providedIn: 'root' })
export class CounterpartyService {
  private readonly storage = inject(StorageService);
  private readonly audit = inject(AuditLoggerService);

  readonly counterparties = signal<Counterparty[]>(this.loadCounterparties());

  getById(id: string): Counterparty | undefined {
    return this.counterparties().find((c) => c.id === id);
  }

  findByQuery(query: string): Counterparty | undefined {
    const q = normalizeName(query);
    if (!q) return undefined;
    return this.counterparties().find(
      (c) =>
        normalizeName(c.alias) === q ||
        normalizeName(c.realName) === q ||
        c.documentId.toLowerCase() === query.toLowerCase().trim(),
    );
  }

  /**
   * Resolves a Binance advertiser prioritizing immutable `binanceUserNo` (`advertiser.userNo`)
   * before falling back to nickname/realName query matching.
   */
  findByBinanceIdentity(
    advertiserNo?: string | null,
    nickName?: string | null,
  ): Counterparty | undefined {
    const rawId = typeof advertiserNo === 'string' ? advertiserNo.trim().toLowerCase() : '';
    if (rawId && rawId !== 'unknown') {
      const byUserNo = this.counterparties().find(
        (c) => typeof c.binanceUserNo === 'string' && c.binanceUserNo.trim().toLowerCase() === rawId,
      );
      if (byUserNo) return byUserNo;
    }
    if (typeof nickName === 'string' && nickName.trim().length > 0) {
      return this.findByQuery(nickName);
    }
    return undefined;
  }

  addCounterparty(cp: Omit<Counterparty, 'id' | 'createdAt'>): Counterparty {
    const created: Counterparty = {
      ...cp,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString().slice(0, 10),
    };
    const next = [...this.counterparties(), created];
    this.save(next);
    this.audit.log(
      'CONFIG_CHANGE',
      'Contraparte agregada al CRM',
      { id: created.id, alias: created.alias },
      'info',
    );
    return created;
  }

  updateCounterparty(updated: Counterparty): void {
    const next = this.counterparties().map((c) => (c.id === updated.id ? updated : c));
    this.save(next);
    this.audit.log(
      'CONFIG_CHANGE',
      'Contraparte actualizada en el CRM',
      { id: updated.id, alias: updated.alias },
      'info',
    );
  }

  deleteCounterparty(id: string): void {
    const next = this.counterparties().filter((c) => c.id !== id);
    this.save(next);
    this.audit.log('CONFIG_CHANGE', 'Contraparte eliminada del CRM', { id }, 'info');
  }

  private save(list: Counterparty[]): void {
    try {
      this.storage.set(CRM_STORAGE_KEY, list);
    } catch {
      // Non-blocking in case of storage quota failure
    }
    this.counterparties.set(list);
  }

  private loadCounterparties(): Counterparty[] {
    try {
      const stored = this.storage.get<Counterparty[]>(CRM_STORAGE_KEY);
      if (Array.isArray(stored) && stored.length > 0) {
        return stored;
      }
      this.storage.set(CRM_STORAGE_KEY, DEFAULT_COUNTERPARTIES);
      return DEFAULT_COUNTERPARTIES;
    } catch {
      return DEFAULT_COUNTERPARTIES;
    }
  }
}
