import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FORMAT_PIPES } from '../../../core/format';
import type { ReverseGoalResult } from '@p2p/core';

export interface ReverseSolverSummaryView {
  requiredCyclesAtCurrentSpread: number;
  requiredCapitalForDesiredCyclesUsdt: number;
  capitalGapUsdt: number;
  requiredSellPriceVes: number;
  requiredNetRoiPerCyclePct: number;
  breakEvenSellPriceVes: number;
  dailyBankVolumeVes: number;
  minutesPerCycle: number;
  isFeasible: boolean;
}

export interface ReverseScenarioItemView {
  cycles: number;
  label: string;
  requiredCapitalUsdt: number;
  capitalGapUsdt: number;
  requiredSellPriceVes: number;
  requiredNetRoiPct: number;
  dailyBankVolumeVes: number;
  minutesPerCycle: number;
  isFeasibleWithCurrentCapital: boolean;
}

export interface ClassicTableRowView {
  target: number;
  cells: number[];
}

@Component({
  selector: 'app-reverse-planner-tab',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, ...FORMAT_PIPES],
  template: `
    <div class="ic-tab-grid ic-two-col">
      <!-- Left: 3-Way Reverse Goal Solver Inputs -->
      <article class="ic-glass-card">
        <header class="ic-card-head">
          <div>
            <h3 class="ic-card-title">Planificador Reverso 360°</h3>
            <p class="ic-card-sub">
              Cálculo multiplicativo exacto (incluye Binance Maker, Pago Móvil emisor, IGTF, red y costo fijo).
            </p>
          </div>
          <span class="ic-pill ic-pill-cyan">SOLVER EXACTO</span>
        </header>

        <div class="ic-form-grid">
          <label class="ic-field">
            <span class="ic-label">Meta Diaria Neta (USDT)</span>
            <div class="ic-input-wrap">
              <input
                type="number"
                min="1"
                step="5"
                class="ic-input font-mono"
                [value]="targetGoalUsd()"
                (input)="targetGoalChange.emit(+$any($event.target).value)"
              />
              <span class="ic-unit">USDT/día</span>
            </div>
          </label>

          <label class="ic-field">
            <span class="ic-label">Capital Disponible (USDT)</span>
            <div class="ic-input-wrap">
              <input
                type="number"
                min="10"
                step="50"
                class="ic-input font-mono"
                [value]="availableCapitalGoal()"
                (input)="availableCapitalChange.emit(+$any($event.target).value)"
              />
              <span class="ic-unit">USDT</span>
            </div>
          </label>

          <label class="ic-field">
            <span class="ic-label">Ciclos Deseados / Día</span>
            <div class="ic-input-wrap">
              <input
                type="number"
                min="1"
                max="15"
                step="1"
                class="ic-input font-mono"
                [value]="desiredCyclesPerDay()"
                (input)="desiredCyclesChange.emit(+$any($event.target).value)"
              />
              <span class="ic-unit">vueltas</span>
            </div>
          </label>

          <label class="ic-field">
            <span class="ic-label">Turno Operativo (Horas)</span>
            <div class="ic-input-wrap">
              <input
                type="number"
                min="1"
                max="24"
                step="1"
                class="ic-input font-mono"
                [value]="operationalShiftHours()"
                (input)="shiftHoursChange.emit(+$any($event.target).value)"
              />
              <span class="ic-unit">horas</span>
            </div>
          </label>
        </div>

        @if (solver(); as s) {
          <div class="ic-solver-metrics">
            <div class="ic-mini-kpi">
              <span class="ic-mini-label">Precio Venta Objetivo</span>
              <strong class="ic-mini-val ic-tone-cyan font-mono">
                {{ s.requiredSellPriceVes | number: '1.2-2' }} Bs
              </strong>
              <span class="ic-mini-hint">
                +{{ s.requiredNetRoiPerCyclePct | number: '1.2-2' }}% neto / vuelta
              </span>
            </div>
            <div class="ic-mini-kpi">
              <span class="ic-mini-label">Break-Even Exacto</span>
              <strong class="ic-mini-val font-mono">
                {{ s.breakEvenSellPriceVes | number: '1.2-2' }} Bs
              </strong>
              <span class="ic-mini-hint">Cobertura 100% de costos</span>
            </div>
            <div class="ic-mini-kpi">
              <span class="ic-mini-label">Capital Necesario ({{ desiredCyclesPerDay() }}v)</span>
              <strong
                class="ic-mini-val font-mono"
                [class.ic-tone-emerald]="s.capitalGapUsdt <= 0"
                [class.ic-tone-amber]="s.capitalGapUsdt > 0"
              >
                {{ s.requiredCapitalForDesiredCyclesUsdt | usdt }}
              </strong>
              <span class="ic-mini-hint">
                @if (s.capitalGapUsdt > 0) {
                  Brecha: +{{ s.capitalGapUsdt | usdt }}
                } @else {
                  Capital suficiente
                }
              </span>
            </div>
            <div class="ic-mini-kpi">
              <span class="ic-mini-label">Volumen Bancario / Día</span>
              <strong class="ic-mini-val font-mono">{{ s.dailyBankVolumeVes | ves }}</strong>
              <span class="ic-mini-hint">~{{ s.minutesPerCycle | number: '1.0-0' }} min/vuelta</span>
            </div>
          </div>

          <div class="ic-action-row">
            <button type="button" class="ic-btn ic-btn-primary" (click)="commitGoal.emit()">
              Fijar Meta Diaria Activa
            </button>
            <button type="button" class="ic-btn ic-btn-ghost" (click)="applyPrice.emit()">
              Aplicar Precio al Ciclo
            </button>
            <button type="button" class="ic-btn ic-btn-ghost" (click)="applyCapital.emit()">
              Sincronizar Capital
            </button>
            @if (hasActiveGoal()) {
              <button type="button" class="ic-btn ic-btn-danger-ghost" (click)="clearGoal.emit()">
                Quitar Meta
              </button>
            }
          </div>
        } @else {
          <p class="ic-empty-note">
            Ingresa una meta diaria positiva, capital disponible y precios de mercado válidos para resolver los 3 ejes.
          </p>
        }
      </article>

      <!-- Right: Scenario Matrix & Feasibility -->
      <article class="ic-glass-card">
        <header class="ic-card-head">
          <div>
            <h3 class="ic-card-title">Matriz de Escenarios por Velocidad</h3>
            <p class="ic-card-sub">
              Compara cuántas vueltas al día, capital y precio exacto exige tu meta sin quemar cupos.
            </p>
          </div>
          @if (reverseGoal(); as rg) {
            <span
              class="ic-pill"
              [class.ic-pill-emerald]="rg.isFeasible"
              [class.ic-pill-danger]="!rg.isFeasible"
            >
              {{ rg.isFeasible ? 'VIABLE (' + rg.requiredCycles + 'v)' : 'ALTA FRICCIÓN' }}
            </span>
          }
        </header>

        @if (reverseGoal()?.warning; as warn) {
          <div class="ic-alert-banner ic-alert-amber">{{ warn }}</div>
        }

        <div class="ic-table-wrap">
          <table class="ic-table">
            <thead>
              <tr>
                <th>Vueltas</th>
                <th>Precio Venta</th>
                <th>ROI Neto</th>
                <th>Capital Req.</th>
                <th>Volumen Bs</th>
                <th>Acción</th>
              </tr>
            </thead>
            <tbody>
              @for (row of scenarios(); track row.cycles) {
                <tr [class.ic-row-active]="row.cycles === desiredCyclesPerDay()">
                  <td class="font-mono">
                    <strong>{{ row.cycles }}×</strong>
                    <span class="ic-sub-cell">{{ row.minutesPerCycle | number: '1.0-0' }}m</span>
                  </td>
                  <td class="font-mono">{{ row.requiredSellPriceVes | number: '1.2-2' }} Bs</td>
                  <td class="font-mono ic-tone-emerald">
                    +{{ row.requiredNetRoiPct | number: '1.2-2' }}%
                  </td>
                  <td class="font-mono">
                    {{ row.requiredCapitalUsdt | usdt }}
                  </td>
                  <td class="font-mono">{{ row.dailyBankVolumeVes | ves }}</td>
                  <td>
                    <button
                      type="button"
                      class="ic-btn ic-btn-xs"
                      (click)="applyScenario.emit(row)"
                    >
                      Usar
                    </button>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>

        <div class="ic-inline-footer">
          <button
            type="button"
            class="ic-btn ic-btn-ghost"
            (click)="sendToAdStudio.emit('SELL')"
          >
            Enviar Precio Objetivo a Ad Composer
          </button>
          <button
            type="button"
            class="ic-btn ic-btn-ghost"
            (click)="showBenchmark.set(!showBenchmark())"
          >
            {{ showBenchmark() ? 'Ocultar Benchmark APR' : 'Comparar vs Benchmark APR Clásico' }}
          </button>
        </div>
      </article>
    </div>

    <!-- Optional Classic APR vs P2P Discipline Benchmark -->
    @if (showBenchmark() || forceClassicOpen()) {
      <article class="ic-glass-card ic-section-gap">
        <header class="ic-card-head">
          <div>
            <h3 class="ic-card-title">Benchmark: Renta Fija APR vs Rotación P2P</h3>
            <p class="ic-card-sub">
              Capital requerido en instrumentos pasivos (APR anual) para igualar tu ingreso diario P2P.
            </p>
          </div>
          <span class="ic-pill ic-pill-violet">EQUIVALENCIA CAPITAL</span>
        </header>

        <div class="ic-form-grid ic-four-col">
          <label class="ic-field">
            <span class="ic-label">Ingreso Diario (USD)</span>
            <div class="ic-input-wrap">
              <input
                type="number"
                min="0"
                class="ic-input font-mono"
                [value]="classicTargetUsd()"
                (input)="classicTargetChange.emit(+$any($event.target).value)"
              />
              <span class="ic-unit">USD</span>
            </div>
          </label>
          <label class="ic-field">
            <span class="ic-label">APR Referencia (%)</span>
            <div class="ic-input-wrap">
              <input
                type="number"
                min="0.1"
                step="1"
                class="ic-input font-mono"
                [value]="classicAprPct()"
                (input)="classicAprChange.emit(+$any($event.target).value)"
              />
              <span class="ic-unit">%</span>
            </div>
          </label>
          <label class="ic-field">
            <span class="ic-label">Días / Año</span>
            <div class="ic-input-wrap">
              <input
                type="number"
                min="1"
                max="366"
                class="ic-input font-mono"
                [value]="classicDaysPerYear()"
                (input)="classicDaysChange.emit(+$any($event.target).value)"
              />
              <span class="ic-unit">días</span>
            </div>
          </label>
          <div class="ic-field">
            <span class="ic-label">Capital APR Equivalente</span>
            <div class="ic-readonly-box font-mono">
              <strong>{{ classicCapitalUsd() | usdt }}</strong>
              <span class="ic-sub-cell">{{ classicCapitalBs() | ves }}</span>
            </div>
          </div>
        </div>

        <div class="ic-table-wrap">
          <table class="ic-table">
            <thead>
              <tr>
                <th>Meta / Día</th>
                @for (b of classicBands(); track b) {
                  <th>{{ b }}% APR</th>
                }
              </tr>
            </thead>
            <tbody>
              @for (row of classicTable(); track row.target) {
                <tr>
                  <td class="font-mono"><strong>{{ row.target | usdt }}</strong></td>
                  @for (c of row.cells; track $index) {
                    <td class="font-mono">{{ c | usdt }}</td>
                  }
                </tr>
              }
            </tbody>
          </table>
        </div>
      </article>
    }
  `,
})
export class ReversePlannerTabComponent {
  readonly targetGoalUsd = input.required<number>();
  readonly availableCapitalGoal = input.required<number>();
  readonly desiredCyclesPerDay = input.required<number>();
  readonly operationalShiftHours = input.required<number>();
  readonly hasActiveGoal = input<boolean>(false);
  readonly solver = input<ReverseSolverSummaryView | null>(null);
  readonly reverseGoal = input<ReverseGoalResult | null>(null);
  readonly scenarios = input<ReverseScenarioItemView[]>([]);

  readonly forceClassicOpen = input<boolean>(false);
  readonly classicTargetUsd = input<number>(20);
  readonly classicAprPct = input<number>(10);
  readonly classicDaysPerYear = input<number>(365);
  readonly classicCapitalUsd = input<number>(0);
  readonly classicCapitalBs = input<number>(0);
  readonly classicBands = input<readonly number[]>([]);
  readonly classicTable = input<ClassicTableRowView[]>([]);

  readonly showBenchmark = signal<boolean>(false);

  readonly targetGoalChange = output<number>();
  readonly availableCapitalChange = output<number>();
  readonly desiredCyclesChange = output<number>();
  readonly shiftHoursChange = output<number>();
  readonly commitGoal = output<void>();
  readonly clearGoal = output<void>();
  readonly applyPrice = output<void>();
  readonly applyCapital = output<void>();
  readonly applyScenario = output<ReverseScenarioItemView>();
  readonly sendToAdStudio = output<'BUY' | 'SELL'>();

  readonly classicTargetChange = output<number>();
  readonly classicAprChange = output<number>();
  readonly classicDaysChange = output<number>();
}
