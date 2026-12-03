import { describe, it, expect } from 'vitest';
import {
  ANCHOR_LABEL,
  EXECUTABLE_LABEL,
  NO_GAP,
  REFERENCE_LABEL,
  buildTriangulationRow,
  computeExecutableGaps,
  resolveBybitBook,
  type VenueBooks,
} from './executable-gaps';

describe('executable-gaps (Política Cero Demos · Solo Brechas Ejecutables)', () => {
  const lineage = {
    provenance: 'live' as const,
    fetchedAt: new Date('2026-10-01T12:00:00Z'),
    dataAge: 'hace 2 min',
  };

  it('rejects Bybit demo prices as non-executable', () => {
    const verdict = resolveBybitBook({
      mode: 'demo',
      bestSellOffer: null,
      bestBuyOffer: null,
      lastFetched: null,
    });
    expect(verdict.leg).toBeNull();
    expect(verdict.reason).toMatch(/demo/i);
  });

  it('rejects live-mode Bybit when no fetch or missing offers occurred', () => {
    const noFetch = resolveBybitBook({
      mode: 'live',
      bestSellOffer: { price: 810 },
      bestBuyOffer: { price: 816 },
      lastFetched: null,
    });
    expect(noFetch.leg).toBeNull();

    const partial = resolveBybitBook({
      mode: 'live',
      bestSellOffer: { price: 810 },
      bestBuyOffer: null,
      lastFetched: new Date(),
    });
    expect(partial.leg).toBeNull();
  });

  it('computes real forward and reverse executable gaps when both Binance and Bybit books are live', () => {
    const bybit = resolveBybitBook({
      mode: 'live',
      bestSellOffer: { price: 810 },
      bestBuyOffer: { price: 816 },
      lastFetched: new Date('2026-10-01T12:00:00Z'),
    });
    expect(bybit.leg).toEqual({ payPrice: 810, receivePrice: 816 });

    const books: VenueBooks = {
      binance: { payPrice: 815, receivePrice: 820 },
      bybit: bybit.leg,
    };
    const gaps = computeExecutableGaps(books);
    // Forward: pay 815 on Binance, receive 816 on Bybit => +1 VES
    expect(gaps.gapForward.gapVes).toBe(1);
    // Reverse: pay 810 on Bybit, receive 820 on Binance => +10 VES
    expect(gaps.gapReverse.gapVes).toBe(10);
  });

  it('returns NO_GAP when either venue book is missing', () => {
    const gaps = computeExecutableGaps({
      binance: { payPrice: 815, receivePrice: 820 },
      bybit: null,
    });
    expect(gaps.gapForward).toEqual(NO_GAP);
    expect(gaps.gapReverse).toEqual(NO_GAP);
  });

  it('marks Cotizave mid-only venues as anchor and oficial/parallel as reference with NO_GAP', () => {
    const books: VenueBooks = {
      binance: { payPrice: 815, receivePrice: 820 },
      bybit: { payPrice: 810, receivePrice: 816 },
    };

    const bybitRow = buildTriangulationRow(
      'bybit',
      { market: 'bybit', type: 'p2p', mid: 813.1 },
      books,
      '',
      lineage,
    );
    expect(bybitRow.kind).toBe('executable');
    expect(bybitRow.label).toBe(EXECUTABLE_LABEL);
    expect(bybitRow.gapForward.gapVes).toBe(1);

    const bitgetRow = buildTriangulationRow(
      'bitget',
      { market: 'bitget', type: 'p2p', mid: 959.2 },
      books,
      '',
      lineage,
    );
    expect(bitgetRow.kind).toBe('anchor');
    expect(bitgetRow.label).toBe(ANCHOR_LABEL);
    expect(bitgetRow.gapForward).toEqual(NO_GAP);

    const oficialRow = buildTriangulationRow(
      'oficial',
      { market: 'oficial', type: 'reference', mid: 857.88 },
      books,
      '',
      lineage,
    );
    expect(oficialRow.kind).toBe('reference');
    expect(oficialRow.label).toBe(REFERENCE_LABEL);
    expect(oficialRow.gapForward).toEqual(NO_GAP);
  });
});
