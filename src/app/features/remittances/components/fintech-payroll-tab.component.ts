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
import {
  calculateFintechSettlementQuote,
  type FintechPlatform,
  type FintechSettlementQuote,
  type PayoutRail,
} from '@p2p/core';
import { McpService } from '../../../core/mcp.service';
import { ToastService } from '../../../core/toast.service';

export interface McpFintechAuditState {
  checkedAt: string;
  latencyMs: number;
  summary: string;
  degraded: boolean;
}

@Component({
  selector: 'app-fintech-payroll-tab',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="rem-tab-section" aria-label="Ruteo Fintech Payroll y Nóminas B2B">
      <div class="rem-kpi-grid">
        <article class="rem-kpi-card ai-kpi-aura tone-emerald">
          <div class="rem-kpi-head">
            <span class="rem-kpi-label">PLATAFORMA ACTIVA</span>
            <span class="rem-badge is-live">{{ selectedPlatform() }}</span>
          </div>
          <div class="rem-kpi-value mono">
            {{ '$' + (selectedQuote().netProceedsUsd | number: '1.2-2') }} USDT
          </div>
          <div class="rem-kpi-sub mono">
            Bruto {{ '$' + (selectedQuote().grossAmountUsd | number: '1.2-2') }} · Mesa {{ selectedQuote().deskCommissionPct }}%
          </div>
        </article>

        <article class="rem-kpi-card ai-kpi-aura tone-gold">
          <div class="rem-kpi-head">
            <span class="rem-kpi-label">COSTOS & PASARELA</span>
            <span class="rem-badge is-warn">EXPLICITO</span>
          </div>
          <div class="rem-kpi-value mono is-negative">
            -{{ '$' + (totalDeductionsUsd() | number: '1.2-2') }}
          </div>
          <div class="rem-kpi-sub mono">
            Pasarela {{ '$' + (selectedQuote().platformIncomingFeeUsd | number: '1.2-2') }} ·
            Comisión {{ '$' + (selectedQuote().deskCommissionUsd | number: '1.2-2') }}
          </div>
        </article>

        <article
          class="rem-kpi-card ai-kpi-aura"
          [class.tone-emerald]="selectedQuote().chargebackRiskTier === 'LOW'"
          [class.tone-gold]="selectedQuote().chargebackRiskTier === 'MODERATE'"
          [class.tone-danger]="selectedQuote().chargebackRiskTier === 'HIGH_HOLD_REQUIRED'"
        >
          <div class="rem-kpi-head">
            <span class="rem-kpi-label">RIESGO CONTRACARGO</span>
            <span
              class="rem-badge"
              [class.is-live]="selectedQuote().chargebackRiskTier === 'LOW'"
              [class.is-warn]="selectedQuote().chargebackRiskTier === 'MODERATE'"
              [class.is-danger]="selectedQuote().chargebackRiskTier === 'HIGH_HOLD_REQUIRED'"
            >
              {{ selectedQuote().chargebackRiskTier }}
            </span>
          </div>
          <div class="rem-kpi-value mono">
            {{ selectedQuote().holdHoursRequired > 0 ? selectedQuote().holdHoursRequired + ' h hold' : 'Inmediata' }}
          </div>
          <div class="rem-kpi-sub">
            {{ selectedQuote().complianceDossierRequired ? 'Dossier KYC obligatorio (>= $2,000)' : 'Validación estándar' }}
          </div>
        </article>

        <article
          class="rem-kpi-card ai-kpi-aura"
          [class.tone-violet]="liveVesRate() !== null"
          [class.tone-danger]="liveVesRate() === null"
        >
          <div class="rem-kpi-head">
            <span class="rem-kpi-label">LIQUIDACIÓN EN VES</span>
            <span
              class="rem-badge"
              [class.is-live]="liveVesRate() !== null"
              [class.is-blocked]="liveVesRate() === null"
            >
              {{ liveVesRate() !== null ? 'P2P EN VIVO' : 'SIN FEED VES' }}
            </span>
          </div>
          <div class="rem-kpi-value mono">
            @if (liveVesRate() !== null && selectedQuote().netProceedsVes !== undefined) {
              {{ selectedQuote().netProceedsVes | number: '1.2-2' }} Bs
            } @else if (selectedRail() === 'USDT_TRC20' || selectedRail() === 'USD_CASH_DELIVERY') {
              Liquidación USD
            } @else {
              BLOQUEADO
            }
          </div>
          <div class="rem-kpi-sub mono">
            @if (liveVesRate() !== null) {
              Ref. P2P {{ liveVesRate() | number: '1.2-2' }} Bs/USDT
            } @else {
              Sincroniza Binance P2P para habilitar salida en bolívares.
            }
          </div>
        </article>
      </div>

      <!-- Platform & Parameters Controls -->
      <section class="rem-panel ai-content-card">
        <header class="rem-panel-header">
          <div>
            <h2 class="rem-panel-title">Ruteo Fintech Payroll (MCP route_fintech_payroll_settlement)</h2>
            <p class="rem-panel-subtitle">
              Compara comisiones de pasarela, margen de mesa, riesgo de contracargo y salida en USDT TRC-20, VES o USD Cash.
            </p>
          </div>
          <div class="rem-inline-actions">
            <button
              type="button"
              class="rem-btn rem-btn-primary"
              (click)="runMcpFintechRoute()"
              [disabled]="isAuditingMcp()"
            >
              {{ isAuditingMcp() ? 'Consultando MCP...' : 'Cotizar vía MCP Fintech' }}
            </button>
          </div>
        </header>

        <div class="rem-chip-row" role="group" aria-label="Plataforma Fintech de origen">
          @for (plat of platforms; track plat.id) {
            <button
              type="button"
              class="rem-chip"
              [class.is-active]="selectedPlatform() === plat.id"
              (click)="selectedPlatform.set(plat.id)"
            >
              {{ plat.label }}
            </button>
          }
        </div>

        <div class="rem-controls-grid">
          <label class="rem-field">
            <span class="rem-field-label">Monto Bruto Recibido (USD)</span>
            <input
              type="number"
              class="rem-input mono"
              min="10"
              max="500000"
              step="50"
              [ngModel]="grossAmountUsd()"
              (ngModelChange)="grossAmountUsd.set(clampAmount($event))"
            />
          </label>

          <label class="rem-field">
            <span class="rem-field-label">Perfil del Cliente</span>
            <select
              class="rem-input"
              [ngModel]="clientTier()"
              (ngModelChange)="clientTier.set($event)"
            >
              <option value="STANDARD">Estándar</option>
              <option value="RECURRENT_REMOTE">Remoto Recurrente (-0.3%)</option>
              <option value="CORPORATE_AGENCY">Agencia Corporativa (-0.5%)</option>
            </select>
          </label>

          <label class="rem-field">
            <span class="rem-field-label">Riel de Liquidación</span>
            <select
              class="rem-input"
              [ngModel]="selectedRail()"
              (ngModelChange)="selectedRail.set($event)"
            >
              @for (rail of payoutRails; track rail.id) {
                <option [value]="rail.id">{{ rail.label }}</option>
              }
            </select>
          </label>

          <div class="rem-field">
            <span class="rem-field-label">KYC Contratista Verificado</span>
            <button
              type="button"
              class="rem-btn rem-btn-secondary"
              [class.is-active]="isVerifiedContractor()"
              (click)="isVerifiedContractor.set(!isVerifiedContractor())"
            >
              {{ isVerifiedContractor() ? 'KYC Verificado: SÍ' : 'KYC Verificado: NO' }}
            </button>
          </div>
        </div>

        @if (mcpAudit(); as audit) {
          <div class="rem-callout" [class.is-live]="!audit.degraded" [class.is-warn]="audit.degraded">
            <div class="rem-callout-head">
              <strong>MCP route_fintech_payroll_settlement</strong>
              <span class="mono">{{ audit.latencyMs }} ms · {{ audit.checkedAt }}</span>
            </div>
            <p class="rem-callout-body">{{ audit.summary }}</p>
          </div>
        }
      </section>

      <!-- Side-by-Side Rails Comparison & Client Proposal -->
      <div class="rem-workspace-grid">
        <section class="rem-panel ai-content-card">
          <header class="rem-panel-header">
            <div>
              <h2 class="rem-panel-title">Comparativa de Rieles de Liquidación</h2>
              <p class="rem-panel-subtitle">
                Los rieles en VES requieren tasa P2P en vivo; nunca se usa tasa simulada de 85 Bs.
              </p>
            </div>
          </header>

          <div class="rem-table-wrap">
            <table class="rem-table">
              <thead>
                <tr>
                  <th>Riel</th>
                  <th>Pasarela</th>
                  <th>Comisión Mesa</th>
                  <th>Neto USD</th>
                  <th>Salida VES</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                @for (row of railComparison(); track row.railId) {
                  <tr
                    [class.is-highlighted]="row.railId === selectedRail()"
                    (click)="selectedRail.set(row.railId)"
                  >
                    <td><strong>{{ row.label }}</strong></td>
                    <td class="mono">-{{ '$' + (row.quote.platformIncomingFeeUsd | number: '1.2-2') }}</td>
                    <td class="mono">{{ row.quote.deskCommissionPct }}% (-{{ '$' + (row.quote.deskCommissionUsd | number: '1.2-2') }})</td>
                    <td class="mono is-positive">{{ '$' + (row.quote.netProceedsUsd | number: '1.2-2') }}</td>
                    <td class="mono">
                      @if (row.requiresVes && liveVesRate() === null) {
                        --
                      } @else if (row.quote.netProceedsVes !== undefined) {
                        {{ row.quote.netProceedsVes | number: '1.2-2' }} Bs
                      } @else {
                        N/A
                      }
                    </td>
                    <td>
                      <span
                        class="rem-badge"
                        [class.is-live]="!row.blocked"
                        [class.is-blocked]="row.blocked"
                      >
                        {{ row.blocked ? 'SIN FEED VES' : 'EJECUTABLE' }}
                      </span>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>

        <section class="rem-panel ai-content-card">
          <header class="rem-panel-header">
            <div>
              <h2 class="rem-panel-title">Propuesta Comercial Fintech</h2>
              <p class="rem-panel-subtitle">Lista para copiar o despachar por canal verificado.</p>
            </div>
          </header>

          <pre class="rem-ticket-preview">{{ proposalText() }}</pre>

          <div class="rem-inline-actions">
            <button
              type="button"
              class="rem-btn rem-btn-primary"
              [disabled]="selectedRailBlocked()"
              (click)="copyProposal()"
            >
              Copiar Propuesta Fintech
            </button>
            <button
              type="button"
              class="rem-btn rem-btn-secondary"
              [disabled]="selectedRailBlocked() || isDispatching()"
              (click)="dispatchProposalMcp()"
            >
              {{ isDispatching() ? 'Enviando...' : 'Enviar vía Telegram / WA (MCP)' }}
            </button>
          </div>
        </section>
      </div>
    </section>
  `,
})
export class FintechPayrollTabComponent {
  private readonly mcp = inject(McpService);
  private readonly toast = inject(ToastService);

  readonly liveVesRate = input<number | null>(null);

  readonly platforms: readonly { id: FintechPlatform; label: string }[] = [
    { id: 'PAYPAL', label: 'PayPal (4.4% + Hold 24h)' },
    { id: 'WISE', label: 'Wise (0.5%)' },
    { id: 'DEEL', label: 'Deel (0% ACH)' },
    { id: 'PAYONEER', label: 'Payoneer (1.0%)' },
    { id: 'STRIPE', label: 'Stripe (2.9%)' },
  ];

  readonly payoutRails: readonly { id: PayoutRail; label: string; requiresVes: boolean }[] = [
    { id: 'USDT_TRC20', label: 'USDT TRC-20', requiresVes: false },
    { id: 'VES_PAGO_MOVIL', label: 'Binance P2P / Pago Móvil VES', requiresVes: true },
    { id: 'VES_TRANSFERENCIA', label: 'Transferencia Bancaria VES', requiresVes: true },
    { id: 'USD_CASH_DELIVERY', label: 'USD Efectivo / Zelle', requiresVes: false },
  ];

  readonly selectedPlatform = signal<FintechPlatform>('PAYPAL');
  readonly grossAmountUsd = signal<number>(1000);
  readonly clientTier = signal<'STANDARD' | 'RECURRENT_REMOTE' | 'CORPORATE_AGENCY'>('STANDARD');
  readonly selectedRail = signal<PayoutRail>('USDT_TRC20');
  readonly isVerifiedContractor = signal<boolean>(true);
  readonly isAuditingMcp = signal<boolean>(false);
  readonly isDispatching = signal<boolean>(false);
  readonly mcpAudit = signal<McpFintechAuditState | null>(null);

  clampAmount(raw: unknown): number {
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 10) return 10;
    return Math.min(500_000, n);
  }

  readonly railComparison = computed(() => {
    const vesRate = this.liveVesRate();
    return this.payoutRails.map((rail) => {
      const blocked = rail.requiresVes && vesRate === null;
      const quote = calculateFintechSettlementQuote({
        platform: this.selectedPlatform(),
        grossAmountUsd: this.grossAmountUsd(),
        payoutRail: rail.id,
        vesRatePerUsd: vesRate ?? undefined,
        clientTier: this.clientTier(),
        isVerifiedContractor: this.isVerifiedContractor(),
      });
      return {
        railId: rail.id,
        label: rail.label,
        requiresVes: rail.requiresVes,
        blocked,
        quote: blocked
          ? { ...quote, netProceedsVes: undefined, effectiveExchangeRateVes: undefined }
          : quote,
      };
    });
  });

  readonly selectedQuote = computed<FintechSettlementQuote>(() => {
    const match = this.railComparison().find((r) => r.railId === this.selectedRail());
    return match ? match.quote : this.railComparison()[0].quote;
  });

  readonly selectedRailBlocked = computed<boolean>(() => {
    const match = this.railComparison().find((r) => r.railId === this.selectedRail());
    return match ? match.blocked : false;
  });

  readonly totalDeductionsUsd = computed<number>(() => {
    const q = this.selectedQuote();
    return Math.round((q.platformIncomingFeeUsd + q.deskCommissionUsd) * 100) / 100;
  });

  readonly proposalText = computed<string>(() => {
    if (this.selectedRailBlocked()) {
      return 'Bloqueado (Fail-Closed): conecta Binance P2P en vivo para emitir propuestas con liquidación en VES.';
    }
    return this.selectedQuote().formattedClientProposal;
  });

  async runMcpFintechRoute(): Promise<void> {
    if (this.isAuditingMcp()) return;
    if (this.selectedRailBlocked()) {
      this.toast.warn('Conecta la tasa VES en vivo antes de rutear salida en bolívares.', 'Fintech Payroll');
      return;
    }

    this.isAuditingMcp.set(true);
    const started = Date.now();
    try {
      const res = await this.mcp.testTool('route_fintech_payroll_settlement', {
        platform: this.selectedPlatform(),
        grossAmountUsd: this.grossAmountUsd(),
        payoutRail: this.selectedRail(),
        vesRatePerUsd: this.liveVesRate() ?? undefined,
        clientTier: this.clientTier(),
        isVerifiedContractor: this.isVerifiedContractor(),
      });

      const latencyMs = res.executionTimeMs || Math.max(1, Date.now() - started);
      const checkedAt = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      if (res.success && res.result && typeof res.result === 'object') {
        const data = res.result as Record<string, unknown>;
        const net = typeof data['netProceedsUsd'] === 'number' ? data['netProceedsUsd'] : this.selectedQuote().netProceedsUsd;
        const hold = typeof data['holdHoursRequired'] === 'number' ? data['holdHoursRequired'] : this.selectedQuote().holdHoursRequired;
        this.mcpAudit.set({
          checkedAt,
          latencyMs,
          degraded: false,
          summary: `MCP confirmó liquidación ${this.selectedPlatform()} → ${this.selectedRail()}: $${Number(net).toFixed(2)} USDT netos (hold ${hold}h).`,
        });
        this.toast.success('Cotización Fintech auditada vía MCP.', 'Fintech Payroll');
      } else {
        this.mcpAudit.set({
          checkedAt,
          latencyMs,
          degraded: true,
          summary: 'Cálculo determinístico local activo; el puente MCP no respondió payload nativo.',
        });
      }
    } finally {
      this.isAuditingMcp.set(false);
    }
  }

  async copyProposal(): Promise<void> {
    if (this.selectedRailBlocked()) return;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(this.proposalText());
    }
    this.toast.success('Propuesta Fintech copiada al portapapeles.', 'Fintech Payroll');
  }

  async dispatchProposalMcp(): Promise<void> {
    if (this.selectedRailBlocked() || this.isDispatching()) return;
    this.isDispatching.set(true);
    try {
      const res = await this.mcp.sendMultichannelAlert({
        channel: 'ALL',
        priority: 'INFO',
        title: `Cotización Fintech ${this.selectedPlatform()}`,
        messageMarkdown: this.proposalText(),
      });
      if (res.success) {
        this.toast.success('Propuesta despachada por puente omnicanal MCP.', 'Despacho MCP');
      } else {
        this.toast.warn(res.error || 'Configura Telegram/WhatsApp Bridge para despachar.', 'Despacho Fail-Closed');
      }
    } finally {
      this.isDispatching.set(false);
    }
  }
}
