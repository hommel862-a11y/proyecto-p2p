import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { SpreadMonitor } from './spread-monitor';
import { RisksService } from '../../core/rules';
import { P2P_STORAGE } from '../../core/storage';
import { MemoryStorage } from '../../core/memory-storage';
import { CotizaveService } from '../../core/cotizave.service';
import { CredentialStoreService } from '../../core/credential-store.service';
import { BinanceP2pService } from '../../core/binance-p2p.service';
import type { BinanceP2pMarketDepth, CotizaveRate } from '@p2p/core';

const DEFAULT_RISK = {
  minSpread: 15,
  maxConcurrentOps: 3,
  maxRiskPerTradePct: 1,
  dailyLossCapPct: 4,
  maxConsecutiveErrors: 3,
  apiStatus: 'ok' as const,
};

const LIVE_DEPTH: BinanceP2pMarketDepth = {
  asset: 'USDT',
  fiat: 'VES',
  bestBuyPrice: 815,
  bestSellPrice: 820,
  spreadVes: 5,
  spreadPct: 0.61,
  buyOffers: [],
  sellOffers: [],
  updatedAt: '2026-09-29T12:00:00.000Z',
};

describe('SpreadMonitor', () => {
  let fixture: ComponentFixture<SpreadMonitor>;
  let mem: MemoryStorage;

  beforeEach(() => {
    mem = new MemoryStorage();
    TestBed.configureTestingModule({
      imports: [SpreadMonitor],
      providers: [{ provide: P2P_STORAGE, useValue: mem }, provideRouter([])],
    });
    TestBed.inject(RisksService).save({ ...DEFAULT_RISK });
  });

  function create(): ComponentFixture<SpreadMonitor> {
    return TestBed.createComponent(SpreadMonitor);
  }

  it('Scenario A (verified): buy 800 / sell 820 / 25 USDT => +500 Bs, favorable alert', () => {
    const f = create();
    const c = f.componentInstance;
    c.buyPrice.set(800);
    c.sellPrice.set(820);
    c.amount.set(25);
    c.unit.set('USDT');
    c.commissionPct.set(0);
    c.threshold.set(15);
    f.detectChanges();

    expect(c.usdtReceived()).toBe(25);
    expect(c.vesReceived()).toBe(20500);
    expect(c.unitSpread()).toBe(20);
    expect(c.gainVes()).toBe(500);
    expect(c.netVesAfterCommission()).toBe(20500);
    expect(c.alert().kind).toBe('favorable');
    expect(f.nativeElement.textContent).toContain('500');
    expect(f.nativeElement.textContent).toContain('Favorable');
  }, 15000);

  it('Scenario D (commission 0.35%): net VES = 20,500 * (1 - 0.0035) = 20,428.25', () => {
    const f = create();
    const c = f.componentInstance;
    c.buyPrice.set(800);
    c.sellPrice.set(820);
    c.amount.set(25);
    c.unit.set('USDT');
    c.commissionPct.set(0.35);
    f.detectChanges();
    expect(c.netVesAfterCommission()).toBe(20428.25);
  });

  it('Scenario B (VES input): VES 20,000 => 25 USDT received, 20,500 VES received', () => {
    const f = create();
    const c = f.componentInstance;
    c.buyPrice.set(800);
    c.sellPrice.set(820);
    c.amount.set(20000);
    c.unit.set('VES');
    f.detectChanges();
    expect(c.usdtReceived()).toBe(25);
    expect(c.vesReceived()).toBe(20500);
  });

  it('unfavorable alert when unit spread < risk-rules minSpread', () => {
    const f = create();
    const c = f.componentInstance;
    TestBed.inject(RisksService).save({ ...DEFAULT_RISK, minSpread: 25 });
    c.buyPrice.set(800);
    c.sellPrice.set(820);
    c.amount.set(25);
    c.unit.set('USDT');
    f.detectChanges();
    expect(c.unitSpread()).toBe(20);
    expect(c.alert().kind).toBe('unfavorable');
    expect(f.nativeElement.textContent).toContain('Desfavorable');
  });

  it('Scenario E (invalid): zero/negative price => error message, no result', () => {
    const f = create();
    const c = f.componentInstance;
    c.buyPrice.set(0);
    c.sellPrice.set(820);
    c.amount.set(25);
    c.unit.set('USDT');
    f.detectChanges();
    expect(c.result()).toBeNull();
    expect(c.error()).not.toBeNull();
    expect(f.nativeElement.textContent).toContain('número positivo');
  });

  it('clampMoney template helper collapses NaN/negative entries to 0', () => {
    const f = create();
    const c = f.componentInstance;
    expect(c.clampMoney(Number.NaN)).toBe(0);
    expect(c.clampMoney(-1)).toBe(0);
    expect(c.clampMoney(820)).toBe(820);
  });

  it('toggleMcpConsole expands and collapses the Apple Dynamic Island drawer', () => {
    const f = create();
    const c = f.componentInstance;
    expect(c.mcpConsoleExpanded()).toBe(false);
    c.toggleMcpConsole();
    expect(c.mcpConsoleExpanded()).toBe(true);
    c.toggleMcpConsole();
    expect(c.mcpConsoleExpanded()).toBe(false);
  });
});

/**
 * `CotizaveService.apiKey()` se hidrata de forma ASÍNCRONA desde la bóveda de
 * credenciales. Preguntar la key una sola vez en `ngOnInit` era una carrera: se
 * ganaba o se perdía según cuándo llegara el microtask, y perder significaba
 * auto-refresh apagado para toda la sesión, con la cache envejeciendo en silencio.
 */
describe('SpreadMonitor · arranque del auto-refresh de Cotizave', () => {
  let mem: MemoryStorage;
  let fixture: ComponentFixture<SpreadMonitor>;

  function mount(storedKey: string | null): void {
    mem = new MemoryStorage();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [SpreadMonitor],
      providers: [
        { provide: P2P_STORAGE, useValue: mem },
        provideRouter([]),
        {
          provide: CredentialStoreService,
          useValue: {
            getCotizaveApiKey: vi.fn(async () => storedKey),
            setCotizaveApiKey: vi.fn(async () => undefined),
            getBybitCredentials: vi.fn(async () => null),
            setBybitCredentials: vi.fn(async () => undefined),
            getElDoradoCredentials: vi.fn(async () => null),
            setElDoradoCredentials: vi.fn(async () => undefined),
            getBinanceCredentials: vi.fn(async () => null),
            setBinanceCredentials: vi.fn(async () => undefined),
          },
        },
      ],
    });
    TestBed.inject(RisksService).save({ ...DEFAULT_RISK });
    fixture = TestBed.createComponent(SpreadMonitor);
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('arranca el auto-refresh aunque la key llegue despues de ngOnInit', async () => {
    mount('stored-key');
    const cotizave = TestBed.inject(CotizaveService);
    const startSpy = vi.spyOn(cotizave, 'startAutoRefresh').mockImplementation(() => undefined);

    fixture.detectChanges();
    expect(cotizave.apiKey()).toBe('');

    await vi.waitFor(() => expect(cotizave.apiKey()).toBe('stored-key'));
    fixture.detectChanges();

    expect(startSpy).toHaveBeenCalled();
  });

  it('no arranca el auto-refresh sin key', async () => {
    mount(null);
    const cotizave = TestBed.inject(CotizaveService);
    const startSpy = vi.spyOn(cotizave, 'startAutoRefresh').mockImplementation(() => undefined);
    const stopSpy = vi.spyOn(cotizave, 'stopAutoRefresh').mockImplementation(() => undefined);

    fixture.detectChanges();
    await Promise.resolve();
    fixture.detectChanges();

    expect(startSpy).not.toHaveBeenCalled();
    expect(stopSpy).toHaveBeenCalled();
  });
});

describe('SpreadMonitor · Radar de Alta Demanda y Quantum Spread Desk', () => {
  let fixture: ComponentFixture<SpreadMonitor>;

  const REAL_RATES: Record<string, CotizaveRate> = {
    binance: { market: 'binance', type: 'p2p', mid: 812.4 },
    oficial: { market: 'oficial', type: 'reference', mid: 857.8876 },
    parallel: { market: 'parallel', type: 'parallel', mid: 958.58 },
  };

  function mount(opts: {
    depth?: BinanceP2pMarketDepth | null;
    rates?: Record<string, CotizaveRate>;
  } = {}): ComponentFixture<SpreadMonitor> {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [SpreadMonitor],
      providers: [
        { provide: P2P_STORAGE, useValue: new MemoryStorage() },
        provideRouter([]),
        {
          provide: CredentialStoreService,
          useValue: {
            getCotizaveApiKey: vi.fn(async () => 'stored-key'),
            setCotizaveApiKey: vi.fn(async () => undefined),
            getBybitCredentials: vi.fn(async () => null),
            setBybitCredentials: vi.fn(async () => undefined),
            getElDoradoCredentials: vi.fn(async () => null),
            setElDoradoCredentials: vi.fn(async () => undefined),
            getBinanceCredentials: vi.fn(async () => null),
            setBinanceCredentials: vi.fn(async () => undefined),
          },
        },
        {
          provide: BinanceP2pService,
          useValue: {
            marketDepth: () => (opts.depth === undefined ? LIVE_DEPTH : opts.depth),
            lastFetched: () => new Date('2026-09-29T12:00:00.000Z'),
            selectedBank: () => 'Banesco',
            setBankFilter: vi.fn(),
            fetchMarketDepth: vi.fn(async () => null),
            startAutoRefresh: vi.fn(),
            stopAutoRefresh: vi.fn(),
            autoRefresh: () => false,
            selectedPair: () => 'USDT',
            currentBank: signal('Banesco'),
            offers: signal([]),
            ads: signal([]),
            loading: signal(false),
            error: signal(null),
          },
        },
        {
          provide: CotizaveService,
          useValue: {
            apiKey: signal('test-key'),
            loading: signal(false),
            error: signal(null),
            ratesByMarket: signal(opts.rates ?? REAL_RATES),
            lastFetched: signal(new Date(Date.now() - 3 * 60_000)),
            ratesProvenance: signal('live'),
            autoRefresh: signal(false),
            startAutoRefresh: vi.fn(),
            stopAutoRefresh: vi.fn(),
            fetchRates: vi.fn(),
            setApiKey: vi.fn(),
            circuitBreaker: { getState: () => 'CLOSED', options: {} },
          },
        },
      ],
    });
    TestBed.inject(RisksService).save({ ...DEFAULT_RISK });
    fixture = TestBed.createComponent(SpreadMonitor);
    fixture.detectChanges();
    return fixture;
  }

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Radar de Alta Demanda (Apple Pro)', () => {
    it('renderiza la estructura Apple Pro y controles ejecutivos en modo high_demand', () => {
      mount({ depth: LIVE_DEPTH });
      const c = fixture.componentInstance;
      c.activeMode.set('high_demand');
      fixture.detectChanges();

      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('.apple-radar-panel')).toBeTruthy();
      expect(el.querySelector('.apple-pro-badge')?.textContent).toContain('Apple Pro Edition');
      expect(el.querySelector('.apple-radar-select')).toBeTruthy();
      expect(el.querySelector('.apple-radar-refresh-btn')).toBeTruthy();
    });

    it('renderiza el estado vacio Apple Pro cuando no hay tramos disponibles', () => {
      mount({ depth: null });
      const c = fixture.componentInstance;
      c.activeMode.set('high_demand');
      fixture.detectChanges();

      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('.apple-radar-empty')).toBeTruthy();
      expect(el.querySelector('.apple-btn-sync')).toBeTruthy();
    });

    it('renderiza tarjetas Apple Pro y destaca la Mayor Oportunidad cuando hay ofertas institucionales', () => {
      const depthWithInstitutionalOffers: BinanceP2pMarketDepth = {
        asset: 'USDT',
        fiat: 'VES',
        bestBuyPrice: 800,
        bestSellPrice: 830,
        spreadVes: 30,
        spreadPct: 3.75,
        buyOffers: [
          {
            advNo: '101',
            price: 800,
            merchantName: 'BanqueroPro',
            finishRatePct: 98,
            orderCount: 150,
            minVes: 1000,
            maxVes: 10000000,
            payMethods: ['Banesco'],
          },
        ],
        sellOffers: [
          {
            advNo: '202',
            price: 830,
            merchantName: 'LiquidezTop',
            finishRatePct: 99,
            orderCount: 200,
            minVes: 1000,
            maxVes: 10000000,
            payMethods: ['Banesco'],
          },
        ],
        updatedAt: '2026-10-05T20:00:00.000Z',
      };

      mount({ depth: depthWithInstitutionalOffers });
      const c = fixture.componentInstance;
      c.activeMode.set('high_demand');
      fixture.detectChanges();

      const el = fixture.nativeElement as HTMLElement;
      const cards = el.querySelectorAll('.apple-tier-card');
      expect(cards.length).toBeGreaterThan(0);
      expect(el.querySelector('.tier-best-opportunity')).toBeTruthy();
      expect(el.querySelector('.apple-opportunity-tag')).toBeTruthy();
      expect(el.querySelector('.apple-net-box')).toBeTruthy();
      expect(el.querySelector('.apple-btn-apply')).toBeTruthy();
    });

    it('no persiste ni dispara setApiKey en cada pulsación hasta guardar explícitamente el borrador', () => {
      mount({ depth: null });
      const cotizave = TestBed.inject(CotizaveService) as unknown as {
        apiKey: ReturnType<typeof signal<string>>;
        setApiKey: (key: string) => void;
      };
      const setKeySpy = vi.spyOn(cotizave, 'setApiKey').mockImplementation((key: string) => {
        cotizave.apiKey.set(key.trim());
      });
      const c = fixture.componentInstance;

      fixture.detectChanges();
      c.onCotizaveKeyInput('c');
      c.onCotizaveKeyInput('ctz_live_123  ');
      fixture.detectChanges();

      expect(setKeySpy).not.toHaveBeenCalled();

      c.saveCotizaveKey();
      expect(setKeySpy).toHaveBeenCalledTimes(1);
      expect(setKeySpy).toHaveBeenCalledWith('ctz_live_123');
      expect(cotizave.apiKey()).toBe('ctz_live_123');
      expect(c.cotizaveKeyDraft()).toBe('ctz_live_123');
    });

    it('refreshCotizave guarda un borrador pendiente normalizado antes de consultar fetchRates', async () => {
      mount({ depth: null });
      const cotizave = TestBed.inject(CotizaveService) as unknown as {
        apiKey: ReturnType<typeof signal<string>>;
        setApiKey: (key: string) => void;
        fetchRates: ReturnType<typeof vi.fn>;
      };
      vi.spyOn(cotizave, 'setApiKey').mockImplementation((key: string) => {
        cotizave.apiKey.set(key);
      });
      const c = fixture.componentInstance;

      c.onCotizaveKeyInput('  "ctz_live_refreshed"  ');
      await c.refreshCotizave();

      expect(cotizave.apiKey()).toBe('ctz_live_refreshed');
      expect(cotizave.fetchRates).toHaveBeenCalledTimes(1);
    });
  });

  describe('Quantum Spread Desk v6.0 (Workspaces, Gauge, Thermometer, Ad Studio Tabs)', () => {
    it('agrupa 4 workspaces y muestra intel-subnav-bar con redirección consolidada a /triangulation', () => {
      mount({ depth: LIVE_DEPTH });
      const c = fixture.componentInstance;
      const el = fixture.nativeElement as HTMLElement;
      const router = TestBed.inject(Router);
      const navSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

      const mainTabs = Array.from(el.querySelectorAll('.segmented-control-bar .segmented-tab')).map((b) =>
        b.textContent?.trim(),
      );
      expect(mainTabs.length).toBe(4);
      expect(el.querySelector('.intel-subnav-bar')).toBeNull();
      expect(el.querySelector('.trading-desk-layout.quantum-3col-desk')).toBeTruthy();
      expect(el.querySelector('app-spread-quality-gauge')).toBeTruthy();

      c.selectWorkspace('intel');
      fixture.detectChanges();

      expect(c.isIntelWorkspace()).toBe(true);
      expect(c.activeMode()).toBe('microstructure');
      expect(el.querySelector('.intel-subnav-bar')).toBeTruthy();
      expect(el.querySelectorAll('.intel-subnav-bar .intel-subtab').length).toBe(4);
      expect(el.querySelector('app-microstructure-shield')).toBeTruthy();
      expect(el.querySelector('app-cross-exchange-matrix')).toBeNull();

      c.openTriangulationHub('cross-exchange');
      expect(navSpy).toHaveBeenCalledWith(['/triangulation'], {
        queryParams: { tab: 'cross-exchange' },
      });
    });

    it('redirige legacy ?mode=cross_exchange hacia /triangulation?tab=cross-exchange', () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [SpreadMonitor],
        providers: [
          { provide: P2P_STORAGE, useValue: new MemoryStorage() },
          provideRouter([]),
          {
            provide: ActivatedRoute,
            useValue: { snapshot: { queryParamMap: convertToParamMap({ mode: 'cross_exchange' }) } },
          },
        ],
      });
      TestBed.inject(RisksService).save({ ...DEFAULT_RISK });
      const router = TestBed.inject(Router);
      const navSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);
      const f = TestBed.createComponent(SpreadMonitor);
      f.detectChanges();

      expect(navSpy).toHaveBeenCalledWith(['/triangulation'], {
        queryParams: { tab: 'cross-exchange' },
      });
    });

    it('inicializa activeMode=macro_spot desde queryParam ?mode=macro_spot', () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [SpreadMonitor],
        providers: [
          { provide: P2P_STORAGE, useValue: new MemoryStorage() },
          provideRouter([]),
          {
            provide: ActivatedRoute,
            useValue: { snapshot: { queryParamMap: convertToParamMap({ mode: 'macro_spot' }) } },
          },
        ],
      });
      TestBed.inject(RisksService).save({ ...DEFAULT_RISK });
      const f = TestBed.createComponent(SpreadMonitor);
      f.detectChanges();

      expect(f.componentInstance.activeMode()).toBe('macro_spot');
      expect(f.componentInstance.isIntelWorkspace()).toBe(true);
      expect((f.nativeElement as HTMLElement).querySelector('app-macro-spot-pulse')).toBeTruthy();
    });

    it('en modo breakeven renderiza BreakevenThermometer y colapsa Split $10k por defecto', () => {
      mount({ depth: LIVE_DEPTH });
      const c = fixture.componentInstance;
      c.selectWorkspace('breakeven');
      fixture.detectChanges();

      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('app-breakeven-thermometer')).toBeTruthy();
      const splitBtn = el.querySelector('.be-split-toggle-btn') as HTMLButtonElement | null;
      expect(splitBtn?.getAttribute('aria-expanded')).toBe('false');

      splitBtn?.click();
      fixture.detectChanges();
      expect(splitBtn?.getAttribute('aria-expanded')).toBe('true');
      expect(el.textContent).toContain('Distribución táctica');
    });

    it('en modo repricer organiza Ad Studio 360 en 4 sub-tabs navegables', () => {
      mount({ depth: LIVE_DEPTH });
      const c = fixture.componentInstance;
      c.selectWorkspace('repricer');
      fixture.detectChanges();

      const el = fixture.nativeElement as HTMLElement;
      const adTabs = el.querySelectorAll('.ad-studio-tabs .ad-studio-tab');
      expect(adTabs.length).toBe(4);
      expect(c.adStudioTab()).toBe('pricing');

      (adTabs[1] as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(c.adStudioTab()).toBe('banks');

      (adTabs[2] as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(c.adStudioTab()).toBe('rules');
      expect(el.querySelector('.ad-composer-card textarea')).toBeTruthy();

      (adTabs[3] as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(c.adStudioTab()).toBe('publish');
    });

    it('syncMcpIntelligence no inventa 18000/14000 sin libro ni aplica paridad USDCUSDT en modo EUR', async () => {
      mount({ depth: null });
      const c = fixture.componentInstance;
      c.setPair('EUR');
      const analyzeSpy = vi.spyOn(c.mcp, 'analyzeOrderbookPressure');

      await c.syncMcpIntelligence();

      expect(analyzeSpy).not.toHaveBeenCalled();
      expect(c.mcpPressure().marketRegime).toBe('NO_LIVE_BOOK');
      expect(c.mcpPricingRecommendation()).toBeNull();
      expect(c.mcpDepeg().status).toBe('NOT_APPLICABLE_EUR');
    });

    it('toggleMicroSplitDrawer ancla MicrostructureShield junto al desk en spread', () => {
      mount({ depth: LIVE_DEPTH });
      const c = fixture.componentInstance;
      const el = fixture.nativeElement as HTMLElement;

      expect(c.microSplitDrawerOpen()).toBe(false);
      expect(el.querySelector('aside.micro-split-drawer')).toBeNull();

      c.toggleMicroSplitDrawer();
      fixture.detectChanges();

      expect(c.microSplitDrawerOpen()).toBe(true);
      expect(el.querySelector('aside.micro-split-drawer app-microstructure-shield')).toBeTruthy();

      c.toggleMicroSplitDrawer();
      fixture.detectChanges();
      expect(el.querySelector('aside.micro-split-drawer')).toBeNull();
    });

    it('SpreadQualityGauge refleja roles manuales y handleGaugeCorrectiveAction corrige netMargin a Maker', () => {
      mount({ depth: LIVE_DEPTH });
      const c = fixture.componentInstance;
      const el = fixture.nativeElement as HTMLElement;

      expect(c.gaugeScoreSourceLabel()).toContain('Mesa actual');
      expect(el.querySelectorAll('app-spread-quality-gauge .sqs-factor-row').length).toBe(4);

      c.buyRole.set('TAKER');
      c.sellRole.set('TAKER');
      c.handleGaugeCorrectiveAction('netMargin');
      fixture.detectChanges();

      expect(c.buyRole()).toBe('MAKER');
      expect(c.sellRole()).toBe('MAKER');
    });

    it('onMicroApplyToDesk y onMicroSendToRepricer transfieren estrategia y piso al Desk/Repricer', () => {
      mount({ depth: LIVE_DEPTH });
      const c = fixture.componentInstance;
      c.buyRole.set('TAKER');
      c.sellRole.set('TAKER');

      c.onMicroApplyToDesk({
        side: 'SELL',
        customPriceVes: 822.5,
        breakEvenSellPrice: 805.0,
        maxBuyPrice: 814.0,
        targetAssetAmountUsdt: 750,
        preferredBank: 'BANESCO',
        sourceLabel: 'Microestructura L2',
      });
      expect(c.sellPrice()).toBe(822.5);
      expect(c.amount()).toBe(750);
      expect(c.buyRole()).toBe('MAKER');
      expect(c.sellRole()).toBe('MAKER');
      expect(c.activeMode()).toBe('spread');

      const bankFilterSpy = vi.spyOn(c.binance, 'setBankFilter');
      bankFilterSpy.mockClear();
      c.onMicroApplyToDesk({
        side: 'BUY',
        customPriceVes: 815.0,
        breakEvenSellPrice: 805.0,
        maxBuyPrice: 815.0,
        targetAssetAmountUsdt: 750,
        preferredBank: c.binance.selectedBank(),
        sourceLabel: 'Microestructura L2',
      });
      expect(bankFilterSpy).not.toHaveBeenCalled();

      c.onMicroApplyToDesk({
        side: 'BUY',
        customPriceVes: 815.0,
        breakEvenSellPrice: 805.0,
        maxBuyPrice: 815.0,
        targetAssetAmountUsdt: 750,
        preferredBank: 'BANESCO',
        sourceLabel: 'Microestructura L2',
      });
      expect(bankFilterSpy).not.toHaveBeenCalled();

      c.onMicroSendToRepricer({
        buyPrice: 814.0,
        sellPrice: 822.5,
        strategy: 'TOP_1',
        breakEvenFloor: 805.0,
        maxBuyPrice: 814.0,
        minSpreadVes: 8.5,
      });
      expect(c.repricer.breakEvenFloor()).toBe(805.0);
      expect(c.repricer.maxBuyPrice()).toBe(814.0);
      expect(c.activeMode()).toBe('repricer');
    });

    it('toggleMicroSplitDrawer desde microstructure cambia a spread y onMicroOpenAdStudio/Telegram envían contexto completo', async () => {
      mount({ depth: LIVE_DEPTH });
      const c = fixture.componentInstance;

      c.activeMode.set('microstructure');
      c.toggleMicroSplitDrawer();
      fixture.detectChanges();

      expect(c.microSplitDrawerOpen()).toBe(true);
      expect(c.activeMode()).toBe('spread');

      const stageSpy = vi.spyOn(c.adComposer, 'stageFromExternal').mockResolvedValue(null);
      await c.onMicroOpenAdStudio({
        side: 'SELL',
        customPriceVes: 823.4,
        breakEvenSellPrice: 808.2,
        maxBuyPrice: 815.1,
        targetAssetAmountUsdt: 600,
        preferredBank: 'BANESCO',
        sourceLabel: 'Escudo L2',
      });
      expect(c.activeMode()).toBe('repricer');
      expect(stageSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          side: 'SELL',
          preferredBank: 'BANESCO',
          targetAssetAmountUsdt: 600,
        }),
      );

      const warnSpy = vi.spyOn(c.toast, 'warn');
      await c.onMicroSendTelegramAlert({
        title: 'Escudo L2',
        sqsScore: 84,
        verdictLabel: 'Óptimo',
        cleanSpreadPct: 0.92,
        apparentSpreadPct: 1.05,
        isTrap: false,
        trapMessage: 'Sin trampas detectadas',
        recommendedMode: 'DOBLE_MAKER',
        makerBuyPrice: 815.1,
        makerSellPrice: 823.4,
        bankFilter: 'BANESCO',
        targetUsdt: 600,
        summaryText: 'Pulso L2 OK',
      });
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('Bot Token'),
        'Telegram Sentinel',
      );
    });
  });
});
