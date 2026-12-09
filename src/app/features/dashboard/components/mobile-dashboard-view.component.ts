import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { OPS_KEY, type Operation } from '@p2p/core';
import { AuthService } from '../../../core/auth.service';
import { BinanceP2pService } from '../../../core/binance-p2p.service';
import { Finance360Service } from '../../../core/finance-360.service';
import { StorageService } from '../../../core/storage';

const GOOGLE_BANNER_DISMISSED_KEY = 'p2p.mobile.google_banner_dismissed';

/**
 * Dedicated portrait-first Mobile Inicio (Home) view.
 * Rendered exclusively when PlatformCapabilityService.isMobileMode() is true,
 * keeping the Desktop / Electron dashboard completely untouched.
 */
@Component({
  selector: 'app-mobile-dashboard-view',
  standalone: true,
  imports: [DecimalPipe, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="m-home">
      <!-- 1. Compact Greeting & Profile Strip -->
      <header class="m-top-row">
        <div class="m-greeting">
          <span class="m-kicker">MESA P2P MÓVIL</span>
          <h2 class="m-hello">Hola, {{ auth.profile().displayName }}</h2>
        </div>
        <button
          type="button"
          class="m-profile-chip"
          (click)="triggerGoogleSignIn()"
          [title]="auth.syncStatusLabel()"
        >
          <span class="m-avatar">{{ auth.profile().avatarInitials }}</span>
          <span class="m-sync-dot" [class.is-cloud]="auth.isGoogleConnected()"></span>
        </button>
      </header>

      <!-- 2. Optional Non-Blocking Google Account Welcome Card -->
      @if (!auth.isGoogleConnected() && !googleBannerDismissed()) {
        <section class="m-google-card" aria-label="Cuenta Google y sincronización">
          <div class="m-google-copy">
            <strong>Respalda tu mesa con Google</strong>
            <span>Modo local activo. Conecta tu cuenta para sincronizar con el escritorio.</span>
          </div>
          <div class="m-google-actions">
            <button type="button" class="m-btn-google" (click)="triggerGoogleSignIn()">
              Continuar con Google
            </button>
            <button type="button" class="m-btn-skip" (click)="dismissGoogleBanner()">
              Ahora no
            </button>
          </div>
        </section>
      }

      <!-- 3. Hero Balance & Today's Operational Pulse -->
      <section class="m-hero-card" aria-label="Resumen patrimonial y operativo">
        <div class="m-hero-head">
          <span class="m-hero-label">Patrimonio &amp; Liquidez</span>
          <button
            type="button"
            class="m-eye-btn"
            (click)="togglePrivacy()"
            [attr.aria-label]="privacyHidden() ? 'Mostrar saldos' : 'Ocultar saldos'"
          >
            {{ privacyHidden() ? 'Mostrar' : 'Ocultar' }}
          </button>
        </div>

        <div class="m-hero-amount font-mono">
          @if (privacyHidden()) {
            $ ••••••
          } @else {
            $ {{ finance.netWorthUsd() | number: '1.2-2' }}
          }
        </div>

        <div class="m-hero-sub font-mono">
          @if (privacyHidden()) {
            <span>Bs ••••••</span>
          } @else {
            <span>≈ {{ finance.netWorthVes() | number: '1.2-2' }} Bs</span>
          }
          <span class="m-sep">·</span>
          <span class="m-ops-pill">{{ todayOpsCount() }} ops hoy</span>
        </div>
      </section>

      <!-- 4. Live Dual Rate Pills (BCV + Binance P2P Spread) -->
      <section class="m-rates-grid" aria-label="Tasas en vivo">
        <a routerLink="/mesa-bcv" class="m-rate-pill">
          <span class="m-rate-kicker">BCV OFICIAL</span>
          <strong class="m-rate-val font-mono">
            {{ finance.currentBcvRate() | number: '1.2-2' }} <small>Bs</small>
          </strong>
          <span class="m-rate-meta">Mesa Cambiaria</span>
        </a>

        <a routerLink="/spread" class="m-rate-pill is-spread" [class.is-optimal]="isSpreadOptimal()">
          <span class="m-rate-kicker">BINANCE SPREAD</span>
          <strong class="m-rate-val font-mono">
            {{ spreadPct() | number: '1.2-2' }}%
          </strong>
          <span class="m-rate-meta">
            {{ bestBuyPrice() > 0 ? (bestBuyPrice() | number: '1.2-2') + ' Bs' : 'Toca para medir' }}
          </span>
        </a>
      </section>

      <!-- 5. 3 Primary Field Quick Actions (1-Tap Thumb Zone) -->
      <section class="m-actions-grid" aria-label="Acciones rápidas">
        <button type="button" class="m-action-card is-voice" (click)="openUniversalVoice()">
          <span class="m-action-icon" aria-hidden="true">🎙️</span>
          <strong>Dictar</strong>
          <small>Gasto / P2P</small>
        </button>

        <a routerLink="/receipts" class="m-action-card">
          <span class="m-action-icon" aria-hidden="true">📷</span>
          <strong>Escanear</strong>
          <small>Recibo OCR</small>
        </a>

        <a routerLink="/remittances" class="m-action-card">
          <span class="m-action-icon" aria-hidden="true">💸</span>
          <strong>Remesa</strong>
          <small>Cotizar VES</small>
        </a>
      </section>

      <!-- 6. Finanzas 360 Quick Entry -->
      <a routerLink="/finanzas-360" class="m-f360-banner">
        <div class="m-f360-left">
          <span class="m-f360-badge font-mono">360°</span>
          <div>
            <strong>Finanzas 360 Móvil</strong>
            <span>Bóvedas, gastos sin ticket, nómina y Cashea</span>
          </div>
        </div>
        <span class="m-chevron" aria-hidden="true">›</span>
      </a>

      <!-- 7. Compact Recent Operations Feed -->
      <section class="m-recent-card" aria-label="Últimos movimientos P2P">
        <div class="m-section-head">
          <h3>Últimas Operaciones P2P</h3>
          <a routerLink="/log" class="m-link">Ver todas</a>
        </div>

        @if (recentOps().length === 0) {
          <div class="m-empty">
            <span>Sin operaciones P2P registradas aún.</span>
            <button type="button" class="m-empty-btn" (click)="openUniversalVoice()">
              🎙️ Dictar primera operación
            </button>
          </div>
        } @else {
          <ul class="m-op-list">
            @for (op of recentOps(); track op.id) {
              <li class="m-op-row">
                <div class="m-op-left">
                  <span class="m-op-pill" [class.is-buy]="op.type === 'buy'" [class.is-sell]="op.type === 'sell'">
                    {{ op.type === 'buy' ? 'COMPRA' : 'VENTA' }}
                  </span>
                  <div class="m-op-meta">
                    <strong>{{ op.merchantNote || op.payerName || 'Mesa P2P' }}</strong>
                    <span>{{ op.usdtAmount | number: '1.2-2' }} {{ op.pair }}</span>
                  </div>
                </div>
                <div class="m-op-right font-mono">
                  <strong>{{ op.price | number: '1.2-2' }} Bs</strong>
                  <small>{{ op.vesAmount | number: '1.0-0' }} Bs</small>
                </div>
              </li>
            }
          </ul>
        }
      </section>
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
        width: 100%;
      }

      .m-home {
        display: flex;
        flex-direction: column;
        gap: 14px;
        padding-bottom: 16px;
        color: var(--text);
      }

      .m-top-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }

      .m-kicker {
        display: block;
        font-size: 0.66rem;
        font-weight: 700;
        letter-spacing: 0.1em;
        color: var(--gold);
      }

      .m-hello {
        margin: 2px 0 0;
        font-size: 1.25rem;
        font-weight: 800;
        color: var(--text);
        line-height: 1.2;
      }

      .m-profile-chip {
        position: relative;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 44px;
        height: 44px;
        border-radius: 50%;
        border: 1px solid color-mix(in srgb, var(--gold) 44%, transparent);
        background: linear-gradient(
          135deg,
          color-mix(in srgb, var(--gold) 22%, var(--panel)),
          color-mix(in srgb, var(--accent) 14%, var(--panel))
        );
        color: var(--text);
        font-weight: 800;
        font-size: 0.82rem;
        cursor: pointer;
      }

      .m-sync-dot {
        position: absolute;
        right: 1px;
        bottom: 1px;
        width: 10px;
        height: 10px;
        border-radius: 50%;
        background: var(--gold);
        border: 2px solid var(--bg-1);

        &.is-cloud {
          background: var(--accent);
        }
      }

      .m-google-card {
        padding: 14px;
        border-radius: var(--radius-lg);
        border: 1px solid color-mix(in srgb, var(--gold) 34%, var(--line));
        background: linear-gradient(
          145deg,
          color-mix(in srgb, var(--panel-2) 86%, transparent),
          color-mix(in srgb, var(--panel) 92%, transparent)
        );
        backdrop-filter: blur(var(--blur-panel)) saturate(1.45);
        -webkit-backdrop-filter: blur(var(--blur-panel)) saturate(1.45);
        box-shadow: var(--shadow);
        display: flex;
        flex-direction: column;
        gap: 10px;
      }

      .m-google-copy {
        display: flex;
        flex-direction: column;
        gap: 3px;

        strong {
          font-size: 0.9rem;
          color: var(--text);
        }

        span {
          font-size: 0.76rem;
          color: var(--muted);
          line-height: 1.35;
        }
      }

      .m-google-actions {
        display: flex;
        gap: 8px;
      }

      .m-btn-google {
        flex: 1;
        min-height: 42px;
        border-radius: var(--radius);
        border: 1px solid color-mix(in srgb, var(--gold) 50%, transparent);
        background: var(--grad-gold);
        color: var(--bg-0);
        font-size: 0.8rem;
        font-weight: 800;
        cursor: pointer;
      }

      .m-btn-skip {
        min-height: 42px;
        padding: 0 12px;
        border-radius: var(--radius);
        border: 1px solid var(--line-strong);
        background: transparent;
        color: var(--muted);
        font-size: 0.78rem;
        font-weight: 600;
        cursor: pointer;
      }

      .m-hero-card {
        padding: 18px 16px;
        border-radius: 22px;
        border: 1px solid var(--line-strong);
        background: linear-gradient(
          145deg,
          color-mix(in srgb, var(--panel-2) 88%, transparent),
          color-mix(in srgb, var(--panel) 94%, transparent)
        );
        backdrop-filter: blur(var(--blur-panel)) saturate(1.45);
        -webkit-backdrop-filter: blur(var(--blur-panel)) saturate(1.45);
        box-shadow:
          var(--shadow),
          inset 0 1px 0 color-mix(in srgb, var(--text) 12%, transparent);
      }

      .m-hero-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 6px;
      }

      .m-hero-label {
        font-size: 0.76rem;
        color: var(--muted);
        font-weight: 600;
      }

      .m-eye-btn {
        border: 1px solid var(--line);
        background: color-mix(in srgb, var(--panel-2) 76%, transparent);
        color: var(--muted);
        border-radius: 999px;
        padding: 4px 10px;
        font-size: 0.7rem;
        font-weight: 600;
        cursor: pointer;
      }

      .m-hero-amount {
        font-size: 2rem;
        font-weight: 800;
        color: var(--text);
        letter-spacing: -0.02em;
        line-height: 1.15;
      }

      .m-hero-sub {
        margin-top: 8px;
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 0.78rem;
        color: var(--muted);
      }

      .m-ops-pill {
        color: var(--accent);
        font-weight: 700;
      }

      .m-rates-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
      }

      .m-rate-pill {
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 13px 14px;
        border-radius: var(--radius-lg);
        border: 1px solid var(--line);
        background: color-mix(in srgb, var(--panel) 88%, transparent);
        backdrop-filter: blur(var(--blur-panel));
        -webkit-backdrop-filter: blur(var(--blur-panel));
        text-decoration: none;
        color: var(--text);

        &.is-optimal {
          border-color: color-mix(in srgb, var(--accent) 46%, transparent);
          background: linear-gradient(
            145deg,
            color-mix(in srgb, var(--accent) 14%, var(--panel)),
            color-mix(in srgb, var(--panel-2) 90%, transparent)
          );
        }
      }

      .m-rate-kicker {
        font-size: 0.64rem;
        font-weight: 700;
        letter-spacing: 0.08em;
        color: var(--muted);
      }

      .m-rate-val {
        font-size: 1.15rem;
        font-weight: 800;
        color: var(--gold-strong);

        small {
          font-size: 0.72rem;
          opacity: 0.8;
        }
      }

      .m-rate-pill.is-optimal .m-rate-val {
        color: var(--accent);
      }

      .m-rate-meta {
        font-size: 0.7rem;
        color: var(--muted);
      }

      .m-actions-grid {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 10px;
      }

      .m-action-card {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 4px;
        min-height: 82px;
        padding: 10px 6px;
        border-radius: var(--radius-lg);
        border: 1px solid var(--line);
        background: color-mix(in srgb, var(--panel) 88%, transparent);
        color: var(--text);
        text-decoration: none;
        cursor: pointer;

        &.is-voice {
          border-color: color-mix(in srgb, var(--accent) 44%, transparent);
          background: linear-gradient(
            145deg,
            color-mix(in srgb, var(--accent) 18%, var(--panel)),
            color-mix(in srgb, var(--gold) 12%, var(--panel-2))
          );
        }

        strong {
          font-size: 0.84rem;
          font-weight: 700;
        }

        small {
          font-size: 0.68rem;
          color: var(--muted);
        }
      }

      .m-action-icon {
        font-size: 1.3rem;
        line-height: 1;
      }

      .m-f360-banner {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 14px;
        border-radius: var(--radius-lg);
        border: 1px solid color-mix(in srgb, var(--gold) 38%, var(--line));
        background: linear-gradient(
          135deg,
          color-mix(in srgb, var(--gold) 15%, var(--panel)),
          color-mix(in srgb, var(--panel-2) 92%, transparent)
        );
        text-decoration: none;
        color: var(--text);
      }

      .m-f360-left {
        display: flex;
        align-items: center;
        gap: 12px;

        strong {
          display: block;
          font-size: 0.9rem;
        }

        span {
          font-size: 0.74rem;
          color: var(--muted);
        }
      }

      .m-f360-badge {
        display: grid;
        place-items: center;
        width: 40px;
        height: 40px;
        border-radius: var(--radius);
        background: color-mix(in srgb, var(--gold) 20%, transparent);
        border: 1px solid color-mix(in srgb, var(--gold) 46%, transparent);
        color: var(--gold-strong);
        font-size: 0.78rem;
        font-weight: 800;
        flex-shrink: 0;
      }

      .m-chevron {
        font-size: 1.4rem;
        color: var(--gold);
      }

      .m-recent-card {
        padding: 15px 14px;
        border-radius: 20px;
        border: 1px solid var(--line);
        background: color-mix(in srgb, var(--panel) 88%, transparent);
        backdrop-filter: blur(var(--blur-panel));
        -webkit-backdrop-filter: blur(var(--blur-panel));
      }

      .m-section-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 10px;

        h3 {
          margin: 0;
          font-size: 0.92rem;
          font-weight: 700;
          color: var(--text);
        }
      }

      .m-link {
        font-size: 0.78rem;
        font-weight: 700;
        color: var(--gold);
        text-decoration: none;
      }

      .m-empty {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 10px;
        padding: 14px 8px;
        text-align: center;
        color: var(--muted);
        font-size: 0.8rem;
      }

      .m-empty-btn {
        min-height: 42px;
        padding: 0 16px;
        border-radius: var(--radius);
        border: 1px solid color-mix(in srgb, var(--accent) 42%, transparent);
        background: color-mix(in srgb, var(--accent) 15%, transparent);
        color: var(--text);
        font-size: 0.8rem;
        font-weight: 700;
        cursor: pointer;
      }

      .m-op-list {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      .m-op-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 10px 12px;
        border-radius: 14px;
        background: color-mix(in srgb, var(--panel-2) 70%, transparent);
        border: 1px solid var(--line);
      }

      .m-op-left {
        display: flex;
        align-items: center;
        gap: 10px;
      }

      .m-op-pill {
        font-size: 0.64rem;
        font-weight: 800;
        padding: 4px 7px;
        border-radius: var(--radius-sm);
        background: color-mix(in srgb, var(--accent) 16%, transparent);
        color: var(--accent);

        &.is-sell {
          background: color-mix(in srgb, var(--gold) 18%, transparent);
          color: var(--gold-strong);
        }
      }

      .m-op-meta {
        display: flex;
        flex-direction: column;

        strong {
          font-size: 0.82rem;
          color: var(--text);
        }

        span {
          font-size: 0.72rem;
          color: var(--muted);
        }
      }

      .m-op-right {
        display: flex;
        flex-direction: column;
        align-items: flex-end;

        strong {
          font-size: 0.84rem;
          color: var(--text);
        }

        small {
          font-size: 0.7rem;
          color: var(--muted);
        }
      }
    `,
  ],
})
export class MobileDashboardViewComponent {
  readonly auth = inject(AuthService);
  readonly finance = inject(Finance360Service);
  readonly binance = inject(BinanceP2pService);
  private readonly storage = inject(StorageService);

  readonly privacyHidden = signal<boolean>(false);
  readonly googleBannerDismissed = signal<boolean>(this.readDismissed());

  readonly spreadPct = computed<number>(() => this.binance.marketDepth()?.spreadPct ?? 0);
  readonly bestBuyPrice = computed<number>(() => this.binance.marketDepth()?.bestBuyPrice ?? 0);
  readonly isSpreadOptimal = computed<boolean>(() => this.spreadPct() >= 0.5);

  readonly recentOps = computed<readonly Operation[]>(() => {
    const ops = this.storage.get<Operation[]>(OPS_KEY) ?? [];
    return ops.slice(0, 3);
  });

  readonly todayOpsCount = computed<number>(() => {
    const ops = this.storage.get<Operation[]>(OPS_KEY) ?? [];
    const today = new Date().toISOString().slice(0, 10);
    return ops.filter((op) => (op.timestamp ?? '').startsWith(today)).length;
  });

  togglePrivacy(): void {
    this.privacyHidden.update((v) => !v);
  }

  async triggerGoogleSignIn(): Promise<void> {
    if (!this.auth.hasCloudCredentials()) {
      await this.auth.signInWithGoogle();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('open-api-settings-modal'));
      }
      return;
    }
    await this.auth.signInWithGoogle();
  }

  dismissGoogleBanner(): void {
    this.googleBannerDismissed.set(true);
    try {
      localStorage.setItem(GOOGLE_BANNER_DISMISSED_KEY, '1');
    } catch {
      /* ignore */
    }
  }

  openUniversalVoice(): void {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('open-mobile-voice-assistant'));
    }
  }

  private readDismissed(): boolean {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem(GOOGLE_BANNER_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  }
}
