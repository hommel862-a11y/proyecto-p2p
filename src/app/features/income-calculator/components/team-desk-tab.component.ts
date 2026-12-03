import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FORMAT_PIPES } from '../../../core/format';
import type {
  OperatorAuditResult,
  OperatorProfile,
  TeamAllocationPlan,
} from '@p2p/core';

export interface OperatorSettlementItemView {
  id: string;
  operatorId: string;
  operatorName: string;
  commissionSplitPct: number;
  allocatedCapitalUsdt: number;
  cycles: number;
  amountUsd: number;
  amountVes: number;
  rateAppliedVes: number;
  expenseId: string;
  settledAt: string;
}

@Component({
  selector: 'app-team-desk-tab',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, ...FORMAT_PIPES],
  template: `
    <div class="ic-tab-grid ic-two-col">
      <!-- Left: Desk Parameters & Team Allocation Plan -->
      <article class="ic-glass-card">
        <header class="ic-card-head">
          <div>
            <h3 class="ic-card-title">Mesa & Cajeros (Desk Institucional)</h3>
            <p class="ic-card-sub">
              Asignación determinística vía <code>buildTeamAllocationPlan</code> y liquidación auditable sin atribuciones ficticias.
            </p>
          </div>
          <span class="ic-pill ic-pill-emerald">DESK SCALING</span>
        </header>

        <div class="ic-form-grid">
          <label class="ic-field">
            <span class="ic-label">Capital Total de Mesa (USDT)</span>
            <div class="ic-input-wrap">
              <input
                type="number"
                min="100"
                step="500"
                class="ic-input font-mono"
                [value]="teamDeskCapital()"
                (input)="deskCapitalChange.emit(+$any($event.target).value)"
              />
              <span class="ic-unit">USDT</span>
            </div>
          </label>

          <label class="ic-field">
            <span class="ic-label">Spread Neto Esperado / Vuelta (%)</span>
            <div class="ic-input-wrap">
              <input
                type="number"
                min="0.1"
                max="15"
                step="0.05"
                class="ic-input font-mono"
                [value]="teamExpectedSpreadPct()"
                (input)="expectedSpreadChange.emit(+$any($event.target).value)"
              />
              <span class="ic-unit">%</span>
            </div>
          </label>

          <label class="ic-field">
            <span class="ic-label">Tasa de Referencia (Bs)</span>
            <div class="ic-input-wrap">
              <input
                type="number"
                min="1"
                step="1"
                class="ic-input font-mono"
                [value]="teamReferenceRate()"
                (input)="referenceRateChange.emit(+$any($event.target).value)"
              />
              <span class="ic-unit">Bs</span>
            </div>
          </label>

          <label class="ic-field">
            <span class="ic-label">Vueltas del Líder (Capital Retenido)</span>
            <div class="ic-input-wrap">
              <input
                type="number"
                min="0"
                max="12"
                step="0.5"
                class="ic-input font-mono"
                [value]="leaderDailyCycles()"
                (input)="leaderCyclesChange.emit(+$any($event.target).value)"
              />
              <span class="ic-unit">vueltas</span>
            </div>
          </label>
        </div>

        @if (teamPlan(); as plan) {
          <div class="ic-solver-metrics">
            <div class="ic-mini-kpi">
              <span class="ic-mini-label">Utilidad Diaria Total Mesa</span>
              <strong class="ic-mini-val ic-tone-emerald font-mono">
                {{ plan.totalDailyEstimatedProfitUsdt | usdt }}
              </strong>
              <span class="ic-mini-hint">Retenido: {{ plan.deskOwnerRetainedCapitalUsdt | usdt }}</span>
            </div>
            <div class="ic-mini-kpi">
              <span class="ic-mini-label">Ingreso Neto Propietario / Día</span>
              <strong class="ic-mini-val ic-tone-cyan font-mono">
                {{ plan.totalDailyOwnerProfitUsdt | usdt }}
              </strong>
              <span class="ic-mini-hint">Mensual (30d): {{ plan.monthlyProjectedDeskProfitUsdt | usdt }}</span>
            </div>
            <div class="ic-mini-kpi">
              <span class="ic-mini-label">Comisiones Cajeros / Día</span>
              <strong class="ic-mini-val ic-tone-amber font-mono">
                {{ plan.totalDailyOperatorsProfitUsdt | usdt }}
              </strong>
              <span class="ic-mini-hint">{{ plan.operatorsAllocations.length }} operadores activos</span>
            </div>
          </div>
        }

        <div class="ic-action-row">
          <button type="button" class="ic-btn ic-btn-primary" (click)="addOperator.emit()">
            + Agregar Operador / Cajero
          </button>
        </div>

        <div class="ic-operator-list">
          @for (op of operators(); track op.id) {
            <div class="ic-operator-row">
              <div class="ic-operator-head">
                <input
                  type="text"
                  class="ic-input ic-input-sm"
                  [value]="op.name"
                  aria-label="Nombre del operador"
                  (input)="updateOperatorField.emit({ id: op.id, field: 'name', value: $any($event.target).value })"
                />
                <label class="ic-toggle-inline">
                  <input
                    type="checkbox"
                    [checked]="op.active"
                    (change)="updateOperatorField.emit({ id: op.id, field: 'active', value: $any($event.target).checked })"
                  />
                  <span>{{ op.active ? 'Activo' : 'Pausado' }}</span>
                </label>
                <button
                  type="button"
                  class="ic-btn ic-btn-xs ic-btn-danger-ghost"
                  (click)="removeOperator.emit(op.id)"
                >
                  Quitar
                </button>
              </div>
              <div class="ic-operator-fields">
                <label class="ic-field-compact">
                  <span>Capital (USDT)</span>
                  <input
                    type="number"
                    min="0"
                    class="ic-input ic-input-sm font-mono"
                    [value]="op.assignedCapitalUsdt"
                    (input)="updateOperatorField.emit({ id: op.id, field: 'assignedCapitalUsdt', value: +$any($event.target).value })"
                  />
                </label>
                <label class="ic-field-compact">
                  <span>Split (%)</span>
                  <input
                    type="number"
                    min="0"
                    max="90"
                    class="ic-input ic-input-sm font-mono"
                    [value]="op.commissionSplitPct"
                    (input)="updateOperatorField.emit({ id: op.id, field: 'commissionSplitPct', value: +$any($event.target).value })"
                  />
                </label>
                <label class="ic-field-compact">
                  <span>Vueltas/día</span>
                  <input
                    type="number"
                    min="0.5"
                    max="12"
                    step="0.5"
                    class="ic-input ic-input-sm font-mono"
                    [value]="op.targetDailyCycles"
                    (input)="updateOperatorField.emit({ id: op.id, field: 'targetDailyCycles', value: +$any($event.target).value })"
                  />
                </label>
                <button
                  type="button"
                  class="ic-btn ic-btn-xs ic-btn-primary"
                  (click)="settleOperator.emit(op.id)"
                >
                  Liquidar Día
                </button>
              </div>
            </div>
          }
        </div>
      </article>

      <!-- Right: 10-Day Real Operator Audit & Settlements History -->
      <article class="ic-glass-card">
        <header class="ic-card-head">
          <div>
            <h3 class="ic-card-title">Auditoría Real de Operadores (10 Días)</h3>
            <p class="ic-card-sub">
              Solo cuenta operaciones etiquetadas en el ledger por nombre/ID del operador (sin imputaciones falsas).
            </p>
          </div>
          <span class="ic-pill ic-pill-cyan">LEDGER REAL</span>
        </header>

        <div class="ic-audit-list">
          @for (audit of operatorAudits(); track audit.operatorId) {
            <div class="ic-audit-item">
              <div class="ic-audit-top">
                <strong>{{ audit.operatorName }}</strong>
                <span
                  class="ic-pill"
                  [class.ic-pill-emerald]="audit.totalOperations > 0"
                  [class.ic-pill-muted]="audit.totalOperations === 0"
                >
                  {{ audit.totalOperations }} ops · {{ audit.periodDays }}d
                </span>
              </div>
              <div class="ic-audit-stats font-mono">
                <span>Volumen: {{ audit.totalVolumeUsdt | usdt }}</span>
                <span>PnL: {{ audit.totalNetProfitUsdt | usdt }}</span>
                <span>Comisión Cajero: {{ audit.operatorShareUsdt | usdt }}</span>
              </div>
              @if (audit.totalOperations === 0) {
                <p class="ic-audit-hint">
                  Sin operaciones con etiqueta del operador en notas del ledger (auditado en 0, fail-closed).
                </p>
              }
            </div>
          }
        </div>

        @if (settlements().length > 0) {
          <div class="ic-divider"></div>
          <h4 class="ic-sub-title">Recibos de Liquidación Registrados</h4>
          <div class="ic-table-wrap">
            <table class="ic-table">
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Operador</th>
                  <th>Monto USD</th>
                  <th>Equiv. Bs</th>
                </tr>
              </thead>
              <tbody>
                @for (rec of settlements().slice(0, 8); track rec.id) {
                  <tr>
                    <td class="font-mono">{{ rec.settledAt | date: 'dd/MM HH:mm' }}</td>
                    <td>{{ rec.operatorName }}</td>
                    <td class="font-mono ic-tone-emerald">{{ rec.amountUsd | usdt }}</td>
                    <td class="font-mono">{{ rec.amountVes | ves }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </article>
    </div>
  `,
})
export class TeamDeskTabComponent {
  readonly teamDeskCapital = input.required<number>();
  readonly teamExpectedSpreadPct = input.required<number>();
  readonly teamReferenceRate = input.required<number>();
  readonly leaderDailyCycles = input.required<number>();
  readonly operators = input<readonly OperatorProfile[]>([]);
  readonly teamPlan = input<TeamAllocationPlan | null>(null);
  readonly operatorAudits = input<readonly OperatorAuditResult[]>([]);
  readonly settlements = input<readonly OperatorSettlementItemView[]>([]);

  readonly deskCapitalChange = output<number>();
  readonly expectedSpreadChange = output<number>();
  readonly referenceRateChange = output<number>();
  readonly leaderCyclesChange = output<number>();
  readonly addOperator = output<void>();
  readonly removeOperator = output<string>();
  readonly updateOperatorField = output<{
    id: string;
    field: 'name' | 'assignedCapitalUsdt' | 'commissionSplitPct' | 'targetDailyCycles' | 'active';
    value: string | number | boolean;
  }>();
  readonly settleOperator = output<string>();
}
