import '@angular/compiler';
import { Injector, signal } from '@angular/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RemittancesComponent } from './remittances.component';
import { BinanceP2pService } from '../../core/binance-p2p.service';
import { CotizaveService } from '../../core/cotizave.service';
import { ToastService } from '../../core/toast.service';
import { McpService } from '../../core/mcp.service';

describe('RemittancesComponent (Institutional Hub)', () => {
  let component: RemittancesComponent;
  let binanceMock: {
    marketDepth: ReturnType<typeof signal>;
    fetchMarketDepth: ReturnType<typeof vi.fn>;
  };
  let cotizaveMock: {
    refreshIfStale: ReturnType<typeof vi.fn>;
    ratesByMarket: ReturnType<typeof signal>;
    ratesProvenance: ReturnType<typeof signal>;
    apiKey: ReturnType<typeof signal>;
  };
  let toastMock: {
    success: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
    info: ReturnType<typeof vi.fn>;
    warn: ReturnType<typeof vi.fn>;
  };
  let mcpMock: {
    getBinanceP2pOrderbook: ReturnType<typeof vi.fn>;
    sendMultichannelAlert: ReturnType<typeof vi.fn>;
  };

  function createComponent(): RemittancesComponent {
    const injector = Injector.create({
      providers: [
        { provide: BinanceP2pService, useValue: binanceMock },
        { provide: CotizaveService, useValue: cotizaveMock },
        { provide: ToastService, useValue: toastMock },
        { provide: McpService, useValue: mcpMock },
        RemittancesComponent,
      ],
    });
    return injector.get(RemittancesComponent);
  }

  beforeEach(() => {
    binanceMock = {
      marketDepth: signal({
        bestBuyPrice: 102.5,
        bestSellPrice: 100.0,
        spread: 2.5,
        spreadPct: 2.47,
        updatedAt: Date.now(),
      } as unknown),
      fetchMarketDepth: vi.fn().mockResolvedValue(null),
    };

    cotizaveMock = {
      refreshIfStale: vi.fn().mockResolvedValue(undefined),
      ratesByMarket: signal({
        oficial: { mid: 70.0, ask: 70.2, bid: 69.8 },
      } as unknown),
      ratesProvenance: signal('live'),
      apiKey: signal(''),
    };

    toastMock = {
      success: vi.fn(),
      error: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
    };

    mcpMock = {
      getBinanceP2pOrderbook: vi.fn().mockResolvedValue({
        success: true,
        result: { bestBuyPrice: 4250, bestSellPrice: 4210 },
      }),
      sendMultichannelAlert: vi.fn().mockResolvedValue({ success: true }),
    };

    component = createComponent();
  });

  describe('Fail-Closed Market Integrity (Zero Silent Fallbacks)', () => {
    it('triggers fetchMarketDepth on init and returns null rates (never 70/100/98.5) when feeds are absent', () => {
      expect(binanceMock.fetchMarketDepth).toHaveBeenCalledTimes(1);

      binanceMock.marketDepth.set(null);
      cotizaveMock.ratesByMarket.set({});
      const emptyComp = createComponent();

      expect(emptyComp.liveBcvRate()).toBeNull();
      expect(emptyComp.liveP2pBuyRate()).toBeNull();
      expect(emptyComp.liveP2pSellRate()).toBeNull();
      expect(emptyComp.hasLiveBinanceVes()).toBe(false);
      expect(emptyComp.usdVesHasUsableRates()).toBe(false);
    });

    it('clamps out-of-range and NaN inputs safely', () => {
      expect(component.clampMarginPct(90)).toBe(49.99);
      expect(component.clampMarginPct(Number.NaN)).toBe(0);
      expect(component.clampAmount(-100)).toBe(0);
      expect(component.clampAmount(Number.NaN)).toBe(0);
      expect(component.clampValidityMinutes(0)).toBe(1);
      expect(component.clampValidityMinutes(999)).toBe(240);
    });

    it('formats negative BCV-vs-P2P gap cleanly without +- double sign', () => {
      cotizaveMock.ratesByMarket.set({ oficial: { mid: 110.0 } });
      const msg = component.usdVesWhatsAppMessage();
      expect(msg).not.toContain('+-');
      expect(msg).toContain('Brecha P2P vs BCV');
    });
  });

  describe('USD ⇄ VES Dual Converter', () => {
    it('initializes with default state for USD_TO_VES conversion', () => {
      expect(component.activeTab()).toBe('USD_VES_DUAL');
      expect(component.usdVesDirection()).toBe('USD_TO_VES');
      expect(component.usdVesAmount()).toBe(100);
      expect(component.usdVesDeskMarginPct()).toBe(2.5);

      const conv = component.usdVesConversion();
      expect(conv.direction).toBe('USD_TO_VES');
      expect(conv.amount).toBe(100);
      expect(conv.lines.length).toBe(3);

      expect(component.usdVesDeskLine()?.result).toBeGreaterThan(0);
      expect(component.usdVesP2pLine()).toBeDefined();
      expect(component.usdVesBcvLine()).toBeDefined();
    });

    it('toggles direction between USD_TO_VES and VES_TO_USD and adjusts default amount', () => {
      component.toggleUsdVesDirection();
      expect(component.usdVesDirection()).toBe('VES_TO_USD');
      expect(component.usdVesAmount()).toBe(5000);
      expect(component.usdVesDeskLine()?.result).toBeGreaterThan(0);

      component.toggleUsdVesDirection();
      expect(component.usdVesDirection()).toBe('USD_TO_VES');
      expect(component.usdVesAmount()).toBe(100);
    });

    it('updates amount when setUsdVesAmount is called', () => {
      component.setUsdVesAmount(500);
      expect(component.usdVesAmount()).toBe(500);
      expect(component.usdVesConversion().amount).toBe(500);
    });

    it('honors custom rate overrides for BCV and P2P and optional IGTF 3%', () => {
      component.usdVesCustomBcvRate.set(75.0);
      component.usdVesCustomP2pRate.set(105.0);

      expect(component.effectiveBcvRate()).toBe(75.0);
      expect(component.effectiveP2pBuyRate()).toBe(105.0);
      expect(component.effectiveP2pSellRate()).toBe(105.0);

      const withoutIgtf = component.usdVesDeskLine()!.result;
      component.igtfEnabled.set(true);
      const withIgtf = component.usdVesDeskLine()!.result;
      expect(withIgtf).toBeLessThan(withoutIgtf);
    });

    it('generates a complete WhatsApp quote message and copies to clipboard', async () => {
      const originalClipboard = navigator.clipboard;
      const writeTextMock = vi.fn().mockResolvedValue(undefined);
      Object.assign(navigator, {
        clipboard: {
          writeText: writeTextMock,
        },
      });

      const msg = component.usdVesWhatsAppMessage();
      expect(msg).toContain('COTIZACIÓN EXPRESS USD ⇄ VES');
      expect(msg).toContain('Atendido por: *Mesa P2P Caracas*');
      expect(msg).toContain('Tasa BCV Oficial');
      expect(msg).toContain('Tasa Binance P2P');

      await component.copyUsdVesQuote();
      expect(writeTextMock).toHaveBeenCalledWith(expect.stringContaining('COTIZACIÓN EXPRESS USD ⇄ VES'));
      expect(toastMock.success).toHaveBeenCalled();
      expect(component.usdVesCopied()).toBe(true);

      Object.assign(navigator, { clipboard: originalClipboard });
    });
  });

  describe('Multicurrency Corridors, MCP Multi-Fiat & Settlement Draft', () => {
    it('initializes with default corridor and calculates quote', () => {
      expect(component.corridors.length).toBeGreaterThan(0);
      const quote = component.quote();
      expect(quote.isValid).toBe(true);
      expect(quote.destPayoutAmount).toBeGreaterThan(0);
      expect(quote.operatorProfitDestFiat).toBeGreaterThan(0);
    });

    it('syncLiveMarkets fetches non-VES orderbooks via MCP without clobbering manual edits', async () => {
      await component.syncLiveMarkets();
      expect(mcpMock.getBinanceP2pOrderbook).toHaveBeenCalledWith(
        expect.objectContaining({ fiat: 'COP', asset: 'USDT' }),
      );
      expect(component.originCryptoRate()).toBe(4250);
      expect(component.originRateProvenance()).toBe('LIVE');

      // Manual edit must NOT be overwritten by a subsequent sync
      component.onOriginRateManualEdit(4300);
      expect(component.originRateProvenance()).toBe('MANUAL');
      await component.syncLiveMarkets();
      expect(component.originCryptoRate()).toBe(4300);
    });

    it('allows selecting a different corridor like VES_TO_USD_ZELLE', () => {
      component.selectCorridor('VES_TO_USD_ZELLE');
      expect(component.selectedCorridorId()).toBe('VES_TO_USD_ZELLE');
      expect(component.activeCorridor().originCurrency).toBe('VES');
      expect(component.activeCorridor().destCurrency).toBe('USD');

      const quote = component.quote();
      expect(quote.originCurrency).toBe('VES');
      expect(quote.destCurrency).toBe('USD');
      expect(quote.isValid).toBe(true);
    });

    it('generates corridor WhatsApp message and copies to clipboard', async () => {
      const originalClipboard = navigator.clipboard;
      const writeTextMock = vi.fn().mockResolvedValue(undefined);
      Object.assign(navigator, {
        clipboard: {
          writeText: writeTextMock,
        },
      });

      const msg = component.formattedMessage();
      expect(msg).toContain('COTIZACIÓN DE REMESA');

      await component.copyQuoteToClipboard();
      expect(writeTextMock).toHaveBeenCalledWith(expect.stringContaining('COTIZACIÓN DE REMESA'));
      expect(toastMock.success).toHaveBeenCalled();
      expect(component.copied()).toBe(true);

      Object.assign(navigator, { clipboard: originalClipboard });
    });

    it('dispatches quote via MCP sendMultichannelAlert and builds valid settlement draft', async () => {
      await component.dispatchQuoteViaMcp('USD_VES_DUAL');
      expect(mcpMock.sendMultichannelAlert).toHaveBeenCalledWith(
        expect.objectContaining({ channel: 'ALL', priority: 'INFO' }),
      );

      const draft = component.activeSettlementDraft();
      expect(draft.isValid).toBe(true);
      expect(draft.pair).toBe('USDT');
      expect(draft.usdtAmount).toBe(100);
      expect(draft.vesAmount).toBeGreaterThan(0);

      // Switching from Tab 1 (USD_VES_DUAL) to Tab 4 (COMPLIANCE_LEDGER) MUST preserve Dual draft
      component.setTab('COMPLIANCE_LEDGER');
      expect(component.activeSettlementDraft().label).toContain('USD ➔ VES');
      expect(component.activeSettlementDraft().usdtAmount).toBe(100);

      // Switching from Tab 2 (CORRIDORS) to Tab 4 MUST preserve Corridor draft
      component.setTab('CORRIDORS');
      component.setTab('COMPLIANCE_LEDGER');
      expect(component.activeSettlementDraft().label).toContain('Corredor COP ➔ VES');
    });
  });
});
