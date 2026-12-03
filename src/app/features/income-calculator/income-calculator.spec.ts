import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { OPS_KEY, type Operation } from '@p2p/core';
import { StorageService } from '../../core/storage';
import { IncomeCalculator } from './income-calculator';

describe('IncomeCalculator (Smart Multi-Mode)', () => {
  let fixture: ComponentFixture<IncomeCalculator>;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [IncomeCalculator] });
  });

  function create(): ComponentFixture<IncomeCalculator> {
    return TestBed.createComponent(IncomeCalculator);
  }

  describe('Mode A: Cycle Arbitrage & Velocity Projections', () => {
    it('computes cycle results and velocity projections', () => {
      const f = create();
      const c = f.componentInstance;
      c.activeMode.set('cycle');
      c.capitalUsdt.set(1000);
      c.buyPrice.set(60);
      c.sellPrice.set(61.2);
      f.detectChanges();

      const res = c.cycleResult();
      expect(res).not.toBeNull();
      expect(res!.capitalVesInvested).toBe(60000);
      expect(res!.roiCyclePct).toBeGreaterThan(0);

      const projections = c.velocityProjections();
      expect(projections.length).toBe(6);
      expect(projections[0].cyclesPerDay).toBe(1);
      expect(projections[5].cyclesPerDay).toBe(10);
      expect(projections[5].linearDailyUsd).toBeCloseTo(projections[0].linearDailyUsd * 10, 1);
    });
  });

  describe('Mode B: Reverse Goal Sizing', () => {
    it('computes required cycles and bank volume to reach target', () => {
      const f = create();
      const c = f.componentInstance;
      c.activeMode.set('reverse');
      c.targetGoalUsd.set(30);
      c.availableCapitalGoal.set(1000);
      c.buyPrice.set(60);
      c.sellPrice.set(61.2);
      f.detectChanges();

      const goal = c.reverseGoalResult();
      expect(goal).not.toBeNull();
      expect(goal!.requiredCycles).toBeGreaterThan(0);
      expect(goal!.isFeasible).toBe(true);
      expect(goal!.totalDailyBankVolumeVes).toBeGreaterThan(0);
    });
  });

  describe('Mode C: Classic Discipline Table', () => {
    it('verified: $20/day @ 10% @ 365 days => capital $73,000 (annual $7,300)', () => {
      const f = create();
      const c = f.componentInstance;
      c.activeMode.set('classic');
      c.targetUsd.set(20);
      c.aprPct.set(10);
      c.daysPerYear.set(365);
      f.detectChanges();
      expect(c.annual()).toBe(7300);
      expect(c.capital()).toBe(73000);
    });

    it('renders the discipline table on 365-day basis', () => {
      const f = create();
      const c = f.componentInstance;
      c.daysPerYear.set(365);
      f.detectChanges();
      const cell = (target: number, band: number) =>
        c.table().find((t) => t.target === target)?.cells[
          c.bands.indexOf(band as (typeof c.bands)[number])
        ];
      expect(cell(15, 10)).toBe(54750);
      expect(cell(35, 20)).toBe(63875);
      expect(cell(50, 10)).toBe(182500);
      expect(cell(100, 120)).toBeCloseTo(30416.67, 2);
    });

    it('converts USD capital to Bs using the supplied rate (73,000 @ 800 => 58,400,000)', () => {
      const f = create();
      const c = f.componentInstance;
      c.targetUsd.set(20);
      c.aprPct.set(10);
      c.daysPerYear.set(365);
      c.rate.set(800);
      f.detectChanges();
      expect(c.capitalBs()).toBe(58400000);
    });

    it('guard: zero/negative target => no result', () => {
      const f = create();
      const c = f.componentInstance;
      c.targetUsd.set(0);
      c.aprPct.set(10);
      f.detectChanges();
      expect(c.result()).toBeNull();
      expect(c.capital()).toBe(0);
    });

    it('clampMoney template helper collapses NaN/negative entries to 0', () => {
      const f = create();
      const c = f.componentInstance;
      expect(c.clampMoney(Number.NaN)).toBe(0);
      expect(c.clampMoney(-10)).toBe(0);
      expect(c.clampMoney(20)).toBe(20);
    });
  });

  describe('Mode D: Team Delegation & 10-Day Operator Audits', () => {
    it('computes team plan and generates 10-day operator audit results', () => {
      const f = create();
      const c = f.componentInstance;
      c.activeMode.set('team');
      c.teamDeskCapital.set(7000);
      c.teamExpectedSpreadPct.set(0.9);
      f.detectChanges();

      const plan = c.teamPlan();
      expect(plan).not.toBeNull();
      expect(plan!.totalDeskCapitalUsdt).toBe(7000);
      expect(plan!.totalDailyEstimatedProfitUsdt).toBeGreaterThan(0);
      expect(plan!.operatorsAllocations.length).toBe(2);

      const audits = c.operatorAudits();
      expect(audits.length).toBe(2);
      expect(audits[0].operatorId).toBe('op-william');
      expect(audits[0].periodDays).toBe(10);
    });
  });

  describe('Live L2 Orderbook Auto-Sync & Manual Simulation Modes', () => {
    it('has autoSyncLiveOrderbook active by default', () => {
      const f = create();
      const c = f.componentInstance;
      expect(c.autoSyncLiveOrderbook()).toBe(true);
    });

    it('pauses auto-sync when user manually edits buy or sell price', () => {
      const f = create();
      const c = f.componentInstance;
      c.onBuyPriceManualChange(820.5);
      expect(c.buyPrice()).toBe(820.5);
      expect(c.autoSyncLiveOrderbook()).toBe(false);

      c.onSellPriceManualChange(835.0);
      expect(c.sellPrice()).toBe(835.0);
      expect(c.autoSyncLiveOrderbook()).toBe(false);
    });

    it('applies live L2 book prices and reacts to toggleAutoSyncLiveOrderbook', () => {
      const f = create();
      const c = f.componentInstance;
      // Set mock market depth in binance service
      c.binance.marketDepth.set({
        asset: 'USDT',
        fiat: 'VES',
        bestBuyPrice: 805.5,
        bestSellPrice: 815.0,
        spreadVes: 9.5,
        spreadPct: 1.18,
        buyOffers: [],
        sellOffers: [],
        updatedAt: new Date().toISOString(),
      });
      f.detectChanges();

      // Applying direct L2 fixes
      c.applyLiveBuyPrice();
      expect(c.buyPrice()).toBe(805.5);

      c.applyLiveSellPrice();
      expect(c.sellPrice()).toBe(815.0);
      expect(c.isLivePricesSynced()).toBe(true);

      // Toggling pauses and resumes
      c.toggleAutoSyncLiveOrderbook();
      expect(c.autoSyncLiveOrderbook()).toBe(false);

      c.toggleAutoSyncLiveOrderbook();
      expect(c.autoSyncLiveOrderbook()).toBe(true);
    });

    it('orients real Binance L2 books (Ask > Bid) positively for Maker-Maker with VWAP', () => {
      const f = create();
      const c = f.componentInstance;
      c.capitalUsdt.set(2500);
      c.buyRole.set('MAKER');
      c.sellRole.set('MAKER');
      c.binance.marketDepth.set({
        asset: 'USDT',
        fiat: 'VES',
        bestBuyPrice: 1004.58,
        bestSellPrice: 981.2,
        spreadVes: -23.38,
        spreadPct: -2.33,
        buyOffers: [
          {
            advNo: 'a1',
            merchantName: 'M1',
            price: 1004.58,
            minVes: 1000,
            maxVes: 2000000,
            surplusAmount: 1500,
            payMethods: ['Banesco'],
            finishRatePct: 99,
            orderCount: 200,
          },
          {
            advNo: 'a2',
            merchantName: 'M2',
            price: 1005.2,
            minVes: 1000,
            maxVes: 2000000,
            surplusAmount: 2000,
            payMethods: ['Banesco'],
            finishRatePct: 99,
            orderCount: 200,
          },
        ],
        sellOffers: [
          {
            advNo: 'b1',
            merchantName: 'M3',
            price: 981.2,
            minVes: 1000,
            maxVes: 2000000,
            surplusAmount: 1500,
            payMethods: ['Banesco'],
            finishRatePct: 99,
            orderCount: 200,
          },
          {
            advNo: 'b2',
            merchantName: 'M4',
            price: 980.6,
            minVes: 1000,
            maxVes: 2000000,
            surplusAmount: 2000,
            payMethods: ['Banesco'],
            finishRatePct: 99,
            orderCount: 200,
          },
        ],
        updatedAt: new Date().toISOString(),
      });
      f.detectChanges();

      expect(c.buyPrice()).toBeLessThan(c.sellPrice());
      expect(c.cycleResult()!.roiCyclePct).toBeGreaterThan(1.0);
      expect(c.measuredVwapSlippagePct()).toBeGreaterThan(0);
    });
  });

  describe('Institutional Hardening (Lifecycle, Multiplicative Parity, Fail-Closed MCP, Real Audit)', () => {
    it('does NOT call binance.stopAutoRefresh() on ngOnDestroy', () => {
      const f = create();
      const c = f.componentInstance;
      const stopSpy = vi.spyOn(c.binance, 'stopAutoRefresh');
      f.detectChanges();
      f.destroy();
      expect(stopSpy).not.toHaveBeenCalled();
    });

    it('matches applyQuickNetMarginTarget exactly with computeArbitrageCycle including IGTF & TRC20', () => {
      const f = create();
      const c = f.componentInstance;
      c.capitalUsdt.set(2500);
      c.onBuyPriceManualChange(981.2);
      c.isInterbank.set(true);
      c.igtfEnabled.set(true);
      c.networkFeeEnabled.set(true);
      c.networkFeeUsdt.set(1.0);
      c.extraFixedFeeVes.set(200);
      c.applyQuickNetMarginTarget(1.8);
      f.detectChanges();

      expect(c.cycleResult()!.roiCyclePct).toBeCloseTo(1.8, 1);
    });

    it('computes VES hold devaluation erosion using holdHoursInVes', () => {
      const f = create();
      const c = f.componentInstance;
      c.capitalUsdt.set(2500);
      c.onBuyPriceManualChange(980);
      c.onSellPriceManualChange(1005);
      c.holdHoursInVes.set(6);
      c.devaluationSlippagePct.set(1.5);
      f.detectChanges();

      const res = c.cycleResult()!;
      expect(res.vesHoldErosionUsdt).toBeGreaterThan(0);
      expect(res.realNetGainUsdt!).toBeLessThan(res.netGainUsd);
    });

    it('never attributes unrelated ledger operations to hardcoded op-william fallback', () => {
      const storage = TestBed.inject(StorageService);
      const unrelatedOp: Operation = {
        id: 'op-1',
        timestamp: new Date().toISOString(),
        pair: 'USDT',
        type: 'sell',
        vesAmount: 100000,
        usdtAmount: 100,
        price: 1000,
        merchantNote: '',
        fees: 0,
        errorFree: true,
        notes: 'Operación genérica sin etiqueta de operador',
      };
      storage.set(OPS_KEY, [unrelatedOp]);

      const f = create();
      const c = f.componentInstance;
      f.detectChanges();

      const williamAudit = c.operatorAudits().find((a) => a.operatorId === 'op-william');
      expect(williamAudit).toBeDefined();
      expect(williamAudit!.totalOperations).toBe(0);
      storage.remove(OPS_KEY);
    });

    it('maps fail-closed simulate_trade_impact verdict when limitExceeded is true', async () => {
      const f = create();
      const c = f.componentInstance;
      vi.spyOn(c.mcpService, 'simulateTradeImpact').mockResolvedValue({
        success: true,
        result: {
          verdict: 'REQUIRES_REDUCTION',
          limitExceeded: true,
          currentExposureUsdt: 8000,
          projectedExposureUsdt: 11000,
          exposureUtilizationPct: 110,
          maxSafeRemainingUsdt: 2000,
          wouldTrigger: ['DAILY_EXPOSURE_LIMIT_EXCEEDED'],
          unavailableReason: null,
          suggestedAction: 'Reducir el tamaño de la orden',
        },
      } as never);
      vi.spyOn(c.mcpService, 'evaluateTradeRisk').mockResolvedValue({
        success: true,
        result: { approved: false, riskScore: 82, verdict: 'BLOCKED' },
      } as never);

      c.impactTradeSizeUsdt.set(3000);
      c.impactCurrentExposureUsdt.set(8000);
      c.impactExposureLimitUsdt.set(10000);
      await c.runMcpSimulateTradeImpact();
      f.detectChanges();

      const imp = c.mcpTradeImpactResult();
      expect(imp).not.toBeNull();
      expect(imp!.verdict).toBe('REQUIRES_REDUCTION');
      expect(imp!.limitExceeded).toBe(true);
      expect(imp!.projectedExposureUsdt).toBe(11000);
    });

    it('passes live referenceRate to rebalance_capital_allocation and maps custodian fields', async () => {
      const f = create();
      const c = f.componentInstance;
      c.onSellPriceManualChange(1004.58);
      const rebSpy = vi.spyOn(c.mcpService, 'rebalanceCapitalAllocation').mockResolvedValue({
        success: true,
        result: {
          riskMode: 'BALANCED',
          referenceRate: 1004.58,
          dynamicLimits: { regime: 'MORNING_LIQUIDITY' },
          allocations: [
            { custodian: 'Banesco Banco Universal', recommendedPct: 40, allocatedCapitalUsdt: 4000 },
            { custodian: 'USDT Cold Vault', recommendedPct: 10, allocatedCapitalUsdt: 1000 },
          ],
        },
      } as never);

      c.rebalanceCapitalUsdt.set(10000);
      await c.runMcpRebalance();
      f.detectChanges();

      expect(rebSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          totalCapitalUsdt: 10000,
          referenceRate: 1004.58,
        }),
      );
      const reb = c.mcpRebalanceResult();
      expect(reb!.allocations).toHaveLength(2);
      expect(reb!.allocations[0].custodian).toBe('Banesco Banco Universal');
      expect(reb!.allocations[0].allocatedCapitalUsdt).toBe(4000);
    });

    it('clears stale SAFE_TO_EXECUTE verdict on input edit and fails closed on MCP error', async () => {
      const f = create();
      const c = f.componentInstance;
      vi.spyOn(c.mcpService, 'simulateTradeImpact')
        .mockResolvedValueOnce({
          success: true,
          result: {
            verdict: 'SAFE_TO_EXECUTE',
            limitExceeded: false,
            currentExposureUsdt: 1000,
            projectedExposureUsdt: 2000,
            exposureUtilizationPct: 20,
            maxSafeRemainingUsdt: 9000,
            wouldTrigger: [],
            unavailableReason: null,
            suggestedAction: 'OK',
          },
        } as never)
        .mockResolvedValueOnce({
          success: false,
          error: 'MCP_TIMEOUT',
        } as never);
      vi.spyOn(c.mcpService, 'evaluateTradeRisk').mockResolvedValue({
        success: true,
        result: { decision: 'PROCEED', tradeRiskPct: 0.5, reason: 'OK' },
      } as never);

      await c.runMcpSimulateTradeImpact();
      expect(c.mcpTradeImpactResult()!.verdict).toBe('SAFE_TO_EXECUTE');

      // Editing input immediately invalidates stale green verdict
      c.onImpactTradeSizeChange(50000);
      expect(c.mcpTradeImpactResult()).toBeNull();

      // Failed MCP re-run explicitly sets fail-closed UNAVAILABLE
      await c.runMcpSimulateTradeImpact();
      expect(c.mcpTradeImpactResult()!.verdict).toBe('UNAVAILABLE');
      expect(c.mcpTradeImpactResult()!.limitExceeded).toBeNull();
    });

    it('maps real requiredShortHedgeUsdt and bankingWallAlert fields honestly', async () => {
      const f = create();
      const c = f.componentInstance;
      c.capitalUsdt.set(2500);
      c.onSellPriceManualChange(1000);

      vi.spyOn(c.mcpService, 'calculateDeltaNeutralHedge').mockResolvedValue({
        success: true,
        result: {
          requiredShortHedgeUsdt: 1250,
          recommendedInstrument: 'USDT/USD Perp',
        },
      } as never);
      vi.spyOn(c.mcpService, 'projectCompoundRunway').mockResolvedValue({
        success: true,
        result: {
          operationalDays: 30,
          projectedFinalCapitalUsdt: 4180,
          totalNetProfitUsdt: 1680,
          hasReachedBankingWall: true,
          bankingWallAlert: {
            firstDayExceeded: 18,
            recommendation: 'Rotar cuentas bancarias en día 18.',
          },
        },
      } as never);

      await c.runMcpDeltaHedge(50);
      expect(c.mcpDeltaHedgeResult()!.shortPerpUsdt).toBe(1250);
      expect(c.mcpDeltaHedgeResult()!.devaluationProtectionPct).toBe(50);

      await c.runMcpCompoundRunway();
      expect(c.mcpRunwayResult()!.projectedFinalCapitalUsdt).toBe(4180);
      expect(c.mcpRunwayResult()!.bankingWallMessage).toBe('Rotar cuentas bancarias en día 18.');
    });
  });
});
