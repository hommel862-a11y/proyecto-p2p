import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { BinanceP2pService } from '../../../core/binance-p2p.service';
import { BybitP2pService } from '../../../core/bybit-p2p.service';
import { ElDoradoService, ELDORADO_SUPPORTED_FIATS } from '../../../core/eldorado.service';
import { CotizaveService } from '../../../core/cotizave.service';
import { McpService } from '../../../core/mcp.service';
import { ToastService } from '../../../core/toast.service';
import {
  buildTriangulationRow,
  computeExecutableGaps,
  resolveBybitBook,
  type LiveBookLeg,
  type TriangulationLineage,
  type TriangulationRow,
} from '../../../core/executable-gaps';
import type { LiveMarketRatesSnapshot } from '../../../core/triangulation-intelligence.service';

export interface CrossExchangeMcpReport {
  checkedAt: string;
  crossExchangeSummary: string;
  pressureRegime: string;
  hedgeUsdtRequired: number | null;
  hedgeAdvice: string;
  degraded: boolean;
}

@Component({
  selector: 'app-cross-exchange-tab',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="tri-tab-section" aria-label="Cross-Exchange y Cotizave">
      <!-- 4 Hero KPIs -->
      <div class="tri-kpi-grid">
        <article
          class="tri-kpi-card ai-kpi-aura"
          [class.tone-emerald]="bestExecutableGap() !== null"
          [class.tone-danger]="bestExecutableGap() === null"
        >
          <div class="tri-kpi-head">
            <span class="tri-kpi-label">BRECHA EJECUTABLE</span>
            <span
              class="tri-badge"
              [class.is-live]="bestExecutableGap() !== null"
              [class.is-blocked]="bestExecutableGap() === null"
            >
              {{ bestExecutableGap() !== null ? '2 LIBROS EN VIVO' : 'BLOQUEADO · DEMO' }}
            </span>
          </div>
          <div class="tri-kpi-value mono">
            @if (bestExecutableGap(); as gap) {
              {{ gap.gapVes >= 0 ? '+' : '' }}{{ gap.gapVes | number: '1.2-2' }} Bs
            } @else {
              SIN BRECHA
            }
          </div>
          <div class="tri-kpi-sub">
            @if (bestExecutableGap(); as gap) {
              {{ gap.direction }} · {{ gap.gapPct | number: '1.2-2' }}% bruto
            } @else {
              {{ executableGapReason() }}
            }
          </div>
        </article>

        <article
          class="tri-kpi-card ai-kpi-aura"
          [class.tone-emerald]="(netTransferProfitUsd() ?? 0) > 0"
          [class.tone-gold]="(netTransferProfitUsd() ?? 0) <= 0"
        >
          <div class="tri-kpi-head">
            <span class="tri-kpi-label">UTILIDAD NETA TRAS RED</span>
            <span class="tri-badge" [class.is-live]="netTransferProfitUsd() !== null && netTransferProfitUsd()! > 0">
              {{ selectedNetworkLabel() }}
            </span>
          </div>
          <div
            class="tri-kpi-value mono"
            [class.is-positive]="(netTransferProfitUsd() ?? 0) > 0"
            [class.is-negative]="(netTransferProfitUsd() ?? 0) < 0"
          >
            @if (netTransferProfitUsd() !== null) {
              {{ netTransferProfitUsd()! >= 0 ? '+' : '' }}{{ '$' + (netTransferProfitUsd() | number: '1.2-2') }}
            } @else {
              $0.00
            }
          </div>
          <div class="tri-kpi-sub">
            Base: {{ capitalUsd() | number: '1.0-0' }} USDT · Fee red: {{ '$' + (networkFeeUsd() | number: '1.2-2') }}
          </div>
        </article>

        <article class="tri-kpi-card ai-kpi-aura tone-violet">
          <div class="tri-kpi-head">
            <span class="tri-kpi-label">LINAJE COTIZAVE & VENUES</span>
            <span
              class="tri-badge"
              [class.is-live]="cotizave.ratesProvenance() === 'live'"
              [class.is-warn]="cotizave.ratesProvenance() === 'restored'"
              [class.is-blocked]="cotizave.ratesProvenance() === 'none'"
            >
              {{ lineageLabel() }}
            </span>
          </div>
          <div class="tri-kpi-value mono">
            {{ cotizaveRows().length }} mercados
          </div>
          <div class="tri-kpi-sub">
            {{ lineageAgeText() }} · Binance L2: {{ binanceBook() ? 'ACTIVO' : 'SIN LIBRO' }}
          </div>
        </article>

        <article class="tri-kpi-card ai-kpi-aura tone-gold">
          <div class="tri-kpi-head">
            <span class="tri-kpi-label">PRESIÓN L2 & COBERTURA</span>
            <span
              class="tri-badge"
              [class.is-live]="mcpReport() && !mcpReport()!.degraded"
              [class.is-warn]="!mcpReport() || mcpReport()!.degraded"
            >
              {{ mcpReport()?.pressureRegime || 'PENDIENTE' }}
            </span>
          </div>
          <div class="tri-kpi-value mono">
            @if (mcpReport()?.hedgeUsdtRequired !== null && mcpReport()?.hedgeUsdtRequired !== undefined) {
              Short {{ mcpReport()!.hedgeUsdtRequired | number: '1.0-0' }} USDT
            } @else {
              Sin auditoría
            }
          </div>
          <div class="tri-kpi-sub">
            {{ mcpReport()?.hedgeAdvice || 'Ejecuta la auditoría MCP para evaluar presión L2 y cobertura.' }}
          </div>
        </article>
      </div>

      <!-- Controls Bar: Network Transfer Fee + Sync & Credentials Toggle -->
      <section class="tri-panel ai-content-card">
        <header class="tri-panel-header">
          <div>
            <h2 class="tri-panel-title">Matriz Única Cross-Exchange & Cotizave (Cero Precios Demo)</h2>
            <p class="tri-panel-subtitle">
              Regla de oro fail-closed: solo se calculan brechas ejecutables cuando ambos libros de órdenes (Binance y Bybit) tienen puntas reales en vivo.
            </p>
          </div>
          <div class="tri-inline-actions">
            <div class="tri-chip-row" role="group" aria-label="Red de transferencia de stablecoins">
              @for (net of networkOptions; track net.id) {
                <button
                  type="button"
                  class="tri-chip"
                  [class.is-active]="selectedNetworkId() === net.id"
                  (click)="selectedNetworkId.set(net.id)"
                >
                  {{ net.label }}
                </button>
              }
            </div>

            <button
              type="button"
              class="tri-btn tri-btn-secondary"
              [attr.aria-expanded]="credentialsExpanded()"
              (click)="credentialsExpanded.set(!credentialsExpanded())"
            >
              {{ credentialsExpanded() ? 'Ocultar APIs Venues' : 'Credenciales Bybit / El Dorado' }}
            </button>

            <button
              type="button"
              class="tri-btn tri-btn-primary"
              (click)="syncVenuesAndMcp()"
              [disabled]="isSyncing()"
            >
              {{ isSyncing() ? 'Sincronizando...' : 'Sincronizar Venues & MCP' }}
            </button>
          </div>
        </header>

        <!-- Collapsible Venue API Credentials Drawer -->
        @if (credentialsExpanded()) {
          <div class="tri-creds-drawer">
            <div class="tri-creds-card">
              <div class="tri-creds-head">
                <strong>Bybit P2P (Libro USDT/VES)</strong>
                <span class="tri-badge" [class.is-live]="bybit.mode() === 'live'" [class.is-blocked]="bybit.mode() !== 'live'">
                  {{ bybit.mode() === 'live' ? 'EN VIVO' : 'DEMO BLOQUEADO' }}
                </span>
              </div>
              <p class="tri-cell-sub">{{ bybit.statusText() }}</p>
              <div class="tri-creds-inputs">
                <input
                  type="password"
                  class="tri-input"
                  placeholder="API Key"
                  aria-label="Bybit API Key"
                  [ngModel]="bybitApiKeyDraft()"
                  (ngModelChange)="bybitApiKeyDraft.set($event)"
                />
                <input
                  type="password"
                  class="tri-input"
                  placeholder="API Secret"
                  aria-label="Bybit API Secret"
                  [ngModel]="bybitApiSecretDraft()"
                  (ngModelChange)="bybitApiSecretDraft.set($event)"
                />
              </div>
              <div class="tri-inline-actions">
                <button type="button" class="tri-btn tri-btn-primary" (click)="saveBybitCredentials()">
                  Guardar Bybit
                </button>
                @if (bybit.configured()) {
                  <button type="button" class="tri-btn tri-btn-secondary" (click)="clearBybitCredentials()">
                    Borrar
                  </button>
                }
              </div>
            </div>

            <div class="tri-creds-card">
              <div class="tri-creds-head">
                <strong>El Dorado P2P</strong>
                <span class="tri-badge is-warn">VES NO SOPORTADO</span>
              </div>
              <p class="tri-cell-sub">
                El Dorado solo soporta {{ elDoradoSupportedFiatsLabel }}. No se emiten brechas VES sintéticas.
              </p>
              <div class="tri-creds-inputs">
                <input
                  type="text"
                  class="tri-input"
                  placeholder="Client ID"
                  aria-label="El Dorado Client ID"
                  [ngModel]="elDoradoClientIdDraft()"
                  (ngModelChange)="elDoradoClientIdDraft.set($event)"
                />
                <input
                  type="text"
                  class="tri-input"
                  placeholder="Referral ID"
                  aria-label="El Dorado Referral ID"
                  [ngModel]="elDoradoReferralIdDraft()"
                  (ngModelChange)="elDoradoReferralIdDraft.set($event)"
                />
                <input
                  type="password"
                  class="tri-input"
                  placeholder="API Key (opcional)"
                  aria-label="El Dorado API Key"
                  [ngModel]="elDoradoApiKeyDraft()"
                  (ngModelChange)="elDoradoApiKeyDraft.set($event)"
                />
              </div>
              <div class="tri-inline-actions">
                <button type="button" class="tri-btn tri-btn-primary" (click)="saveElDoradoCredentials()">
                  Guardar El Dorado
                </button>
                @if (elDorado.configured()) {
                  <button type="button" class="tri-btn tri-btn-secondary" (click)="clearElDoradoCredentials()">
                    Borrar
                  </button>
                }
              </div>
            </div>
          </div>
        }

        <!-- Live Binance vs Bybit Book Summary -->
        <div class="tri-venue-strip">
          <div class="tri-venue-pill">
            <span class="tri-venue-name">Binance P2P L2</span>
            @if (binanceBook(); as b) {
              <span class="mono">Pagas {{ b.payPrice | number: '1.2-2' }} · Recibes {{ b.receivePrice | number: '1.2-2' }} Bs</span>
              <span class="tri-badge is-live">EN VIVO</span>
            } @else {
              <span class="mono">Sin profundidad L2</span>
              <span class="tri-badge is-blocked">OFFLINE</span>
            }
          </div>

          <div class="tri-venue-pill">
            <span class="tri-venue-name">Bybit P2P L2</span>
            @if (bybitVerdict().leg; as bb) {
              <span class="mono">Pagas {{ bb.payPrice | number: '1.2-2' }} · Recibes {{ bb.receivePrice | number: '1.2-2' }} Bs</span>
              <span class="tri-badge is-live">EN VIVO</span>
            } @else {
              <span class="mono">Modo Demo — excluido de brechas</span>
              <span class="tri-badge is-blocked">BLOQUEADO</span>
            }
          </div>
        </div>

        <!-- Unified Cross-Exchange & Cotizave Table -->
        @if (cotizaveRows().length > 0) {
          <div class="tri-table-wrap">
            <table class="tri-table">
              <thead>
                <tr>
                  <th>Mercado / Venue</th>
                  <th>Clasificación</th>
                  <th>Mid / Puntas (Bs)</th>
                  <th>Directa (Binance → Venue)</th>
                  <th>Inversa (Venue → Binance)</th>
                  <th>Diagnóstico & Linaje</th>
                </tr>
              </thead>
              <tbody>
                @for (row of cotizaveRows(); track row.market) {
                  <tr [class.is-highlighted]="row.kind === 'executable'">
                    <td>
                      <strong>{{ row.market | uppercase }}</strong>
                      <div class="tri-cell-sub">{{ row.dataAge }}</div>
                    </td>
                    <td>
                      <span
                        class="tri-badge"
                        [class.is-live]="row.kind === 'executable'"
                        [class.is-warn]="row.kind === 'anchor'"
                        [class.is-muted]="row.kind === 'reference'"
                      >
                        @if (row.kind === 'executable') {
                          EJECUTABLE
                        } @else if (row.kind === 'anchor') {
                          ANCLA
                        } @else {
                          REFERENCIA
                        }
                      </span>
                    </td>
                    <td class="mono">
                      @if (row.payPrice !== null && row.receivePrice !== null) {
                        {{ row.payPrice | number: '1.2-2' }} / {{ row.receivePrice | number: '1.2-2' }}
                      } @else if (row.mid !== null) {
                        {{ row.mid | number: '1.2-2' }}
                      } @else {
                        --
                      }
                    </td>
                    <td
                      class="mono"
                      [class.is-positive]="(row.gapForward.gapVes ?? 0) > 0"
                      [class.is-negative]="(row.gapForward.gapVes ?? 0) < 0"
                    >
                      @if (row.gapForward.gapVes !== null) {
                        {{ row.gapForward.gapVes >= 0 ? '+' : '' }}{{ row.gapForward.gapVes | number: '1.2-2' }} Bs
                        ({{ row.gapForward.gapPct | number: '1.2-2' }}%)
                      } @else {
                        --
                      }
                    </td>
                    <td
                      class="mono"
                      [class.is-positive]="(row.gapReverse.gapVes ?? 0) > 0"
                      [class.is-negative]="(row.gapReverse.gapVes ?? 0) < 0"
                    >
                      @if (row.gapReverse.gapVes !== null) {
                        {{ row.gapReverse.gapVes >= 0 ? '+' : '' }}{{ row.gapReverse.gapVes | number: '1.2-2' }} Bs
                        ({{ row.gapReverse.gapPct | number: '1.2-2' }}%)
                      } @else {
                        --
                      }
                    </td>
                    <td class="tri-cell-note">{{ row.label }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <div class="tri-empty-state">
            <span class="tri-badge is-warn">SIN TASAS COTIZAVE</span>
            <h3>Conecta Cotizave o sincroniza Binance/Bybit</h3>
            <p>
              No se detectaron tasas de Cotizave en memoria ni en caché. Los libros en vivo de Binance y Bybit siguen monitoreados arriba.
            </p>
          </div>
        }

        @if (mcpReport(); as report) {
          <div class="tri-callout" [class.is-live]="!report.degraded" [class.is-warn]="report.degraded">
            <div class="tri-callout-head">
              <strong>Telemetría MCP Cross-Exchange + Presión L2 + Cobertura Delta</strong>
              <span class="mono">{{ report.checkedAt }}</span>
            </div>
            <p class="tri-callout-body">{{ report.crossExchangeSummary }}</p>
          </div>
        }
      </section>

      <!-- Clean Bridge Strip to Remittances -->
      <footer class="tri-bridge-strip ai-liquid-glass">
        <span>¿Necesitas emitir una cotización comercial para clientes por WhatsApp?</span>
        <button type="button" class="tri-link-cta" (click)="openRemittances()">
          Ir al Módulo de Remesas →
        </button>
      </footer>
    </section>
  `,
})
export class CrossExchangeTabComponent {
  readonly binance = inject(BinanceP2pService);
  readonly bybit = inject(BybitP2pService);
  readonly elDorado = inject(ElDoradoService);
  readonly cotizave = inject(CotizaveService);
  private readonly mcp = inject(McpService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router, { optional: true });

  readonly liveRates = input.required<LiveMarketRatesSnapshot>();
  readonly capitalUsd = input<number>(1000);

  readonly elDoradoSupportedFiatsLabel = ELDORADO_SUPPORTED_FIATS.join(', ');

  readonly networkOptions = [
    { id: 'internal', label: 'Interno $0.00', feeUsd: 0 },
    { id: 'bep20', label: 'BEP20 $0.29', feeUsd: 0.29 },
    { id: 'trc20', label: 'TRC20 $1.00', feeUsd: 1.0 },
  ] as const;

  readonly selectedNetworkId = signal<'internal' | 'bep20' | 'trc20'>('bep20');
  readonly credentialsExpanded = signal<boolean>(false);
  readonly isSyncing = signal<boolean>(false);
  readonly mcpReport = signal<CrossExchangeMcpReport | null>(null);

  readonly bybitApiKeyDraft = signal<string>('');
  readonly bybitApiSecretDraft = signal<string>('');
  readonly elDoradoClientIdDraft = signal<string>('');
  readonly elDoradoReferralIdDraft = signal<string>('');
  readonly elDoradoApiKeyDraft = signal<string>('');

  readonly networkFeeUsd = computed<number>(() => {
    const found = this.networkOptions.find((n) => n.id === this.selectedNetworkId());
    return found ? found.feeUsd : 0.29;
  });

  readonly selectedNetworkLabel = computed<string>(() => {
    const found = this.networkOptions.find((n) => n.id === this.selectedNetworkId());
    return found ? found.label : 'BEP20 $0.29';
  });

  readonly binanceBook = computed<LiveBookLeg | null>(() => {
    const depth = this.binance.marketDepth();
    if (depth && depth.bestBuyPrice > 0 && depth.bestSellPrice > 0) {
      return {
        payPrice: Math.max(depth.bestBuyPrice, depth.bestSellPrice),
        receivePrice: Math.min(depth.bestBuyPrice, depth.bestSellPrice),
      };
    }
    const r = this.liveRates();
    if (r.binanceVesBuy.value !== null && r.binanceVesSell.value !== null) {
      return {
        payPrice: Math.max(r.binanceVesBuy.value, r.binanceVesSell.value),
        receivePrice: Math.min(r.binanceVesBuy.value, r.binanceVesSell.value),
      };
    }
    return null;
  });

  readonly bybitVerdict = computed(() =>
    resolveBybitBook({
      mode: this.bybit.mode(),
      bestSellOffer: this.bybit.bestSellOffer(),
      bestBuyOffer: this.bybit.bestBuyOffer(),
      lastFetched: this.bybit.lastFetched(),
    }),
  );

  readonly executableGapReason = computed<string>(() => {
    if (!this.binanceBook()) {
      return 'Sin libro de Binance P2P en vivo: sincroniza el mercado para evaluar brechas.';
    }
    return this.bybitVerdict().reason;
  });

  readonly executableGaps = computed(() =>
    computeExecutableGaps({
      binance: this.binanceBook(),
      bybit: this.bybitVerdict().leg,
    }),
  );

  readonly bestExecutableGap = computed<{
    direction: string;
    gapVes: number;
    gapPct: number;
  } | null>(() => {
    const { gapForward, gapReverse } = this.executableGaps();
    const candidates: { direction: string; gapVes: number; gapPct: number }[] = [];
    if (gapForward.gapVes !== null && gapForward.gapPct !== null) {
      candidates.push({
        direction: 'Binance → Bybit',
        gapVes: gapForward.gapVes,
        gapPct: gapForward.gapPct,
      });
    }
    if (gapReverse.gapVes !== null && gapReverse.gapPct !== null) {
      candidates.push({
        direction: 'Bybit → Binance',
        gapVes: gapReverse.gapVes,
        gapPct: gapReverse.gapPct,
      });
    }
    if (candidates.length === 0) return null;
    return candidates.sort((a, b) => b.gapVes - a.gapVes)[0];
  });

  readonly netTransferProfitUsd = computed<number | null>(() => {
    const best = this.bestExecutableGap();
    const binance = this.binanceBook();
    if (!best || !binance || binance.payPrice <= 0) return null;
    const grossUsd = (best.gapVes / binance.payPrice) * this.capitalUsd();
    return Math.round((grossUsd - this.networkFeeUsd()) * 100) / 100;
  });

  readonly lineage = computed<TriangulationLineage>(() => {
    const fetchedAt = this.cotizave.lastFetched();
    const provenance = this.cotizave.ratesProvenance();
    let dataAge = 'sin reloj';
    if (fetchedAt) {
      const diffMin = Math.max(0, Math.round((Date.now() - fetchedAt.getTime()) / 60000));
      dataAge = diffMin === 0 ? 'ahora mismo' : `hace ${diffMin} min`;
    }
    return { provenance, fetchedAt, dataAge };
  });

  readonly lineageLabel = computed<string>(() => {
    const prov = this.cotizave.ratesProvenance();
    if (prov === 'live') return 'EN VIVO';
    if (prov === 'restored') return 'RESTAURADA';
    return 'SIN DATOS';
  });

  readonly lineageAgeText = computed<string>(() => {
    const lin = this.lineage();
    if (lin.provenance === 'none') return 'Cotizave sin datos cargados';
    return `Cotizave ${lin.provenance === 'live' ? 'en vivo' : 'restaurada'} (${lin.dataAge})`;
  });

  readonly cotizaveRows = computed<TriangulationRow[]>(() => {
    const rates = this.cotizave.ratesByMarket();
    const entries = Object.entries(rates);
    if (entries.length === 0) return [];
    const books = {
      binance: this.binanceBook(),
      bybit: this.bybitVerdict().leg,
    };
    const reason = this.executableGapReason();
    const lin = this.lineage();
    return entries
      .map(([market, rate]) => buildTriangulationRow(market, rate, books, reason, lin))
      .sort((a, b) => {
        const order = { executable: 0, anchor: 1, reference: 2 };
        return order[a.kind] - order[b.kind] || a.market.localeCompare(b.market);
      });
  });

  openRemittances(): void {
    void this.router?.navigate(['/remittances']);
  }

  async saveBybitCredentials(): Promise<void> {
    await this.bybit.saveCredentials(this.bybitApiKeyDraft(), this.bybitApiSecretDraft());
    this.bybitApiKeyDraft.set('');
    this.bybitApiSecretDraft.set('');
  }

  async clearBybitCredentials(): Promise<void> {
    await this.bybit.clearCredentials();
  }

  async saveElDoradoCredentials(): Promise<void> {
    await this.elDorado.saveCredentials(
      this.elDoradoClientIdDraft(),
      this.elDoradoReferralIdDraft(),
      this.elDoradoApiKeyDraft(),
    );
    this.elDoradoClientIdDraft.set('');
    this.elDoradoReferralIdDraft.set('');
    this.elDoradoApiKeyDraft.set('');
  }

  async clearElDoradoCredentials(): Promise<void> {
    await this.elDorado.clearCredentials();
  }

  async syncVenuesAndMcp(): Promise<void> {
    if (this.isSyncing()) return;
    this.isSyncing.set(true);

    try {
      const jobs: Promise<unknown>[] = [this.binance.fetchMarketDepth()];
      if (this.bybit.configured()) {
        jobs.push(this.bybit.refresh('USDT', 'VES'));
      }
      if (this.cotizave.apiKey()) {
        jobs.push(this.cotizave.fetchRates());
      }
      await Promise.allSettled(jobs);

      const depth = this.binance.marketDepth();
      const binance = this.binanceBook();
      const bidDepthUsdt = depth?.buyOffers?.length
        ? Math.round(
            depth.buyOffers.reduce(
              (acc, o) => acc + (o.maxVes > 0 && o.price > 0 ? o.maxVes / o.price : 0),
              0,
            ),
          )
        : 0;
      const askDepthUsdt = depth?.sellOffers?.length
        ? Math.round(
            depth.sellOffers.reduce(
              (acc, o) => acc + (o.maxVes > 0 && o.price > 0 ? o.maxVes / o.price : 0),
              0,
            ),
          )
        : 0;

      const [crossRes, pressureRes, hedgeRes] = await Promise.all([
        this.mcp.fetchCrossExchangeSpread({ fiat: 'VES', asset: 'USDT' }),
        bidDepthUsdt > 0 && askDepthUsdt > 0
          ? this.mcp.analyzeOrderbookPressure({
              fiat: 'VES',
              bidDepthUsdt,
              askDepthUsdt,
              includeSpoofCheck: true,
            })
          : Promise.resolve(null),
        binance
          ? this.mcp.calculateDeltaNeutralHedge({
              vesBalance: Math.round(this.capitalUsd() * binance.payPrice),
              usdtReferencePrice: binance.payPrice,
              targetHedgePct: 100,
            })
          : Promise.resolve(null),
      ]);

      const crossPayload =
        crossRes?.success && crossRes.result && typeof crossRes.result === 'object'
          ? (crossRes.result as Record<string, unknown>)
          : null;
      const pressurePayload =
        pressureRes?.success && pressureRes.result && typeof pressureRes.result === 'object'
          ? (pressureRes.result as Record<string, unknown>)
          : null;
      const hedgePayload =
        hedgeRes?.success && hedgeRes.result && typeof hedgeRes.result === 'object'
          ? (hedgeRes.result as Record<string, unknown>)
          : null;

      const pressureRegime = pressurePayload
        ? String(pressurePayload['marketRegime'] ?? pressurePayload['regime'] ?? 'BALANCED')
        : 'NO_LIVE_BOOK';

      const hedgeUsdt =
        hedgePayload && typeof hedgePayload['shortUsdtRequired'] === 'number'
          ? (hedgePayload['shortUsdtRequired'] as number)
          : hedgePayload && typeof hedgePayload['hedgeUsdtAmount'] === 'number'
            ? (hedgePayload['hedgeUsdtAmount'] as number)
            : null;

      const crossSummary = crossPayload
        ? String(
            crossPayload['recommendation'] ??
              crossPayload['summary'] ??
              'Matriz cross-exchange auditada vía MCP.',
          )
        : 'Sin respuesta cross-exchange en vivo del MCP; se muestra únicamente el cruce local fail-closed.';

      this.mcpReport.set({
        checkedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        crossExchangeSummary: crossSummary,
        pressureRegime,
        hedgeUsdtRequired: hedgeUsdt,
        hedgeAdvice:
          hedgePayload && typeof hedgePayload['reason'] === 'string'
            ? (hedgePayload['reason'] as string)
            : hedgeUsdt !== null
              ? `Cobertura delta-neutral sugerida sobre inventario VES en tránsito.`
              : 'Conecta libro Binance L2 para dimensionar cobertura delta-neutral.',
        degraded: !crossPayload && !pressurePayload && !hedgePayload,
      });

      this.toast.info('Venues y telemetría MCP Cross-Exchange actualizados.', 'Cross-Exchange');
    } finally {
      this.isSyncing.set(false);
    }
  }
}
