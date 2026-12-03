/**
 * Pure Triangular Arbitrage and Cross-Currency domain engine.
 * Computes 3-leg conversion paths (e.g. VES -> USDT -> COP -> VES or USDT -> USD -> VES -> USDT),
 * deducting percentage fees, fixed platform costs, and banking transfer tariffs (e.g. 4x1000).
 * Framework-agnostic. No network, no Angular.
 */

import { roundMoney } from './money';

export type CurrencyType = 'CRYPTO' | 'FIAT' | 'DIGITAL_WALLET';

export interface CurrencyMetadata {
  symbol: string;
  name: string;
  type: CurrencyType;
  decimals: number;
}

export const SUPPORTED_CURRENCIES: Record<string, CurrencyMetadata> = {
  USDT: { symbol: 'USDT', name: 'Tether USD', type: 'CRYPTO', decimals: 2 },
  USDC: { symbol: 'USDC', name: 'USD Coin', type: 'CRYPTO', decimals: 2 },
  FDUSD: { symbol: 'FDUSD', name: 'First Digital USD', type: 'CRYPTO', decimals: 2 },
  BTC: { symbol: 'BTC', name: 'Bitcoin', type: 'CRYPTO', decimals: 6 },
  VES: { symbol: 'VES', name: 'Bolívar Digital', type: 'FIAT', decimals: 2 },
  COP: { symbol: 'COP', name: 'Peso Colombiano', type: 'FIAT', decimals: 0 },
  USD: { symbol: 'USD', name: 'Dólar Estadounidense', type: 'FIAT', decimals: 2 },
  EUR: { symbol: 'EUR', name: 'Euro', type: 'FIAT', decimals: 2 },
  BRL: { symbol: 'BRL', name: 'Real Brasileño', type: 'FIAT', decimals: 2 },
};

export type LegOperationType = 'BUY_CRYPTO' | 'SELL_CRYPTO' | 'FIAT_CONVERSION' | 'WALLET_TRANSFER';

export interface ExchangeLeg {
  id: string;
  fromCurrency: string;
  toCurrency: string;
  operationType: LegOperationType;
  platform: string; // e.g., 'Binance P2P', 'Zinli', 'Bancolombia', 'El Dorado'
  paymentMethod: string; // e.g., 'Pago Móvil', 'Transferencia Directa', 'Nequi'
  price: number; // Quote rate (units of quote per unit of base)
  /**
   * If true, output = input / price. (e.g. buying USDT with VES: 82,000 VES / 82 VES/USDT = 1,000 USDT)
   * If false, output = input * price. (e.g. selling USDT for COP: 1,000 USDT * 4,200 COP/USDT = 4,200,000 COP)
   */
  isDivision: boolean;
  feePct: number; // e.g., 0.35 for 0.35%
  fixedFee: number; // e.g., 1.00 USDT or 50 VES
  fixedFeeCurrency: string;
  estimatedDurationMinutes: number;
  /**
   * Optional banking friction fees (e.g., 4x1000 GMF in Colombia = 0.4%, interbank wire tariffs)
   */
  bankingFeePct?: number;
  bankingFixedFee?: number;
}

export interface StepSimulation {
  step: number;
  fromCurrency: string;
  toCurrency: string;
  platform: string;
  paymentMethod: string;
  inputAmount: number;
  price: number;
  percentageFeeAmount: number;
  fixedFeeAmount: number;
  bankingFeeAmount: number;
  outputAmount: number;
  effectiveRate: number;
}

export type TriangularRiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface TriangularArbitrageResult {
  routeId: string;
  routeName: string;
  initialCurrency: string;
  initialAmount: number;
  finalAmount: number;
  netProfit: number;
  roiPct: number;
  isProfitable: boolean;
  isValidCycle?: boolean;
  cycleValidationError?: string;
  totalDurationMinutes: number;
  projectedTurnoverHours: number;
  hourlyRoiPct: number;
  breakevenPriceLeg3: number;
  slippageTolerancePct: number;
  riskLevel: TriangularRiskLevel;
  riskReasons: string[];
  steps: [StepSimulation, StepSimulation, StepSimulation];
  calculatedAt: string;
}

export interface NormalizedTriangularWaterfall {
  currency: string;
  grossProfit: number;
  grossRoiPct: number;
  platformFees: number;
  bankingFees: number;
  fixedFees: number;
  totalFees: number;
  netProfit: number;
  netRoiPct: number;
  platformFeePctShare: number;
  bankingFeePctShare: number;
  perLegTotalFees: [number, number, number];
  bottleneckLegIndex: number;
}

export interface TriangularRoutePreset {
  id: string;
  name: string;
  description: string;
  initialCurrency: string;
  legs: [ExchangeLeg, ExchangeLeg, ExchangeLeg];
}

/**
 * Execute a step conversion deducting fees.
 */
export function simulateLeg(amount: number, leg: ExchangeLeg): StepSimulation {
  if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(leg.price) || leg.price <= 0) {
    return {
      step: 1,
      fromCurrency: leg.fromCurrency,
      toCurrency: leg.toCurrency,
      platform: leg.platform,
      paymentMethod: leg.paymentMethod,
      inputAmount: Number.isFinite(amount) ? Math.max(0, amount) : 0,
      price: Number.isFinite(leg.price) ? Math.max(0, leg.price) : 0,
      percentageFeeAmount: 0,
      fixedFeeAmount: 0,
      bankingFeeAmount: 0,
      outputAmount: 0,
      effectiveRate: 0,
    };
  }

  // 1. Convert base
  const grossConverted = leg.isDivision ? amount / leg.price : amount * leg.price;

  // 2. Compute platform percentage fee
  const percentageFee = grossConverted * (Math.max(0, leg.feePct) / 100);

  // 3. Compute banking friction fee (e.g. 4x1000 GMF = 0.4% or wire tariffs)
  const bankingFeePctAmount = grossConverted * (Math.max(0, leg.bankingFeePct ?? 0) / 100);
  const bankingFixedFeeAmount = leg.bankingFixedFee
    ? leg.fixedFeeCurrency === leg.toCurrency
      ? leg.bankingFixedFee
      : leg.isDivision
        ? leg.bankingFixedFee / leg.price
        : leg.bankingFixedFee * leg.price
    : 0;
  const totalBankingFee = bankingFeePctAmount + Math.max(0, bankingFixedFeeAmount);

  // 4. Fixed platform fee
  const fixedFee =
    leg.fixedFeeCurrency === leg.toCurrency
      ? leg.fixedFee
      : leg.isDivision
        ? leg.fixedFee / leg.price
        : leg.fixedFee * leg.price;

  const safeFixedFee = Math.max(0, Number.isFinite(fixedFee) ? fixedFee : 0);
  const totalFeeInOutput = percentageFee + safeFixedFee + totalBankingFee;
  const netOutput = Math.max(0, grossConverted - totalFeeInOutput);

  return {
    step: 1,
    fromCurrency: leg.fromCurrency,
    toCurrency: leg.toCurrency,
    platform: leg.platform,
    paymentMethod: leg.paymentMethod,
    inputAmount: roundMoney(amount, 4),
    price: roundMoney(leg.price, 4),
    percentageFeeAmount: roundMoney(percentageFee, 4),
    fixedFeeAmount: roundMoney(safeFixedFee, 4),
    bankingFeeAmount: roundMoney(totalBankingFee, 4),
    outputAmount: roundMoney(netOutput, 4),
    effectiveRate: roundMoney(netOutput / amount, 6),
  };
}

/**
 * Evaluate risk level based on market duration and profit margin.
 */
export function evaluateTriangularRisk(
  roiPct: number,
  totalMinutes: number,
  currenciesInvolved: string[],
): { level: TriangularRiskLevel; reasons: string[] } {
  const reasons: string[] = [];

  if (roiPct <= 0) {
    reasons.push('Ruta no rentable: el margen neto no cubre costos operativos ni comisiones.');
    return { level: 'CRITICAL', reasons };
  }

  if (roiPct < 0.8) {
    reasons.push(
      'Margen neto muy bajo (< 0.8%): alto riesgo de quedar en pérdida ante slippage o micro-fluctuaciones.',
    );
  }

  if (totalMinutes >= 90) {
    reasons.push(
      'Tiempo de ejecución prolongado (>= 90 min): alta exposición a volatilidad cambiaria durante la rotación.',
    );
  } else if (totalMinutes >= 45) {
    reasons.push('Tiempo moderado de rotación (45-90 min): vigilar cambios en órdenes P2P.');
  }

  const hasHighVolatilityFiat = currenciesInvolved.includes('VES');
  if (hasHighVolatilityFiat && totalMinutes > 40 && roiPct < 1.5) {
    reasons.push(
      'Involucra VES con rotación mayor a 40 min y margen < 1.5%: riesgo de devaluación intradiaria.',
    );
  }

  let level: TriangularRiskLevel = 'LOW';
  if (reasons.length >= 2 || roiPct < 0.8) {
    level = 'HIGH';
  } else if (reasons.length === 1) {
    level = 'MEDIUM';
  }

  return { level, reasons };
}

/**
 * Calculate the complete 3-leg triangular arbitrage route.
 */
export function calculateTriangularArbitrage(
  routeId: string,
  routeName: string,
  initialAmount: number,
  legs: [ExchangeLeg, ExchangeLeg, ExchangeLeg],
): TriangularArbitrageResult {
  const safeInitial = Number.isFinite(initialAmount) && initialAmount > 0 ? initialAmount : 0;
  const isContinuityValid =
    legs[0].toCurrency === legs[1].fromCurrency &&
    legs[1].toCurrency === legs[2].fromCurrency &&
    legs[2].toCurrency === legs[0].fromCurrency;
  const cycleValidationError = isContinuityValid
    ? undefined
    : `Ciclo discontinuo: ${legs[0].fromCurrency}→${legs[0].toCurrency}, ${legs[1].fromCurrency}→${legs[1].toCurrency}, ${legs[2].fromCurrency}→${legs[2].toCurrency}`;

  const step1 = simulateLeg(safeInitial, legs[0]);
  step1.step = 1;

  const step2 = simulateLeg(step1.outputAmount, legs[1]);
  step2.step = 2;

  const step3 = simulateLeg(step2.outputAmount, legs[2]);
  step3.step = 3;

  const finalAmount = step3.outputAmount;
  const netProfit = roundMoney(finalAmount - safeInitial, 4);
  const roiPct = safeInitial > 0 ? roundMoney((netProfit / safeInitial) * 100, 2) : 0;
  const totalDurationMinutes =
    legs[0].estimatedDurationMinutes +
    legs[1].estimatedDurationMinutes +
    legs[2].estimatedDurationMinutes;

  const currenciesInvolved = [legs[0].fromCurrency, legs[1].fromCurrency, legs[2].fromCurrency];
  const { level: riskLevel, reasons: riskReasons } = evaluateTriangularRisk(
    roiPct,
    totalDurationMinutes,
    currenciesInvolved,
  );
  if (cycleValidationError) {
    riskReasons.unshift(cycleValidationError);
  }

  // -------------------------------------------------------------
  // Breakeven price calculation for Leg 3 (handles fixedFeeCurrency in either fromCurrency or toCurrency):
  // -------------------------------------------------------------
  const leg3 = legs[2];
  const totalFeePctLeg3 = Math.max(0, leg3.feePct) + Math.max(0, leg3.bankingFeePct ?? 0);
  const feeFactorLeg3 = Math.max(0.000001, 1 - totalFeePctLeg3 / 100);
  const rawFixedLeg3 = Math.max(0, leg3.fixedFee) + Math.max(0, leg3.bankingFixedFee ?? 0);
  const fixedInToCurrency = leg3.fixedFeeCurrency === leg3.toCurrency;

  let breakevenPriceLeg3 = 0;
  let slippageTolerancePct = 0;

  if (step2.outputAmount > 0 && safeInitial > 0) {
    // If fixed fee is denominated in leg3.fromCurrency, it reduces effective input before conversion.
    // Otherwise it is added in leg3.toCurrency (targetGross).
    const effectiveInputLeg3 = fixedInToCurrency
      ? step2.outputAmount * feeFactorLeg3
      : Math.max(0, step2.outputAmount * feeFactorLeg3 - rawFixedLeg3);
    const targetGross = fixedInToCurrency ? safeInitial + rawFixedLeg3 : safeInitial;

    if (effectiveInputLeg3 > 0 && targetGross > 0) {
      if (leg3.isDivision) {
        breakevenPriceLeg3 = roundMoney(effectiveInputLeg3 / targetGross, 4);
        if (leg3.price > 0 && breakevenPriceLeg3 >= leg3.price) {
          slippageTolerancePct = roundMoney(
            ((breakevenPriceLeg3 - leg3.price) / leg3.price) * 100,
            2,
          );
        }
      } else {
        breakevenPriceLeg3 = roundMoney(targetGross / effectiveInputLeg3, 4);
        if (leg3.price > 0 && leg3.price >= breakevenPriceLeg3) {
          slippageTolerancePct = roundMoney(
            ((leg3.price - breakevenPriceLeg3) / leg3.price) * 100,
            2,
          );
        }
      }
    }
  }

  const projectedTurnoverHours = roundMoney(totalDurationMinutes / 60, 2);
  const hourlyRoiPct =
    projectedTurnoverHours > 0 ? roundMoney(roiPct / projectedTurnoverHours, 2) : 0;

  return {
    routeId,
    routeName,
    initialCurrency: legs[0].fromCurrency,
    initialAmount: roundMoney(safeInitial, 2),
    finalAmount: roundMoney(finalAmount, 2),
    netProfit: roundMoney(netProfit, 2),
    roiPct,
    isProfitable: isContinuityValid && netProfit > 0,
    isValidCycle: isContinuityValid,
    cycleValidationError,
    totalDurationMinutes,
    projectedTurnoverHours,
    hourlyRoiPct,
    breakevenPriceLeg3,
    slippageTolerancePct,
    riskLevel: isContinuityValid ? riskLevel : 'CRITICAL',
    riskReasons,
    steps: [step1, step2, step3],
    calculatedAt: new Date().toISOString(),
  };
}

/**
 * Converts every leg's platform, banking, and fixed fees into `result.initialCurrency`
 * using forward gross conversion factors across remaining legs, preventing multi-currency
 * raw-sum distortion (e.g. adding VES or COP fees directly onto USDT profit).
 */
export function computeNormalizedTriangularWaterfall(
  result: TriangularArbitrageResult,
  legs: readonly [ExchangeLeg, ExchangeLeg, ExchangeLeg],
): NormalizedTriangularWaterfall {
  const grossFactor = (leg: ExchangeLeg): number => {
    if (!Number.isFinite(leg.price) || leg.price <= 0) return 0;
    return leg.isDivision ? 1 / leg.price : leg.price;
  };

  const g1 = grossFactor(legs[0]);
  const g2 = grossFactor(legs[1]);
  const g3 = grossFactor(legs[2]);

  // Forward multiplier from step[i].toCurrency into legs[2].toCurrency (initialCurrency)
  const toInitialFactor: [number, number, number] = [g2 * g3, g3, 1];

  let platformFees = 0;
  let bankingFees = 0;
  let fixedFees = 0;
  const perLegTotalFees: [number, number, number] = [0, 0, 0];

  for (let i = 0; i < 3; i++) {
    const step = result.steps[i];
    const factor = toInitialFactor[i];
    const pFee = step.percentageFeeAmount * factor;
    const bFee = step.bankingFeeAmount * factor;
    const fFee = step.fixedFeeAmount * factor;
    platformFees += pFee;
    bankingFees += bFee;
    fixedFees += fFee;
    perLegTotalFees[i] = roundMoney(pFee + bFee + fFee, 2);
  }

  const totalFees = platformFees + bankingFees + fixedFees;
  const grossFinal = result.initialAmount * g1 * g2 * g3;
  const grossProfit =
    g1 > 0 && g2 > 0 && g3 > 0 ? grossFinal - result.initialAmount : result.netProfit + totalFees;
  const grossRoiPct = result.initialAmount > 0 ? (grossProfit / result.initialAmount) * 100 : 0;

  let bottleneckLegIndex = 0;
  for (let i = 1; i < 3; i++) {
    if (perLegTotalFees[i] > perLegTotalFees[bottleneckLegIndex]) {
      bottleneckLegIndex = i;
    }
  }

  return {
    currency: result.initialCurrency,
    grossProfit: roundMoney(grossProfit, 2),
    grossRoiPct: roundMoney(grossRoiPct, 2),
    platformFees: roundMoney(platformFees, 2),
    bankingFees: roundMoney(bankingFees, 2),
    fixedFees: roundMoney(fixedFees, 2),
    totalFees: roundMoney(totalFees, 2),
    netProfit: result.netProfit,
    netRoiPct: result.roiPct,
    platformFeePctShare: totalFees > 0 ? Math.round((platformFees / totalFees) * 100) : 0,
    bankingFeePctShare: totalFees > 0 ? Math.round((bankingFees / totalFees) * 100) : 0,
    perLegTotalFees,
    bottleneckLegIndex,
  };
}

/**
 * Resolves realistic annualized volatility (%) by asset class so stablecoin routes
 * are not mispriced with BTC (55%) volatility during slippage risk evaluation.
 */
export function resolveTriangularAssetVolatility(currencies: readonly string[]): {
  volatileAsset: string;
  annualizedVolatilityPct: number;
} {
  const upper = currencies.map((c) => c.toUpperCase());
  if (upper.includes('BTC')) return { volatileAsset: 'BTC', annualizedVolatilityPct: 55 };
  if (upper.includes('ETH') || upper.includes('BNB')) {
    return { volatileAsset: upper.includes('ETH') ? 'ETH' : 'BNB', annualizedVolatilityPct: 60 };
  }
  if (upper.includes('VES')) return { volatileAsset: 'VES', annualizedVolatilityPct: 18 };
  if (upper.includes('COP') || upper.includes('BRL')) {
    return { volatileAsset: upper.includes('COP') ? 'COP' : 'BRL', annualizedVolatilityPct: 12 };
  }
  if (upper.includes('EUR')) return { volatileAsset: 'EUR', annualizedVolatilityPct: 8 };
  return { volatileAsset: 'STABLE', annualizedVolatilityPct: 1.5 };
}

/**
 * Default preset routes common in Latin American P2P arbitrage.
 */
export const DEFAULT_TRIANGULAR_PRESETS: TriangularRoutePreset[] = [
  {
    id: 'route-usdt-usdc-ves',
    name: 'USDT ➔ USDC (Spot) ➔ VES (P2P) ➔ USDT (Arbitraje Sintético de Stables)',
    description:
      'Comprar USDC en libro Spot de Binance (cero comisión), liquidar USDC con prima en P2P y recomprar USDT.',
    initialCurrency: 'USDT',
    legs: [
      {
        id: 'leg-1',
        fromCurrency: 'USDT',
        toCurrency: 'USDC',
        operationType: 'BUY_CRYPTO',
        platform: 'Binance Spot',
        paymentMethod: 'Spot Orderbook (USDCUSDT)',
        price: 1.0,
        isDivision: true,
        feePct: 0.0,
        fixedFee: 0,
        fixedFeeCurrency: 'USDC',
        estimatedDurationMinutes: 1,
      },
      {
        id: 'leg-2',
        fromCurrency: 'USDC',
        toCurrency: 'VES',
        operationType: 'SELL_CRYPTO',
        platform: 'Binance P2P',
        paymentMethod: 'Pago Móvil / Banesco',
        price: 835.0,
        isDivision: false,
        feePct: 0.35,
        fixedFee: 0,
        fixedFeeCurrency: 'VES',
        estimatedDurationMinutes: 15,
      },
      {
        id: 'leg-3',
        fromCurrency: 'VES',
        toCurrency: 'USDT',
        operationType: 'BUY_CRYPTO',
        platform: 'Binance P2P',
        paymentMethod: 'Pago Móvil / Banesco',
        price: 820.0,
        isDivision: true,
        feePct: 0.35,
        fixedFee: 0,
        fixedFeeCurrency: 'USDT',
        estimatedDurationMinutes: 15,
      },
    ],
  },
  {
    id: 'route-usdt-usd-ves',
    name: 'USDT ➔ USD (Zinli/Wally) ➔ VES ➔ USDT (Dólar Digital)',
    description:
      'Vender USDT por USD en billetera digital, pagar a tasa paralela atractiva y recomprar USDT con VES.',
    initialCurrency: 'USDT',
    legs: [
      {
        id: 'leg-1',
        fromCurrency: 'USDT',
        toCurrency: 'USD',
        operationType: 'SELL_CRYPTO',
        platform: 'Binance P2P',
        paymentMethod: 'Zinli / Wally',
        price: 0.985, // Venta de USDT recibiendo saldo Zinli
        isDivision: false,
        feePct: 0.35,
        fixedFee: 0,
        fixedFeeCurrency: 'USD',
        bankingFixedFee: 1.0, // Retiro / transferencia Zinli
        estimatedDurationMinutes: 15,
      },
      {
        id: 'leg-2',
        fromCurrency: 'USD',
        toCurrency: 'VES',
        operationType: 'FIAT_CONVERSION',
        platform: 'P2P / Remesa Local',
        paymentMethod: 'Pago Móvil',
        price: 845.0,
        isDivision: false,
        feePct: 0.2,
        fixedFee: 0,
        fixedFeeCurrency: 'VES',
        estimatedDurationMinutes: 20,
      },
      {
        id: 'leg-3',
        fromCurrency: 'VES',
        toCurrency: 'USDT',
        operationType: 'BUY_CRYPTO',
        platform: 'Binance P2P',
        paymentMethod: 'Banesco / Provincial',
        price: 820.0,
        isDivision: true,
        feePct: 0.35,
        fixedFee: 0,
        fixedFeeCurrency: 'USDT',
        estimatedDurationMinutes: 15,
      },
    ],
  },
  {
    id: 'route-ves-transf-usdt-pm',
    name: 'VES (Transf) ➔ USDT ➔ USDC ➔ VES (Pago Móvil) (Spread de Rieles)',
    description:
      'Comprar USDT a menor precio con Transferencia Bancaria, convertir a USDC en Spot y vender con prima por Pago Móvil express.',
    initialCurrency: 'VES',
    legs: [
      {
        id: 'leg-1',
        fromCurrency: 'VES',
        toCurrency: 'USDT',
        operationType: 'BUY_CRYPTO',
        platform: 'Binance P2P',
        paymentMethod: 'Transferencia Banesco / Provincial',
        price: 818.0,
        isDivision: true,
        feePct: 0.35,
        fixedFee: 0,
        fixedFeeCurrency: 'USDT',
        estimatedDurationMinutes: 15,
      },
      {
        id: 'leg-2',
        fromCurrency: 'USDT',
        toCurrency: 'USDC',
        operationType: 'BUY_CRYPTO',
        platform: 'Binance Spot',
        paymentMethod: 'Spot Orderbook (USDCUSDT)',
        price: 1.0,
        isDivision: true,
        feePct: 0.0,
        fixedFee: 0,
        fixedFeeCurrency: 'USDC',
        estimatedDurationMinutes: 1,
      },
      {
        id: 'leg-3',
        fromCurrency: 'USDC',
        toCurrency: 'VES',
        operationType: 'SELL_CRYPTO',
        platform: 'Binance P2P',
        paymentMethod: 'Pago Móvil Inmediato',
        price: 836.0,
        isDivision: false,
        feePct: 0.35,
        fixedFee: 0,
        fixedFeeCurrency: 'VES',
        estimatedDurationMinutes: 15,
      },
    ],
  },
  {
    id: 'route-ves-usdt-cop',
    name: 'VES ➔ USDT ➔ COP ➔ VES (Frontera / Bancolombia)',
    description:
      'Comprar USDT con VES, liquidar USDT a COP en Binance P2P y retornar a VES vía mesa de cambio de frontera.',
    initialCurrency: 'VES',
    legs: [
      {
        id: 'leg-1',
        fromCurrency: 'VES',
        toCurrency: 'USDT',
        operationType: 'BUY_CRYPTO',
        platform: 'Binance P2P',
        paymentMethod: 'Pago Móvil / Banesco',
        price: 825.0,
        isDivision: true,
        feePct: 0.35,
        fixedFee: 0,
        fixedFeeCurrency: 'USDT',
        estimatedDurationMinutes: 15,
      },
      {
        id: 'leg-2',
        fromCurrency: 'USDT',
        toCurrency: 'COP',
        operationType: 'SELL_CRYPTO',
        platform: 'Binance P2P',
        paymentMethod: 'Bancolombia / Nequi',
        price: 4250.0,
        isDivision: false,
        feePct: 0.35,
        fixedFee: 0,
        fixedFeeCurrency: 'COP',
        bankingFeePct: 0.4, // 4x1000 GMF Colombia
        estimatedDurationMinutes: 15,
      },
      {
        id: 'leg-3',
        fromCurrency: 'COP',
        toCurrency: 'VES',
        operationType: 'FIAT_CONVERSION',
        platform: 'Mesa de Cambio / Giro Directo',
        paymentMethod: 'Transferencia Interbancaria',
        price: 5.09, // 1 VES = 5.09 COP => Output VES = COP / 5.09
        isDivision: true,
        feePct: 0.5,
        fixedFee: 0,
        fixedFeeCurrency: 'VES',
        estimatedDurationMinutes: 30,
      },
    ],
  },

  {
    id: 'route-cop-nequi-usdt-ves',
    name: 'COP (Nequi) ➔ USDT ➔ VES (Pago Móvil) (Corredor Remesa)',
    description:
      'Captar pesos colombianos en Nequi, arbitrar a USDT en P2P y liquidar a bolívares en Venezuela.',
    initialCurrency: 'COP',
    legs: [
      {
        id: 'leg-1',
        fromCurrency: 'COP',
        toCurrency: 'USDT',
        operationType: 'BUY_CRYPTO',
        platform: 'Binance P2P',
        paymentMethod: 'Nequi / Bancolombia',
        price: 4200.0,
        isDivision: true,
        feePct: 0.35,
        fixedFee: 0,
        fixedFeeCurrency: 'USDT',
        estimatedDurationMinutes: 15,
      },
      {
        id: 'leg-2',
        fromCurrency: 'USDT',
        toCurrency: 'VES',
        operationType: 'SELL_CRYPTO',
        platform: 'Binance P2P',
        paymentMethod: 'Pago Móvil Interbancario',
        price: 835.0,
        isDivision: false,
        feePct: 0.35,
        fixedFee: 0,
        fixedFeeCurrency: 'VES',
        estimatedDurationMinutes: 15,
      },
      {
        id: 'leg-3',
        fromCurrency: 'VES',
        toCurrency: 'COP',
        operationType: 'FIAT_CONVERSION',
        platform: 'Mesa de Liquidación / Retorno',
        paymentMethod: 'Giro / Transferencia',
        price: 5.09,
        isDivision: false,
        feePct: 0.5,
        fixedFee: 0,
        fixedFeeCurrency: 'COP',
        estimatedDurationMinutes: 25,
      },
    ],
  },
  {
    id: 'route-usdt-fdusd-ves',
    name: 'USDT ➔ FDUSD (Spot 0%) ➔ VES (P2P) ➔ USDT',
    description:
      'Conversión Spot 0% comisión en FDUSD/USDT, liquidación P2P FDUSD/VES y recompra en USDT/VES.',
    initialCurrency: 'USDT',
    legs: [
      {
        id: 'leg-1',
        fromCurrency: 'USDT',
        toCurrency: 'FDUSD',
        operationType: 'BUY_CRYPTO',
        platform: 'Binance Spot',
        paymentMethod: 'Spot Orderbook (FDUSDUSDT)',
        price: 1.0,
        isDivision: true,
        feePct: 0.0,
        fixedFee: 0,
        fixedFeeCurrency: 'FDUSD',
        estimatedDurationMinutes: 1,
      },
      {
        id: 'leg-2',
        fromCurrency: 'FDUSD',
        toCurrency: 'VES',
        operationType: 'SELL_CRYPTO',
        platform: 'Binance P2P',
        paymentMethod: 'Banesco / Pago Móvil',
        price: 835.0,
        isDivision: false,
        feePct: 0.25,
        fixedFee: 0,
        fixedFeeCurrency: 'VES',
        estimatedDurationMinutes: 8,
      },
      {
        id: 'leg-3',
        fromCurrency: 'VES',
        toCurrency: 'USDT',
        operationType: 'BUY_CRYPTO',
        platform: 'Binance P2P',
        paymentMethod: 'Banesco / Pago Móvil',
        price: 820.0,
        isDivision: true,
        feePct: 0.25,
        fixedFee: 0,
        fixedFeeCurrency: 'USDT',
        estimatedDurationMinutes: 8,
      },
    ],
  },
  {
    id: 'route-usdt-eur-ves',
    name: 'USDT ➔ EUR (Spot) ➔ VES (P2P EUR) ➔ USDT',
    description:
      'Arbitraje multidivisa usando Spot EUR/USDT y libros reales Binance P2P EUR/VES y USDT/VES.',
    initialCurrency: 'USDT',
    legs: [
      {
        id: 'leg-1',
        fromCurrency: 'USDT',
        toCurrency: 'EUR',
        operationType: 'BUY_CRYPTO',
        platform: 'Binance Spot',
        paymentMethod: 'Spot Orderbook (EURUSDT)',
        price: 1.08,
        isDivision: true,
        feePct: 0.1,
        fixedFee: 0,
        fixedFeeCurrency: 'EUR',
        estimatedDurationMinutes: 1,
      },
      {
        id: 'leg-2',
        fromCurrency: 'EUR',
        toCurrency: 'VES',
        operationType: 'SELL_CRYPTO',
        platform: 'Binance P2P',
        paymentMethod: 'Banesco / Mercantil',
        price: 910.0,
        isDivision: false,
        feePct: 0.25,
        fixedFee: 0,
        fixedFeeCurrency: 'VES',
        estimatedDurationMinutes: 10,
      },
      {
        id: 'leg-3',
        fromCurrency: 'VES',
        toCurrency: 'USDT',
        operationType: 'BUY_CRYPTO',
        platform: 'Binance P2P',
        paymentMethod: 'Banesco / Mercantil',
        price: 820.0,
        isDivision: true,
        feePct: 0.25,
        fixedFee: 0,
        fixedFeeCurrency: 'USDT',
        estimatedDurationMinutes: 10,
      },
    ],
  },
];

// ─── Phase 1: Global Remittance Corridors & Spatial Basis Arbitrage ────────────

export interface FxCorridorQuote {
  corridorId: string; // ej. 'USDT-COP', 'USDT-VES', 'USDT-EUR', 'USDT-BRL'
  sourceCurrency: string;
  targetCurrency: string;
  spotCrossRate: number;
  officialParityRate: number;
  bankingFrictionPct: number;
  transferLatencyMinutes: number;
  makerFeePct: number;
}

export interface FxCorridorRanking {
  corridorId: string;
  sourceCurrency: string;
  targetCurrency: string;
  netYieldPct: number;
  effectiveFrictionPct: number;
  speedRating: 'ULTRA_FAST' | 'MODERATE' | 'SLOW_SETTLEMENT';
  viabilityStatus: 'OPTIMAL_CORRIDOR' | 'ACCEPTABLE' | 'SUB_OPTIMAL' | 'UNECONOMIC';
}

export interface FxCorridorComparisonResult {
  baseAmountUsdt: number;
  rankedCorridors: FxCorridorRanking[];
  recommendedCorridorId: string;
  arbitrageSpreadBetweenBestAndWorstPct: number;
  synthesis: string;
}

/**
 * Analiza y ranquea la eficiencia de múltiples corredores cambiarios internacionales
 * comparando rendimiento neto, fricción bancaria (GMF/Wire/Tasas) y latencia de liquidación.
 */
export function analyzeFxCorridorEfficiency(
  baseAmountUsdt: number,
  corridors: FxCorridorQuote[],
): FxCorridorComparisonResult {
  if (!corridors || corridors.length === 0) {
    return {
      baseAmountUsdt,
      rankedCorridors: [],
      recommendedCorridorId: 'NONE',
      arbitrageSpreadBetweenBestAndWorstPct: 0,
      synthesis: 'No se proporcionaron corredores cambiarios para evaluar.',
    };
  }

  const evaluated: FxCorridorRanking[] = corridors.map((c) => {
    const rawGapPct =
      c.officialParityRate > 0
        ? ((c.spotCrossRate - c.officialParityRate) / c.officialParityRate) * 100
        : 0;
    const totalFriction = c.bankingFrictionPct + c.makerFeePct;
    const netYieldPct = Math.round((rawGapPct - totalFriction) * 100) / 100;

    let speedRating: FxCorridorRanking['speedRating'] = 'MODERATE';
    if (c.transferLatencyMinutes <= 15) speedRating = 'ULTRA_FAST';
    else if (c.transferLatencyMinutes > 60) speedRating = 'SLOW_SETTLEMENT';

    let viabilityStatus: FxCorridorRanking['viabilityStatus'] = 'ACCEPTABLE';
    if (netYieldPct >= 1.5) viabilityStatus = 'OPTIMAL_CORRIDOR';
    else if (netYieldPct < 0.2) viabilityStatus = 'UNECONOMIC';
    else if (netYieldPct < 0.6) viabilityStatus = 'SUB_OPTIMAL';

    return {
      corridorId: c.corridorId,
      sourceCurrency: c.sourceCurrency,
      targetCurrency: c.targetCurrency,
      netYieldPct,
      effectiveFrictionPct: Math.round(totalFriction * 100) / 100,
      speedRating,
      viabilityStatus,
    };
  });

  evaluated.sort((a, b) => b.netYieldPct - a.netYieldPct);
  const best = evaluated[0];
  const worst = evaluated[evaluated.length - 1];
  const spreadDiff = Math.round((best.netYieldPct - worst.netYieldPct) * 100) / 100;

  return {
    baseAmountUsdt,
    rankedCorridors: evaluated,
    recommendedCorridorId: best.corridorId,
    arbitrageSpreadBetweenBestAndWorstPct: spreadDiff,
    synthesis: `Mejor corredor: ${best.corridorId} con ${best.netYieldPct}% neto. Discrepancia espacial de ${spreadDiff}% frente a la ruta menos eficiente.`,
  };
}

export interface PlatformPricePoint {
  platformName: string; // ej. 'Binance', 'Bybit', 'KuCoin', 'ElDorado'
  fiatCurrency: string;
  bestBidPrice: number;
  bestAskPrice: number;
  availableDepthUsdt: number;
  internalTransferFeeUsdt: number;
}

export interface CrossExchangeSpatialBasisResult {
  fiatCurrency: string;
  buyPlatform: string;
  buyPrice: number;
  sellPlatform: string;
  sellPrice: number;
  grossSpreadPct: number;
  netSpreadPct: number;
  netProfitUsdt: number;
  isExecutable: boolean;
  actionableStep: string;
}

/**
 * Detecta arbitraje espacial de base entre distintas plataformas P2P
 * (ej. Comprar en El Dorado y vender en Binance P2P con retiro interno).
 */
export function calculateCrossExchangeBasisSpread(
  capitalUsdt: number,
  platforms: PlatformPricePoint[],
): CrossExchangeSpatialBasisResult {
  if (!platforms || platforms.length < 2) {
    return {
      fiatCurrency: 'UNKNOWN',
      buyPlatform: 'NONE',
      buyPrice: 0,
      sellPlatform: 'NONE',
      sellPrice: 0,
      grossSpreadPct: 0,
      netSpreadPct: 0,
      netProfitUsdt: 0,
      isExecutable: false,
      actionableStep: 'Se requieren al menos 2 plataformas con precios válidos.',
    };
  }

  let minAskPlatform = platforms[0];
  let maxBidPlatform = platforms[0];

  for (const p of platforms) {
    if (p.bestAskPrice > 0 && p.bestAskPrice < minAskPlatform.bestAskPrice) {
      minAskPlatform = p;
    }
    if (p.bestBidPrice > maxBidPlatform.bestBidPrice) {
      maxBidPlatform = p;
    }
  }

  const buyPrice = minAskPlatform.bestAskPrice;
  const sellPrice = maxBidPlatform.bestBidPrice;
  const fiat = minAskPlatform.fiatCurrency;

  const grossSpreadPct =
    buyPrice > 0 ? Math.round(((sellPrice - buyPrice) / buyPrice) * 10000) / 100 : 0;
  const totalFeesUsdt = minAskPlatform.internalTransferFeeUsdt + capitalUsdt * 0.002; // 0.2% estimado P2P fees
  const grossProfitUsdt = capitalUsdt * (grossSpreadPct / 100);
  const netProfitUsdt = Math.round((grossProfitUsdt - totalFeesUsdt) * 100) / 100;
  const netSpreadPct =
    capitalUsdt > 0 ? Math.round((netProfitUsdt / capitalUsdt) * 10000) / 100 : 0;

  const isExecutable =
    netSpreadPct >= 0.5 && minAskPlatform.platformName !== maxBidPlatform.platformName;

  return {
    fiatCurrency: fiat,
    buyPlatform: minAskPlatform.platformName,
    buyPrice,
    sellPlatform: maxBidPlatform.platformName,
    sellPrice,
    grossSpreadPct,
    netSpreadPct,
    netProfitUsdt,
    isExecutable,
    actionableStep: isExecutable
      ? `Comprar en ${minAskPlatform.platformName} a ${buyPrice} ${fiat} y vender en ${maxBidPlatform.platformName} a ${sellPrice} ${fiat}. Retorno neto: +$${netProfitUsdt} USDT (${netSpreadPct}%).`
      : `Spread insuficiente (${netSpreadPct}% neto). No supera el umbral de viabilidad institucional (0.50%).`,
  };
}

// ---------------------------------------------------------------------------
// Triangular Slippage & Volatility Risk Guard
// ---------------------------------------------------------------------------

export interface SlippageRiskGuardInput {
  initialSpreadPct: number;
  volatileAsset?: string; // 'BTC', 'ETH', 'BNB'
  estimatedSettlementMinutes?: number; // 15 to 45 min payment release window
  annualizedVolatilityPct?: number; // default ~50%
}

export interface SlippageRiskGuardResult {
  expectedAdverseSlippagePct: number;
  worstCaseSlippagePct: number; // 95% 1-tailed VaR
  netRiskAdjustedSpreadPct: number;
  recommendation: 'OPERAR' | 'NO_OPERAR_RIESGO_VOLATILIDAD';
  rationale: string;
}

/**
 * Evaluates market slippage risk during the payment release window of a triangular cycle.
 * Prevents taking uncompensated market risk on volatile legs (e.g. BTC, ETH) while waiting for fiat confirmation.
 */
export function evaluateTriangularSlippageRisk(
  input: SlippageRiskGuardInput,
): SlippageRiskGuardResult {
  const {
    initialSpreadPct,
    volatileAsset = 'BTC',
    estimatedSettlementMinutes = 25,
    annualizedVolatilityPct = 55,
  } = input;

  const minutesInYear = 365 * 24 * 60;
  const timeFraction = Math.max(1, estimatedSettlementMinutes) / minutesInYear;
  const periodVol = (annualizedVolatilityPct / 100) * Math.sqrt(timeFraction);

  // Expected 1-sigma move and 95% confidence 1-tailed adverse move (1.645 sigma)
  const expectedAdverseSlippagePct = Math.round(periodVol * 100 * 100) / 100;
  const worstCaseSlippagePct = Math.round(periodVol * 1.645 * 100 * 100) / 100;

  const netRiskAdjustedSpreadPct = Math.round((initialSpreadPct - worstCaseSlippagePct) * 100) / 100;
  const isSafe = netRiskAdjustedSpreadPct > 0.3;

  return {
    expectedAdverseSlippagePct,
    worstCaseSlippagePct,
    netRiskAdjustedSpreadPct,
    recommendation: isSafe ? 'OPERAR' : 'NO_OPERAR_RIESGO_VOLATILIDAD',
    rationale: isSafe
      ? `Margen triangular suficiente (+${netRiskAdjustedSpreadPct}% neto ajustado por riesgo) para absorber ${estimatedSettlementMinutes}m de espera en ${volatileAsset}.`
      : `El riesgo de deslizamiento cambiario en ${volatileAsset} (${worstCaseSlippagePct}% a 95% de confianza en ${estimatedSettlementMinutes}m) consume el margen inicial (${initialSpreadPct}%). Recomendación: NO OPERAR sin cobertura simultánea.`,
  };
}
