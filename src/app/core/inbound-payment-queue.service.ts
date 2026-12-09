import { DestroyRef, Injectable, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { Operation } from '@p2p/core';
import { ClipboardPaymentService, type ClipboardPaymentPayload } from './clipboard-payment.service';
import { InboundGatewayService } from './services/inbound-gateway.service';
import type { OpDraft } from '../features/operation-log/operation-form.component';

export type InboundPaymentSource = 'IMAP_SQLITE' | 'INBOUND_GATEWAY' | 'CLIPBOARD';

export interface InboundPaymentItem {
  readonly id: string;
  readonly source: InboundPaymentSource;
  readonly bank: string;
  readonly reference: string;
  readonly amountVes: number;
  readonly payerName?: string;
  readonly payerIdDoc?: string;
  readonly rawText?: string;
  readonly receivedAt: number;
  readonly status: 'PENDING_CONFIRMATION' | 'APPLIED' | 'DISMISSED';
}

export interface SlotMatchResult {
  readonly matchedSlotIndex: number | null;
  readonly confidence: 'EXACT_AMOUNT' | 'BANK_ONLY' | 'FREE_SLOT' | 'NONE';
  readonly reason: string;
}

interface ElectronInboundDbBridge {
  listInboundBankEvents?: (params?: { limit?: number }) => Promise<unknown[]>;
  onInboundBankPayment?: (callback: (payload: unknown) => void) => () => void;
}

function getElectronInboundDb(): ElectronInboundDbBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { electron?: { db?: ElectronInboundDbBridge } }).electron?.db;
}

/** Extracts a normalized 6-14 digit bank reference token for deduplication & anti-replay. */
export function normalizePaymentRef(raw?: string | null): string {
  if (!raw) return '';
  const labeled = raw.match(/(?:ref(?:erencia)?|op(?:eraci[oó]n)?|comp(?:robante)?|nro|#)\s*[:.#-]?\s*([0-9]{6,14})/i);
  if (labeled) return labeled[1];
  const digits = raw.replace(/\D/g, '');
  if (digits.length >= 6 && digits.length <= 14) return digits;
  const standalone = raw.match(/\b([0-9]{6,14})\b/);
  return standalone ? standalone[1] : raw.trim().toUpperCase();
}

function isSlotDraftOccupied(slot: OpDraft): boolean {
  return (
    slot.vesAmount > 0 ||
    slot.usdtAmount > 0 ||
    Boolean(slot.counterpartyId) ||
    Boolean(slot.payerName?.trim())
  );
}

/**
 * Deterministically matches an inbound bank payment against the 3 transit slots in `/log`.
 * Priority:
 * 1. Occupied slot whose VES amount matches within ±1.50 VES (EXACT_AMOUNT).
 * 2. Occupied slot whose bankAccountId or notes reference the same bank code (BANK_ONLY).
 * 3. First empty transit slot (FREE_SLOT).
 */
export function matchPaymentToSlots(
  payment: Pick<InboundPaymentItem, 'bank' | 'amountVes'>,
  slots: readonly OpDraft[],
): SlotMatchResult {
  const bankNorm = (payment.bank || '').trim().toUpperCase();

  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    if (
      isSlotDraftOccupied(slot) &&
      payment.amountVes > 0 &&
      slot.vesAmount > 0 &&
      Math.abs(slot.vesAmount - payment.amountVes) <= 1.5
    ) {
      return {
        matchedSlotIndex: i,
        confidence: 'EXACT_AMOUNT',
        reason: `Monto coincide con Slot #${i + 1} (${slot.vesAmount.toLocaleString('es-VE')} Bs)`,
      };
    }
  }

  if (bankNorm) {
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      const slotBankHint = `${slot.bankAccountId ?? ''} ${slot.merchantNote ?? ''} ${slot.notes ?? ''}`.toUpperCase();
      if (isSlotDraftOccupied(slot) && slotBankHint.includes(bankNorm)) {
        return {
          matchedSlotIndex: i,
          confidence: 'BANK_ONLY',
          reason: `Banco ${bankNorm} coincide con Slot #${i + 1}`,
        };
      }
    }
  }

  for (let i = 0; i < slots.length; i++) {
    if (!isSlotDraftOccupied(slots[i])) {
      return {
        matchedSlotIndex: i,
        confidence: 'FREE_SLOT',
        reason: `Slot #${i + 1} disponible para cargar comprobante`,
      };
    }
  }

  return {
    matchedSlotIndex: 0,
    confidence: 'NONE',
    reason: 'Todos los slots están ocupados; se sugiere cargar sobre Slot #1 tras revisión',
  };
}

/**
 * Checks whether an inbound payment's reference already exists in the Operation ledger (Anti-Replay).
 */
export function findDuplicateOperationForPayment(
  payment: Pick<InboundPaymentItem, 'reference'>,
  operations: readonly Operation[],
): Operation | null {
  const ref = normalizePaymentRef(payment.reference);
  if (!ref || ref.length < 6) return null;

  for (const op of operations) {
    const candidates = [
      normalizePaymentRef(op.receiptReference),
      normalizePaymentRef(op.merchantNote),
      normalizePaymentRef(op.notes),
    ];
    if (candidates.some((c) => c === ref)) {
      return op;
    }
  }
  return null;
}

@Injectable({ providedIn: 'root' })
export class InboundPaymentQueueService {
  private readonly clipboardService = inject(ClipboardPaymentService, { optional: true });
  private readonly gatewayService = inject(InboundGatewayService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  private readonly itemsSignal = signal<InboundPaymentItem[]>([]);
  readonly items = this.itemsSignal.asReadonly();
  readonly pendingItems = computed(() =>
    this.itemsSignal().filter((item) => item.status === 'PENDING_CONFIRMATION'),
  );
  readonly pendingCount = computed(() => this.pendingItems().length);

  private unsubscribeElectron: (() => void) | null = null;

  constructor() {
    this.bindElectronBridge();
    this.bindGatewayStream();
    this.bindClipboardSignal();

    this.destroyRef.onDestroy(() => {
      if (this.unsubscribeElectron) {
        this.unsubscribeElectron();
        this.unsubscribeElectron = null;
      }
    });
  }

  private bindElectronBridge(): void {
    const db = getElectronInboundDb();
    if (!db) return;

    if (typeof db.onInboundBankPayment === 'function') {
      this.unsubscribeElectron = db.onInboundBankPayment((raw) => {
        this.ingestRawElectronEvent(raw);
      });
    }
    void this.refreshFromElectronDb();
  }

  private bindGatewayStream(): void {
    if (!this.gatewayService?.receipt$) return;
    this.gatewayService.receipt$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((ev) => {
        const rec = ev as unknown as Record<string, unknown>;
        const amount = Number(rec['amountFiat'] ?? rec['amount'] ?? 0);
        const ref = String(rec['reference'] ?? rec['referenceCode'] ?? '').trim();
        const bank = String(rec['bank'] ?? rec['bankName'] ?? rec['bankRailId'] ?? 'BANCO').trim();
        if (amount <= 0 && !ref) return;
        this.enqueue({
          source: 'INBOUND_GATEWAY',
          bank: bank.toUpperCase(),
          reference: ref,
          amountVes: Number.isFinite(amount) ? amount : 0,
          payerName: rec['payerName'] ? String(rec['payerName']) : undefined,
          payerIdDoc: rec['payerIdDoc'] ? String(rec['payerIdDoc']) : undefined,
          rawText: rec['rawText'] ? String(rec['rawText']) : undefined,
          receivedAt: Date.now(),
        });
      });
  }

  private bindClipboardSignal(): void {
    if (!this.clipboardService) return;
    effect(() => {
      const detected: ClipboardPaymentPayload | null = this.clipboardService!.detectedPayment();
      if (!detected || detected.currency !== 'VES') return;
      this.enqueue({
        source: 'CLIPBOARD',
        bank: (detected.bank || detected.bankDisplayName || 'BANCO').toUpperCase(),
        reference: detected.reference || '',
        amountVes: detected.amount > 0 ? detected.amount : 0,
        payerName: detected.payerName,
        payerIdDoc: detected.payerId,
        rawText: detected.rawText,
        receivedAt: detected.timestamp || Date.now(),
      });
    });
  }

  async refreshFromElectronDb(limit = 20): Promise<number> {
    const db = getElectronInboundDb();
    if (!db?.listInboundBankEvents) return 0;
    try {
      const rows = await db.listInboundBankEvents({ limit });
      let added = 0;
      if (Array.isArray(rows)) {
        for (const row of rows) {
          if (this.ingestRawElectronEvent(row)) added++;
        }
      }
      return added;
    } catch {
      return 0;
    }
  }

  ingestRawElectronEvent(raw: unknown): boolean {
    if (!raw || typeof raw !== 'object') return false;
    const r = raw as Record<string, unknown>;
    const status = String(r['status'] ?? 'PENDING').toUpperCase();
    if (status === 'MATCHED' || status === 'DISMISSED') return false;

    const amount = Number(r['amountFiat'] ?? r['amount_fiat'] ?? 0);
    const ref = String(r['reference'] ?? '').trim();
    const bank = String(r['bank'] ?? 'BANCO').trim().toUpperCase();
    if (amount <= 0 && !ref) return false;

    return this.enqueue({
      source: 'IMAP_SQLITE',
      bank,
      reference: ref,
      amountVes: Number.isFinite(amount) ? amount : 0,
      payerName: r['payerName'] ? String(r['payerName']) : undefined,
      payerIdDoc: r['payerIdDoc'] ? String(r['payerIdDoc']) : undefined,
      rawText: r['rawText'] ? String(r['rawText']) : undefined,
      receivedAt: Number(r['receivedAt'] ?? Date.now()) || Date.now(),
    });
  }

  enqueue(input: Omit<InboundPaymentItem, 'id' | 'status'>): boolean {
    const normRef = normalizePaymentRef(input.reference);
    const dedupeKey =
      normRef.length >= 6
        ? `REF:${normRef}`
        : `AMT:${input.bank.toUpperCase()}:${input.amountVes.toFixed(2)}:${Math.floor(input.receivedAt / 60_000)}`;

    const existing = this.itemsSignal();
    if (existing.some((item) => item.id === dedupeKey)) {
      return false;
    }

    const nextItem: InboundPaymentItem = {
      ...input,
      id: dedupeKey,
      reference: normRef || input.reference,
      status: 'PENDING_CONFIRMATION',
    };
    this.itemsSignal.set([nextItem, ...existing].slice(0, 50));
    return true;
  }

  markApplied(id: string): void {
    this.itemsSignal.update((list) =>
      list.map((item) => (item.id === id ? { ...item, status: 'APPLIED' } : item)),
    );
  }

  dismiss(id: string): void {
    this.itemsSignal.update((list) =>
      list.map((item) => (item.id === id ? { ...item, status: 'DISMISSED' } : item)),
    );
  }

  clearAll(): void {
    this.itemsSignal.set([]);
  }
}
