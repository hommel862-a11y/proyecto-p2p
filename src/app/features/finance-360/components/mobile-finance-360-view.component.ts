import { ChangeDetectionStrategy, Component, computed, inject, output, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { Finance360Service } from '../../../core/finance-360.service';
import type { FinanceScope } from '../../../core/models/finance-360.models';

type MobileF360Tab = 'movements' | 'vaults' | 'cashea';

interface MobileMovementRow {
  readonly id: string;
  readonly kind: 'income' | 'expense';
  readonly title: string;
  readonly date: string;
  readonly amountUsd: number;
  readonly amountVes: number;
  readonly sinTicket: boolean;
  readonly category: string;
}

/**
 * Dedicated portrait-first Mobile Finanzas 360 view matching the approved
 * interactive mobile prototype (Hero Patrimonial + Vault Carousel + 1-Tap Voice + Clean Feed).
 * Rendered exclusively when PlatformCapabilityService.isMobileMode() is true,
 * keeping Desktop Finanzas 360 (Pyme 3 Gavetas, Quotes PDF, Command Header) 100% untouched.
 */
@Component({
  selector: 'app-mobile-finance-360-view',
  standalone: true,
  imports: [DecimalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="mf360">
      <!-- 1. Compact Scope Pills + Privacy Toggle -->
      <div class="mf360-top-bar">
        <div class="mf360-scope-pills" role="tablist" aria-label="Ámbito financiero">
          <button
            type="button"
            role="tab"
            class="mf360-scope-pill"
            [class.is-active]="finance.scope() === 'all'"
            (click)="setScope('all')"
          >
            Todo
          </button>
          <button
            type="button"
            role="tab"
            class="mf360-scope-pill"
            [class.is-active]="finance.scope() === 'personal'"
            (click)="setScope('personal')"
          >
            Personal
          </button>
          <button
            type="button"
            role="tab"
            class="mf360-scope-pill"
            [class.is-active]="finance.scope() === 'business'"
            (click)="setScope('business')"
          >
            Pyme
          </button>
        </div>

        <button
          type="button"
          class="mf360-privacy-btn"
          (click)="privacyHidden.set(!privacyHidden())"
        >
          {{ privacyHidden() ? '👁️ Mostrar' : '🙈 Ocultar' }}
        </button>
      </div>

      <!-- 2. Patrimonial Hero Card -->
      <section class="mf360-hero" aria-label="Patrimonio neto">
        <span class="mf360-hero-kicker">PATRIMONIO NETO ({{ scopeLabel() }})</span>
        <div class="mf360-hero-usd font-mono">
          @if (privacyHidden()) {
            $ ••••••
          } @else {
            $ {{ finance.netWorthUsd() | number: '1.2-2' }}
          }
        </div>
        <div class="mf360-hero-ves font-mono">
          @if (privacyHidden()) {
            ≈ Bs ••••••
          } @else {
            ≈ {{ finance.netWorthVes() | number: '1.2-2' }} Bs · BCV {{ finance.currentBcvRate() | number: '1.2-2' }}
          }
        </div>

        <div class="mf360-flow-row">
          <div class="mf360-flow-pill is-in">
            <span>Ingresos</span>
            <strong class="font-mono">
              {{ privacyHidden() ? '•••' : '+$ ' + (totalIncomesUsd() | number: '1.0-0') }}
            </strong>
          </div>
          <div class="mf360-flow-pill is-out">
            <span>Gastos</span>
            <strong class="font-mono">
              {{ privacyHidden() ? '•••' : '-$ ' + (totalExpensesUsd() | number: '1.0-0') }}
            </strong>
          </div>
        </div>
      </section>

      <!-- 3. Primary 1-Tap Voice Dictation CTA -->
      <button type="button" class="mf360-voice-cta" (click)="openVoice()">
        <span class="mf360-voice-icon" aria-hidden="true">🎙️</span>
        <div class="mf360-voice-text">
          <strong>Dictar gasto, nómina o ingreso</strong>
          <span>Ej: "Gasté 35$ en gasolina sin ticket" o "Pagué nómina a María 200$"</span>
        </div>
      </button>

      <!-- 4. Quick Manual Action Buttons -->
      <div class="mf360-quick-row">
        <button type="button" class="mf360-qbtn is-expense" (click)="quickAction.emit('expense')">
          − Gasto
        </button>
        <button type="button" class="mf360-qbtn is-income" (click)="quickAction.emit('income')">
          + Ingreso
        </button>
        <button type="button" class="mf360-qbtn" (click)="quickAction.emit('transfer')">
          ⇄ Mover FX
        </button>
      </div>

      <!-- 5. Horizontal Vaults Carousel -->
      @if (finance.assets().length > 0) {
        <section class="mf360-carousel-wrap" aria-label="Bóvedas activas">
          <div class="mf360-section-head">
            <h3>Tus Bóvedas ({{ finance.assets().length }})</h3>
            <button type="button" class="mf360-link-btn" (click)="quickAction.emit('new_vault')">
              + Nueva
            </button>
          </div>
          <div class="mf360-vaults-scroll">
            @for (vault of finance.assets(); track vault.id) {
              <div class="mf360-vault-card">
                <span class="mf360-vault-curr font-mono">{{ vault.currency }}</span>
                <strong class="mf360-vault-name">{{ vault.name }}</strong>
                <div class="mf360-vault-bal font-mono">
                  @if (privacyHidden()) {
                    ••••
                  } @else {
                    {{ vault.balance | number: '1.2-2' }}
                  }
                </div>
              </div>
            }
          </div>
        </section>
      }

      <!-- 6. Clean 3-Tab Sub-Navigation (Movimientos | Bóvedas | Cashea) -->
      <div class="mf360-subtabs" role="tablist">
        <button
          type="button"
          role="tab"
          class="mf360-subtab"
          [class.is-active]="activeSubTab() === 'movements'"
          (click)="activeSubTab.set('movements')"
        >
          Movimientos
        </button>
        <button
          type="button"
          role="tab"
          class="mf360-subtab"
          [class.is-active]="activeSubTab() === 'vaults'"
          (click)="activeSubTab.set('vaults')"
        >
          Bóvedas
        </button>
        <button
          type="button"
          role="tab"
          class="mf360-subtab"
          [class.is-active]="activeSubTab() === 'cashea'"
          (click)="activeSubTab.set('cashea')"
        >
          Cashea ({{ casheaLiabilities().length }})
        </button>
      </div>

      <!-- 7. Subtab Body -->
      @switch (activeSubTab()) {
        @case ('movements') {
          <section class="mf360-list-card">
            @if (recentMovements().length === 0) {
              <div class="mf360-empty">
                <p>No hay movimientos registrados todavía.</p>
                <button type="button" class="mf360-qbtn is-income" (click)="openVoice()">
                  🎙️ Dictar primer movimiento
                </button>
              </div>
            } @else {
              <ul class="mf360-list">
                @for (row of recentMovements(); track row.id) {
                  <li class="mf360-row">
                    <div class="mf360-row-left">
                      <span class="mf360-dot" [class.is-in]="row.kind === 'income'" [class.is-out]="row.kind === 'expense'"></span>
                      <div class="mf360-row-info">
                        <strong>{{ row.title }}</strong>
                        <div class="mf360-row-meta">
                          <span>{{ row.date }}</span>
                          @if (row.sinTicket) {
                            <span class="mf360-sinticket">Sin Ticket</span>
                          }
                        </div>
                      </div>
                    </div>
                    <div class="mf360-row-right font-mono">
                      <strong [class.is-in]="row.kind === 'income'" [class.is-out]="row.kind === 'expense'">
                        {{ row.kind === 'income' ? '+' : '-' }}$ {{ row.amountUsd | number: '1.2-2' }}
                      </strong>
                      <small>{{ row.amountVes | number: '1.0-0' }} Bs</small>
                    </div>
                  </li>
                }
              </ul>
            }
          </section>
        }

        @case ('vaults') {
          <section class="mf360-list-card">
            @if (finance.assets().length === 0) {
              <div class="mf360-empty">
                <p>Crea tu primera bóveda (Zelle, Banesco Bs, Efectivo o Binance).</p>
                <button type="button" class="mf360-qbtn is-income" (click)="quickAction.emit('new_vault')">
                  + Crear Bóveda
                </button>
              </div>
            } @else {
              <ul class="mf360-list">
                @for (vault of finance.assets(); track vault.id) {
                  <li class="mf360-row">
                    <div class="mf360-row-info">
                      <strong>{{ vault.name }}</strong>
                      <span class="mf360-row-meta">{{ vault.currency }} · {{ vault.scope === 'business' ? 'Pyme' : 'Personal' }}</span>
                    </div>
                    <div class="mf360-row-right font-mono">
                      <strong>
                        {{ privacyHidden() ? '••••' : (vault.balance | number: '1.2-2') + ' ' + vault.currency }}
                      </strong>
                    </div>
                  </li>
                }
              </ul>
            }
          </section>
        }

        @case ('cashea') {
          <section class="mf360-list-card">
            @if (casheaLiabilities().length === 0) {
              <div class="mf360-empty">
                <p>No tenés cuotas Cashea o pasivos próximos pendientes.</p>
                <button type="button" class="mf360-qbtn" (click)="quickAction.emit('new_liability')">
                  + Registrar Compromiso
                </button>
              </div>
            } @else {
              <ul class="mf360-list">
                @for (item of casheaLiabilities(); track item.id) {
                  <li class="mf360-row">
                    <div class="mf360-row-info">
                      <strong>{{ item.title }}</strong>
                      <span class="mf360-row-meta">Vence: {{ item.dueDate }}</span>
                    </div>
                    <div class="mf360-row-right font-mono">
                      <strong class="is-out">$ {{ item.triMonetary.amount_usd | number: '1.2-2' }}</strong>
                    </div>
                  </li>
                }
              </ul>
            }
          </section>
        }
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
        width: 100%;
      }

      .mf360 {
        display: flex;
        flex-direction: column;
        gap: 14px;
        padding-bottom: 18px;
      }

      .mf360-top-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }

      .mf360-scope-pills {
        display: inline-flex;
        padding: 3px;
        border-radius: 999px;
        background: rgba(15, 24, 42, 0.9);
        border: 1px solid rgba(255, 255, 255, 0.1);
      }

      .mf360-scope-pill {
        min-height: 34px;
        padding: 0 12px;
        border-radius: 999px;
        border: none;
        background: transparent;
        color: var(--muted);
        font-size: 0.76rem;
        font-weight: 700;
        cursor: pointer;

        &.is-active {
          background: rgba(216, 180, 92, 0.22);
          color: var(--gold-strong, #f0d48a);
        }
      }

      .mf360-privacy-btn {
        min-height: 36px;
        padding: 0 10px;
        border-radius: 999px;
        border: 1px solid rgba(255, 255, 255, 0.12);
        background: rgba(255, 255, 255, 0.04);
        color: var(--muted);
        font-size: 0.72rem;
        font-weight: 700;
        cursor: pointer;
      }

      .mf360-hero {
        padding: 18px 16px;
        border-radius: 22px;
        border: 1px solid rgba(216, 180, 92, 0.3);
        background: linear-gradient(145deg, rgba(24, 36, 62, 0.92), rgba(10, 17, 32, 0.96));
        display: flex;
        flex-direction: column;
        gap: 6px;
      }

      .mf360-hero-kicker {
        font-size: 0.66rem;
        font-weight: 700;
        letter-spacing: 0.1em;
        color: var(--gold, #d8b45c);
      }

      .mf360-hero-usd {
        font-size: 2.1rem;
        font-weight: 800;
        color: var(--text);
        line-height: 1.1;
      }

      .mf360-hero-ves {
        font-size: 0.76rem;
        color: var(--muted);
      }

      .mf360-flow-row {
        margin-top: 8px;
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
      }

      .mf360-flow-pill {
        padding: 10px 12px;
        border-radius: 14px;
        background: rgba(5, 9, 18, 0.45);
        border: 1px solid rgba(255, 255, 255, 0.07);
        display: flex;
        flex-direction: column;
        gap: 2px;

        span {
          font-size: 0.68rem;
          color: var(--muted);
        }

        strong {
          font-size: 0.92rem;
        }

        &.is-in strong {
          color: var(--accent, #2fd08f);
        }

        &.is-out strong {
          color: var(--danger, #ff5f6d);
        }
      }

      .mf360-voice-cta {
        width: 100%;
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 14px 16px;
        border-radius: 18px;
        border: 1px solid rgba(47, 208, 143, 0.48);
        background: linear-gradient(135deg, rgba(47, 208, 143, 0.2), rgba(216, 180, 92, 0.14));
        color: var(--text);
        text-align: left;
        cursor: pointer;
      }

      .mf360-voice-icon {
        font-size: 1.5rem;
        flex-shrink: 0;
      }

      .mf360-voice-text {
        display: flex;
        flex-direction: column;
        gap: 2px;

        strong {
          font-size: 0.9rem;
        }

        span {
          font-size: 0.72rem;
          color: var(--muted);
          line-height: 1.3;
        }
      }

      .mf360-quick-row {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 8px;
      }

      .mf360-qbtn {
        min-height: 44px;
        border-radius: 14px;
        border: 1px solid rgba(255, 255, 255, 0.12);
        background: rgba(15, 24, 42, 0.9);
        color: var(--text);
        font-size: 0.8rem;
        font-weight: 700;
        cursor: pointer;

        &.is-expense {
          border-color: rgba(255, 95, 109, 0.35);
          color: #ff8c96;
        }

        &.is-income {
          border-color: rgba(47, 208, 143, 0.38);
          color: var(--accent, #2fd08f);
        }
      }

      .mf360-section-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 8px;

        h3 {
          margin: 0;
          font-size: 0.88rem;
          font-weight: 700;
          color: var(--text);
        }
      }

      .mf360-link-btn {
        border: none;
        background: transparent;
        color: var(--gold, #d8b45c);
        font-size: 0.78rem;
        font-weight: 700;
        cursor: pointer;
      }

      .mf360-vaults-scroll {
        display: flex;
        gap: 10px;
        overflow-x: auto;
        padding-bottom: 4px;
        scrollbar-width: none;
      }

      .mf360-vault-card {
        flex-shrink: 0;
        min-width: 142px;
        padding: 12px;
        border-radius: 16px;
        border: 1px solid rgba(255, 255, 255, 0.1);
        background: rgba(15, 24, 42, 0.9);
        display: flex;
        flex-direction: column;
        gap: 4px;
      }

      .mf360-vault-curr {
        font-size: 0.65rem;
        font-weight: 800;
        color: var(--gold, #d8b45c);
      }

      .mf360-vault-name {
        font-size: 0.8rem;
        color: var(--text);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .mf360-vault-bal {
        font-size: 1rem;
        font-weight: 800;
        color: var(--text);
      }

      .mf360-subtabs {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 6px;
        padding: 4px;
        border-radius: 14px;
        background: rgba(13, 22, 38, 0.9);
        border: 1px solid rgba(255, 255, 255, 0.08);
      }

      .mf360-subtab {
        min-height: 38px;
        border-radius: 10px;
        border: none;
        background: transparent;
        color: var(--muted);
        font-size: 0.76rem;
        font-weight: 700;
        cursor: pointer;

        &.is-active {
          background: rgba(216, 180, 92, 0.2);
          color: var(--gold-strong, #f0d48a);
        }
      }

      .mf360-list-card {
        padding: 12px;
        border-radius: 18px;
        border: 1px solid rgba(255, 255, 255, 0.08);
        background: rgba(13, 22, 38, 0.88);
      }

      .mf360-list {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      .mf360-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 10px;
        border-radius: 14px;
        background: rgba(255, 255, 255, 0.03);
        border: 1px solid rgba(255, 255, 255, 0.05);
      }

      .mf360-row-left {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
      }

      .mf360-dot {
        width: 9px;
        height: 9px;
        border-radius: 50%;
        flex-shrink: 0;

        &.is-in {
          background: var(--accent, #2fd08f);
        }

        &.is-out {
          background: var(--danger, #ff5f6d);
        }
      }

      .mf360-row-info {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;

        strong {
          font-size: 0.84rem;
          color: var(--text);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
      }

      .mf360-row-meta {
        display: flex;
        align-items: center;
        gap: 6px;
        font-size: 0.7rem;
        color: var(--muted);
      }

      .mf360-sinticket {
        padding: 2px 6px;
        border-radius: 6px;
        background: rgba(216, 180, 92, 0.18);
        color: var(--gold-strong, #f0d48a);
        font-weight: 700;
        font-size: 0.64rem;
      }

      .mf360-row-right {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        flex-shrink: 0;

        strong {
          font-size: 0.86rem;
        }

        .is-in {
          color: var(--accent, #2fd08f);
        }

        .is-out {
          color: var(--danger, #ff5f6d);
        }

        small {
          font-size: 0.68rem;
          color: var(--muted);
        }
      }

      .mf360-empty {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 10px;
        padding: 18px 8px;
        text-align: center;
        color: var(--muted);
        font-size: 0.8rem;

        p {
          margin: 0;
        }
      }
    `,
  ],
})
export class MobileFinance360ViewComponent {
  readonly finance = inject(Finance360Service);

  readonly quickAction = output<'expense' | 'income' | 'transfer' | 'new_vault' | 'new_liability'>();

  readonly privacyHidden = signal<boolean>(false);
  readonly activeSubTab = signal<MobileF360Tab>('movements');

  readonly scopeLabel = computed<string>(() => {
    const s = this.finance.scope();
    if (s === 'personal') return 'PERSONAL';
    if (s === 'business') return 'PYME';
    return 'CONSOLIDADO';
  });

  readonly totalIncomesUsd = computed<number>(() =>
    this.finance.incomes().reduce((acc, i) => acc + (i.triMonetary?.amount_usd || 0), 0),
  );

  readonly totalExpensesUsd = computed<number>(() =>
    this.finance.expenses().reduce((acc, e) => acc + (e.triMonetary?.amount_usd || 0), 0),
  );

  readonly recentMovements = computed<readonly MobileMovementRow[]>(() => {
    const inc: MobileMovementRow[] = this.finance.incomes().map((i) => ({
      id: `inc-${i.id}`,
      kind: 'income',
      title: i.title,
      date: i.date,
      amountUsd: i.triMonetary?.amount_usd ?? 0,
      amountVes: i.triMonetary?.amount_ves ?? 0,
      sinTicket: /sin\s+ticket/i.test(i.notes ?? ''),
      category: i.category,
    }));
    const exp: MobileMovementRow[] = this.finance.expenses().map((e) => ({
      id: `exp-${e.id}`,
      kind: 'expense',
      title: e.title,
      date: e.date,
      amountUsd: e.triMonetary?.amount_usd ?? 0,
      amountVes: e.triMonetary?.amount_ves ?? 0,
      sinTicket: /sin\s+ticket/i.test(e.notes ?? ''),
      category: e.category,
    }));
    return [...inc, ...exp].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 15);
  });

  readonly casheaLiabilities = computed(() =>
    this.finance.liabilities().filter((l) => l.status !== 'paid'),
  );

  setScope(scope: FinanceScope): void {
    this.finance.scope.set(scope);
  }

  openVoice(): void {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('open-mobile-voice-assistant'));
    }
  }
}
