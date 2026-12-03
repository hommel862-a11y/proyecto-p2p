/**
 * Brechas ejecutables para arbitraje cross-exchange y anclas Cotizave.
 *
 * REGLA DE ORO ("solo brechas ejecutables"): una brecha se emite ÚNICAMENTE
 * cuando los dos lados son libros de órdenes reales. Todo lo demás es un ancla
 * indicativa o tasa de referencia única con `NO_GAP`.
 */

import { computeTriangulationGap, type CotizaveRate } from '@p2p/core';
import type { CotizaveRatesProvenance } from './cotizave.service';
import type { MarketDataMode } from './bybit-p2p.service';

export interface TriangulationGaps {
  gapVes: number | null;
  gapPct: number | null;
}

export const NO_GAP: TriangulationGaps = { gapVes: null, gapPct: null };

export type TriangulationRowKind = 'executable' | 'anchor' | 'reference';

export interface LiveBookLeg {
  payPrice: number;
  receivePrice: number;
}

export interface VenueBooks {
  binance: LiveBookLeg | null;
  bybit: LiveBookLeg | null;
}

export const EXECUTABLE_MARKET = 'bybit';

const REFERENCE_MARKETS = new Set(['oficial', 'bcv', 'parallel']);

export const ANCHOR_LABEL =
  'Ancla indicativa: es el mid que publica Cotizave, no un libro de órdenes. Sin oferta ni demanda no hay brecha ejecutable.';
export const REFERENCE_LABEL =
  'Tasa de referencia única (señal regulatoria, no libro). El diferencial oficial-paralelo se mide aparte, en el reporte /bcv.';
export const EXECUTABLE_LABEL =
  'Dos libros de órdenes en vivo: la brecha se puede ejecutar en ambos sentidos.';

export interface BybitQuoteEvidence {
  mode: MarketDataMode;
  bestSellOffer: { price: number } | null;
  bestBuyOffer: { price: number } | null;
  lastFetched: Date | null;
}

export interface BybitQuoteVerdict {
  leg: LiveBookLeg | null;
  reason: string;
}

function isPositive(v: number | undefined | null): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0;
}

export function resolveBybitBook(evidence: BybitQuoteEvidence): BybitQuoteVerdict {
  if (evidence.mode !== 'live') {
    return {
      leg: null,
      reason:
        'Bybit está en modo demo: sus precios por defecto no son un libro de órdenes, así que no hay brecha ejecutable.',
    };
  }
  if (!evidence.lastFetched) {
    return {
      leg: null,
      reason:
        'Bybit no registró ninguna consulta en vivo: los precios por defecto de demo no son una cotización y no pueden generar una brecha.',
    };
  }
  const payPrice = evidence.bestSellOffer?.price;
  const receivePrice = evidence.bestBuyOffer?.price;
  if (!isPositive(payPrice) || !isPositive(receivePrice)) {
    return {
      leg: null,
      reason:
        'Bybit no tiene las dos puntas reales del libro: sin oferta compradora y vendedora no se puede cruzar nada.',
    };
  }
  return { leg: { payPrice, receivePrice }, reason: 'Libro de Bybit en vivo.' };
}

export function computeExecutableGaps(books: VenueBooks): {
  gapForward: TriangulationGaps;
  gapReverse: TriangulationGaps;
} {
  const { binance, bybit } = books;
  if (!binance || !bybit) {
    return { gapForward: NO_GAP, gapReverse: NO_GAP };
  }
  return {
    gapForward: computeTriangulationGap(
      { bid: binance.payPrice },
      { ask: bybit.receivePrice },
    ),
    gapReverse: computeTriangulationGap({ bid: bybit.payPrice }, { ask: binance.receivePrice }),
  };
}

export interface TriangulationRow {
  market: string;
  kind: TriangulationRowKind;
  payPrice: number | null;
  receivePrice: number | null;
  mid: number | null;
  label: string;
  updated_at: string | undefined;
  provenance: CotizaveRatesProvenance;
  fetchedAt: Date | null;
  dataAge: string;
  gapForward: TriangulationGaps;
  gapReverse: TriangulationGaps;
}

export interface TriangulationLineage {
  provenance: CotizaveRatesProvenance;
  fetchedAt: Date | null;
  dataAge: string;
}

export function buildTriangulationRow(
  market: string,
  rate: CotizaveRate,
  books: VenueBooks,
  executableGapReason: string,
  lineage: TriangulationLineage,
): TriangulationRow {
  const mid = isPositive(rate.mid) ? rate.mid : null;
  const base = {
    market,
    mid,
    updated_at: rate.updated_at,
    ...lineage,
  };

  if (REFERENCE_MARKETS.has(market)) {
    return {
      ...base,
      kind: 'reference',
      payPrice: null,
      receivePrice: null,
      label: REFERENCE_LABEL,
      gapForward: NO_GAP,
      gapReverse: NO_GAP,
    };
  }

  if (market === EXECUTABLE_MARKET) {
    if (!books.binance || !books.bybit) {
      return {
        ...base,
        kind: 'anchor',
        payPrice: null,
        receivePrice: null,
        label: executableGapReason,
        gapForward: NO_GAP,
        gapReverse: NO_GAP,
      };
    }
    return {
      ...base,
      kind: 'executable',
      payPrice: books.bybit.payPrice,
      receivePrice: books.bybit.receivePrice,
      label: EXECUTABLE_LABEL,
      ...computeExecutableGaps(books),
    };
  }

  return {
    ...base,
    kind: 'anchor',
    payPrice: null,
    receivePrice: null,
    label: ANCHOR_LABEL,
    gapForward: NO_GAP,
    gapReverse: NO_GAP,
  };
}
