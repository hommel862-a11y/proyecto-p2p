/**
 * Pure domain logic for Spread Quality Score (SQS) and Venezuelan P2P Arbitrage Fee Cascades.
 * Framework-agnostic, deterministic, no side effects, no Angular dependencies.
 */

import { type BankCode } from './accounts';

export type SpreadQualityVerdict = 'OPTIMAL' | 'HEALTHY' | 'CAUTION' | 'TOXIC';
export type P2PRole = 'MAKER' | 'TAKER';

export interface BankFeeStructure {
  bankCode: BankCode;
  name: string;
  pagoMovilFeePct: number; // e.g. 0.003 (0.3%)
  transferSameBankFeePct: number; // 0%
  transferInterbankFeePct: number; // e.g. 0.003 (0.3%)
  igtfPct: number; // e.g. 0 for natural persons local currency
  velocityScore: number; // 0 to 100 (ease and speed of turnover in VE market)
}

/**
 * Known fee tables for Venezuelan retail banking channels in P2P settlements.
 */
export const VENEZUELAN_BANK_FEES: Record<BankCode, BankFeeStructure> = {
  BANESCO: {
    bankCode: 'BANESCO',
    name: 'Banesco Banco Universal',
    pagoMovilFeePct: 0.003,
    transferSameBankFeePct: 0,
    transferInterbankFeePct: 0.003,
    igtfPct: 0,
    velocityScore: 95, // High liquidity, fast clearing
  },
  MERCANTIL: {
    bankCode: 'MERCANTIL',
    name: 'Mercantil Banco',
    pagoMovilFeePct: 0.003,
    transferSameBankFeePct: 0,
    transferInterbankFeePct: 0.003,
    igtfPct: 0,
    velocityScore: 90,
  },
  BDV: {
    bankCode: 'BDV',
    name: 'Banco de Venezuela',
    pagoMovilFeePct: 0.003,
    transferSameBankFeePct: 0,
    transferInterbankFeePct: 0.003,
    igtfPct: 0,
    velocityScore: 85,
  },
  BANCAMIGA: {
    bankCode: 'BANCAMIGA',
    name: 'Bancamiga',
    pagoMovilFeePct: 0.003,
    transferSameBankFeePct: 0,
    transferInterbankFeePct: 0.003,
    igtfPct: 0,
    velocityScore: 80,
  },
  PROVINCIAL: {
    bankCode: 'PROVINCIAL',
    name: 'BBVA Provincial',
    pagoMovilFeePct: 0.003,
    transferSameBankFeePct: 0,
    transferInterbankFeePct: 0.003,
    igtfPct: 0,
    velocityScore: 75,
  },
  BNC: {
    bankCode: 'BNC',
    name: 'Banco Nacional de Crédito',
    pagoMovilFeePct: 0.003,
    transferSameBankFeePct: 0,
    transferInterbankFeePct: 0.003,
    igtfPct: 0,
    velocityScore: 82,
  },
  BANCARIBE: {
    bankCode: 'BANCARIBE',
    name: 'Bancaribe',
    pagoMovilFeePct: 0.003,
    transferSameBankFeePct: 0,
    transferInterbankFeePct: 0.003,
    igtfPct: 0,
    velocityScore: 78,
  },
  BANPLUS: {
    bankCode: 'BANPLUS',
    name: 'Banplus',
    pagoMovilFeePct: 0.003,
    transferSameBankFeePct: 0,
    transferInterbankFeePct: 0.003,
    igtfPct: 0,
    velocityScore: 72,
  },
  OTRO: {
    bankCode: 'OTRO',
    name: 'Otro Banco / Sistema General',
    pagoMovilFeePct: 0.003,
    transferSameBankFeePct: 0,
    transferInterbankFeePct: 0.003,
    igtfPct: 0,
    velocityScore: 60,
  },
};

export interface ArbitrageCycleInput {
  capitalUsdt: number;
  buyPrice: number; // VES per USDT
  sellPrice: number; // VES per USDT
  buyRole: P2PRole; // MAKER (e.g. 0.25% commission) or TAKER (0%)
  sellRole: P2PRole; // MAKER or TAKER
  sourceBank: BankCode; // Bank used when buying/paying
  targetBank: BankCode; // Bank used when selling/receiving
  isInterbank: boolean; // Did it clear via interbank Pago Movil / Transfer?
  makerFeeRate?: number; // Default 0.0025 (0.25%)
  /** When true, interbank Pago Movil fee applies only to outbound sender leg (VE retail rail). Default false for legacy compatibility. */
  interbankSenderOnly?: boolean;
  /** Optional IGTF tax rate as fraction (e.g. 0.03 = 3%). Default 0. */
  igtfPct?: number;
  /** Optional flat crypto network/withdrawal fee in USDT (e.g. 1.0 TRC20). Default 0. */
  networkFeeUsdt?: number;
  /** Optional extra fixed operational expense per cycle in VES. Default 0. */
  extraFixedFeeVes?: number;
  /** Hours capital sits in VES before re-entering USDT (devaluation drag). Default 0. */
  holdHoursInVes?: number;
  /** Daily VES devaluation percentage (e.g. 0.5 = 0.5%/day) used with holdHoursInVes. Default 0. */
  dailyDevaluationPct?: number;
}

export interface ArbitrageCycleResult {
  capitalUsdt: number;
  capitalVesInvested: number;
  cryptoGrossProceedsUsdt: number;
  binanceFeeUsdt: number;
  netCryptoUsdt: number;
  grossProceedsVes: number;
  bankFeesVes: number;
  netProceedsVes: number;
  netGainVes: number;
  netGainUsd: number;
  roiCyclePct: number; // e.g. 1.25%
  spreadNominalPct: number; // ((sellPrice - buyPrice) / buyPrice) * 100
  effectiveFeeDragPct: number; // spreadNominalPct - roiCyclePct
  igtfFeeVes?: number;
  networkFeeVes?: number;
  extraFixedFeeVes?: number;
  vesHoldErosionUsdt?: number;
  realNetGainUsdt?: number;
  breakEvenSellPrice?: number;
}

export interface TargetSellSolveInput extends Omit<ArbitrageCycleInput, 'sellPrice'> {
  targetNetRoiPct: number;
}

export interface TargetSellSolveResult {
  breakEvenSellPrice: number;
  targetSellPrice: number;
  netSoldCryptoUsdt: number;
  effectiveSellMultiplier: number;
}

export interface OrderbookVwapTier {
  level: number;
  price: number;
  filledUsdt: number;
  cumulativeUsdt: number;
  sharePct: number;
}

export interface OrderbookVwapResult {
  vwapPrice: number;
  bestPrice: number;
  slippagePct: number;
  filledUsdt: number;
  fullyFilled: boolean;
  tiers: OrderbookVwapTier[];
}

export interface RoleOrientedBookPrices {
  buyPrice: number;
  sellPrice: number;
  buyVwap: OrderbookVwapResult;
  sellVwap: OrderbookVwapResult;
  bidTop: number;
  askTop: number;
}

export interface VelocityProjection {
  cyclesPerDay: number;
  dailyGainVes: number;
  dailyGainUsd: number;
  weeklyGainUsd: number;
  monthlyGainUsd: number;
  dailyBankVolumeVes: number;
}

export interface SpreadQualityInput {
  buyPrice: number;
  sellPrice: number;
  volatility4hPct?: number; // Estimated price shift stddev or range in last 4h (e.g. 0.5%)
  bankCode?: BankCode; // Primary operational bank
  sourceBank?: BankCode;
  targetBank?: BankCode;
  isInterbank?: boolean;
  capitalUsdt?: number;
  accountUsagePct?: number; // Consumed limit % (0 to 100)
  buyRole?: P2PRole;
  sellRole?: P2PRole;
}

export type SpreadQualityFactorKey = 'netMargin' | 'safety' | 'velocity' | 'limitHealth';
export type SpreadQualityTone = 'optimal' | 'healthy' | 'caution' | 'toxic';

export interface SpreadQualityResult {
  score: number; // 0 to 100
  verdict: SpreadQualityVerdict;
  verdictTone: SpreadQualityTone;
  verdictLabel: string;
  verdictColor: string; // Backward-compatible hex reference
  nominalSpreadPct: number;
  netSpreadPct: number;
  safetyCorridorPct: number;
  factors: {
    netMarginScore: number; // 0 to 100 (35% weight)
    safetyScore: number; // 0 to 100 (25% weight)
    velocityScore: number; // 0 to 100 (25% weight)
    limitHealthScore: number; // 0 to 100 (15% weight)
  };
  weakestFactor: SpreadQualityFactorKey;
  causalHint: string;
  recommendation: string;
}

export interface ReverseGoalInput {
  dailyTargetUsd: number;
  availableCapitalUsdt: number;
  buyPrice: number;
  sellPrice: number;
  bankCode: BankCode;
  buyRole?: P2PRole;
  sellRole?: P2PRole;
  isInterbank?: boolean;
  makerFeeRate?: number;
  interbankSenderOnly?: boolean;
  igtfPct?: number;
  networkFeeUsdt?: number;
  extraFixedFeeVes?: number;
}

export interface ReverseGoalResult {
  dailyTargetUsd: number;
  availableCapitalUsdt: number;
  netGainPerCycleUsd: number;
  roiCyclePct: number;
  requiredCycles: number; // Number of full roundtrips needed
  totalDailyBankVolumeVes: number;
  isFeasible: boolean; // Feasible without inhuman turnover (>12 cycles is risky)
  warning?: string;
}

/**
 * Simulates a complete P2P Arbitrage cycle with full cascading deductions.
 */
export function computeArbitrageCycle(input: ArbitrageCycleInput): ArbitrageCycleResult {
  const {
    capitalUsdt,
    buyPrice,
    sellPrice,
    buyRole,
    sellRole,
    sourceBank,
    targetBank,
    isInterbank,
    makerFeeRate = 0.0025, // 0.25% Binance P2P VES maker fee (feb-2026)
    interbankSenderOnly = false,
    igtfPct = 0,
    networkFeeUsdt = 0,
    extraFixedFeeVes = 0,
    holdHoursInVes = 0,
    dailyDevaluationPct = 0,
  } = input;

  if (
    !Number.isFinite(capitalUsdt) ||
    !Number.isFinite(buyPrice) ||
    !Number.isFinite(sellPrice) ||
    capitalUsdt <= 0 ||
    buyPrice <= 0 ||
    sellPrice <= 0
  ) {
    throw new Error('Capital and prices must be finite positive numbers');
  }

  const safeIgtfPct = Number.isFinite(igtfPct) && igtfPct > 0 ? Math.min(0.25, igtfPct) : 0;
  const safeNetworkFeeUsdt =
    Number.isFinite(networkFeeUsdt) && networkFeeUsdt > 0 ? networkFeeUsdt : 0;
  const safeExtraFixedVes =
    Number.isFinite(extraFixedFeeVes) && extraFixedFeeVes > 0 ? extraFixedFeeVes : 0;
  const safeHoldHours =
    Number.isFinite(holdHoursInVes) && holdHoursInVes > 0 ? holdHoursInVes : 0;
  const safeDailyDeval =
    Number.isFinite(dailyDevaluationPct) && dailyDevaluationPct > 0 ? dailyDevaluationPct : 0;

  // 1. Fiat deployed to buy USDT:
  const capitalVesInvested = capitalUsdt * buyPrice;

  // 2. Binance fee deduction on buy leg (if Maker):
  const buyBinanceFeeUsdt = buyRole === 'MAKER' ? capitalUsdt * makerFeeRate : 0;
  const acquiredUsdt = capitalUsdt - buyBinanceFeeUsdt;

  // 3. Binance fee deduction on sell leg (if Maker) + optional crypto network fee:
  const sellBinanceFeeUsdt = sellRole === 'MAKER' ? acquiredUsdt * makerFeeRate : 0;
  const netSoldCryptoUsdt = Math.max(0, acquiredUsdt - sellBinanceFeeUsdt - safeNetworkFeeUsdt);
  const totalBinanceFeeUsdt = buyBinanceFeeUsdt + sellBinanceFeeUsdt;

  // 4. Fiat proceeds from selling:
  const grossProceedsVes = netSoldCryptoUsdt * sellPrice;
  const networkFeeVes = safeNetworkFeeUsdt * sellPrice;

  // 5. Bank fee deductions (source & target banking rail) + optional IGTF:
  const sourceFeeTable = VENEZUELAN_BANK_FEES[sourceBank] ?? VENEZUELAN_BANK_FEES.OTRO;
  const targetFeeTable = VENEZUELAN_BANK_FEES[targetBank] ?? VENEZUELAN_BANK_FEES.OTRO;

  const sourceBankFeeRate = isInterbank
    ? sourceFeeTable.transferInterbankFeePct
    : sourceFeeTable.transferSameBankFeePct;
  const sourceBankFeeVes = capitalVesInvested * sourceBankFeeRate;

  const targetBankFeeRate =
    isInterbank && !interbankSenderOnly ? targetFeeTable.pagoMovilFeePct : 0;
  const targetBankFeeVes = grossProceedsVes * targetBankFeeRate;
  const totalBankFeesVes = sourceBankFeeVes + targetBankFeeVes;
  const igtfFeeVes = grossProceedsVes * safeIgtfPct;

  // 6. Net proceeds and earnings:
  const netProceedsVes = grossProceedsVes - totalBankFeesVes - igtfFeeVes - safeExtraFixedVes;
  const netGainVes = netProceedsVes - capitalVesInvested;
  const netGainUsd = netGainVes / sellPrice;

  // 7. Exact VES hold devaluation erosion (dimensionally consistent: 0 when deval or holdHours = 0):
  const holdDevalFraction = (safeDailyDeval / 100) * (safeHoldHours / 24);
  const realNetGainUsdt =
    holdDevalFraction > 0
      ? netProceedsVes / (sellPrice * (1 + holdDevalFraction)) - capitalVesInvested / sellPrice
      : netGainUsd;
  const vesHoldErosionUsdt = Math.max(0, netGainUsd - realNetGainUsdt);

  // 8. Exact multiplicative break-even sell price:
  const effectiveSellMultiplier = Math.max(0.0001, 1 - targetBankFeeRate - safeIgtfPct);
  const breakEvenSellPrice =
    netSoldCryptoUsdt > 0
      ? (capitalVesInvested + sourceBankFeeVes + safeExtraFixedVes) /
        (netSoldCryptoUsdt * effectiveSellMultiplier)
      : 0;

  const roiCyclePct = (netGainVes / capitalVesInvested) * 100;
  const spreadNominalPct = ((sellPrice - buyPrice) / buyPrice) * 100;
  const effectiveFeeDragPct = spreadNominalPct - roiCyclePct;

  return {
    capitalUsdt,
    capitalVesInvested,
    cryptoGrossProceedsUsdt: capitalUsdt,
    binanceFeeUsdt: totalBinanceFeeUsdt,
    netCryptoUsdt: netSoldCryptoUsdt,
    grossProceedsVes,
    bankFeesVes: totalBankFeesVes,
    netProceedsVes,
    netGainVes,
    netGainUsd,
    roiCyclePct,
    spreadNominalPct,
    effectiveFeeDragPct,
    igtfFeeVes,
    networkFeeVes,
    extraFixedFeeVes: safeExtraFixedVes,
    vesHoldErosionUsdt,
    realNetGainUsdt,
    breakEvenSellPrice,
  };
}

/**
 * Exact closed-form multiplicative solver for break-even and target sell price.
 * Guarantees computeArbitrageCycle({ ...input, sellPrice: targetSellPrice }).roiCyclePct === targetNetRoiPct.
 */
export function solveTargetSellPriceForNetRoi(input: TargetSellSolveInput): TargetSellSolveResult {
  const {
    capitalUsdt,
    buyPrice,
    buyRole,
    sellRole,
    sourceBank,
    targetBank,
    isInterbank,
    makerFeeRate = 0.0025,
    interbankSenderOnly = false,
    igtfPct = 0,
    networkFeeUsdt = 0,
    extraFixedFeeVes = 0,
    targetNetRoiPct,
  } = input;

  if (
    !Number.isFinite(capitalUsdt) ||
    !Number.isFinite(buyPrice) ||
    capitalUsdt <= 0 ||
    buyPrice <= 0
  ) {
    return {
      breakEvenSellPrice: 0,
      targetSellPrice: 0,
      netSoldCryptoUsdt: 0,
      effectiveSellMultiplier: 1,
    };
  }

  const safeIgtfPct = Number.isFinite(igtfPct) && igtfPct > 0 ? Math.min(0.25, igtfPct) : 0;
  const safeNetworkFeeUsdt =
    Number.isFinite(networkFeeUsdt) && networkFeeUsdt > 0 ? networkFeeUsdt : 0;
  const safeExtraFixedVes =
    Number.isFinite(extraFixedFeeVes) && extraFixedFeeVes > 0 ? extraFixedFeeVes : 0;
  const safeTargetRoi = Number.isFinite(targetNetRoiPct) ? Math.max(0, targetNetRoiPct) : 0;

  const capitalVesInvested = capitalUsdt * buyPrice;
  const buyFee = buyRole === 'MAKER' ? capitalUsdt * makerFeeRate : 0;
  const acquired = capitalUsdt - buyFee;
  const sellFee = sellRole === 'MAKER' ? acquired * makerFeeRate : 0;
  const netSoldCryptoUsdt = Math.max(0, acquired - sellFee - safeNetworkFeeUsdt);

  const sourceFeeTable = VENEZUELAN_BANK_FEES[sourceBank] ?? VENEZUELAN_BANK_FEES.OTRO;
  const targetFeeTable = VENEZUELAN_BANK_FEES[targetBank] ?? VENEZUELAN_BANK_FEES.OTRO;
  const sourceBankFeeRate = isInterbank
    ? sourceFeeTable.transferInterbankFeePct
    : sourceFeeTable.transferSameBankFeePct;
  const sourceBankFeeVes = capitalVesInvested * sourceBankFeeRate;
  const targetBankFeeRate =
    isInterbank && !interbankSenderOnly ? targetFeeTable.pagoMovilFeePct : 0;
  const effectiveSellMultiplier = Math.max(0.0001, 1 - targetBankFeeRate - safeIgtfPct);

  if (netSoldCryptoUsdt <= 0) {
    return {
      breakEvenSellPrice: 0,
      targetSellPrice: 0,
      netSoldCryptoUsdt: 0,
      effectiveSellMultiplier,
    };
  }

  const denom = netSoldCryptoUsdt * effectiveSellMultiplier;
  const breakEvenSellPrice = (capitalVesInvested + sourceBankFeeVes + safeExtraFixedVes) / denom;
  const targetSellPrice =
    (capitalVesInvested * (1 + safeTargetRoi / 100) + sourceBankFeeVes + safeExtraFixedVes) / denom;

  return {
    breakEvenSellPrice,
    targetSellPrice,
    netSoldCryptoUsdt,
    effectiveSellMultiplier,
  };
}

/**
 * Computes volume-weighted average price (VWAP) across ordered L2 offers for a target ticket size.
 */
export function computeOrderbookVwapPrice(
  offers: readonly { price: number; availableAmount?: number; surplusAmount?: number }[],
  targetUsdt: number,
  fallbackPrice = 0,
): OrderbookVwapResult {
  const validOffers = offers.filter((o) => Number.isFinite(o.price) && o.price > 0);
  const bestPrice = validOffers.length > 0 ? validOffers[0].price : Math.max(0, fallbackPrice);
  const safeTarget = Number.isFinite(targetUsdt) && targetUsdt > 0 ? targetUsdt : 0;

  if (validOffers.length === 0 || safeTarget <= 0) {
    return {
      vwapPrice: bestPrice,
      bestPrice,
      slippagePct: 0,
      filledUsdt: 0,
      fullyFilled: false,
      tiers:
        bestPrice > 0 && safeTarget > 0
          ? [{ level: 1, price: bestPrice, filledUsdt: safeTarget, cumulativeUsdt: safeTarget, sharePct: 100 }]
          : [],
    };
  }

  let remaining = safeTarget;
  let totalCostVes = 0;
  let totalFilled = 0;
  const tiers: OrderbookVwapTier[] = [];

  for (let i = 0; i < validOffers.length && remaining > 0; i++) {
    const offer = validOffers[i];
    const avail = Number(offer.availableAmount ?? offer.surplusAmount ?? 0);
    const liquidity = Number.isFinite(avail) && avail > 0 ? avail : remaining;
    const take = Math.min(remaining, liquidity);
    if (take <= 0) continue;

    totalFilled += take;
    totalCostVes += take * offer.price;
    remaining -= take;

    tiers.push({
      level: tiers.length + 1,
      price: offer.price,
      filledUsdt: Number(take.toFixed(2)),
      cumulativeUsdt: Number(totalFilled.toFixed(2)),
      sharePct: Number(((take / safeTarget) * 100).toFixed(1)),
    });
  }

  const vwapPrice = totalFilled > 0 ? totalCostVes / totalFilled : bestPrice;
  const slippagePct = bestPrice > 0 ? Math.abs(((vwapPrice - bestPrice) / bestPrice) * 100) : 0;

  return {
    vwapPrice: Number(vwapPrice.toFixed(2)),
    bestPrice,
    slippagePct: Number(slippagePct.toFixed(3)),
    filledUsdt: Number(totalFilled.toFixed(2)),
    fullyFilled: remaining <= 0.01,
    tiers,
  };
}

/**
 * Resolves role-accurate (MAKER vs TAKER) buy/sell prices and ticket-size VWAP from a Binance P2P depth snapshot.
 * In Binance P2P:
 * - `buyOffers` (tradeType='BUY', asc) are Maker SELL ads (Ask book, higher price).
 * - `sellOffers` (tradeType='SELL', desc) are Maker BUY ads (Bid book, lower price).
 */
export function resolveRoleOrientedBookPrices(
  depth: {
    bestBuyPrice: number;
    bestSellPrice: number;
    buyOffers?: readonly { price: number; availableAmount?: number; surplusAmount?: number }[];
    sellOffers?: readonly { price: number; availableAmount?: number; surplusAmount?: number }[];
    fullBuyOffers?: readonly { price: number; availableAmount?: number; surplusAmount?: number }[];
    fullSellOffers?: readonly { price: number; availableAmount?: number; surplusAmount?: number }[];
  },
  buyRole: P2PRole,
  sellRole: P2PRole,
  capitalUsdt: number,
): RoleOrientedBookPrices {
  const rawAsks =
    (depth.fullBuyOffers?.length ?? 0) > 0 ? depth.fullBuyOffers! : (depth.buyOffers ?? []);
  const rawBids =
    (depth.fullSellOffers?.length ?? 0) > 0 ? depth.fullSellOffers! : (depth.sellOffers ?? []);
  const hasRealOffers = rawAsks.length > 0 || rawBids.length > 0;
  const isBinanceAskAboveBid = depth.bestBuyPrice >= depth.bestSellPrice;

  const askOffers = hasRealOffers ? rawAsks : [];
  const bidOffers = hasRealOffers ? rawBids : [];

  const askTop =
    askOffers.length > 0
      ? askOffers[0].price
      : isBinanceAskAboveBid
        ? depth.bestBuyPrice
        : depth.bestSellPrice;
  const bidTop =
    bidOffers.length > 0
      ? bidOffers[0].price
      : isBinanceAskAboveBid
        ? depth.bestSellPrice
        : depth.bestBuyPrice;

  const bidVwap = computeOrderbookVwapPrice(bidOffers, capitalUsdt, bidTop);
  const askVwap = computeOrderbookVwapPrice(askOffers, capitalUsdt, askTop);

  // MAKER buy competes on Bid book; TAKER buy consumes Ask book.
  const buyVwap = buyRole === 'MAKER' ? bidVwap : askVwap;
  // MAKER sell competes on Ask book; TAKER sell consumes Bid book.
  const sellVwap = sellRole === 'MAKER' ? askVwap : bidVwap;

  return {
    buyPrice: buyVwap.vwapPrice || (buyRole === 'MAKER' ? bidTop : askTop),
    sellPrice: sellVwap.vwapPrice || (sellRole === 'MAKER' ? askTop : bidTop),
    buyVwap,
    sellVwap,
    bidTop,
    askTop,
  };
}

/**
 * Projects multi-cycle earnings and required bank volumes across daily turnover rates.
 */
export function projectVelocityEarnings(
  cycle: ArbitrageCycleResult,
  turnoverRates: number[] = [1, 3, 5, 10],
): VelocityProjection[] {
  return turnoverRates.map((cycles) => {
    const dailyGainVes = cycle.netGainVes * cycles;
    const dailyGainUsd = cycle.netGainUsd * cycles;
    const weeklyGainUsd = dailyGainUsd * 7;
    const monthlyGainUsd = dailyGainUsd * 30;
    // Each cycle moves: buying fiat out + selling fiat in
    const dailyBankVolumeVes = (cycle.capitalVesInvested + cycle.netProceedsVes) * cycles;

    return {
      cyclesPerDay: cycles,
      dailyGainVes,
      dailyGainUsd,
      weeklyGainUsd,
      monthlyGainUsd,
      dailyBankVolumeVes,
    };
  });
}

/**
 * Calculates the Spread Quality Score (SQS: 0-100) combining net margin,
 * volatility cushion, bank rail velocity, and account limits.
 */
export function computeSpreadQualityScore(input: SpreadQualityInput): SpreadQualityResult {
  const {
    buyPrice,
    sellPrice,
    volatility4hPct = 0.4,
    bankCode = 'BANESCO',
    sourceBank,
    targetBank,
    isInterbank = false,
    capitalUsdt = 1000,
    accountUsagePct = 25,
    buyRole = 'MAKER',
    sellRole = 'MAKER',
  } = input;

  if (!Number.isFinite(buyPrice) || !Number.isFinite(sellPrice) || buyPrice <= 0 || sellPrice <= 0) {
    throw new Error('Prices must be positive');
  }

  const effectiveSourceBank = sourceBank ?? bankCode;
  const effectiveTargetBank = targetBank ?? bankCode;
  const safeCapital = Number.isFinite(capitalUsdt) && capitalUsdt > 0 ? capitalUsdt : 1000;
  const safeVolatility =
    Number.isFinite(volatility4hPct) && volatility4hPct >= 0 ? volatility4hPct : 0.4;
  const safeUsage =
    Number.isFinite(accountUsagePct) ? Math.min(100, Math.max(0, accountUsagePct)) : 25;

  const nominalSpreadPct = ((sellPrice - buyPrice) / buyPrice) * 100;

  // Run reference cycle to measure net margin:
  const refCycle = computeArbitrageCycle({
    capitalUsdt: safeCapital,
    buyPrice,
    sellPrice,
    buyRole,
    sellRole,
    sourceBank: effectiveSourceBank,
    targetBank: effectiveTargetBank,
    isInterbank,
  });

  const netSpreadPct = refCycle.roiCyclePct;

  // Factor 1: Net Margin Score (35% weight)
  // Target benchmark: 1.5% net is 100 pts. 0% is 0 pts. < 0 is 0.
  const netMarginScore = Math.min(100, Math.max(0, (netSpreadPct / 1.5) * 100));

  // Factor 2: Safety Corridor vs Volatility (25% weight)
  // Target: Net spread must be at least 2.5x the 4h volatility to get 100 pts.
  const corridorRatio = safeVolatility > 0 ? netSpreadPct / safeVolatility : 2.5;
  const safetyScore = Math.min(100, Math.max(0, (corridorRatio / 2.5) * 100));
  const safetyCorridorPct = corridorRatio;

  // Factor 3: Bank Rail Velocity Score (25% weight)
  const bankInfo = VENEZUELAN_BANK_FEES[effectiveTargetBank] ?? VENEZUELAN_BANK_FEES.OTRO;
  const velocityScore = bankInfo.velocityScore;

  // Factor 4: Account Limit Health Score (15% weight)
  // 0% usage -> 100 score; 80% usage -> 40 score; 100% usage -> 0 score.
  const limitHealthScore = Math.min(100, Math.max(0, (100 - safeUsage) * 1.25));

  // Weighted total:
  const rawScore =
    netMarginScore * 0.35 + safetyScore * 0.25 + velocityScore * 0.25 + limitHealthScore * 0.15;

  const score = Math.round(Math.min(100, Math.max(0, rawScore)));

  const roundedFactors = {
    netMarginScore: Math.round(netMarginScore),
    safetyScore: Math.round(safetyScore),
    velocityScore: Math.round(velocityScore),
    limitHealthScore: Math.round(limitHealthScore),
  };

  const factorEntries: { key: SpreadQualityFactorKey; val: number }[] = [
    { key: 'netMargin', val: roundedFactors.netMarginScore },
    { key: 'safety', val: roundedFactors.safetyScore },
    { key: 'velocity', val: roundedFactors.velocityScore },
    { key: 'limitHealth', val: roundedFactors.limitHealthScore },
  ];
  const weakest = factorEntries.reduce((min, cur) => (cur.val < min.val ? cur : min), factorEntries[0]);

  let causalHint: string;
  switch (weakest.key) {
    case 'netMargin':
      causalHint =
        buyRole === 'TAKER' || sellRole === 'TAKER' || isInterbank
          ? 'Margen neto comprimido por comisiones o fricción interbancaria; evaluar Maker mismo banco.'
          : 'Margen neto ajustado frente al benchmark institucional (1.50%).';
      break;
    case 'safety':
      causalHint = `Volatilidad reciente (${safeVolatility.toFixed(2)}%) reduce el colchón frente al spread neto.`;
      break;
    case 'velocity':
      causalHint = `Velocidad bancaria de ${bankInfo.name} es inferior a Banesco/Mercantil; rotación más lenta.`;
      break;
    case 'limitHealth':
      causalHint = `Uso de cupo diario elevado (${Math.round(safeUsage)}%); considerar rotar hacia otro banco libre.`;
      break;
  }

  // Determine Verdict:
  let verdict: SpreadQualityVerdict;
  let verdictTone: SpreadQualityTone;
  let verdictLabel: string;
  let verdictColor: string;
  let recommendation: string;

  if (score >= 85) {
    verdict = 'OPTIMAL';
    verdictTone = 'optimal';
    verdictLabel = 'Óptimo / Expansivo';
    verdictColor = '#10b981'; // Green
    recommendation =
      'Spread robusto con excelente colchón. Operar con máximo volumen y posicionamiento Top 1.';
  } else if (score >= 65) {
    verdict = 'HEALTHY';
    verdictTone = 'healthy';
    verdictLabel = 'Saludable / Normal';
    verdictColor = '#f59e0b'; // Amber
    recommendation =
      'Operativa estándar. Mantener posición Top 2/Top 3 con margen objetivo de 1.2% - 1.8%.';
  } else if (score >= 45) {
    verdict = 'CAUTION';
    verdictTone = 'caution';
    verdictLabel = 'Ajustado / Cauteloso';
    verdictColor = '#f97316'; // Orange
    recommendation =
      'Margen comprimido. Operar solo como Maker (evitar órdenes Taker). Reducir tamaño de lote.';
  } else {
    verdict = 'TOXIC';
    verdictTone = 'toxic';
    verdictLabel = 'Tóxico / Inviable';
    verdictColor = '#ef4444'; // Red
    recommendation =
      'Pausa recomendada. Las comisiones y el riesgo cambiario absorben la ganancia esperada.';
  }

  return {
    score,
    verdict,
    verdictTone,
    verdictLabel,
    verdictColor,
    nominalSpreadPct: Number(nominalSpreadPct.toFixed(2)),
    netSpreadPct: Number(netSpreadPct.toFixed(2)),
    safetyCorridorPct: Number(safetyCorridorPct.toFixed(2)),
    factors: roundedFactors,
    weakestFactor: weakest.key,
    causalHint,
    recommendation,
  };
}

/**
 * Plans reverse goal sizing: calculates required cycles and bank volume to reach a target.
 */
export function planReverseGoal(input: ReverseGoalInput): ReverseGoalResult {
  const {
    dailyTargetUsd,
    availableCapitalUsdt,
    buyPrice,
    sellPrice,
    bankCode,
    buyRole = 'MAKER',
    sellRole = 'MAKER',
    isInterbank = false,
    makerFeeRate,
    interbankSenderOnly,
    igtfPct,
    networkFeeUsdt,
    extraFixedFeeVes,
  } = input;

  if (
    !Number.isFinite(dailyTargetUsd) ||
    !Number.isFinite(availableCapitalUsdt) ||
    !Number.isFinite(buyPrice) ||
    !Number.isFinite(sellPrice) ||
    dailyTargetUsd <= 0 ||
    availableCapitalUsdt <= 0 ||
    buyPrice <= 0 ||
    sellPrice <= 0
  ) {
    throw new Error('All target, capital and price inputs must be positive numbers');
  }

  const cycle = computeArbitrageCycle({
    capitalUsdt: availableCapitalUsdt,
    buyPrice,
    sellPrice,
    buyRole,
    sellRole,
    sourceBank: bankCode,
    targetBank: bankCode,
    isInterbank,
    makerFeeRate,
    interbankSenderOnly,
    igtfPct,
    networkFeeUsdt,
    extraFixedFeeVes,
  });

  const netGainPerCycleUsd = cycle.netGainUsd;
  const roiCyclePct = cycle.roiCyclePct;

  if (netGainPerCycleUsd <= 0) {
    return {
      dailyTargetUsd,
      availableCapitalUsdt,
      netGainPerCycleUsd: 0,
      roiCyclePct: 0,
      requiredCycles: Infinity,
      totalDailyBankVolumeVes: 0,
      isFeasible: false,
      warning:
        'El ciclo actual genera pérdida o ganancia nula debido a comisiones. No es posible alcanzar la meta.',
    };
  }

  const rawCycles = dailyTargetUsd / netGainPerCycleUsd;
  const requiredCycles = Math.ceil(rawCycles);
  const totalDailyBankVolumeVes =
    (cycle.capitalVesInvested + cycle.netProceedsVes) * requiredCycles;

  const isFeasible = requiredCycles <= 12; // More than 12 cycles/day is physically and operationally unsustainable for a single operator
  let warning: string | undefined;

  if (requiredCycles > 12) {
    warning = `Requiere ${requiredCycles} vueltas/día. Esto supera la capacidad operativa saludable de una cuenta retail y disparará alertas bancarias.`;
  } else if (requiredCycles > 7) {
    warning = `Requiere ${requiredCycles} vueltas/día (alta intensidad operativa). Vigilar cupos bancarios de salida.`;
  }

  return {
    dailyTargetUsd,
    availableCapitalUsdt,
    netGainPerCycleUsd: Number(netGainPerCycleUsd.toFixed(2)),
    roiCyclePct: Number(roiCyclePct.toFixed(2)),
    requiredCycles,
    totalDailyBankVolumeVes: Number(totalDailyBankVolumeVes.toFixed(2)),
    isFeasible,
    warning,
  };
}
