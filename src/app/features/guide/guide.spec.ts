import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, it, expect, beforeEach } from 'vitest';
import { Guide } from './guide';

describe('Guide', () => {
  let fixture: ComponentFixture<Guide>;
  let component: Guide;

  beforeEach(() => {
    try {
      localStorage.removeItem('p2p.guide.mastery');
    } catch {
      /* ignore when storage unavailable */
    }
    TestBed.configureTestingModule({
      imports: [Guide],
      providers: [provideRouter([])],
    });
    fixture = TestBed.createComponent(Guide);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('renders the usage-guide module and intro tab by default', () => {
    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Guía de uso');
    expect(text).toContain('¿Qué es P2P Decisor?');
    expect(text).toContain('¿De qué está hecho el sistema?');
    expect(component.activeTab()).toBe('intro');
  });

  it('explains the sovereign human-in-the-loop model accurately in intro', () => {
    const text = fixture.nativeElement.textContent;
    expect(text).toContain('no se conecta a Binance');
    expect(text).toContain('no opera por ti');
  });

  it('navigates to tools tab and documents all 18 operational modules including Mesa BCV and Agencia 360', () => {
    component.setTab('tools');
    fixture.detectChanges();

    expect(component.deskModules().length).toBe(18);
    const routes = component.deskModules().map((m) => m.route);
    expect(routes).toContain('/mesa-bcv');
    expect(routes).toContain('/agencia-360');

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Monitor de Spread');
    expect(text).toContain('Calculadora de Ingresos');
    expect(text).toContain('Registro Contable (Ledger)');
    expect(text).toContain('Reglas de Riesgo');
    expect(text).toContain('Analítica, Fiscal FIFO');
    expect(text).toContain('Mesa Cambiaria BCV');
    expect(text).toContain('Agencia Digital 360');
  });

  it('navigates to stats tab and renders real codebase metrics, stack, platforms, and 4 themes', () => {
    component.setTab('stats');
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Inventario y métricas reales del proyecto');
    expect(text).toContain('92 módulos / 95 specs');
    expect(text).toContain('14 dominios / 72 tools');
    expect(text).toContain('Angular 22.1 / TS 6.0');
    expect(text).toContain('Electron 44.0');
    expect(text).toContain('Capacitor 8.5');
    expect(text).toContain('apple-dark');
    expect(text).toContain('neon-pink');
  });

  it('runs real VoiceDictationService, editable FIFO VWAP, and Spread + IGTF in sandboxes tab', () => {
    component.setTab('sandboxes');
    fixture.detectChanges();

    // Voice classification across P2P, Finanzas 360 Sin-Ticket, and Remesas
    component.setSandboxPreset('Gasté 35 dólares en gasolina por pago móvil sin ticket');
    fixture.detectChanges();
    expect(component.voiceSandboxAnalysis().intent).toBe('finance360');
    expect(component.voiceSandboxAnalysis().finance360.sinTicket).toBe(true);
    expect(component.voiceSandboxAnalysis().finance360.amount).toBe(35);

    component.setSandboxPreset('Cotiza una remesa de 200 dólares a bolívares');
    fixture.detectChanges();
    expect(component.voiceSandboxAnalysis().intent).toBe('remittance');

    // Editable FIFO VWAP recalculation
    component.updateFifoLot1Qty(400);
    component.updateFifoLot1Price(900);
    component.updateFifoLot2Qty(600);
    component.updateFifoLot2Price(1000);
    expect(component.fifoTotalInventory()).toBe(1000);
    expect(component.fifoVwap()).toBeCloseTo(960, 4);
    expect(component.fifoSafeBreakEven()).toBeCloseTo(969.6, 4);

    // Spread + IGTF toggle
    component.updateCalcBuyPrice(950);
    component.updateCalcSellPrice(964.5);
    expect(component.isGoldenRuleMet()).toBe(true);
    component.applyIgtfFee.set(true);
    expect(component.calcTotalFeePct()).toBeCloseTo(3.55, 2);
    expect(component.isGoldenRuleMet()).toBe(false);
  });

  it('navigates to mcp tab, renders all 14 server domains and 4 quick tester buttons', () => {
    component.setTab('mcp');
    fixture.detectChanges();

    expect(component.mcpServerViews().length).toBe(14);
    const ids = component.mcpServerViews().map((s) => s.id);
    expect(ids).toContain('p2p-decisor');
    expect(ids).toContain('p2p-finance-360');
    expect(ids).toContain('p2p-arbitrage-engine');

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Model Context Protocol');
    expect(text).toContain('p2p-decisor');
    expect(text).toContain('get_bcv_rates');
    expect(text).toContain('SQLite Native Bridge MCP');
  });

  it('navigates to swarm tab and renders AI agents and 8 LLM providers', () => {
    component.setTab('swarm');
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Agente Centinela');
    expect(text).toContain('Agente Estratega');
    expect(text).toContain('Oficial de Riesgo');
    expect(text).toContain('Auditor de Disputas');
    expect(text).toContain('Ollama Local');
    expect(text).toContain('Groq LPU');
  });

  it('navigates to security tab and details anti-triangulation, SUDEBAN rules and backup guidance', () => {
    component.setTab('security');
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Blindaje y Seguridad Bancaria');
    expect(text).toContain('TRIANGULACIÓN');
    expect(text).toContain('SUDEBAN');
    expect(text).toContain('Respaldo de datos');
    expect(text).toContain('exportar');
  });

  it('navigates to workflow tab, displays SOP checklist and Android mobile guide, and allows 100% mastery', () => {
    component.setTab('workflow');
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Checklist Operativo Paso a Paso');
    expect(text).toContain('La Rutina del Trader');
    expect(text).toContain('Android Capacitor 8.5');

    // Toggle all 18 modules + 6 SOP steps -> exact 100% mastery
    for (const mod of component.deskModules()) {
      component.toggleMastery(mod.id);
    }
    for (const step of component.sopSteps) {
      component.toggleMastery(step.id);
    }
    expect(component.totalMasterableItems()).toBe(24);
    expect(component.masteryCount()).toBe(24);
    expect(component.masteryPercentage()).toBe(100);
  });

  it('switches automatically to tools tab when a role filter is selected', () => {
    expect(component.activeTab()).toBe('intro');
    component.setRoleFilter('banking');
    expect(component.activeTab()).toBe('tools');
    expect(component.filteredDeskModules().every((m) => m.role === 'banking')).toBe(true);
  });

  it('navigates to terms tab and displays sovereign privacy and risk policy', () => {
    component.setTab('terms');
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Términos de Uso, Privacidad Soberana & Gestión de Riesgo');
    expect(text).toContain('Cero Telemetría');
    expect(text).toContain('Naturaleza Jurídica del Software');
  });
});
