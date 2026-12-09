/**
 * Pure PnP operation-log aggregation (framework-agnostic).
 * Running PnL / capital / exposure / discipline-streak math for the operation ledger.
 * No network, no Angular.
 */

export interface Operation {
  /** stable id (uuid from the recording shell). */
  id: string;
  /** ISO timestamp of when the operation was recorded. */
  timestamp: string;
  /** buy (spend VES to acquire USDT), sell (receive VES for USDT), or assign (treasury allocation). */
  type: 'buy' | 'sell' | 'assign';
  /** trading pair the operation belongs to. */
  pair: 'USDT' | 'EUR';
  /** VES spent/received on the VES leg. */
  vesAmount: number;
  /** USDT amount moved on the USDT leg. */
  usdtAmount: number;
  /** observed price (VES per USDT) for this operation. */
  price: number;
  /** counterparty / merchant note. */
  merchantNote: string;
  /** fees paid in VES. */
  fees: number;
  /** free-form notes. */
  notes: string;
  /** whether the operator tagged this operation as error-free (discipline ladder). */
  errorFree: boolean;
  /** operation cycle duration in milliseconds (if timed). */
  durationMs?: number;
  /** trading session id this operation was executed under (if any). */
  sessionId?: string;
  /** bank account id used for local fiat settlement (if assigned). */
  bankAccountId?: string;
  /** counterparty CRM identifier (if matched). */
  counterpartyId?: string;
  /** bank account holder name observed on the transfer receipt (for anti-triangulation audit). */
  payerName?: string;
  /** active operator who recorded this operation (shift turn). */
  operatorId?: string;
  /** display name of the active operator. */
  operatorName?: string;
  /** optional receipt screenshot base64 or attachment URL for forensic audit. */
  receiptImage?: string;
  /** bank confirmation or transfer reference number. */
  receiptReference?: string;
  /** Evidence Vault artifact filename linked 1:1 with this operation. */
  evidenceFilename?: string;
  /** Real SHA-256 hex digest returned by Electron Evidence Vault when archived. */
  evidenceSha256?: string;
  /** ISO timestamp of Evidence Vault archival. */
  evidenceSavedAt?: string;
  /** Binance P2P order number when hydrated/synced from Merchant SAPI. */
  binanceOrderNumber?: string;
}

import {
  computeFifoAccounting,
  type FifoAccountingSummary,
} from './inventory-accounting';

export interface LogSummary {
  /** number of recorded operations. */
  operations: number;
  /** gross profit/loss in VES = Realized PnL via FIFO on closed lots minus fees. */
  pnlVes: number;
  /** PnL expressed in USDT using matched trade rates or volume-weighted average price. */
  pnlUsdt: number;
  /** net VES tied up = Σ buy VES − Σ sell proceeds. Negative means VES freed. */
  capitalDeployed: number;
  /** net USDT held = Σ buy USDT − Σ sell USDT. */
  exposure: number;
  /** trailing count of consecutive error-free operations. */
  zeroErrorStreak: number;
  /** institutional FIFO inventory accounting details. */
  fifo: FifoAccountingSummary;
}

/**
 * Filter operations by active operator ID.
 * When `operatorId` is undefined, returns all operations unchanged.
 */
export function filterOpsByOperator(ops: readonly Operation[], operatorId?: string): Operation[] {
  if (!operatorId) return [...ops];
  return ops.filter((o) => o.operatorId === operatorId);
}

/**
 * Compute a per-operator summary: count and PnL filtered by operator.
 */
export function computeOperatorSummary(ops: readonly Operation[], operatorId?: string): LogSummary {
  const filtered = filterOpsByOperator(ops, operatorId);
  return computeLogSummary(filtered);
}

/**
 * Aggregate a list of operations into a running summary.
 * Pure and deterministic: same input always yields the same summary.
 */
export function computeLogSummary(ops: readonly Operation[]): LogSummary {
  let buyVes = 0;
  let sellVes = 0;
  let buyUsdt = 0;
  let sellUsdt = 0;
  let fees = 0;

  for (const o of ops) {
    if (o.type === 'assign') {
      // Treasury allocations record fiat deposits; they are not buy/sell trades, so
      // they must not disturb PnL, capital deployment, or exposure.
      continue;
    }
    if (o.type === 'buy') {
      buyVes += o.vesAmount;
      buyUsdt += o.usdtAmount;
    } else {
      // Prefer the recorded VES leg when present; fall back to price×USDT for legacy entries.
      sellVes += o.vesAmount > 0 ? o.vesAmount : o.usdtAmount * o.price;
      sellUsdt += o.usdtAmount;
    }
    fees += o.fees;
  }

  const fifo = computeFifoAccounting(ops);

  // When FIFO matches exist, realized PnL is mathematically accurate per lot.
  // When no trades have matched yet (e.g. only buy inventory or empty log),
  // realizedPnlVes is -totalFeesVes (or 0 if no fees).
  const pnlVes =
    fifo.matches.length > 0
      ? fifo.realizedPnlVes
      : sellVes > 0 && buyVes > 0
        ? Math.round((sellVes - buyVes - fees) * 100) / 100
        : fifo.realizedPnlVes;

  const denomUsdt = buyUsdt + sellUsdt;
  const weightedAvg = denomUsdt > 0 ? (buyVes + sellVes) / denomUsdt : 0;
  const pnlUsdt =
    fifo.matches.length > 0 && fifo.realizedPnlUsdt !== 0
      ? fifo.realizedPnlUsdt
      : weightedAvg > 0
        ? Math.round((pnlVes / weightedAvg) * 100) / 100
        : 0;

  const exposure = buyUsdt - sellUsdt;
  const capitalDeployed = buyVes - sellVes;

  let zeroErrorStreak = 0;
  for (let i = ops.length - 1; i >= 0; i--) {
    if (ops[i].errorFree) zeroErrorStreak++;
    else break;
  }

  return {
    operations: ops.length,
    pnlVes,
    pnlUsdt,
    capitalDeployed,
    exposure,
    zeroErrorStreak,
    fifo,
  };
}
