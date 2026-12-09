import { Injectable, signal, computed, inject } from '@angular/core';
import type {
  AgentDomainDto,
  AgentFleetMetricsDto,
  AgentRunDto,
  AgentRunFilterDto,
  CreateCustomAgentDto,
  CustomAgentDto,
  DaemonSchedulerStatusDto,
  UpdateCustomAgentDto,
} from '../../../electron/shared/types';
import { ToastService } from './toast.service';

export type SkillRiskTier = 'READ_ONLY' | 'HITL';

export const HITL_SKILL_IDS: ReadonlySet<string> = new Set([
  'publish_ad_price',
  'toggle_ad_status',
  'trigger_killswitch',
  'dispatch_order_instructions',
  'register_blacklisted_entity',
  'add_operation_entry',
  'execute_browser_operator_task',
  'send_whatsapp_template',
  'book_appointment',
  'create_or_submit_quote',
  'transition_pipeline_stage',
  'update_lead_bant_and_profile',
  'send_multichannel_alert',
]);

export function getSkillRiskTier(skillId: string): SkillRiskTier {
  return HITL_SKILL_IDS.has(skillId) ? 'HITL' : 'READ_ONLY';
}

export interface McpSkillCatalogItem {
  id: string;
  name: string;
  category: 'TRADING' | 'RIESGO' | 'SEGURIDAD' | 'CONCILIACION' | 'ARM_CRM' | 'FINANCE_360';
  description: string;
  riskTier?: SkillRiskTier;
}

export const MCP_SKILL_CATALOG: readonly McpSkillCatalogItem[] = [
  // TRADING & MERCADO
  {
    id: 'calculate_spread',
    name: 'Cálculo de Spread & ROI',
    category: 'TRADING',
    description: 'Calcula el spread neto y beneficio en USDT deduciendo comisiones taker/maker y comisiones bancarias.',
  },
  {
    id: 'get_binance_p2p_orderbook',
    name: 'Libro de Órdenes P2P en Vivo',
    category: 'TRADING',
    description: 'Obtiene el libro de órdenes P2P en tiempo real filtrado por activo (USDT/BTC), fiat (VES) y método de pago.',
  },
  {
    id: 'get_bcv_rates',
    name: 'Tasa Oficial BCV',
    category: 'TRADING',
    description: 'Consulta la tasa oficial de referencia emitida por el Banco Central de Venezuela.',
  },
  {
    id: 'get_parallel_rates',
    name: 'Tasa Paralela Venezuela',
    category: 'TRADING',
    description: 'Tasa de cotización del mercado paralelo obtenida vía agregadores en tiempo real.',
  },
  {
    id: 'calculate_rate_gap',
    name: 'Brecha Cambiaria BCV/Paralelo',
    category: 'TRADING',
    description: 'Calcula la divergencia porcentual entre la tasa oficial y el precio libre.',
  },
  {
    id: 'forecast_volatility_window',
    name: 'Ventana de Volatilidad',
    category: 'TRADING',
    description: 'Pronostica riesgo de volatilidad y deslizamiento en franjas horarias bancarias de alta liquidación.',
  },
  {
    id: 'recommend_competitive_pricing',
    name: 'Precio Óptimo Competitivo',
    category: 'TRADING',
    description: 'Sugiere precios de anuncio para ubicarse en los primeros puestos del libro P2P con margen seguro.',
  },
  {
    id: 'analyze_orderbook_pressure',
    name: 'Presión del Orderbook (OBI)',
    category: 'TRADING',
    description: 'Mide el desbalance de órdenes de compra vs venta para predecir movimientos de corto plazo.',
  },
  {
    id: 'fetch_cross_exchange_spread',
    name: 'Spread Multi-Exchange',
    category: 'TRADING',
    description: 'Analiza diferenciales de precios entre Binance, Bybit y El Dorado para arbitraje cruzado.',
  },
  {
    id: 'audit_ad_competitiveness',
    name: 'Auditoría de Competitividad de Anuncios',
    category: 'TRADING',
    description: 'Evalúa posición Top-3 de tus anuncios P2P activos frente a la competencia y margen neto.',
  },
  {
    id: 'evaluate_ad_repricing',
    name: 'Evaluación de Repricing de Anuncio',
    category: 'TRADING',
    description: 'Calcula el precio óptimo de repricing respetando piso mínimo de spread neto (>= 0.50%).',
  },
  {
    id: 'publish_ad_price',
    name: 'Publicar Precio de Anuncio (HITL)',
    category: 'TRADING',
    description: 'Actualiza el precio en vivo de un anuncio P2P. Bloqueada en background; requiere aprobación humana.',
    riskTier: 'HITL',
  },
  {
    id: 'toggle_ad_status',
    name: 'Pausar / Activar Anuncio P2P (HITL)',
    category: 'TRADING',
    description: 'Cambia el estado online/offline de un anuncio en Binance P2P bajo confirmación HITL.',
    riskTier: 'HITL',
  },
  {
    id: 'check_bcv_intervention_window',
    name: 'Ventana de Intervención BCV',
    category: 'TRADING',
    description: 'Detecta ventanas probables de inyección cambiaria del BCV para proteger inventario en VES.',
  },
  {
    id: 'predict_bcv_macro_regime',
    name: 'Régimen Macro BCV / Brecha',
    category: 'TRADING',
    description: 'Clasifica el régimen cambiario actual (estable, compresión o expansión de brecha) con datos en vivo.',
  },

  // RIESGO & COMPLIANCE
  {
    id: 'evaluate_account_saturation',
    name: 'Escudo Bancario SUDEBAN',
    category: 'RIESGO',
    description: 'Audita el consumo del límite diario en VES y la velocidad de transacciones por cuenta bancaria.',
  },
  {
    id: 'evaluate_trade_risk',
    name: 'Evaluación Pre-Vuelo de Riesgo',
    category: 'RIESGO',
    description: 'Determina si una orden proyectada cumple con la Regla de Oro (>= 0.50% neto) y límites de capital.',
  },
  {
    id: 'detect_usdt_depeg',
    name: 'Monitor Global Paridad USDT',
    category: 'RIESGO',
    description: 'Vigila la paridad del USDT contra USDC y USD fiat; alerta ante desvíos mayores a 0.20%.',
  },
  {
    id: 'trigger_killswitch',
    name: 'Killswitch de Emergencia',
    category: 'RIESGO',
    description: 'Activa el interbloqueo de seguridad: frena operaciones en curso y congela anuncios ante eventos críticos.',
  },
  {
    id: 'check_bank_operational_status',
    name: 'Salud de Plataformas Bancarias',
    category: 'RIESGO',
    description: 'Verifica caídas de servicio o demoras reportadas en Pago Móvil y transferencias interbancarias.',
  },
  {
    id: 'stress_test_portfolio',
    name: 'Simulador de Estrés de Cartera',
    category: 'RIESGO',
    description: 'Evalúa escenarios de congelamiento temporal de fondos y capacidad de rotación de capital.',
  },

  // SEGURIDAD & FORENSE
  {
    id: 'audit_payment_proof_ocr',
    name: 'Auditoría OCR de Comprobante',
    category: 'SEGURIDAD',
    description: 'Extrae y valida banco, monto, fecha y número de referencia desde capturas o texto de pago.',
  },
  {
    id: 'verify_inbound_transfer',
    name: 'Cotejo Bancario en Vivo',
    category: 'SEGURIDAD',
    description: 'Compara un comprobante recibido contra la lista de eventos de pago móvil acreditados en la cuenta.',
  },
  {
    id: 'lookup_counterparty_reputation',
    name: 'Reputación de Contraparte',
    category: 'SEGURIDAD',
    description: 'Consulta porcentaje de órdenes completadas, tiempo promedio de liberación y reportes previos.',
  },
  {
    id: 'check_counterparty_blacklist',
    name: 'Verificación en Lista Negra',
    category: 'SEGURIDAD',
    description: 'Comprueba si la cédula, teléfono o cuenta bancaria está fichada por incidentes de triangulación.',
  },
  {
    id: 'register_blacklisted_entity',
    name: 'Fichar en Lista Negra',
    category: 'SEGURIDAD',
    description: 'Registra un estafador o cuenta sospechosa en la base de datos local para veto automático permanente.',
  },
  {
    id: 'screen_wallet_address',
    name: 'Screening de Billetera Cripto',
    category: 'SEGURIDAD',
    description: 'Analiza historial de transacciones en cadena para prevenir depósitos contaminados.',
  },

  // CONCILIACIÓN & CLOUD
  {
    id: 'compile_dispute_dossier',
    name: 'Expediente de Apelación P2P',
    category: 'CONCILIACION',
    description: 'Genera un documento cronológico forense con pruebas bancarias y marcas de tiempo para Binance Soporte.',
  },
  {
    id: 'gdrive_backup_receipt',
    name: 'Respaldo en Google Drive',
    category: 'CONCILIACION',
    description: 'Sube automáticamente el comprobante de pago auditado a la carpeta designada en Google Drive.',
  },
  {
    id: 'gsheets_sync_trade',
    name: 'Sincronización con Google Sheets',
    category: 'CONCILIACION',
    description: 'Asienta la ganancia neta, spread y montos de cada orden completada en la hoja contable.',
  },
  {
    id: 'autofill_trade_reference',
    name: 'Generador de Referencia Única',
    category: 'CONCILIACION',
    description: 'Genera códigos alfanuméricos únicos para solicitar en el concepto de transferencia.',
  },
  {
    id: 'send_multichannel_alert',
    name: 'Alerta Multicanal',
    category: 'CONCILIACION',
    description: 'Despacha notificaciones de alta prioridad a Telegram Bot y webhooks configurados.',
  },

  // ARM & OMNICHANNEL CRM (10 CONTRATOS ESTRICTOS)
  {
    id: 'route_conversation',
    name: 'Router & Triage de Conversación',
    category: 'ARM_CRM',
    description: 'Delega el control de la conversación al especialista adecuado o a un humano dentro del mismo silo.',
  },
  {
    id: 'update_lead_bant_and_profile',
    name: 'Extractor Silencioso BANT & Perfil',
    category: 'ARM_CRM',
    description: 'Extrae Presupuesto, Autoridad, Necesidad y Tiempo sin sobrescribir datos previos y calcula el score en @p2p/core.',
  },
  {
    id: 'transition_pipeline_stage',
    name: 'Motor de Transición Kanban (Zero-Click)',
    category: 'ARM_CRM',
    description: 'Valida en la FSM e inserta en pipeline_transitions emitiendo evento SSE en vivo.',
  },
  {
    id: 'save_lead_memory_fact',
    name: 'Memoria Atómica de Largo Plazo',
    category: 'ARM_CRM',
    description: 'Guarda dolores, objeciones, preferencias y stack tecnológico del prospecto en lead_memories.',
  },
  {
    id: 'search_lead_memories',
    name: 'Búsqueda Semántica de Memoria (RAG)',
    category: 'ARM_CRM',
    description: 'Recupera hechos históricos y objeciones previas del prospecto aislados por workspace_id.',
  },
  {
    id: 'get_catalog_items',
    name: 'Consulta de Catálogo Oficial',
    category: 'ARM_CRM',
    description: 'Lee SKUs, precios unitarios y políticas de descuento del silo activo antes de cotizar.',
  },
  {
    id: 'create_or_submit_quote',
    name: 'Cotizador Formal con Risk Gate HITL',
    category: 'ARM_CRM',
    description: 'Estructura cotizaciones con precios oficiales y encola en approval_queue cuando supera umbrales de descuento o monto.',
  },
  {
    id: 'check_calendar_slots',
    name: 'Consulta de Disponibilidad de Agenda',
    category: 'ARM_CRM',
    description: 'Verifica horarios libres del closer normalizados a la zona horaria IANA del prospecto.',
  },
  {
    id: 'book_appointment',
    name: 'Agendador de Demos & Closer Briefing',
    category: 'ARM_CRM',
    description: 'Confirma reunión en calendario, genera el briefing ejecutivo para el closer y mueve a sesion-agendada.',
  },
  {
    id: 'send_whatsapp_template',
    name: 'Despacho de Plantilla HSM Anti-Ghosting',
    category: 'ARM_CRM',
    description: 'Envía o encola plantillas HSM aprobadas por Meta cuando expiró la ventana gratuita de 24 horas.',
  },

  // FINANZAS 360 & PYME (6 CONTRATOS INSTITUCIONALES)
  {
    id: 'f360_get_treasury_summary',
    name: 'Resumen de Tesorería 360',
    category: 'FINANCE_360',
    description:
      'Calcula patrimonio neto, activos líquidos en USD/VES/EUR/USDT, pasivos totales, brecha cambiaria y salud de liquidez a 14 días.',
  },
  {
    id: 'f360_analyze_cashea_capacity',
    name: 'Capacidad y Niveles Cashea (N1-N6)',
    category: 'FINANCE_360',
    description:
      'Evalúa cupo disponible en Línea Principal y Línea Cotidiana (Niveles 1-6 Araguaney), colisiones quincenales a 14 días y riesgo de mora.',
  },
  {
    id: 'f360_simulate_cashea_ally_margin',
    name: 'Simulador Margen Cashea Modo Aliado',
    category: 'FINANCE_360',
    description:
      'Simula margen neto real para comercios aliados descontando comisión MDR, adelanto semanal, brecha de reposición cambiaria y punto de equilibrio.',
  },
  {
    id: 'f360_check_pyme_drawers_and_stock',
    name: 'Auditoría 3 Gavetas Pyme e Inventario',
    category: 'FINANCE_360',
    description:
      'Audita balances acumulativos de las 3 gavetas (Mercancía, Operación/Nómina, CAPEX), cuentas por pagar a proveedores y alertas de mercancía fría (> 45 días).',
  },
  {
    id: 'f360_generate_quote_estimate',
    name: 'Estimador Técnico de Presupuestos 360',
    category: 'FINANCE_360',
    description:
      'Estructura presupuestos técnicos prorrateados con merma técnica (+10%), mano de obra dual, IVA/IGTF opcional y anticipo blindado.',
  },
  {
    id: 'f360_audit_overdue_and_runway',
    name: 'Auditoría de Vencidos y Runway 14D',
    category: 'FINANCE_360',
    description:
      'Identifica pasivos y cuotas Cashea vencidas o próximas a vencer, proyecta runway operativo y detecta riesgo de quiebre de caja.',
  },
  {
    id: 'optimize_treasury_idle_yield',
    name: 'Optimización de Capital Ocioso (Yield)',
    category: 'FINANCE_360',
    description:
      'Calcula asignaciones de liquidez ociosa entre bóvedas operativas y Simple Earn sin comprometer rotación P2P.',
  },
  {
    id: 'rebalance_capital_allocation',
    name: 'Rebalanceo de Capital Multi-Mesa',
    category: 'FINANCE_360',
    description:
      'Propone distribución óptima de capital entre USDT, VES y reservas Pyme según spread y exposición.',
  },
  // SKILLS CUANTITATIVAS & PUENTES INTEGRADOS
  {
    id: 'evaluate_fx_desk_plan',
    name: 'Planificador Mesa Cambiaria BCV (14 Bancos)',
    category: 'TRADING',
    description:
      'Dimensiona asignación óptima multibanco BCV (Menudeo 0.25%, Pacto o Taquilla 0% IGTF) respetando rotación SUDEBAN.',
  },
  {
    id: 'audit_and_risk_analytics',
    name: 'Auditoría Forense Integral & Regla de Oro',
    category: 'RIESGO',
    description:
      'Analiza cumplimiento histórico de Regla de Oro (>= 0.50%), detección de tilt y franjas horarias de mayor riesgo.',
  },
  {
    id: 'route_fintech_payroll_settlement',
    name: 'Liquidación Fintech Payroll (Deel/Wise/Payoneer)',
    category: 'TRADING',
    description:
      'Enruta nóminas internacionales y remesas con cálculo de fricción bancaria, IGTF 3% y conversión hacia VES/USDT.',
  },
  {
    id: 'quote_instant_remittance_corridor',
    name: 'Cotizador Instantáneo de Remesas Cross-Border',
    category: 'TRADING',
    description:
      'Cotiza corredores COP/USD/EUR/CLP/BRL/PEN <-> VES con margen de mesa, IGTF y desglose WhatsApp listo para cliente.',
  },
  {
    id: 'scan_synthetic_stable_arbitrage',
    name: 'Escáner de Arbitraje Sintético Stablecoins',
    category: 'TRADING',
    description:
      'Detecta desvíos ejecutables entre curvas USDT/USDC/FDUSD y libros locales descontando swaps spot.',
  },
  {
    id: 'verify_trc20_usdt_tx',
    name: 'Verificación On-Chain USDT TRC-20 (TronGrid)',
    category: 'SEGURIDAD',
    description:
      'Valida en vivo confirmaciones, contrato oficial USDT TRC-20 y monto exacto en blockchain antes de liberar.',
  },
  {
    id: 'probe_ve_bank_portal_live',
    name: 'Sondeo HTTPS Anti-SSRF Banca Venezolana',
    category: 'RIESGO',
    description:
      'Verifica latencia y disponibilidad real de los 7 portales bancarios oficiales de Venezuela antes de abrir turno.',
  },
  {
    id: 'execute_desktop_rpa_reconciliation',
    name: 'Conciliador RPA Extractos <-> Libro Mayor',
    category: 'CONCILIACION',
    description:
      'Cruza extractos bancarios o SMS contra órdenes registradas para detectar abonos huérfanos o descuadres.',
  },
  {
    id: 'optimize_idle_capital_simple_earn',
    name: 'Optimizador Simple Earn Flexible (Tier-1)',
    category: 'FINANCE_360',
    description:
      'Calcula rendimiento de reservas USDT inactivas combinando tramos promocionales Tier-1 y liquidez inmediata D+0.',
  },
];

export const FINANCE_360_SPECIALIST_PRESETS: readonly CreateCustomAgentDto[] = [
  {
    id: 'finance-cfo',
    name: 'CFO Virtual & Tesorería 360',
    description:
      'Cruce de ingresos fijos, ventas Pyme, monitoreo de cuotas Cashea Niveles 1-6 a 14 días y proyección de runway anti-quiebre',
    systemPrompt:
      'Eres el CFO Virtual y Tesorero de Finanzas 360. Audita liquidez a 14 días, supervisa vencimientos Cashea y preserva la integridad contable de bóvedas y 3 gavetas.',
    modelProvider: 'gemini',
    modelName: 'gemini-3.8-flash',
    temperature: 0.1,
    isActive: true,
    executionMode: 'on_demand',
    skills: [
      'f360_get_treasury_summary',
      'f360_analyze_cashea_capacity',
      'f360_audit_overdue_and_runway',
      'gdrive_backup_receipt',
      'gsheets_sync_trade',
    ],
  },
  {
    id: 'quote-architect',
    name: 'Cotizador & Presupuestos 360',
    description:
      'Cotizaciones técnicas multi-industria con +10% de merma técnica, verificación de inventario y anticipo blindado',
    systemPrompt:
      'Eres el Arquitecto de Presupuestos 360. Verifica stock y gavetas antes de cotizar, aplica merma técnica y protege el anticipo del 100% de materiales.',
    modelProvider: 'gemini',
    modelName: 'gemini-3.8-flash',
    temperature: 0.1,
    isActive: true,
    executionMode: 'on_demand',
    skills: ['f360_generate_quote_estimate', 'f360_check_pyme_drawers_and_stock'],
  },
  {
    id: 'pyme-payroll-agent',
    name: 'Agente de Nómina y Gaveta 2',
    description:
      'Control de provisión de nómina operativa, gastos fijos de Gaveta 2 y alertas tempranas de liquidez quincenal',
    systemPrompt:
      'Eres el Agente de Nómina y Gaveta 2. Verifica fondos disponibles para nómina y vencimientos operativos próximos sin vulnerar la Gaveta 1 de proveedores.',
    modelProvider: 'gemini',
    modelName: 'gemini-3.8-flash',
    temperature: 0.1,
    isActive: true,
    executionMode: 'on_demand',
    skills: ['f360_check_pyme_drawers_and_stock', 'f360_audit_overdue_and_runway'],
  },
  {
    id: 'pyme-providers-agent',
    name: 'Agente de Proveedores CxP y Gaveta 1',
    description:
      'Seguimiento de cuentas por pagar a proveedores (CxP), reposición en Gaveta 1 y conciliación con tesorería',
    systemPrompt:
      'Eres el Agente de Proveedores CxP y Gaveta 1. Prioriza compromisos de reposición de mercancía y garantiza solvencia antes de autorizar desembolsos.',
    modelProvider: 'gemini',
    modelName: 'gemini-3.8-flash',
    temperature: 0.1,
    isActive: true,
    executionMode: 'on_demand',
    skills: ['f360_check_pyme_drawers_and_stock', 'f360_get_treasury_summary'],
  },
  {
    id: 'pyme-stock-agent',
    name: 'Agente de Inventario y Mercancía Fría',
    description:
      'Auditoría de rotación de inventario, detección de mercancía fría (> 45 días) y soporte de costos para presupuestos',
    systemPrompt:
      'Eres el Agente de Inventario y Mercancía Fría. Identifica SKUs inmovilizados por más de 45 días y suministra costos reales de reposición a cotizaciones.',
    modelProvider: 'gemini',
    modelName: 'gemini-3.8-flash',
    temperature: 0.1,
    isActive: true,
    executionMode: 'on_demand',
    skills: ['f360_check_pyme_drawers_and_stock', 'f360_generate_quote_estimate'],
  },
  {
    id: 'pyme-capex-agent',
    name: 'Agente de Utilidad, CAPEX y Cashea Aliado',
    description:
      'Simulación de margen neto real en Cashea Modo Aliado, punto de equilibrio de contrato y resguardo de Gaveta 3 (CAPEX)',
    systemPrompt:
      'Eres el Agente de Utilidad, CAPEX y Cashea Aliado. Evalúa márgenes descontando MDR, adelanto semanal y brecha de reposición cambiaria sin recargos al cliente.',
    modelProvider: 'gemini',
    modelName: 'gemini-3.8-flash',
    temperature: 0.1,
    isActive: true,
    executionMode: 'on_demand',
    skills: [
      'f360_simulate_cashea_ally_margin',
      'f360_check_pyme_drawers_and_stock',
      'f360_get_treasury_summary',
    ],
  },
];

@Injectable({
  providedIn: 'root',
})
export class AgentStudioService {
  private readonly toast = inject(ToastService);

  private readonly _agents = signal<CustomAgentDto[]>([]);
  private readonly _loading = signal<boolean>(false);
  private readonly _filterMode = signal<'all' | 'on_demand' | 'ambient_daemon'>('all');
  private readonly _filterDomain = signal<'all' | AgentDomainDto>('all');
  private readonly _searchQuery = signal<string>('');
  private readonly _runs = signal<AgentRunDto[]>([]);
  private readonly _fleetMetrics = signal<AgentFleetMetricsDto | null>(null);
  private readonly _daemonStatus = signal<DaemonSchedulerStatusDto | null>(null);
  private readonly _runningSandbox = signal<boolean>(false);
  private readonly _lastSandboxRun = signal<AgentRunDto | null>(null);

  readonly agents = computed(() => this._agents());
  readonly loading = computed(() => this._loading());
  readonly filterMode = computed(() => this._filterMode());
  readonly filterDomain = computed(() => this._filterDomain());
  readonly searchQuery = computed(() => this._searchQuery());
  readonly runs = computed(() => this._runs());
  readonly fleetMetrics = computed(() => this._fleetMetrics());
  readonly daemonStatus = computed(() => this._daemonStatus());
  readonly runningSandbox = computed(() => this._runningSandbox());
  readonly lastSandboxRun = computed(() => this._lastSandboxRun());

  readonly filteredAgents = computed(() => {
    let list = this._agents();
    const mode = this._filterMode();
    if (mode !== 'all') {
      list = list.filter((a) => a.executionMode === mode);
    }
    const domain = this._filterDomain();
    if (domain !== 'all') {
      list = list.filter((a) => (a.domain ?? 'P2P_DESK') === domain);
    }
    const query = this._searchQuery().trim().toLowerCase();
    if (query) {
      list = list.filter(
        (a) =>
          a.name.toLowerCase().includes(query) ||
          a.description.toLowerCase().includes(query) ||
          a.modelName.toLowerCase().includes(query) ||
          a.skills.some((s) => s.toLowerCase().includes(query)),
      );
    }
    return list;
  });

  readonly totalCount = computed(() => this._agents().length);
  readonly activeCount = computed(() => this._agents().filter((a) => a.isActive).length);
  readonly daemonsCount = computed(
    () => this._agents().filter((a) => a.executionMode === 'ambient_daemon').length,
  );

  constructor() {
    void this.loadAgents();
    void this.loadFleetTelemetry();
    if (typeof window !== 'undefined' && window.electron?.agents?.onRunEvent) {
      window.electron.agents.onRunEvent((event) => {
        if (event.status) {
          this._daemonStatus.set(event.status);
        }
        if (event.run) {
          this._runs.update((prev) => {
            const idx = prev.findIndex((r) => r.id === event.run!.id);
            if (idx >= 0) {
              const next = [...prev];
              next[idx] = event.run!;
              return next;
            }
            return [event.run!, ...prev].slice(0, 200);
          });
          if (event.type === 'run_completed') {
            void this.loadFleetTelemetry();
          }
        }
      });
    }
  }

  setFilterMode(mode: 'all' | 'on_demand' | 'ambient_daemon'): void {
    this._filterMode.set(mode);
  }

  setFilterDomain(domain: 'all' | AgentDomainDto): void {
    this._filterDomain.set(domain);
  }

  setSearchQuery(query: string): void {
    this._searchQuery.set(query);
  }

  async loadFleetTelemetry(filter?: AgentRunFilterDto): Promise<void> {
    if (typeof window === 'undefined' || !window.electron?.agents) return;
    const api = window.electron.agents;
    try {
      const [runs, metrics, daemonStatus] = await Promise.all([
        api.listRuns ? api.listRuns({ limit: 150, ...filter }) : Promise.resolve([]),
        api.getFleetMetrics ? api.getFleetMetrics() : Promise.resolve(null),
        api.getDaemonStatus ? api.getDaemonStatus() : Promise.resolve(null),
      ]);
      this._runs.set(runs);
      if (metrics) this._fleetMetrics.set(metrics);
      if (daemonStatus) this._daemonStatus.set(daemonStatus);
    } catch {
      // Telemetry refresh is best-effort
    }
  }

  async runSandbox(params: {
    agentId: string;
    prompt: string;
    overrideSystemPrompt?: string;
    overrideSkills?: string[];
    overrideModel?: string;
  }): Promise<AgentRunDto | null> {
    this._runningSandbox.set(true);
    try {
      if (typeof window !== 'undefined' && window.electron?.agents?.runSandbox) {
        const run = await window.electron.agents.runSandbox(params);
        this._lastSandboxRun.set(run);
        await this.loadFleetTelemetry();
        if (run.status === 'success') {
          this.toast.success(`Sandbox completado (${run.latencyMs} ms).`);
        } else if (run.status === 'blocked_killswitch' || run.status === 'blocked_budget') {
          this.toast.warn(run.errorMessage ?? `Ejecución bloqueada (${run.status}).`);
        } else {
          this.toast.error(run.errorMessage ?? 'Error durante ejecución en Sandbox.');
        }
        return run;
      }
      this.toast.warn('Sandbox en vivo requiere el runtime de escritorio Electron.');
      return null;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al ejecutar Sandbox';
      this.toast.error(msg);
      return null;
    } finally {
      this._runningSandbox.set(false);
    }
  }

  async runNow(agentId: string, promptOverride?: string): Promise<AgentRunDto | null> {
    try {
      if (typeof window !== 'undefined' && window.electron?.agents?.runNow) {
        const run = await window.electron.agents.runNow({ agentId, promptOverride });
        await this.loadFleetTelemetry();
        if (run.status === 'success') {
          this.toast.success(`Tick manual ejecutado (${run.latencyMs} ms).`);
        } else {
          this.toast.warn(run.errorMessage ?? `Estado de ejecución: ${run.status}`);
        }
        return run;
      }
      this.toast.warn('La ejecución manual requiere el runtime de escritorio Electron.');
      return null;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al ejecutar tick manual';
      this.toast.error(msg);
      return null;
    }
  }

  exportRunsCsv(runsList: AgentRunDto[] = this._runs()): string {
    const headers = [
      'id',
      'agent_id',
      'agent_name',
      'trigger_type',
      'status',
      'model_used',
      'tokens_in',
      'tokens_out',
      'cost_usd',
      'latency_ms',
      'tools_called',
      'started_at',
      'error_message',
    ];
    const escape = (v: unknown): string => {
      const s = String(v ?? '').replace(/"/g, '""');
      return `"${s}"`;
    };
    const rows = runsList.map((r) =>
      [
        r.id,
        r.agentId,
        r.agentName ?? r.agentId,
        r.triggerType,
        r.status,
        r.modelUsed,
        r.tokensIn,
        r.tokensOut,
        r.costUsd.toFixed(6),
        r.latencyMs,
        r.toolsCalled.map((t) => t.name).join('|'),
        new Date(r.startedAt).toISOString(),
        r.errorMessage ?? '',
      ]
        .map(escape)
        .join(','),
    );
    return [headers.join(','), ...rows].join('\n');
  }

  async loadAgents(): Promise<void> {
    this._loading.set(true);
    try {
      if (typeof window !== 'undefined' && window.electron?.agents) {
        const result = await window.electron.agents.list();
        this._agents.set(result);
      } else {
        // Fallback para navegador web sin runtime de Electron
        const stored = localStorage.getItem('p2p.custom_agents');
        if (stored) {
          try {
            this._agents.set(JSON.parse(stored));
          } catch {
            this._agents.set([]);
          }
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al cargar agentes';
      this.toast.error(`Fallo al leer Agent Studio: ${msg}`);
    } finally {
      this._loading.set(false);
    }
  }

  async createAgent(dto: CreateCustomAgentDto): Promise<CustomAgentDto | null> {
    this._loading.set(true);
    try {
      if (typeof window !== 'undefined' && window.electron?.agents) {
        const created = await window.electron.agents.create(dto);
        await this.loadAgents();
        this.toast.success(`Agente "${created.name}" creado con éxito.`);
        return created;
      } else {
        const now = Date.now();
        const created: CustomAgentDto = {
          id: dto.id ?? `agent-${now}`,
          name: dto.name,
          description: dto.description ?? '',
          systemPrompt: dto.systemPrompt,
          modelProvider: dto.modelProvider ?? 'gemini',
          modelName: dto.modelName ?? 'gemini-3.8-flash',
          temperature: dto.temperature ?? 0.1,
          isActive: dto.isActive !== false,
          executionMode: dto.executionMode ?? 'on_demand',
          scheduleIntervalSec: dto.scheduleIntervalSec,
          skills: dto.skills ?? [],
          createdAt: now,
          updatedAt: now,
        };
        const current = [...this._agents(), created];
        this._agents.set(current);
        localStorage.setItem('p2p.custom_agents', JSON.stringify(current));
        this.toast.success(`Agente "${created.name}" guardado localmente.`);
        return created;
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al crear agente';
      this.toast.error(msg);
      return null;
    } finally {
      this._loading.set(false);
    }
  }

  async updateAgent(id: string, dto: UpdateCustomAgentDto): Promise<CustomAgentDto | null> {
    this._loading.set(true);
    try {
      if (typeof window !== 'undefined' && window.electron?.agents) {
        const updated = await window.electron.agents.update(id, dto);
        await this.loadAgents();
        if (updated) {
          this.toast.info(`Agente "${updated.name}" actualizado.`);
        }
        return updated;
      } else {
        const current = this._agents().map((a) => {
          if (a.id === id) {
            return {
              ...a,
              ...dto,
              skills: dto.skills ?? a.skills,
              updatedAt: Date.now(),
            };
          }
          return a;
        });
        this._agents.set(current);
        localStorage.setItem('p2p.custom_agents', JSON.stringify(current));
        this.toast.info('Agente actualizado localmente.');
        return current.find((a) => a.id === id) ?? null;
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al actualizar agente';
      this.toast.error(msg);
      return null;
    } finally {
      this._loading.set(false);
    }
  }

  async toggleAgent(id: string, active?: boolean): Promise<void> {
    try {
      if (typeof window !== 'undefined' && window.electron?.agents) {
        await window.electron.agents.toggle(id, active);
        await this.loadAgents();
      } else {
        const current = this._agents().map((a) => {
          if (a.id === id) {
            const nextActive = active !== undefined ? active : !a.isActive;
            return { ...a, isActive: nextActive, updatedAt: Date.now() };
          }
          return a;
        });
        this._agents.set(current);
        localStorage.setItem('p2p.custom_agents', JSON.stringify(current));
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al cambiar estado';
      this.toast.error(msg);
    }
  }

  async deleteAgent(id: string): Promise<boolean> {
    this._loading.set(true);
    try {
      if (typeof window !== 'undefined' && window.electron?.agents) {
        const ok = await window.electron.agents.delete(id);
        await this.loadAgents();
        this.toast.warn('Agente eliminado del sistema.');
        return ok;
      } else {
        const current = this._agents().filter((a) => a.id !== id);
        this._agents.set(current);
        localStorage.setItem('p2p.custom_agents', JSON.stringify(current));
        this.toast.warn('Agente eliminado localmente.');
        return true;
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al eliminar agente';
      this.toast.error(msg);
      return false;
    } finally {
      this._loading.set(false);
    }
  }

  async seedArmSpecialistPresets(): Promise<number> {
    const presets: CreateCustomAgentDto[] = [
      {
        id: 'arm-router',
        name: 'Coordinador ARM (Router & Triage)',
        description: 'Clasificación de intención, sentimiento y handoff entre especialistas o control humano',
        systemPrompt:
          'Eres el Agente Coordinador (Router/Triage) de la plataforma ARM. Analiza intención y sentimiento y ejecuta route_conversation hacia SDR_QUALIFIER, QUOTER, SCHEDULER o HUMAN_TAKEOVER.',
        modelProvider: 'gemini',
        modelName: 'gemini-3.8-flash',
        temperature: 0.1,
        isActive: true,
        executionMode: 'on_demand',
        skills: ['route_conversation', 'search_lead_memories'],
      },
      {
        id: 'arm-sdr-qualifier',
        name: 'Agente SDR & Calificador BANT',
        description: 'Descubrimiento consultivo BANT, extracción silenciosa de perfil y avance Zero-Click en Kanban',
        systemPrompt:
          'Eres el Especialista SDR / Calificador BANT. Realiza máximo una pregunta abierta por turno, extrae BANT con update_lead_bant_and_profile y avanza el Kanban con transition_pipeline_stage.',
        modelProvider: 'gemini',
        modelName: 'gemini-3.8-flash',
        temperature: 0.3,
        isActive: true,
        executionMode: 'on_demand',
        skills: [
          'update_lead_bant_and_profile',
          'transition_pipeline_stage',
          'save_lead_memory_fact',
          'search_lead_memories',
          'route_conversation',
        ],
      },
      {
        id: 'arm-quoter',
        name: 'Agente Cotizador & Risk Gate HITL',
        description: 'Estructuración de propuestas formales con precios oficiales de catálogo y umbral de aprobación humana',
        systemPrompt:
          'Eres el Especialista Cotizador Comercial ARM. Consulta get_catalog_items y ejecuta create_or_submit_quote respetando estrictamente el Risk Gate Human-in-the-Loop.',
        modelProvider: 'gemini',
        modelName: 'gemini-3.8-flash',
        temperature: 0.0,
        isActive: true,
        executionMode: 'on_demand',
        skills: [
          'get_catalog_items',
          'create_or_submit_quote',
          'transition_pipeline_stage',
          'save_lead_memory_fact',
          'route_conversation',
        ],
      },
      {
        id: 'arm-scheduler',
        name: 'Agente Scheduler & Closer Briefing',
        description: 'Consulta de disponibilidad en zona horaria IANA del cliente, reserva de demo y briefing para el closer',
        systemPrompt:
          'Eres el Especialista de Agenda (Scheduler) ARM. Verifica horarios con check_calendar_slots y ejecuta book_appointment generando el briefing_for_human.',
        modelProvider: 'gemini',
        modelName: 'gemini-3.8-flash',
        temperature: 0.1,
        isActive: true,
        executionMode: 'on_demand',
        skills: ['check_calendar_slots', 'book_appointment', 'transition_pipeline_stage', 'route_conversation'],
      },
      {
        id: 'arm-followup-daemon',
        name: 'Daemon Anti-Ghosting & Reactivación HSM',
        description: 'Escaneo horario de prospectos inactivos (>24h/72h) y encolado de plantillas HSM contextuales',
        systemPrompt:
          'Eres el Agente FOLLOW_UP de Reactivación Proactiva ARM. Escanea prospectos estancados fuera de ventana de 24h y encola send_whatsapp_template en la bandeja de aprobación.',
        modelProvider: 'gemini',
        modelName: 'gemini-3.8-flash',
        temperature: 0.2,
        isActive: true,
        executionMode: 'ambient_daemon',
        scheduleIntervalSec: 3600,
        skills: ['send_whatsapp_template', 'search_lead_memories', 'save_lead_memory_fact'],
      },
    ];

    const existingIds = new Set(this._agents().map((a) => a.id));
    let added = 0;
    for (const preset of presets) {
      if (preset.id && !existingIds.has(preset.id)) {
        await this.createAgent(preset);
        added += 1;
      }
    }
    return added;
  }

  async seedFinance360SpecialistPresets(): Promise<number> {
    const existingIds = new Set(this._agents().map((a) => a.id));
    let added = 0;
    for (const preset of FINANCE_360_SPECIALIST_PRESETS) {
      if (preset.id && !existingIds.has(preset.id)) {
        await this.createAgent(preset);
        added += 1;
      }
    }
    return added;
  }
}
