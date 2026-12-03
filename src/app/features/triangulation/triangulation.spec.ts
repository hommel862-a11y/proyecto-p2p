import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { Triangulation } from './triangulation';
import { TriangulationIntelligenceService } from '../../core/triangulation-intelligence.service';
import { P2P_STORAGE, StorageService } from '../../core/storage';
import { MemoryStorage } from '../../core/memory-storage';
import type { Operation } from '@p2p/core';

describe('Triangulation Component (Institutional Hub)', () => {
  let component: Triangulation;
  let fixture: ComponentFixture<Triangulation>;
  let mem: MemoryStorage;

  beforeEach(async () => {
    mem = new MemoryStorage();
    await TestBed.configureTestingModule({
      imports: [Triangulation],
      providers: [
        TriangulationIntelligenceService,
        StorageService,
        { provide: P2P_STORAGE, useValue: mem },
        provideRouter([]),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(Triangulation);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('creates the component and initializes with default preset and 3 tabs', () => {
    expect(component).toBeTruthy();
    expect(component.presets.length).toBeGreaterThanOrEqual(4);
    expect(component.selectedPresetId()).toBe(component.presets[0].id);
    expect(component.activeTab()).toBe('routes');

    const el = fixture.nativeElement as HTMLElement;
    const tabs = el.querySelectorAll('.tri-tab-bar .tri-tab');
    expect(tabs.length).toBe(3);
  });

  it('never renders null% in the BCV telemetry chip and removes legacy WhatsApp quote modal', () => {
    const text = String((fixture.nativeElement as HTMLElement).textContent ?? '');
    expect(text).not.toContain('null%');
    expect(text).not.toContain('COTIZACIÓN DE CAMBIO - P2P DECISOR');
    expect(text).toContain('Abrir Módulo de Remesas');
  });

  it('computes triangular arbitrage results reactively with FX-normalized fee waterfall', () => {
    const result = component.calculationResult();
    const wf = component.feeWaterfall();

    expect(result).toBeTruthy();
    expect(result.steps.length).toBe(3);
    expect(result.isValidCycle).toBe(true);
    expect(wf.currency).toBe(result.initialCurrency);
    expect(Math.abs(wf.grossProfit - wf.totalFees - wf.netProfit)).toBeLessThanOrEqual(0.05);
  });

  it('uses asset-class volatility (VES 18% instead of hardcoded BTC 60%) for stable-fiat routes', () => {
    expect(component.selectedPresetId()).toBe('route-usdt-usdc-ves');
    expect(component.routeVolatility().volatileAsset).toBe('VES');
    expect(component.routeVolatility().annualizedVolatilityPct).toBe(18);
  });

  it('updates calculation parameters when changing preset', () => {
    const secondPreset = component.presets[1];
    component.onSelectPreset(secondPreset.id);
    fixture.detectChanges();

    expect(component.selectedPresetId()).toBe(secondPreset.id);
    expect(component.activePreset().id).toBe(secondPreset.id);
    expect(component.calculationResult().initialCurrency).toBe(secondPreset.initialCurrency);
  });

  it('evaluates MCP tactical report and BCV risk', () => {
    const report = component.tacticalReport();
    expect(report).toBeTruthy();
    expect(typeof report.executionAllowed).toBe('boolean');
    expect(report.bcvRisk).toBeDefined();
    expect(report.hedgeAdvice).toBeDefined();
  });

  it('tracks flight plan progress and toggles steps', () => {
    expect(component.flightPlanProgressPct()).toBe(0);

    component.toggleStep(1);
    expect(component.step1Done()).toBe(true);
    expect(component.flightPlanProgressPct()).toBe(33);

    component.toggleStep(2);
    expect(component.step2Done()).toBe(true);
    expect(component.flightPlanProgressPct()).toBe(67);

    component.toggleStep(3);
    expect(component.step3Done()).toBe(true);
    expect(component.flightPlanProgressPct()).toBe(100);

    component.resetFlightPlan();
    expect(component.flightPlanProgressPct()).toBe(0);
    expect(component.step1Done()).toBe(false);
  });

  it('allows quick capital selection and clamps invalid inputs', () => {
    component.setQuickAmount(2500);
    expect(component.initialAmount()).toBe(2500);
    expect(component.clampCapital(Number.NaN)).toBe(1);
    expect(component.clampCapital(-500)).toBe(1);
  });

  it('settles a cycle to the Ledger without writing VES into usdtAmount and with real durationMs', () => {
    // Route 0: USDT -> USDC -> VES -> USDT
    component.initialAmount.set(1000);
    component.leg1Price.set(1.0);
    component.leg2Price.set(100);
    component.leg3Price.set(95);
    fixture.detectChanges();

    component.settleCycleToLedger();
    expect(component.lastSettledId()).toBeTruthy();
    expect(component.step1Done()).toBe(true);
    expect(component.step2Done()).toBe(true);
    expect(component.step3Done()).toBe(true);

    const storage = TestBed.inject(StorageService);
    const ops = storage.get<Operation[]>('p2p.operations') ?? [];
    expect(ops.length).toBe(3);

    // Leg 2 is USDC -> VES (1000 USDC -> ~100,000 VES): usdtAmount MUST be ~1000, NEVER ~100,000!
    expect(ops[1].vesAmount).toBeGreaterThan(50000);
    expect(ops[1].usdtAmount).toBeLessThan(2000);
    expect(ops[1].pair).toBe('USDT');
    expect(ops[1].durationMs).toBeGreaterThanOrEqual(60_000);
    expect(ops[1].durationMs).toBe(component.activeLegs()[1].estimatedDurationMinutes * 60_000);
  });

  it('sets pair=EUR when settling a EUR triangular corridor', () => {
    component.onSelectPreset('route-usdt-eur-ves');
    fixture.detectChanges();

    component.settleCycleToLedger();
    const storage = TestBed.inject(StorageService);
    const ops = storage.get<Operation[]>('p2p.operations') ?? [];
    expect(ops.length).toBe(3);
    expect(ops[0].pair).toBe('EUR');
    expect(ops[1].pair).toBe('EUR');
    expect(ops[2].pair).toBe('USDT');
  });

  it('identifies bottleneck in the cycle via FX-normalized waterfall', () => {
    const bottleneck = component.bottleneckInfo();
    expect(bottleneck).toBeTruthy();
    expect([1, 2, 3]).toContain(bottleneck.legNumber);
  });

  it('navigates to /remittances when clicking the remittances bridge CTA', () => {
    const router = TestBed.inject(Router);
    const navSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    component.openRemittances();
    expect(navSpy).toHaveBeenCalledWith(['/remittances']);
  });

  it('initializes activeTab from ?tab=cross-exchange queryParam', async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [Triangulation],
      providers: [
        TriangulationIntelligenceService,
        StorageService,
        { provide: P2P_STORAGE, useValue: new MemoryStorage() },
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: convertToParamMap({ tab: 'cross-exchange' }) } },
        },
      ],
    }).compileComponents();

    const f = TestBed.createComponent(Triangulation);
    f.detectChanges();
    expect(f.componentInstance.activeTab()).toBe('cross-exchange');
  });
});
