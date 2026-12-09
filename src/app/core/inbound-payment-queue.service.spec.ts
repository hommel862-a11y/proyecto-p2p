import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach } from 'vitest';
import {
  InboundPaymentQueueService,
  matchPaymentToSlots,
  findDuplicateOperationForPayment,
  normalizePaymentRef,
} from './inbound-payment-queue.service';
import type { Operation } from '@p2p/core';
import type { OpDraft } from '../features/operation-log/operation-form.component';

function draft(over: Partial<OpDraft> = {}): OpDraft {
  return {
    type: 'buy',
    pair: 'USDT',
    vesAmount: 0,
    usdtAmount: 0,
    price: 0,
    merchantNote: '',
    fees: 0,
    notes: '',
    errorFree: false,
    bankAccountId: '',
    counterpartyId: '',
    payerName: '',
    ...over,
  };
}

describe('InboundPaymentQueueService', () => {
  let service: InboundPaymentQueueService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [InboundPaymentQueueService],
    });
    service = TestBed.inject(InboundPaymentQueueService);
    service.clearAll();
  });

  it('deduplicates payments arriving from multiple sources with the same bank reference', () => {
    const first = service.enqueue({
      source: 'IMAP_SQLITE',
      bank: 'BANESCO',
      reference: 'Ref: 94827165',
      amountVes: 16560,
      receivedAt: 1_700_000_000_000,
    });
    const duplicate = service.enqueue({
      source: 'CLIPBOARD',
      bank: 'BANESCO',
      reference: '94827165',
      amountVes: 16560,
      receivedAt: 1_700_000_005_000,
    });

    expect(first).toBe(true);
    expect(duplicate).toBe(false);
    expect(service.pendingCount()).toBe(1);
    expect(service.pendingItems()[0].reference).toBe('94827165');
  });

  it('matches inbound payment to exact-amount transit slot, bank slot, or free slot', () => {
    const slots = [
      draft({ type: 'sell', vesAmount: 16560, usdtAmount: 20, bankAccountId: 'banesco-pm-1' }),
      draft({ type: 'buy', vesAmount: 25000, usdtAmount: 30, bankAccountId: 'mercantil-pm-1' }),
      draft(),
    ];

    const exact = matchPaymentToSlots({ bank: 'BANESCO', amountVes: 16560.5 }, slots);
    expect(exact.matchedSlotIndex).toBe(0);
    expect(exact.confidence).toBe('EXACT_AMOUNT');

    const bankMatch = matchPaymentToSlots({ bank: 'MERCANTIL', amountVes: 9999 }, slots);
    expect(bankMatch.matchedSlotIndex).toBe(1);
    expect(bankMatch.confidence).toBe('BANK_ONLY');

    const freeSlot = matchPaymentToSlots({ bank: 'BDV', amountVes: 4500 }, slots);
    expect(freeSlot.matchedSlotIndex).toBe(2);
    expect(freeSlot.confidence).toBe('FREE_SLOT');
  });

  it('detects anti-replay duplicate references across existing Operation ledger entries', () => {
    const ops: Operation[] = [
      {
        id: 'op-existing',
        timestamp: '2026-12-09T10:00:00.000Z',
        type: 'sell',
        pair: 'USDT',
        vesAmount: 16560,
        usdtAmount: 20,
        price: 828,
        merchantNote: 'Pago Movil Ref: 88776655',
        fees: 0,
        notes: '',
        errorFree: true,
      },
    ];

    expect(normalizePaymentRef('Comp #88776655')).toBe('88776655');
    const dup = findDuplicateOperationForPayment({ reference: '88776655' }, ops);
    expect(dup?.id).toBe('op-existing');

    const clean = findDuplicateOperationForPayment({ reference: '11223344' }, ops);
    expect(clean).toBeNull();
  });

  it('transitions items cleanly via markApplied and dismiss without mutating ledger', () => {
    service.enqueue({
      source: 'INBOUND_GATEWAY',
      bank: 'BDV',
      reference: '55443322',
      amountVes: 8000,
      receivedAt: Date.now(),
    });
    const id = service.pendingItems()[0].id;
    service.markApplied(id);
    expect(service.pendingCount()).toBe(0);

    service.enqueue({
      source: 'IMAP_SQLITE',
      bank: 'MERCANTIL',
      reference: '66778899',
      amountVes: 12000,
      receivedAt: Date.now(),
    });
    service.dismiss(service.pendingItems()[0].id);
    expect(service.pendingCount()).toBe(0);
  });
});
