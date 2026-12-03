import { describe, it, expect } from 'vitest';
import {
  computeArbitrageCycle,
  computeOrderbookVwapPrice,
  computeSpreadQualityScore,
  projectVelocityEarnings,
  planReverseGoal,
  resolveRoleOrientedBookPrices,
  solveTargetSellPriceForNetRoi,
  VENEZUELAN_BANK_FEES,
} from './spread-quality';

describe('Spread Quality & Arbitrage Cascade Domain Logic', () => {
  describe('VENEZUELAN_BANK_FEES', () => {
    it('defines known fee structures for key Venezuelan retail banks', () => {
      expect(VENEZUELAN_BANK_FEES.BANESCO).toBeDefined();
      expect(VENEZUELAN_BANK_FEES.BANESCO.pagoMovilFeePct).toBe(0.003);
      expect(VENEZUELAN_BANK_FEES.MERCANTIL.velocityScore).toBeGreaterThanOrEqual(80);
      expect(VENEZUELAN_BANK_FEES.BDV.transferInterbankFeePct).toBe(0.003);
    });
  });

  describe('computeArbitrageCycle', () => {
    it('calculates full cascading deductions for a Maker-Maker cycle', () => {
      // 1,000 USDT buy @ 60 VES, sell @ 61.2 VES (2% nominal spread)
      const res = computeArbitrageCycle({
        capitalUsdt: 1000,
        buyPrice: 60,
        sellPrice: 61.2,
        buyRole: 'MAKER',
        sellRole: 'MAKER',
        sourceBank: 'BANESCO',
        targetBank: 'BANESCO',
        isInterbank: false,
      });

      expect(res.capitalVesInvested).toBe(60000);
      // Binance fee: 0.25% on buy (2.5 USDT) + 0.25% on sell (997.5 * 0.0025 = 2.49375 USDT)
      expect(res.binanceFeeUsdt).toBeCloseTo(4.99375, 3);
      expect(res.netCryptoUsdt).toBeCloseTo(995.00625, 3);
      // Same bank, no interbank fees
      expect(res.bankFeesVes).toBe(0);
      expect(res.grossProceedsVes).toBeCloseTo(995.00625 * 61.2, 2);
      expect(res.netGainVes).toBeGreaterThan(0);
      expect(res.roiCyclePct).toBeGreaterThan(0);
      expect(res.spreadNominalPct).toBeCloseTo(2.0, 1);
      expect(res.effectiveFeeDragPct).toBeGreaterThan(0);
    });

    it('deducts interbank transfer and pago movil fees when applicable', () => {
      const res = computeArbitrageCycle({
        capitalUsdt: 1000,
        buyPrice: 60,
        sellPrice: 61.2,
        buyRole: 'TAKER',
        sellRole: 'TAKER',
        sourceBank: 'BANESCO',
        targetBank: 'MERCANTIL',
        isInterbank: true,
      });

      // Taker = 0% Binance fee
      expect(res.binanceFeeUsdt).toBe(0);
      expect(res.netCryptoUsdt).toBe(1000);
      // Interbank fees applied: 0.3% out + 0.3% in
      expect(res.bankFeesVes).toBeGreaterThan(0);
      expect(res.netGainVes).toBeLessThan(res.grossProceedsVes - res.capitalVesInvested);
    });

    it('throws when capital or prices are invalid', () => {
      expect(() =>
        computeArbitrageCycle({
          capitalUsdt: -10,
          buyPrice: 60,
          sellPrice: 61,
          buyRole: 'MAKER',
          sellRole: 'MAKER',
          sourceBank: 'BANESCO',
          targetBank: 'BANESCO',
          isInterbank: false,
        }),
      ).toThrow();
    });
  });

  describe('projectVelocityEarnings', () => {
    it('projects daily, weekly and monthly earnings across multiple turnover cycles', () => {
      const cycle = computeArbitrageCycle({
        capitalUsdt: 1000,
        buyPrice: 60,
        sellPrice: 61.2,
        buyRole: 'MAKER',
        sellRole: 'MAKER',
        sourceBank: 'BANESCO',
        targetBank: 'BANESCO',
        isInterbank: false,
      });

      const projections = projectVelocityEarnings(cycle, [1, 3, 5]);
      expect(projections).toHaveLength(3);
      expect(projections[0].cyclesPerDay).toBe(1);
      expect(projections[1].cyclesPerDay).toBe(3);
      expect(projections[1].dailyGainUsd).toBeCloseTo(projections[0].dailyGainUsd * 3, 2);
      expect(projections[2].weeklyGainUsd).toBeCloseTo(projections[2].dailyGainUsd * 7, 2);
      expect(projections[0].dailyBankVolumeVes).toBeGreaterThan(cycle.capitalVesInvested);
    });
  });

  describe('computeSpreadQualityScore', () => {
    it('gives an OPTIMAL score for large healthy margins with low volatility and plenty of bank quota', () => {
      const res = computeSpreadQualityScore({
        buyPrice: 60,
        sellPrice: 62, // 3.33% spread
        volatility4hPct: 0.3,
        bankCode: 'BANESCO',
        accountUsagePct: 10,
      });

      expect(res.score).toBeGreaterThanOrEqual(85);
      expect(res.verdict).toBe('OPTIMAL');
      expect(res.verdictLabel).toContain('Óptimo');
      expect(res.nominalSpreadPct).toBeCloseTo(3.33, 1);
    });

    it('gives a TOXIC verdict when spread is negligible and swallowed by fees', () => {
      const res = computeSpreadQualityScore({
        buyPrice: 60,
        sellPrice: 60.1, // 0.16% nominal spread (less than maker fees)
        volatility4hPct: 0.5,
        bankCode: 'BANESCO',
        accountUsagePct: 90,
      });

      expect(res.score).toBeLessThan(45);
      expect(res.verdict).toBe('TOXIC');
      expect(res.verdictLabel).toContain('Tóxico');
      expect(res.recommendation).toContain('Pausa');
    });

    it('expone verdictTone, weakestFactor, causalHint y soporta isInterbank/capitalUsdt', () => {
      const takerInterbank = computeSpreadQualityScore({
        buyPrice: 80,
        sellPrice: 81.2, // +1.50% nominal
        volatility4hPct: 0.3,
        bankCode: 'MERCANTIL',
        sourceBank: 'BANESCO',
        targetBank: 'MERCANTIL',
        isInterbank: true,
        capitalUsdt: 500,
        accountUsagePct: 88,
        buyRole: 'TAKER',
        sellRole: 'TAKER',
      });

      expect(takerInterbank.verdictTone).toBeDefined();
      expect(takerInterbank.weakestFactor).toBe('limitHealth');
      expect(takerInterbank.causalHint).toContain('cupo');
      // 1.50% nominal minus ~0.60% interbank friction => netSpreadPct < 1.0%
      expect(takerInterbank.netSpreadPct).toBeLessThan(1.1);
    });
  });

  describe('planReverseGoal', () => {
    it('calculates required cycles and warns if unfeasible', () => {
      const plan = planReverseGoal({
        dailyTargetUsd: 30,
        availableCapitalUsdt: 1000,
        buyPrice: 60,
        sellPrice: 61.2,
        bankCode: 'BANESCO',
      });

      expect(plan.requiredCycles).toBeGreaterThan(0);
      expect(plan.isFeasible).toBe(true);
      expect(plan.totalDailyBankVolumeVes).toBeGreaterThan(0);
    });

    it('flags unfeasible when capital is too small to reach high target without insane turnover', () => {
      const plan = planReverseGoal({
        dailyTargetUsd: 500,
        availableCapitalUsdt: 50, // Insanely low capital for $500/day
        buyPrice: 60,
        sellPrice: 60.5,
        bankCode: 'BANESCO',
      });

      expect(plan.isFeasible).toBe(false);
      expect(plan.warning).toBeDefined();
    });
  });

  describe('solveTargetSellPriceForNetRoi & Institutional Cost Cascade', () => {
    it('achieves exact algebraic multiplicative parity with computeArbitrageCycle', () => {
      const baseInput = {
        capitalUsdt: 2500,
        buyPrice: 981.2,
        buyRole: 'MAKER' as const,
        sellRole: 'MAKER' as const,
        sourceBank: 'BANESCO' as const,
        targetBank: 'MERCANTIL' as const,
        isInterbank: true,
        interbankSenderOnly: true,
        makerFeeRate: 0.0016,
        igtfPct: 0.03,
        networkFeeUsdt: 1.0,
        extraFixedFeeVes: 250,
      };

      const solved = solveTargetSellPriceForNetRoi({
        ...baseInput,
        targetNetRoiPct: 1.84,
      });

      const atBreakEven = computeArbitrageCycle({
        ...baseInput,
        sellPrice: solved.breakEvenSellPrice,
      });
      expect(atBreakEven.roiCyclePct).toBeCloseTo(0, 4);
      expect(atBreakEven.breakEvenSellPrice).toBeCloseTo(solved.breakEvenSellPrice, 4);

      const atTarget = computeArbitrageCycle({
        ...baseInput,
        sellPrice: solved.targetSellPrice,
      });
      expect(atTarget.roiCyclePct).toBeCloseTo(1.84, 4);
      expect(atTarget.igtfFeeVes).toBeGreaterThan(0);
      expect(atTarget.networkFeeVes).toBeGreaterThan(0);
      expect(atTarget.extraFixedFeeVes).toBe(250);
    });

    it('charges interbank fee on sender leg only when interbankSenderOnly is true', () => {
      const senderOnly = computeArbitrageCycle({
        capitalUsdt: 1000,
        buyPrice: 1000,
        sellPrice: 1020,
        buyRole: 'MAKER',
        sellRole: 'MAKER',
        sourceBank: 'BANESCO',
        targetBank: 'MERCANTIL',
        isInterbank: true,
        interbankSenderOnly: true,
      });
      const bothLegs = computeArbitrageCycle({
        capitalUsdt: 1000,
        buyPrice: 1000,
        sellPrice: 1020,
        buyRole: 'MAKER',
        sellRole: 'MAKER',
        sourceBank: 'BANESCO',
        targetBank: 'MERCANTIL',
        isInterbank: true,
        interbankSenderOnly: false,
      });

      expect(senderOnly.bankFeesVes).toBeCloseTo(1000 * 1000 * 0.003, 2);
      expect(senderOnly.bankFeesVes).toBeLessThan(bothLegs.bankFeesVes);
    });

    it('computes consistent VES hold devaluation erosion (zero when devalPct = 0)', () => {
      const noDeval = computeArbitrageCycle({
        capitalUsdt: 2500,
        buyPrice: 980,
        sellPrice: 1005,
        buyRole: 'MAKER',
        sellRole: 'MAKER',
        sourceBank: 'BANESCO',
        targetBank: 'BANESCO',
        isInterbank: false,
        holdHoursInVes: 4,
        dailyDevaluationPct: 0,
      });
      expect(noDeval.vesHoldErosionUsdt).toBe(0);
      expect(noDeval.realNetGainUsdt).toBeCloseTo(noDeval.netGainUsd, 6);

      const withDeval = computeArbitrageCycle({
        capitalUsdt: 2500,
        buyPrice: 980,
        sellPrice: 1005,
        buyRole: 'MAKER',
        sellRole: 'MAKER',
        sourceBank: 'BANESCO',
        targetBank: 'BANESCO',
        isInterbank: false,
        holdHoursInVes: 6,
        dailyDevaluationPct: 1.2,
      });
      expect(withDeval.vesHoldErosionUsdt).toBeGreaterThan(0);
      expect(withDeval.realNetGainUsdt!).toBeLessThan(withDeval.netGainUsd);
    });
  });

  describe('computeOrderbookVwapPrice & resolveRoleOrientedBookPrices', () => {
    it('computes multi-tier VWAP and slippage for a $2,500 USDT ticket', () => {
      const vwap = computeOrderbookVwapPrice(
        [
          { price: 980.8, availableAmount: 950 },
          { price: 981.2, availableAmount: 1050 },
          { price: 981.85, availableAmount: 1000 },
        ],
        2500,
      );
      expect(vwap.fullyFilled).toBe(true);
      expect(vwap.tiers).toHaveLength(3);
      expect(vwap.filledUsdt).toBe(2500);
      expect(vwap.bestPrice).toBe(980.8);
      // (950*980.8 + 1050*981.2 + 500*981.85) / 2500 = 981.178 -> 981.18
      expect(vwap.vwapPrice).toBeCloseTo(981.18, 2);
      expect(vwap.slippagePct).toBeGreaterThan(0);
    });

    it('orients Binance L2 books accurately for MAKER vs TAKER without negative Maker spread', () => {
      // Real Binance L2: buyOffers = Ask book (higher), sellOffers = Bid book (lower)
      const depth = {
        bestBuyPrice: 1004.58,
        bestSellPrice: 981.2,
        buyOffers: [
          { price: 1004.58, availableAmount: 1500 },
          { price: 1005.1, availableAmount: 2000 },
        ],
        sellOffers: [
          { price: 981.2, availableAmount: 1500 },
          { price: 980.5, availableAmount: 2000 },
        ],
      };

      const makerMaker = resolveRoleOrientedBookPrices(depth, 'MAKER', 'MAKER', 2500);
      expect(makerMaker.buyPrice).toBeLessThan(makerMaker.sellPrice);
      expect(makerMaker.bidTop).toBe(981.2);
      expect(makerMaker.askTop).toBe(1004.58);

      const takerTaker = resolveRoleOrientedBookPrices(depth, 'TAKER', 'TAKER', 2500);
      expect(takerTaker.buyPrice).toBeGreaterThan(takerTaker.sellPrice);
    });
  });
});
