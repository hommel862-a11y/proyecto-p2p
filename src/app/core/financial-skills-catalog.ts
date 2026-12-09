/**
 * Canonical Frontend Catalog of the 46 Modular Financial Agent Skills
 * synchronized 1:1 with `electron/main/skills/{macro,trading,risk,earn,operations,research}-skills.ts`.
 */

export type FinancialSkillFamilyId = 'macro' | 'trading' | 'risk' | 'earn' | 'operations' | 'research';

export interface FinancialSkillFamilyMeta {
  readonly id: FinancialSkillFamilyId;
  readonly label: string;
  readonly shortLabel: string;
  readonly icon: string;
  readonly expectedCount: number;
}

export interface FinancialSkillCatalogEntry {
  readonly id: string;
  readonly title: string;
  readonly family: FinancialSkillFamilyId;
  readonly badge: '@p2p/core' | 'MCP 72' | 'Earn Quant' | 'RPA & Ops' | 'Live Web';
  readonly description: string;
  readonly deskRoute: string;
  readonly deskLabel: string;
  readonly mcpToolName?: string;
  readonly copilotPrompt: string;
  readonly featuredInOverview: boolean;
}

export const FINANCIAL_SKILLS_TOTAL_COUNT = 46;

export const FINANCIAL_SKILL_FAMILIES: readonly FinancialSkillFamilyMeta[] = [
  { id: 'macro', label: 'Macro & BCV', shortLabel: 'Macro', icon: '🏛️', expectedCount: 4 },
  { id: 'trading', label: 'Trading & L2', shortLabel: 'Trading', icon: '⚡', expectedCount: 9 },
  { id: 'risk', label: 'Riesgo & Forense', shortLabel: 'Riesgo', icon: '🛡️', expectedCount: 10 },
  { id: 'earn', label: 'Earn & Yield', shortLabel: 'Earn', icon: '🏦', expectedCount: 10 },
  { id: 'operations', label: 'Operaciones & RPA', shortLabel: 'Operaciones', icon: '🤖', expectedCount: 12 },
  { id: 'research', label: 'Research Web', shortLabel: 'Research', icon: '🌐', expectedCount: 1 },
] as const;

export const INTEGRATED_FINANCIAL_SKILLS: readonly FinancialSkillCatalogEntry[] = [
  // ── MACRO & BCV (4) ───────────────────────────────────────────────
  {
    id: 'predict_bcv_market_intelligence',
    title: 'Brecha & Ciclo de Intervención BCV',
    family: 'macro',
    badge: 'MCP 72',
    description:
      'Calcula la brecha paralelo/BCV y evalúa el ciclo semanal de inyección cambiaria en banca nacional.',
    deskRoute: '/mesa-bcv',
    deskLabel: 'Mesa BCV',
    mcpToolName: 'predict_bcv_macro_regime',
    copilotPrompt:
      'Usa predict_bcv_market_intelligence con las tasas BCV y paralelo actuales y dime el régimen de inventario recomendado.',
    featuredInOverview: true,
  },
  {
    id: 'forecast_central_bank_liquidity_drain',
    title: 'Drenaje de Liquidez (SENIAT / BCV)',
    family: 'macro',
    badge: '@p2p/core',
    description:
      'Modela la presión de recaudación SENIAT y subastas BCV sobre la liquidez interbancaria y demanda USDT.',
    deskRoute: '/mesa-bcv',
    deskLabel: 'Mesa BCV',
    mcpToolName: 'evaluate_fx_desk_plan',
    copilotPrompt:
      'Ejecuta forecast_central_bank_liquidity_drain para hoy evaluando presión de liquidez en VES y asignación en Mesa BCV.',
    featuredInOverview: false,
  },
  {
    id: 'monitor_fiat_flight_and_dollarization_velocity',
    title: 'Velocidad de Huida Fiat (MV=PY)',
    family: 'macro',
    badge: '@p2p/core',
    description:
      'Estima la velocidad de rotación del bolívar y fija el tiempo máximo seguro de exposición sin cobertura.',
    deskRoute: '/finanzas-360',
    deskLabel: 'Finanzas 360',
    copilotPrompt:
      'Ejecuta monitor_fiat_flight_and_dollarization_velocity y recomiéndame ventana máxima de tenencia en VES.',
    featuredInOverview: false,
  },
  {
    id: 'simulate_game_theory_nash_repricing',
    title: 'Equilibrio de Nash Anti-Subcotización',
    family: 'macro',
    badge: 'MCP 72',
    description:
      'Modela respuestas de competidores Maker para cotizar en punta sin destruir el spread neto de la mesa.',
    deskRoute: '/spread',
    deskLabel: 'Spread L2',
    mcpToolName: 'evaluate_ad_repricing',
    copilotPrompt:
      'Aplica simulate_game_theory_nash_repricing sobre el libro L2 actual preservando spread mínimo de 0.50%.',
    featuredInOverview: false,
  },

  // ── TRADING & L2 (9) ──────────────────────────────────────────────
  {
    id: 'scan_triangular_arbitrage',
    title: 'Arbitraje Triangular 3-Piernas',
    family: 'trading',
    badge: '@p2p/core',
    description:
      'Escanea rutas multidivisa de 3 piernas deduciendo comisiones de exchange y fricción bancaria neta.',
    deskRoute: '/triangulation',
    deskLabel: 'Triangulación 3X',
    copilotPrompt:
      'Ejecuta scan_triangular_arbitrage para detectar la ruta multidivisa más rentable desde USDT hoy.',
    featuredInOverview: true,
  },
  {
    id: 'simulate_trade_impact',
    title: 'Impacto VWAP & Deslizamiento L2',
    family: 'trading',
    badge: 'MCP 72',
    description:
      'Simula llenado real de órdenes en profundidad Binance L2 o impacto contra el cupo operativo diario.',
    deskRoute: '/radar',
    deskLabel: 'Radar L2',
    mcpToolName: 'simulate_trade_impact',
    copilotPrompt:
      'Simula con simulate_trade_impact una orden de 500 USDT evaluando deslizamiento VWAP y límite diario.',
    featuredInOverview: false,
  },
  {
    id: 'calculate_optimal_spread_avellaneda',
    title: 'Modelo Avellaneda-Stoikov Maker',
    family: 'trading',
    badge: '@p2p/core',
    description:
      'Calcula precio de reserva óptimo y cotizaciones Bid/Ask dinámicas según desvío de inventario y volatilidad.',
    deskRoute: '/spread',
    deskLabel: 'Spread L2',
    mcpToolName: 'calculate_spread',
    copilotPrompt:
      'Calcula con calculate_optimal_spread_avellaneda el precio de reserva ideal dado nuestro inventario FIFO abierto.',
    featuredInOverview: false,
  },
  {
    id: 'estimate_adverse_selection_vpin',
    title: 'Toxicidad de Flujo VPIN',
    family: 'trading',
    badge: '@p2p/core',
    description:
      'Mide probabilidad de flujo informado adverso para ensanchar spread o pausar anuncios en shocks bruscos.',
    deskRoute: '/radar',
    deskLabel: 'Radar L2',
    mcpToolName: 'analyze_orderbook_pressure',
    copilotPrompt:
      'Evalúa estimate_adverse_selection_vpin y analítica de presión del libro para ajustar protección de margen.',
    featuredInOverview: false,
  },
  {
    id: 'compute_optimal_order_slicing_twap_vwap',
    title: 'Fragmentación Institucional TWAP/VWAP',
    family: 'trading',
    badge: '@p2p/core',
    description:
      'Divide bloques grandes en micro-lotes calibrados al volumen horario para evitar impacto adverso y pitufeo.',
    deskRoute: '/radar',
    deskLabel: 'Radar L2',
    copilotPrompt:
      'Usa compute_optimal_order_slicing_twap_vwap para planificar ejecución escalonada de un bloque de 2,500 USDT.',
    featuredInOverview: false,
  },
  {
    id: 'calculate_maker_fill_probability_markov',
    title: 'Probabilidad de Llenado Markov',
    family: 'trading',
    badge: '@p2p/core',
    description:
      'Estima tiempo esperado de llenado en cola Maker según profundidad por delante y velocidad de absorción.',
    deskRoute: '/spread',
    deskLabel: 'Spread L2',
    mcpToolName: 'audit_ad_competitiveness',
    copilotPrompt:
      'Calcula con calculate_maker_fill_probability_markov nuestra probabilidad de llenado en el Top-3 en 15 minutos.',
    featuredInOverview: false,
  },
  {
    id: 'analyze_fx_corridor_efficiency',
    title: 'Ranking de Corredores Internacionales FX',
    family: 'trading',
    badge: '@p2p/core',
    description:
      'Compara y ordena corredores internacionales por retorno neto y latencia bancaria de liquidación.',
    deskRoute: '/remittances',
    deskLabel: 'Remesas',
    copilotPrompt:
      'Analiza analyze_fx_corridor_efficiency para comparar los corredores USD, COP y EUR hacia VES.',
    featuredInOverview: false,
  },
  {
    id: 'calculate_cross_exchange_basis_spread',
    title: 'Arbitraje Espacial Multi-Exchange',
    family: 'trading',
    badge: 'MCP 72',
    description:
      'Detecta base neta ejecutable entre Binance, Bybit y El Dorado tras descontar transferencia interna.',
    deskRoute: '/triangulation',
    deskLabel: 'Triangulación 3X',
    mcpToolName: 'fetch_cross_exchange_spread',
    copilotPrompt:
      'Consulta calculate_cross_exchange_basis_spread comparando cotizaciones activas entre Binance, Bybit y El Dorado.',
    featuredInOverview: false,
  },
  {
    id: 'quote_instant_remittance_corridor',
    title: 'Cotizador Comercial de Remesas (IGTF)',
    family: 'trading',
    badge: 'MCP 72',
    description:
      'Calcula cotización determinística COP/USD/EUR/CLP/BRL/PEN ↔ VES con margen de mesa, fricción e IGTF.',
    deskRoute: '/remittances',
    deskLabel: 'Remesas',
    mcpToolName: 'route_fintech_payroll_settlement',
    copilotPrompt:
      'Usa quote_instant_remittance_corridor para cotizar una remesa con margen comercial e impacto bancario exacto.',
    featuredInOverview: true,
  },

  // ── RIESGO & FORENSE (10) ─────────────────────────────────────────
  {
    id: 'audit_and_risk_analytics',
    title: 'Auditoría Forense & Regla de Oro',
    family: 'risk',
    badge: 'MCP 72',
    description:
      'Audita disciplina operativa, cumplimiento de Regla de Oro (≥ 0.50%), detección de tilt y franjas de riesgo.',
    deskRoute: '/compliance-cockpit',
    deskLabel: 'Compliance',
    mcpToolName: 'audit_and_risk_analytics',
    copilotPrompt:
      'Ejecuta audit_and_risk_analytics sobre nuestras operaciones recientes y resume cumplimiento de Regla de Oro.',
    featuredInOverview: true,
  },
  {
    id: 'evaluate_golden_spread',
    title: 'Validador Regla de Oro (≥ 0.50%)',
    family: 'risk',
    badge: '@p2p/core',
    description:
      'Dictamina al instante si un spread neto propuesto supera el piso mínimo institucional tras comisiones.',
    deskRoute: '/risk',
    deskLabel: 'Reglas Riesgo',
    mcpToolName: 'evaluate_trade_risk',
    copilotPrompt:
      'Valida con evaluate_golden_spread si el spread neto actual justifica abrir rotación de inventario.',
    featuredInOverview: false,
  },
  {
    id: 'evaluate_delta_neutral_hedge',
    title: 'Cobertura Delta-Neutral en VES',
    family: 'risk',
    badge: 'MCP 72',
    description:
      'Mide exposición abierta en bolívares y propone tamaño de cobertura sintética 1x Short antes de devaluación.',
    deskRoute: '/compliance-cockpit',
    deskLabel: 'Compliance',
    mcpToolName: 'calculate_delta_neutral_hedge',
    copilotPrompt:
      'Evalúa evaluate_delta_neutral_hedge según nuestro saldo actual en bancos VES para cubrir riesgo nocturno.',
    featuredInOverview: false,
  },
  {
    id: 'forecast_market_volatility_2h',
    title: 'Pronóstico de Volatilidad a 2 Horas',
    family: 'risk',
    badge: 'MCP 72',
    description:
      'Proyecta expansión o compresión de spread en la ventana de 2 horas según brecha BCV y presión L2.',
    deskRoute: '/radar',
    deskLabel: 'Radar L2',
    mcpToolName: 'forecast_volatility_window',
    copilotPrompt:
      'Ejecuta forecast_market_volatility_2h y dime qué markup de seguridad aplicar en las próximas 2 horas.',
    featuredInOverview: false,
  },
  {
    id: 'audit_zk_mesh_threat',
    title: 'Escudo ZK-Mesh Antifraude',
    family: 'risk',
    badge: 'MCP 72',
    description:
      'Hashea identificadores sensibles (cédula, teléfono, cuenta) mediante hashing ciego antes de validar amenazas.',
    deskRoute: '/log',
    deskLabel: 'Operaciones',
    mcpToolName: 'consult_zk_market_mesh',
    copilotPrompt:
      'Verifica con audit_zk_mesh_threat la reputación ciego-hasheada de una contraparte antes de liberar fondos.',
    featuredInOverview: false,
  },
  {
    id: 'calculate_convexity_and_gamma_risk',
    title: 'Riesgo de Convexidad & Gamma Cambiario',
    family: 'risk',
    badge: 'MCP 72',
    description:
      'Cuantifica pérdida patrimonial acelerada ante saltos no lineales de tasa paralela sobre saldos fiat ociosos.',
    deskRoute: '/finanzas-360',
    deskLabel: 'Finanzas 360',
    mcpToolName: 'stress_test_portfolio',
    copilotPrompt:
      'Calcula con calculate_convexity_and_gamma_risk el impacto de un salto del 10% en la tasa sobre caja en VES.',
    featuredInOverview: false,
  },
  {
    id: 'model_perpetual_funding_arbitrage',
    title: 'Cash-and-Carry Funding Perpetuo',
    family: 'risk',
    badge: '@p2p/core',
    description:
      'Modela carry neto de tasas de financiamiento cada 8h en derivados perpetuos para subsidiar tesorería cubierta.',
    deskRoute: '/growth-projector',
    deskLabel: 'Proyector',
    copilotPrompt:
      'Simula model_perpetual_funding_arbitrage para evaluar rendimiento anualizado con posición delta-neutral.',
    featuredInOverview: false,
  },
  {
    id: 'optimize_capital_allocation_kelly',
    title: 'Dimensionamiento Fraccional de Kelly',
    family: 'risk',
    badge: 'MCP 72',
    description:
      'Calcula tamaño óptimo de ticket y distribución bancaria usando win rate histórico y ratio ganancia/pérdida.',
    deskRoute: '/risk',
    deskLabel: 'Reglas Riesgo',
    mcpToolName: 'rebalance_capital_allocation',
    copilotPrompt:
      'Aplica optimize_capital_allocation_kelly con nuestras estadísticas FIFO para dimensionar el ticket óptimo.',
    featuredInOverview: false,
  },
  {
    id: 'check_bank_operational_status',
    title: 'Estado Operativo de Banca Nacional',
    family: 'risk',
    badge: 'MCP 72',
    description:
      'Verifica conectividad y estado de plataformas bancarias venezolanas y emite alertas preventivas de pausa.',
    deskRoute: '/mesa-bcv',
    deskLabel: 'Mesa BCV',
    mcpToolName: 'check_bank_operational_status',
    copilotPrompt:
      'Consulta check_bank_operational_status para detectar degradación en Banesco, Mercantil, BDV o Pago Móvil.',
    featuredInOverview: false,
  },
  {
    id: 'check_counterparty_blacklist',
    title: 'Lista Negra Local SQLite & Triangulación',
    family: 'risk',
    badge: 'MCP 72',
    description:
      'Cruza cédula, teléfono, cuenta bancaria o alias contra registros locales de triangulación y contracargos.',
    deskRoute: '/log',
    deskLabel: 'Operaciones',
    mcpToolName: 'check_counterparty_blacklist',
    copilotPrompt:
      'Audita check_counterparty_blacklist con la cédula o alias de una contraparte para veto preventivo.',
    featuredInOverview: false,
  },

  // ── EARN & YIELD (10) ─────────────────────────────────────────────
  {
    id: 'optimize_idle_capital_simple_earn',
    title: 'Simple Earn Flexible por Tramos',
    family: 'earn',
    badge: 'Earn Quant',
    description:
      'Optimiza rendimiento de USDT inactivos combinando tramo promocional Tier-1 y tasa base sin perder disponibilidad.',
    deskRoute: '/growth-projector',
    deskLabel: 'Proyector',
    mcpToolName: 'optimize_treasury_idle_yield',
    copilotPrompt:
      'Ejecuta optimize_idle_capital_simple_earn sobre nuestro inventario USDT sin rotación inmediata.',
    featuredInOverview: true,
  },
  {
    id: 'evaluate_dual_investment_p2p_exit',
    title: 'Dual Investment Sell High Estructurado',
    family: 'earn',
    badge: 'Earn Quant',
    description:
      'Evalúa colocación Sell High con strike por encima de spot para capturar APR mientras espera salida objetivo.',
    deskRoute: '/growth-projector',
    deskLabel: 'Proyector',
    copilotPrompt:
      'Analiza evaluate_dual_investment_p2p_exit para fijar salida estructurada sobre USDT con strike objetivo.',
    featuredInOverview: false,
  },
  {
    id: 'calculate_usdt_fdusd_yield_arbitrage',
    title: 'Arbitraje de Carry USDT ↔ FDUSD',
    family: 'earn',
    badge: 'Earn Quant',
    description:
      'Determina breakeven y diferencial de APR entre saldos flexibles USDT y FDUSD descontando costo de conversión.',
    deskRoute: '/finanzas-360',
    deskLabel: 'Finanzas 360',
    copilotPrompt:
      'Calcula calculate_usdt_fdusd_yield_arbitrage para comparar rentabilidad neta USDT vs FDUSD en Binance Earn.',
    featuredInOverview: false,
  },
  {
    id: 'model_launchpool_capital_parking',
    title: 'Parking Táctico de Capital en Launchpool',
    family: 'earn',
    badge: 'Earn Quant',
    description:
      'Proyecta APY implícito al estacionar reservas en Launchpool durante horas muertas frente a Simple Earn.',
    deskRoute: '/growth-projector',
    deskLabel: 'Proyector',
    copilotPrompt:
      'Modela con model_launchpool_capital_parking el rendimiento esperado durante una pausa nocturna de la mesa.',
    featuredInOverview: false,
  },
  {
    id: 'optimize_locked_vs_flexible_liquidity_ladder',
    title: 'Escalera de Liquidez Flexible vs Locked',
    family: 'earn',
    badge: 'Earn Quant',
    description:
      'Divide capital operativo entre tramo D+0 para absorber picos P2P y tramos locked 30d/60d de mayor APR.',
    deskRoute: '/finanzas-360',
    deskLabel: 'Finanzas 360',
    copilotPrompt:
      'Construye con optimize_locked_vs_flexible_liquidity_ladder una escalera D+0 y 30d sin estrangular rotación.',
    featuredInOverview: false,
  },
  {
    id: 'calculate_earn_yield_vs_p2p_hurdle_rate',
    title: 'Tasa de Corte P2P vs Yield Libre de Riesgo',
    family: 'earn',
    badge: 'Earn Quant',
    description:
      'Compara rentabilidad horaria real del ciclo P2P frente al rendimiento pasivo para evitar sobre-operar en spreads bajos.',
    deskRoute: '/income',
    deskLabel: 'Calculadora',
    copilotPrompt:
      'Evalúa calculate_earn_yield_vs_p2p_hurdle_rate para verificar si el spread actual bate la tasa de corte pasiva.',
    featuredInOverview: false,
  },
  {
    id: 'model_bnb_vault_yield_stacking',
    title: 'Yield Stacking Multicapa BNB Vault',
    family: 'earn',
    badge: 'Earn Quant',
    description:
      'Agrega APR base flexible, recompensas Launchpool concurrentes y proyecciones de HODLer Airdrops.',
    deskRoute: '/growth-projector',
    deskLabel: 'Proyector',
    copilotPrompt:
      'Simula model_bnb_vault_yield_stacking evaluando acumulación multicapa en BNB Vault.',
    featuredInOverview: false,
  },
  {
    id: 'forecast_flexible_earn_tier_saturation',
    title: 'Saturación de Tramos por Subcuentas',
    family: 'earn',
    badge: 'Earn Quant',
    description:
      'Detecta degradación del APR al exceder topes promocionales Tier-1 y recomienda dispersión eficiente.',
    deskRoute: '/finanzas-360',
    deskLabel: 'Finanzas 360',
    copilotPrompt:
      'Usa forecast_flexible_earn_tier_saturation para detectar si debemos dispersar USDT ociosos por subcuentas.',
    featuredInOverview: false,
  },
  {
    id: 'calculate_auto_invest_dca_spread_funnel',
    title: 'Embudo Auto-Invest DCA desde Ganancias P2P',
    family: 'earn',
    badge: 'Earn Quant',
    description:
      'Canaliza porcentaje fijo de utilidad neta hacia acumulación BTC/ETH/BNB/SOL sin descapitalizar caja.',
    deskRoute: '/growth-projector',
    deskLabel: 'Proyector',
    copilotPrompt:
      'Diseña con calculate_auto_invest_dca_spread_funnel una regla DCA alimentada solo por excedente neto P2P.',
    featuredInOverview: false,
  },
  {
    id: 'simulate_earn_instant_redemption_latency',
    title: 'Simulador Cuota de Rescate Instantáneo',
    family: 'earn',
    badge: 'Earn Quant',
    description:
      'Valida cuota diaria restante de rescate D+0 antes de comprometer fondos en órdenes P2P urgentes.',
    deskRoute: '/log',
    deskLabel: 'Operaciones',
    copilotPrompt:
      'Verifica simulate_earn_instant_redemption_latency antes de liberar un ticket mayor al límite de rescate D+0.',
    featuredInOverview: false,
  },

  // ── OPERACIONES & RPA (12) ────────────────────────────────────────
  {
    id: 'generate_dispute_dossier',
    title: 'Expediente Arbitral de Disputa P2P',
    family: 'operations',
    badge: 'MCP 72',
    description:
      'Compila dossier bilingüe (ES/EN) con pruebas bancarias y discrepancias de titularidad para apelación Binance.',
    deskRoute: '/log',
    deskLabel: 'Operaciones',
    mcpToolName: 'compile_dispute_dossier',
    copilotPrompt:
      'Genera un expediente con generate_dispute_dossier detallando pago de tercero o discrepancia de monto.',
    featuredInOverview: false,
  },
  {
    id: 'audit_payment_proof_ocr',
    title: 'Auditoría OCR de Comprobantes Bancarios',
    family: 'operations',
    badge: 'MCP 72',
    description:
      'Valida texto OCR de capturas frente a monto esperado, referencia única y titular verificable en libro mayor.',
    deskRoute: '/receipts',
    deskLabel: 'OCR Recibos',
    mcpToolName: 'audit_payment_proof_ocr',
    copilotPrompt:
      'Audita un comprobante con audit_payment_proof_ocr antes de marcar la operación sin errores.',
    featuredInOverview: false,
  },
  {
    id: 'qualify_direct_lead_and_close',
    title: 'Calificación & Cierre Directo Omnicanal',
    family: 'operations',
    badge: 'MCP 72',
    description:
      'Evalúa prospectos WhatsApp/Telegram por volumen, KYC y objeciones devolviendo cotización de mesa.',
    deskRoute: '/agencia-360',
    deskLabel: 'Agencia 360',
    mcpToolName: 'process_concierge_inquiry',
    copilotPrompt:
      'Califica con qualify_direct_lead_and_close un lead entrante y prepara cotización personalizada de mesa.',
    featuredInOverview: false,
  },
  {
    id: 'generate_social_traffic_funnel',
    title: 'Embudo Educativo de Adquisición Orgánica',
    family: 'operations',
    badge: 'RPA & Ops',
    description:
      'Estructura guiones de prevención antifraude e inflación para dirigir liquidez minorista hacia canales seguros.',
    deskRoute: '/agencia-360',
    deskLabel: 'Agencia 360',
    copilotPrompt:
      'Genera con generate_social_traffic_funnel material educativo de prevención de triangulación para clientes.',
    featuredInOverview: false,
  },
  {
    id: 'benchmark_competitor_market_intelligence',
    title: 'Benchmarking Competitivo en Punta',
    family: 'operations',
    badge: 'MCP 72',
    description:
      'Compara anuncios activos, límites fiat y rieles de competidores para detectar nichos de margen subatendidos.',
    deskRoute: '/spread',
    deskLabel: 'Spread L2',
    mcpToolName: 'recommend_competitive_pricing',
    copilotPrompt:
      'Ejecuta benchmark_competitor_market_intelligence sobre los anuncios top de Binance P2P y sugiere mejora de spread.',
    featuredInOverview: false,
  },
  {
    id: 'orchestrate_workspace_sync',
    title: 'Orquestador Webhooks Workspace (SOP)',
    family: 'operations',
    badge: 'RPA & Ops',
    description:
      'Normaliza incidentes operativos, disputas y bloqueos bancarios para despacho estructurado a Notion/ClickUp/Trello.',
    deskRoute: '/mcp',
    deskLabel: 'Centro MCP',
    copilotPrompt:
      'Prepara una carga con orchestrate_workspace_sync para escalar una incidencia bancaria de alta prioridad.',
    featuredInOverview: false,
  },
  {
    id: 'execute_desktop_rpa_reconciliation',
    title: 'Conciliador RPA Extracto ↔ Libro Mayor',
    family: 'operations',
    badge: 'RPA & Ops',
    description:
      'Cruza líneas de extractos o SMS bancarios contra órdenes registradas detectando huérfanos y descuadres al instante.',
    deskRoute: '/log',
    deskLabel: 'Operaciones',
    copilotPrompt:
      'Usa execute_desktop_rpa_reconciliation para cruzar extractos bancarios pendientes contra el Registro de Operaciones.',
    featuredInOverview: true,
  },
  {
    id: 'monitor_service_health_and_fallback',
    title: 'Centinela de Salud IPC, DB & Sockets',
    family: 'operations',
    badge: 'RPA & Ops',
    description:
      'Evalúa latencia de WebSocket, SQLite y APIs bancarias recomendando degradación segura antes de operar a ciegas.',
    deskRoute: '/mcp',
    deskLabel: 'Centro MCP',
    mcpToolName: 'sqlite_audit_summary',
    copilotPrompt:
      'Ejecuta monitor_service_health_and_fallback con nuestra telemetría actual para validar estabilidad operativa.',
    featuredInOverview: false,
  },
  {
    id: 'triage_incident_and_escalate',
    title: 'Triage P1–P4 de Crisis Bancarias',
    family: 'operations',
    badge: 'RPA & Ops',
    description:
      'Clasifica incidentes de retención de fondos, pagos de terceros o descuadres parciales con SLA de contención.',
    deskRoute: '/compliance-cockpit',
    deskLabel: 'Compliance',
    copilotPrompt:
      'Aplica triage_incident_and_escalate ante una transferencia retenida y dime protocolo inmediato de contención.',
    featuredInOverview: false,
  },
  {
    id: 'audit_sop_compliance_enforcement',
    title: 'Auditor de Cumplimiento SOP en Vivo',
    family: 'operations',
    badge: 'RPA & Ops',
    description:
      'Verifica en cada orden coincidencia de titular, disponibilidad de saldo real y SLA de respuesta antes de liberar.',
    deskRoute: '/log',
    deskLabel: 'Operaciones',
    copilotPrompt:
      'Audita audit_sop_compliance_enforcement sobre el último borrador en /log para garantizar cero errores.',
    featuredInOverview: false,
  },
  {
    id: 'sync_google_sheets_live_ledger',
    title: 'Formateador Contable Google Sheets FIFO',
    family: 'operations',
    badge: 'MCP 72',
    description:
      'Estandariza columnas de tasa pactada, comisiones bancarias, cripto neto y spread para conciliación en la nube.',
    deskRoute: '/log',
    deskLabel: 'Operaciones',
    mcpToolName: 'gsheets_sync_trade',
    copilotPrompt:
      'Prepara con sync_google_sheets_live_ledger el último ciclo FIFO cerrado para reporte contable.',
    featuredInOverview: false,
  },
  {
    id: 'forecast_cash_flow_and_reconciliation',
    title: 'Flujo de Caja Fiat/Cripto & Runway Operativo',
    family: 'operations',
    badge: 'MCP 72',
    description:
      'Detecta descalces entre saldo bancario VES y bóvedas cripto proyectando días de capital de trabajo.',
    deskRoute: '/finanzas-360',
    deskLabel: 'Finanzas 360',
    mcpToolName: 'f360_audit_overdue_and_runway',
    copilotPrompt:
      'Calcula con forecast_cash_flow_and_reconciliation nuestro runway operativo actual y posibles descalces.',
    featuredInOverview: false,
  },

  // ── RESEARCH WEB (1) ──────────────────────────────────────────────
  {
    id: 'search_google_live',
    title: 'Investigación Regulatoria & Búsqueda en Vivo',
    family: 'research',
    badge: 'Live Web',
    description:
      'Consulta en tiempo real normativas SUDEBAN, circulares BCV, topes de Pago Móvil y avisos de mercado con citas.',
    deskRoute: '/copilot',
    deskLabel: 'Copiloto IA',
    copilotPrompt:
      'Usa search_google_live para consultar los límites vigentes de Pago Móvil interbancario en Banesco y Mercantil.',
    featuredInOverview: false,
  },
] as const;

export function getSkillsCountByFamily(): Record<FinancialSkillFamilyId, number> {
  const counts: Record<FinancialSkillFamilyId, number> = {
    macro: 0,
    trading: 0,
    risk: 0,
    earn: 0,
    operations: 0,
    research: 0,
  };
  for (const skill of INTEGRATED_FINANCIAL_SKILLS) {
    counts[skill.family] += 1;
  }
  return counts;
}
