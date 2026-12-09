export type GuideTab =
  | 'intro'
  | 'tools'
  | 'stats'
  | 'sandboxes'
  | 'mcp'
  | 'swarm'
  | 'security'
  | 'workflow'
  | 'terms';

export type ModuleTier = 'execution' | 'quoting' | 'treasury' | 'ai';
export type MobileSupportLevel = 'portrait-native' | 'responsive' | 'desktop-only';
export type GlassAdoptionStatus = '4-theme-glass' | 'custom-styles';

export interface DeskModuleGuide {
  id: string;
  name: string;
  route: string;
  icon: string;
  category: string;
  tier: ModuleTier;
  role: 'operations' | 'banking' | 'crm' | 'finance' | 'mcp';
  mobileSupport: MobileSupportLevel;
  glassStatus: GlassAdoptionStatus;
  badge?: string;
  tagline: string;
  whyItMatters: string;
  stepByStep: string[];
  keyInputs: string[];
  keyOutputs: string[];
  commonMistakes: string;
  proTip: string;
}

export interface ArchitectureLayer {
  id: string;
  step: string;
  name: string;
  tech: string;
  badge: string;
  summary: string;
  tone: 'gold' | 'emerald' | 'violet' | 'danger';
}

export interface ProjectMetricRow {
  area: string;
  metric: string;
  verifiedCount: string;
  notes: string;
}

export interface TechStackRow {
  layer: string;
  technology: string;
  version: string;
  responsibility: string;
}

export interface PlatformCapabilityRow {
  capability: string;
  webPwa: string;
  electronDesktop: string;
  androidCapacitor: string;
  headlessDaemons: string;
}

export interface ThemeSpecRow {
  id: 'dark' | 'apple-dark' | 'neon-pink' | 'light';
  label: string;
  basePalette: string;
  accentPalette: string;
  useCase: string;
}

export interface McpToolGuide {
  name: string;
  description: string;
  params: string;
  returns: string;
  useCase: string;
}

export interface McpServerGuide {
  id: string;
  name: string;
  category: string;
  icon: string;
  runtimeScope: 'all' | 'desktop-server';
  purpose: string;
  howItWorks: string;
  tools: McpToolGuide[];
}

export interface ExternalConnectorGuide {
  id: string;
  name: string;
  priority: 'P0' | 'P1' | 'P2';
  transport: string;
  scope: string;
  purpose: string;
  tools: string[];
}

export interface SwarmAgentGuide {
  id: string;
  theme: string;
  avatar: string;
  roleBadge: string;
  name: string;
  quote: string;
  summary: string;
  skills: { serverId: string; detail: string }[];
}

export interface LlmProviderGuide {
  id: string;
  name: string;
  models: string;
  mode: string;
  strength: string;
}

export interface InteractiveHelpScenario {
  id: string;
  question: string;
  icon: string;
  toolRoute: string;
  toolName: string;
  mcpServer: string;
  mcpTool: string;
  solution: string;
  steps: string[];
}

export interface SopStepItem {
  id: string;
  stepNum: number;
  title: string;
  route: string;
  routeLabel: string;
  summary: string;
  verification: string;
}

export interface HotkeySpec {
  id: string;
  combo: string;
  keys: string[];
  description: string;
  scope: string;
}

export interface MobileFeatureItem {
  title: string;
  badge: string;
  description: string;
}

export const GUIDE_ROLE_OPTIONS = [
  { id: 'all', label: 'Todos', icon: '🌐' },
  { id: 'operations', label: 'Operativa Diaria P2P', icon: '⚡' },
  { id: 'banking', label: 'Bancos & Anti-Estafa', icon: '🛡️' },
  { id: 'crm', label: 'CRM, WhatsApp & Remesas', icon: '💬' },
  { id: 'finance', label: 'Finanzas 360 & Pyme', icon: '🏛️' },
  { id: 'mcp', label: 'IA, MCP & Agencia', icon: '🤖' },
] as const;

export const GUIDE_TIER_OPTIONS: readonly { id: 'all' | ModuleTier; label: string }[] = [
  { id: 'all', label: 'Todos (18)' },
  { id: 'execution', label: 'Mesa de Ejecución (7)' },
  { id: 'quoting', label: 'Cotización (4)' },
  { id: 'treasury', label: 'Auditoría & Tesorería (4)' },
  { id: 'ai', label: 'Núcleo IA & MCP (3)' },
];

export const ARCHITECTURE_LAYERS: readonly ArchitectureLayer[] = [
  {
    id: 'ui',
    step: 'Capa 01',
    name: 'Interfaz Angular 22 & PWA',
    tech: 'Signals · Standalone · 4 Temas Spatial Liquid Glass',
    badge: '19 Rutas / 4 Portrait Móviles',
    summary:
      'Shell reactivo sin Zone bloat, barra lateral en 3 niveles, paleta Ctrl+K, HUD lateral para Binance y 4 vistas móviles verticales.',
    tone: 'gold',
  },
  {
    id: 'core',
    step: 'Capa 02',
    name: 'Motor Cuantitativo @p2p/core',
    tech: '92 Módulos Deterministas · 95 Suites Vitest',
    badge: 'Cálculo Puro Reproducible',
    summary:
      'Lógica financiera sin estado externo: spread neto, VWAP L2, solver multiplicativo, FIFO contable, IGTF 3%, Cashea, triangulación 3X y reglas SUDEBAN.',
    tone: 'emerald',
  },
  {
    id: 'orchestration',
    step: 'Capa 03',
    name: 'Ecosistema MCP & Enjambre IA',
    tech: '14 Dominios / 72 Tools · ai-core SSE · 8 LLMs',
    badge: 'Human-in-the-Loop',
    summary:
      'Servidor MCP local/federado + 8 presets externos (CCXT, CoinGecko, FRED, Docling, DuckDB, Python WASM, Engram, Playwright) y consenso multi-agente.',
    tone: 'violet',
  },
  {
    id: 'vault',
    step: 'Capa 04',
    name: 'Persistencia & Runtime Soberano',
    tech: 'Electron 44 (SQLite WAL + DPAPI) · Android 8.5 · Daemons',
    badge: 'Local-First + Puentes Opt-In',
    summary:
      'Datos residentes en IndexedDB/localStorage o SQLite WAL local con secretos cifrados por DPAPI. Puentes opcionales para Binance SAPI, IMAP VE, Drive, Telegram y WhatsApp.',
    tone: 'danger',
  },
];

export const PROJECT_METRICS_TABLE: readonly ProjectMetricRow[] = [
  {
    area: 'Rutas & Vistas Angular',
    metric: '19 rutas lazy-loaded (18 módulos operativos + Guía)',
    verifiedCount: '19 rutas / 165 TS app',
    notes: 'Incluye 4 vistas móviles portrait nativas, Guía móvil desbloqueada y 5 rutas exclusivas de escritorio.',
  },
  {
    area: 'Librería Cuantitativa (@p2p/core)',
    metric: 'Motores puros de cálculo, riesgo, FIFO y cumplimiento',
    verifiedCount: '92 módulos / 95 specs',
    notes: 'Espejados hacia Electron vendor con verificación automática check:vendor.',
  },
  {
    area: 'Servidores & Herramientas MCP',
    metric: 'Catálogo maestro unificado entre @p2p/mcp-server y frontend',
    verifiedCount: '14 dominios / 72 tools',
    notes: 'Catálogo web fallback sincronizado 1:1 (14 servidores / 72 tools únicos) con ejecución nativa completa en Electron.',
  },
  {
    area: 'Skills Financieros de Agentes',
    metric: 'Catálogo modular unificado (Electron, Dashboard & Agent Studio)',
    verifiedCount: '46 skills / 6 familias',
    notes: 'Macro (4), Trading (9), Riesgo (10), Earn (10), Operaciones (12) y Research (1) con diagnóstico MCP en 1 clic.',
  },
  {
    area: 'Servicios Angular & Modales Globales',
    metric: 'Servicios core + HUDs (Voz, APIs, Hotkeys, Paleta, Tour)',
    verifiedCount: '48 services / 8 overlays',
    notes: 'Dictado universal por voz, detección de portapapeles y Auth Offline-First + Google.',
  },
  {
    area: 'Escritorio Electron & Daemons',
    metric: 'Main process Electron + Telegram Daemon + Inbound Gateway',
    verifiedCount: '129 TS Electron / 29 TS Daemons',
    notes: 'SQLite WAL, bóveda DPAPI, IMAP VE, OFAC SDN, Evidence Vault y WhatsApp Baileys.',
  },
  {
    area: 'Cobertura de Pruebas & Calidad',
    metric: 'Suites unitarias app, core, Electron, MCP y E2E Playwright',
    verifiedCount: '201+ specs unitarios / 12 E2E',
    notes: '19 de 19 módulos operando bajo Spatial Liquid Glass en 4 temas y bundle inicial < 700 kB.',
  },
];

export const TECH_STACK_TABLE: readonly TechStackRow[] = [
  {
    layer: 'Frontend & PWA',
    technology: 'Angular + TypeScript + RxJS + Service Worker',
    version: 'Angular 22.1 / TS 6.0',
    responsibility: 'Signals reactivos, lazy routes, diseño Spatial Liquid Glass y modo offline PWA.',
  },
  {
    layer: 'Desktop Shell & DB',
    technology: 'Electron + SQLite WAL + Windows DPAPI',
    version: 'Electron 44.0 / Builder 26.15',
    responsibility: 'Host MCP local, bóveda cifrada de llaves, Binance Operator Dock e IMAP bancario.',
  },
  {
    layer: 'App Móvil Nativa',
    technology: 'Capacitor Android (Http, Clipboard, Notifications)',
    version: 'Capacitor 8.5',
    responsibility: 'Shell Móvil-Lite de 5 pestañas, 4 vistas portrait y dictado de campo por voz.',
  },
  {
    layer: 'IA, MCP & OCR',
    technology: 'Model Context Protocol SDK + Zod + Tesseract.js',
    version: 'MCP 1.30 / Zod 4.6 / Tesseract 7.0',
    responsibility: 'Contratos JSON-RPC tipados, consenso multi-LLM y peritaje óptico local de pagos.',
  },
  {
    layer: 'Daemons 24/7',
    technology: 'Telegram Sentinel Daemon + Baileys WhatsApp + PostgreSQL',
    version: 'Baileys 7 / pg 8.23',
    responsibility: 'Alertas remotas, registro de tickets por chat y webhooks zero-trust en VPS.',
  },
  {
    layer: 'Calidad & Verificación',
    technology: 'Vitest + Playwright + ESLint + Typecheck',
    version: 'Vitest 4.0 / Playwright 1.62',
    responsibility: 'Validación determinista de fórmulas financieras, specs de UI y contratos MCP.',
  },
];

export const PLATFORM_CAPABILITY_MATRIX: readonly PlatformCapabilityRow[] = [
  {
    capability: 'Operativa P2P, Spread, Remesas y Finanzas 360',
    webPwa: 'Completa (navegador)',
    electronDesktop: 'Completa + Binance Dock',
    androidCapacitor: '4 vistas portrait dedicadas',
    headlessDaemons: 'Comandos remotos por chat',
  },
  {
    capability: 'Persistencia & Copias de Seguridad',
    webPwa: 'IndexedDB / localStorage + JSON AES-GCM',
    electronDesktop: 'SQLite WAL + DPAPI + Drive OAuth',
    androidCapacitor: 'Local-First + Sync HTTPS opcional',
    headlessDaemons: 'PostgreSQL / SQLite compartido',
  },
  {
    capability: 'Servidores MCP & Federados (72 tools / 8 presets)',
    webPwa: 'Catálogo completo (14 dominios / 72 tools simulados)',
    electronDesktop: 'Ejecución nativa completa (72 tools + stdio/HTTP)',
    androidCapacitor: 'Excluye /mcp (desktop-only)',
    headlessDaemons: 'Bridge hacia MCP Master',
  },
  {
    capability: 'Dictado por Voz & OCR Tesseract',
    webPwa: 'Voz universal + OCR en cliente',
    electronDesktop: 'Voz + OCR + IMAP + Evidence Vault',
    androidCapacitor: 'Botón 1-Tap Dictar + Sin-Ticket',
    headlessDaemons: 'Procesamiento de notas e imágenes en chat',
  },
];

export const THEME_SPEC_TABLE: readonly ThemeSpecRow[] = [
  {
    id: 'dark',
    label: 'Modo oscuro (Navy & Gold)',
    basePalette: 'Obsidiana naval #05080f y paneles #0d1626',
    accentPalette: 'Oro champán #d8b45c y esmeralda #2fd08f',
    useCase: 'Banca privada nocturna por defecto; equilibrio entre contraste y lectura prolongada.',
  },
  {
    id: 'apple-dark',
    label: 'Apple Pro (OLED Midnight)',
    basePalette: 'Negro OLED puro #000000 y superficies #111116',
    accentPalette: 'Oro sistema #ffd60a, verde #30d158 y azul #0a84ff',
    useCase: 'Monitores OLED y estilo Apple HIG con desenfoque de vidrio de 24px.',
  },
  {
    id: 'neon-pink',
    label: 'Rosa Neón (Crystal Rose)',
    basePalette: 'Obsidiana ciruela #08020a con cristal translúcido',
    accentPalette: 'Rosa neón #ff2d87 y cian eléctrico #00f0ff',
    useCase: 'Alto contraste visual para sesiones intensivas con acentos ciber-financieros.',
  },
  {
    id: 'light',
    label: 'Modo claro (Corporate Ivory)',
    basePalette: 'Marfil corporativo #f6f7fb y tarjetas #fbfcff',
    accentPalette: 'Oro profundo #a8832f y esmeralda #0f9d6a',
    useCase: 'Uso diurno, oficinas iluminadas y exportación o lectura frente a clientes.',
  },
];

export const DESK_MODULE_DOCS: readonly DeskModuleGuide[] = [
  // ─── NIVEL 1: MESA DE EJECUCIÓN (7) ─────────────────────────────────────
  {
    id: 'dashboard',
    name: 'Centro de Control (Dashboard)',
    route: '/dashboard',
    icon: '📊',
    category: 'Mesa de Ejecución',
    tier: 'execution',
    role: 'operations',
    mobileSupport: 'portrait-native',
    glassStatus: '4-theme-glass',
    badge: 'HUD, 46 Skills & Kill-Switch',
    tagline: 'Centro de mando situacional con 46 Skills Financieros en 6 familias, diagnóstico MCP en 1 clic, gauge L2, flujo Sankey y Kill-Switch.',
    whyItMatters:
      'En picos de volatilidad no puedes navegar entre cinco pantallas. El Dashboard concentra el capital expuesto en bolívares, el estado macro BCV con linaje transparente, el Hub de 46 Skills Financieros y el Kill-Switch global.',
    stepByStep: [
      'Verifica el indicador de Kill-Switch y las insignias de procedencia real de tasas antes de abrir anuncios.',
      'Revisa el widget macro BCV, la brecha cambiaria y el gauge de calidad L2 en la Vista General.',
      'Abre la pestaña Skills & MCP (46) para filtrar por familia, ejecutar diagnósticos MCP con 1 clic o enviar contexto al Copiloto.',
      'Inspecciona el flujo Sankey de rieles bancarios o salta directo a Mesa BCV, Triangulación, Finanzas 360 o Agencia 360.',
    ],
    keyInputs: ['Telemetría L2 Binance', 'Operaciones del día', '46 Skills Financieros & puente MCP'],
    keyOutputs: ['Nivel de riesgo global', 'Diagnóstico MCP fail-closed', 'Handoff al Copiloto y Kill-Switch (Esc)'],
    commonMistakes:
      'Operar sin revisar la saturación de rieles o ignorar el estado OFFLINE/LOCAL_ONLY cuando no hay puente nativo activo.',
    proTip:
      'Usa la pestaña Skills & MCP (46) para lanzar diagnósticos rápidos o abrir el chat del Copiloto ya prellenado con la herramienta exacta.',
  },
  {
    id: 'spread',
    name: 'Monitor de Spread L2',
    route: '/spread',
    icon: '📈',
    category: 'Mesa de Ejecución',
    tier: 'execution',
    role: 'operations',
    mobileSupport: 'portrait-native',
    glassStatus: '4-theme-glass',
    badge: 'SQS & Shield',
    tagline: 'Radar en vivo de libros compra/venta con SQS, termómetro break-even y Microstructure Shield.',
    whyItMatters:
      'Publicar un anuncio sin descontar comisiones Binance y fricción interbancaria te deja operando a pérdida. El monitor calcula el Spread Quality Score (SQS), brechas ejecutables entre exchanges y pulso spot.',
    stepByStep: [
      'Sincroniza los libros L2 o introduce tus precios objetivo de compra y venta Maker.',
      'Revisa el termómetro de equilibrio y valida que el Spread Neto supere el 0.50% (Regla de Oro).',
      'Inspecciona el Microstructure Shield (escalera de libro, asesor cuantitativo y tabla de auditoría).',
      'Compara oportunidades reales en el panel de brechas ejecutables.',
    ],
    keyInputs: ['Libro Binance P2P L2', 'Comisiones Maker/Taker', 'Fricción Pago Móvil (0.30%)'],
    keyOutputs: ['Spread Bruto y Neto (%)', 'Puntaje SQS (0-100)', 'Precio de equilibrio'],
    commonMistakes:
      'Fijarse solo en la diferencia nominal en bolívares sin descontar el 0.25% de exchange y el 0.30% bancario.',
    proTip:
      'En móvil cuenta con vista vertical optimizada para consultar puntas L2 en segundos.',
  },
  {
    id: 'p2p-radar',
    name: 'Radar Cuantitativo P2P L2',
    route: '/radar',
    icon: '🛰️',
    category: 'Mesa de Ejecución',
    tier: 'execution',
    role: 'operations',
    mobileSupport: 'responsive',
    glassStatus: '4-theme-glass',
    badge: 'Clean Mode & Dock',
    tagline: 'Profundidad Nivel 2 (Books, Matrix, Forensic), filtro anti-bots y empuje al Dock de Binance.',
    whyItMatters:
      'Los bots de centavo (Penny War) ensucian el tope del libro con órdenes minúsculas para arrastrarte hacia abajo. El modo Clean Mode filtra el ruido y muestra la liquidez real donde sí vale competir.',
    stepByStep: [
      'Activa Clean Mode para ocultar órdenes bot de bajo volumen y ver la liquidez institucional.',
      'Alterna entre las pestañas Books, Matrix y Forensic para detectar muros o desequilibrio Bid/Ask.',
      'Simula tu comisión en el cockpit táctico antes de ajustar precios.',
      'En Electron Desktop, empuja el precio sugerido directo al Binance Operator Dock.',
    ],
    keyInputs: ['Profundidad Binance P2P L2', 'Filtros de volumen mínimo', 'Nivel de comerciante'],
    keyOutputs: ['Presión de libro (%)', 'Ranking real sin bots', 'Ticker de oportunidades'],
    commonMistakes:
      'Perseguir el puesto #1 compitiendo contra órdenes trampa de 15 USDT.',
    proTip:
      'Apuntar al puesto #2 o #3 con límites amplios suele capturar mejor margen por ciclo sin guerra de centavos.',
  },
  {
    id: 'mesa-bcv',
    name: 'Mesa Cambiaria BCV & Centinela Multibanco',
    route: '/mesa-bcv',
    icon: '🏦',
    category: 'Mesa de Ejecución',
    tier: 'execution',
    role: 'banking',
    mobileSupport: 'responsive',
    glassStatus: '4-theme-glass',
    badge: 'Menudeo & Ráfaga',
    tagline: 'Planificador BCV (Menudeo 0.25%, Mesa Pacto, Taquilla 0% IGTF), ráfaga matutina y cooldown anti-WAF.',
    whyItMatters:
      'Capturar divisas en subastas o menudeo bancario exige velocidad de apertura y respeto estricto a las ventanas horarias y rieles de salida. Este módulo ordena la cola de bancos viables (públicos vs privados) y protege el acceso frente a bloqueos WAF.',
    stepByStep: [
      'Filtra los bancos por sector (Todos, Viables, Estado, Privado) y selecciona la modalidad (Menudeo 0.25%, Pacto o Taquilla 0% IGTF).',
      'Activa el simulador si deseas probar montos en VES (50k a 500k+) o sobreescribir tasas BCV/P2P manualmente.',
      'Ejecuta la cola secuencial Ráfaga Matutina respetando el temporizador de cooldown anti-WAF por portal.',
      'Selecciona el riel de salida y registra el ticket resultante en el Ledger de liquidación.',
    ],
    keyInputs: ['Tasa oficial BCV y P2P en vivo', 'Capital asignado en VES', 'Cuentas bancarias activas'],
    keyOutputs: ['Plan de asignación multibanco', 'Retorno neto tras comisiones/IGTF', 'Cola ordenada de ejecución'],
    commonMistakes:
      'Abrir múltiples portales bancarios en ráfaga sin respetar el enfriamiento o ignorar el costo del riel de salida.',
    proTip:
      'La modalidad Taquilla Efectivo OTC anula el impacto del IGTF cuando entregas efectivo sin pasar por débito en divisas.',
  },
  {
    id: 'log',
    name: 'Registro Contable (Ledger) & Operaciones',
    route: '/log',
    icon: '📑',
    category: 'Mesa de Ejecución',
    tier: 'execution',
    role: 'operations',
    mobileSupport: 'responsive',
    glassStatus: '4-theme-glass',
    badge: 'MCP Gate, Cola IMAP, SAPI & SQLite',
    tagline: 'Terminal operativa con Cola Bancaria Entrante (IMAP/Gateway/Portapapeles), órdenes SAPI en tránsito, Pre-Trade MCP Gate, Dossier SHA-256, SQLite WAL y Acta de Turno.',
    whyItMatters:
      'Registrar tarde o liberar un pago sin validar lista negra, duplicados bancarios y saturación SUDEBAN destruye el margen. Aquí recibes alertas de pagos entrantes emparejadas a tus 3 slots, hidratas órdenes Binance SAPI abiertas, auditas vía MCP, vinculas evidencia SHA-256, sincronizas con SQLite WAL y sellas cada cierre de turno.',
    stepByStep: [
      'Recibe pagos desde la Cola Bancaria Entrante (IMAP / Gateway / Portapapeles) o hidrata órdenes Binance SAPI en tránsito hacia tus 3 Slots persistentes.',
      'Pulsa Auditar Orden MCP antes de liberar fondos para cruzar blacklist interna, cupo SUDEBAN, anti-replay y motor cuantitativo de riesgo.',
      'Usa el botón ⚖️ en cualquier fila para compilar un Dossier de Disputa y sellarlo con SHA-256 en el Evidence Vault.',
      'Cierra tu Turno Activo para emitir el Acta Inmutable de Corte de Turno (SHA-256) y barre la utilidad del día a Finanzas 360 en 1 clic.',
    ],
    keyInputs: ['Cola IMAP/Gateway/Voz/SMS/SAPI', '3 Slots, Lotes FIFO & CRM KYC', 'SQLite WAL, Evidence Vault y MCP'],
    keyOutputs: ['Veredicto Pre-Trade MCP (GO/CAUTION/BLOCK)', 'Dossier Disputa & Acta de Turno SHA-256', 'Asiento Finanzas 360 y CSV contable'],
    commonMistakes:
      'Confiar en que una orden registrada en navegador web ya está sincronizada con SQLite nativo cuando el badge indica Ledger Local.',
    proTip:
      'Usa Auditar Orden MCP justo antes de transferir Pago Móvil para bloquear cédulas fichadas o rotar banco sobre 80% de saturación.',
  },
  {
    id: 'compliance-cockpit',
    name: 'CRM & Contrapartes (KYC)',
    route: '/compliance-cockpit',
    icon: '👥',
    category: 'Mesa de Ejecución',
    tier: 'execution',
    role: 'crm',
    mobileSupport: 'responsive',
    glassStatus: '4-theme-glass',
    badge: '8 Vistas & 3 Burbujas',
    tagline: 'Cockpit de 8 vistas con Kanban de 4 etapas, bóveda dual, copiado en 3 burbujas, lista negra y facturación QR.',
    whyItMatters:
      'La triangulación y la desorganización de clientes frecuentes generan bloqueos y pérdidas evitables. Este CRM separa las contrapartes de la Mesa P2P de las de Finanzas 360 y estandariza cada cobro.',
    stepByStep: [
      'Navega entre Dashboard, Kanban, Contactos, Bancos, Actividades, Omnicanal, Comando ARM y Ajustes.',
      'Mueve los tratos por las 4 etapas del Kanban: Cotizado, En Tránsito, Verificando Ref y Liquidado.',
      'Pulsa Copiar 3 Burbujas para enviar Cédula, Teléfono/Banco y Monto por separado a WhatsApp.',
      'Emite facturas PNG con código QR o bloquea cédulas sospechosas en la lista negra local.',
    ],
    keyInputs: ['Cédula/RIF, banco y teléfono del cliente', 'Etapa Kanban', 'Canal omnicanal'],
    keyOutputs: ['Scoring KYC de contraparte', 'Comprobante PNG con QR', 'Registro de incidentes'],
    commonMistakes:
      'Enviar los datos bancarios en un bloque único de texto que induce errores de transcripción en el comprador.',
    proTip:
      'La vista Omnicanal conecta con el Inbound Gateway para recibir alertas y comprobantes entrantes.',
  },
  {
    id: 'agencia-360',
    name: 'Agencia Digital 360',
    route: '/agencia-360',
    icon: '🎬',
    category: 'Mesa de Ejecución',
    tier: 'execution',
    role: 'mcp',
    mobileSupport: 'desktop-only',
    glassStatus: '4-theme-glass',
    badge: '6 Tabs & HITL',
    tagline: 'Suite de ejecución comercial Zero-Seed: Bóvedas de marca, Brief IA, Video/Google Flow, Clips 9:16, Flyers 4K y Pauta CTWA.',
    whyItMatters:
      'Cuando operas una pyme o servicio además de tu mesa cambiaria, necesitas controlar la inversión publicitaria con la misma disciplina que el trading. Cada marca arranca en cero (Zero-Seed), mide ROAS real y activa un Kill-Switch automático si el gasto consume el 80% o 95% de la tarjeta asignada.',
    stepByStep: [
      'Crea una Bóveda de Marca en Overview asignando vertical (Retail, Aliado Cashea, Fintech, B2B, Educación) y saldo límite.',
      'Genera guiones y ganchos en Brief & Director IA o procesa material en Video & Google Flow y Clips Virales 9:16.',
      'Produce piezas gráficas en Flyers Studio y prepara campañas Click-to-WhatsApp en Pauta CTWA con aprobación HITL.',
      'Supervisa el consumo de la tarjeta virtual para no superar el umbral de alerta del 80%.',
    ],
    keyInputs: ['Inbox local Windows (FFmpeg)', 'Presupuesto de tarjeta virtual', 'Vertical comercial'],
    keyOutputs: ['Clips 9:16 y Flyers 4K', 'Propuestas de pauta HITL', 'ROAS atribuido y estado Kill-Switch'],
    commonMistakes:
      'Lanzar campañas sin tope de bóveda o dejar pauta activa sin supervisión humana del presupuesto reservado.',
    proTip:
      'Módulo exclusivo de escritorio porque orquesta FFmpeg local y carpetas autorizadas de exportación en Windows.',
  },

  // ─── NIVEL 2: INGENIERÍA & TESORERÍA · COTIZACIÓN (4) ───────────────────
  {
    id: 'income',
    name: 'Calculadora de Ingresos 360°',
    route: '/income',
    icon: '🧮',
    category: 'Cotización',
    tier: 'quoting',
    role: 'finance',
    mobileSupport: 'responsive',
    glassStatus: '4-theme-glass',
    badge: '6 Modos & VWAP',
    tagline: 'Planificación financiera en 6 modos con solver multiplicativo exacto, erosión VES y puente MCP fail-closed.',
    whyItMatters:
      'El arbitraje sostenible depende de la velocidad de rotación y del retorno neto compuesto, no de márgenes irreales. Esta herramienta calcula exactamente a qué precio debes vender para lograr tu ROI neto objetivo absorbiendo comisiones y tiempo de retención en bolívares.',
    stepByStep: [
      'Elige uno de los 6 modos: Ciclo, Inverso (Reverse), Compuesto, Equipo, Clásico o Portafolio MCP.',
      'Define tu meta diaria en USD o capital disponible y deja que el solver calcule el precio exacto de venta.',
      'Evalúa la erosión por retención en VES y el impacto de niveles de comerciante Binance.',
      'En modo Equipo, asigna cuotas de capital entre operadores y liquida resultados.',
    ],
    keyInputs: ['Meta diaria / Capital base', 'Nivel Maker Binance', 'Horas de retención en VES'],
    keyOutputs: ['Precio objetivo exacto (solver multiplicativo)', 'Rotaciones diarias necesarias', 'Plan de equipo y ROI'],
    commonMistakes:
      'Estimar metas diarias ignorando la fricción acumulada por múltiples rotaciones o la pérdida por mantener VES ociosos.',
    proTip:
      'Usa el modo Inverso cuando tienes una meta fija mensual para validar si tu capital actual soporta la rotación requerida.',
  },
  {
    id: 'triangulation',
    name: 'Triangulación Multidivisa 3X',
    route: '/triangulation',
    icon: '🔄',
    category: 'Cotización',
    tier: 'quoting',
    role: 'operations',
    mobileSupport: 'responsive',
    glassStatus: '4-theme-glass',
    badge: '3X · Sintético · Cross',
    tagline: 'Hub de 3 pestañas: cascada FX 3X Bid/Ask normalizada, stablecoins sintéticos y arbitraje cross-exchange.',
    whyItMatters:
      'Cuando divergencias temporales abren brechas entre Binance, Bybit, El Dorado o pares cruzados (VES, USDT, BTC, COP, EUR), puedes capturar margen neto recorriendo 3 tramos o explotando desvíos en stablecoins.',
    stepByStep: [
      'En la pestaña Rutas 3X, selecciona un preset y verifica qué tramos cuentan con feeds en vivo.',
      'Ajusta el nivel de fee Spot (0%, 0.075% BNB o 0.10%) y activa el toggle de IGTF 3% si aplica a tu canal.',
      'Audita la cascada visual paso a paso y el guardia de deslizamiento antes de asentar la ruta.',
      'Explora las pestañas de Stablecoins Sintéticos y Cross-Exchange para detectar despegues o brechas ejecutables.',
    ],
    keyInputs: ['Precios Bid/Ask en vivo por tramo', 'Tier Spot e IGTF 3%', 'Capital inicial USDT'],
    keyOutputs: ['Cascada normalizada en 3 tramos', 'Ganancia neta tras comisiones', 'Veredicto de riesgo MCP'],
    commonMistakes:
      'Sumar tasas medias sin respetar si cada tramo ejecuta por Bid o por Ask ni descontar el tiempo de liquidación entre exchanges.',
    proTip:
      'Ejecuta la auditoría de riesgo MCP directamente sobre la ruta seleccionada antes de comprometer capital en un tramo ilíquido.',
  },
  {
    id: 'remittances',
    name: 'Cotizador Comercial de Remesas FX',
    route: '/remittances',
    icon: '💸',
    category: 'Cotización',
    tier: 'quoting',
    role: 'crm',
    mobileSupport: 'portrait-native',
    glassStatus: '4-theme-glass',
    badge: 'IGTF & Payroll',
    tagline: 'Hub de 4 pestañas: Conversor Dual USD/VES, Corredores con IGTF 3%, Liquidación Fintech Payroll y Ledger AML.',
    whyItMatters:
      'Atender remesas familiares y liquidar nóminas remotas (Deel, Wise, Payoneer) requiere cotizar en segundos por monto enviado o recibido, aplicar correctamente el 3% de IGTF cuando corresponde y dejar trazabilidad AML sin errores.',
    stepByStep: [
      'Usa Conversor Dual USD/VES para cotizaciones rápidas o entra en Corredores para COP, CLP, EUR, Zelle y otros rieles.',
      'Elige calcular por monto enviado o recibido, define tu margen comercial y activa el switch IGTF 3% si aplica.',
      'En Fintech Payroll, liquida cobros de plataformas remotas hacia USDT o Pago Móvil VES.',
      'Envía el recibo generado al Ledger AML para trazabilidad y copia el desglose listo para WhatsApp.',
    ],
    keyInputs: ['País / Corredor FX', 'Monto envío o entrega', 'Margen de mesa (%) y toggle IGTF 3%'],
    keyOutputs: ['Bolívares netos a acreditar', 'Utilidad neta en USD', 'Ticket WhatsApp con vigencia'],
    commonMistakes:
      'Olvidar comisiones de pasarela entrante o cotizar sin ventana de validez en minutos (15 min recomendado).',
    proTip:
      'En móvil dispone de vista portrait dedicada para responder cotizaciones a clientes en segundos desde la calle.',
  },
  {
    id: 'growth-projector',
    name: 'Proyector de Crecimiento 90D',
    route: '/growth-projector',
    icon: '🚀',
    category: 'Cotización',
    tier: 'quoting',
    role: 'finance',
    mobileSupport: 'desktop-only',
    glassStatus: '4-theme-glass',
    badge: 'Interés Compuesto',
    tagline: 'Simulación exponencial de capital reinvertido a 3, 6 y 12 meses considerando límites bancarios reales.',
    whyItMatters:
      'Reinvertir el 100% sin considerar el techo transaccional de tus cuentas bancarias genera proyecciones fantasiosas. Este proyector modela interés compuesto realista combinando reinversión y retiros hacia la bóveda patrimonial.',
    stepByStep: [
      'Introduce tu capital inicial de trabajo en la mesa P2P.',
      'Configura tu tasa de retorno diaria esperada y el porcentaje de reinversión vs retiro.',
      'Evalúa la curva de crecimiento a 90 días y horizontes superiores junto al impacto de los topes bancarios.',
    ],
    keyInputs: ['Capital inicial', 'Porcentaje de reinversión diaria', 'Tope de liquidez bancaria'],
    keyOutputs: ['Curva compuesta de capital', 'Retiros acumulados a Bóveda Pyme', 'Punto de saturación'],
    commonMistakes:
      'Proyectar crecimiento lineal infinito sin sumar nuevas cuentas receptoras al crecer el ticket medio.',
    proTip:
      'Un esquema 70% reinversión / 30% barrido a Finanzas 360 estabiliza el patrimonio sin ahogar la mesa.',
  },

  // ─── NIVEL 2: INGENIERÍA & TESORERÍA · AUDITORÍA (4) ────────────────────
  {
    id: 'finanzas-360',
    name: 'Finanzas 360 & Pyme',
    route: '/finanzas-360',
    icon: '🏛️',
    category: 'Tesorería & Pyme',
    tier: 'treasury',
    role: 'finance',
    mobileSupport: 'portrait-native',
    glassStatus: '4-theme-glass',
    badge: '5 Tabs & Cashea',
    tagline: 'Bóveda tri-monetaria (USD/EUR/VES), Profit Sweep, calculadora Cashea aliado, Pyme/Cotizador y dictado por voz.',
    whyItMatters:
      'Mezclar el capital rotativo de Binance P2P con tus gastos personales o el inventario de tu negocio quiebra mesas rentables. Finanzas 360 aísla el patrimonio, calcula tu Runway en meses y gestiona ventas a cuotas o cotizaciones Pyme.',
    stepByStep: [
      'Revisa el Overview y ejecuta el Corte de Turno (Profit Sweep) para trasladar solo utilidad neta desde P2P.',
      'Administra bóvedas independientes (Zelle, Banco Bs, Efectivo, Crypto, Pyme) con conversión tri-monetaria.',
      'Usa la pestaña Cashea para calcular capacidad de compra y margen real como comercio aliado.',
      'En Pyme & Cotizador controla cajas, inventario y presupuestos; usa el micrófono para gastos Sin-Ticket o nómina.',
    ],
    keyInputs: ['Barridos de utilidad P2P', 'Ingresos/egresos tri-monetarios', 'Costos fijos y catálogo Pyme'],
    keyOutputs: ['Runway operativo en meses', 'Balance consolidado por bóveda', 'Margen Cashea y presupuestos'],
    commonMistakes:
      'Retirar dinero de la cuenta de trabajo creyendo que todo el flujo disponible en el banco es ganancia neta.',
    proTip:
      'Puedes dictar por voz frases como "Pagué nómina a María 200 dólares en efectivo sin recibo" y el motor lo categoriza al instante.',
  },
  {
    id: 'receipts',
    name: 'Escáner Forense de Comprobantes & OCR',
    route: '/receipts',
    icon: '🔍',
    category: 'Tesorería & Pyme',
    tier: 'treasury',
    role: 'banking',
    mobileSupport: 'responsive',
    glassStatus: '4-theme-glass',
    badge: 'OCR v7 & IMAP',
    tagline: 'Peritaje óptico Tesseract v7, hash SHA-256, conciliación por correo bancario IMAP VE y Evidence Vault.',
    whyItMatters:
      'Las capturas editadas y la triangulación son la principal causa de estafa en P2P. El escáner extrae cédula, monto y referencia, permite verificar contra notificaciones reales de tu correo bancario en Electron y archiva pruebas con sello criptográfico.',
    stepByStep: [
      'Selecciona el destino del registro (Mesa P2P o Finanzas 360) y carga la captura del pago.',
      'Tesseract v7 extrae automáticamente banco emisor, referencia, monto y documento de identidad.',
      'En escritorio, cruza la referencia contra la conciliación IMAP bancaria oficial y revisa el hash SHA-256.',
      'Exporta el comprobante validado al Evidence Vault o genera un recibo comercial PNG con código QR.',
    ],
    keyInputs: ['Captura PNG/JPG o PDF', 'Titular verificado en Binance', 'Buzón IMAP bancario (opcional)'],
    keyOutputs: ['Campos extraídos por OCR', 'Veredicto de concordancia', 'Paquete probatorio SHA-256'],
    commonMistakes:
      'Liberar criptomonedas confiando únicamente en la imagen enviada al chat sin validar saldo disponible en tu banco.',
    proTip:
      'Si detectas alteración o titular distinto, envía el expediente directo al Dossier de Disputas para apelar con pruebas sólidas.',
  },
  {
    id: 'stats',
    name: 'Analítica, Fiscal FIFO & Cumplimiento',
    route: '/stats',
    icon: '📉',
    category: 'Tesorería & Pyme',
    tier: 'treasury',
    role: 'finance',
    mobileSupport: 'responsive',
    glassStatus: '4-theme-glass',
    badge: '6 Tabs & PDF Legal',
    tagline: 'Hub de 6 pestañas: Resumen 360°, Fiscal FIFO CSV, Calendario Heatmap, Forense/Journal, Sesiones y Stress Test.',
    whyItMatters:
      'Cuando un banco solicita soporte de origen de fondos o quieres saber si tu disciplina de precios mejora con el tiempo, necesitas datos auditables por lote FIFO y no promedios aproximados.',
    stepByStep: [
      'Inspecciona Resumen 360° para ver curva FIFO acumulada, concentración por banco y puntaje de disciplina.',
      'Usa Fiscal para exportar libros FIFO auditables y emitir la Justificación Bancaria en PDF multipágina.',
      'Revisa el Calendario Heatmap, las Sesiones agrupadas y el Decision Journal en la pestaña Forense.',
      'Ejecuta el Stress Test cambiario para medir resiliencia frente a saltos bruscos de tasa.',
    ],
    keyInputs: ['Historial completo del Ledger', 'Datos fiscales del operador/banco destino', 'Parámetros de estrés'],
    keyOutputs: ['Win Rate y Sharpe estimado', 'Justificativo Bancario PDF/CSV', 'Auditoría de disciplina'],
    commonMistakes:
      'Medir el éxito por volumen bruto movido en USDT cuando los spreads comprimidos o fees consumieron el margen.',
    proTip:
      'Antes de mover montos elevados hacia un banco receptor nuevo, descarga tu carta de origen de fondos desde Fiscal.',
  },
  {
    id: 'risk',
    name: 'Reglas de Riesgo Institucional',
    route: '/risk',
    icon: '⚖️',
    category: 'Tesorería & Pyme',
    tier: 'treasury',
    role: 'banking',
    mobileSupport: 'responsive',
    glassStatus: '4-theme-glass',
    badge: '6 Tabs & OFAC SDN',
    tagline: 'Centro de comando de 6 pestañas: Live Shield, SUDEBAN, AML/OFAC SDN, MCP Tools, Telegram y 6 Barreras ALLOW/DENY.',
    whyItMatters:
      'Operar por revancha tras una pérdida o ignorar la saturación de una cuenta bancaria termina en drawdown o bloqueo regulatorio. Las 6 barreras automáticas emiten ALLOW, PAUSE o DENY sin negociar con la emoción.',
    stepByStep: [
      'Configura tus 6 barreras: spread neto mínimo (>= 0.50%), tope por operación, exposición total, pérdida diaria y errores seguidos.',
      'Audita la saturación bancaria en SUDEBAN y verifica contrapartes contra listas locales y OFAC SDN.',
      'Revisa coberturas Delta-Neutral o pruebas de herramientas de riesgo en MCP Tools y Telegram.',
      'Si el Kill-Switch se dispara, resuelve la causa y usa el reset IPC controlado para reanudar.',
    ],
    keyInputs: ['Políticas de riesgo de mesa', 'Operaciones activas', 'Listas sancionadas OFAC/locales'],
    keyOutputs: ['Veredicto ALLOW / PAUSE / DENY', 'Score de saturación bancaria', 'Alertas en tiempo real'],
    commonMistakes:
      'Subir el límite de pérdida diaria en medio de una mala racha para intentar recuperar rápido.',
    proTip:
      'Aplica la regla de dispersión 40/35/25 entre bancos y detén cualquier cuenta al llegar al 70% de su umbral diario.',
  },

  // ─── NIVEL 3: NÚCLEO IA & GOBERNANZA (3) ────────────────────────────────
  {
    id: 'copilot',
    name: 'Copiloto Estratega IA',
    route: '/copilot',
    icon: '🤖',
    category: 'Núcleo IA & Gobernanza',
    tier: 'ai',
    role: 'mcp',
    mobileSupport: 'desktop-only',
    glassStatus: '4-theme-glass',
    badge: '8 LLMs & SSE',
    tagline: 'Asistente cuantitativo multi-proveedor (Gemini, Claude, GPT, DeepSeek, Qwen, Groq, Ollama $0) con consenso y HITL.',
    whyItMatters:
      'Consultar escenarios cambiarios complejos, redactar apelaciones formales o evaluar un choque macro BCV lleva segundos cuando tu asistente lee métricas reales mediante MCP y mantiene supervisión humana antes de cualquier acción.',
    stepByStep: [
      'Configura tu proveedor preferido en Conexiones & APIs (desde Gemini o Claude hasta Ollama 100% local a costo $0).',
      'Formula consultas tácticas en chat con streaming SSE o activa el modo de consenso del Enjambre.',
      'Inspecciona cada llamada propuesta a herramientas MCP en el panel HITL Inspector antes de aprobarla.',
      'Consulta la gobernanza de tokens y memoria híbrida de sesiones pasadas.',
    ],
    keyInputs: ['Prompts tácticos o disputas', 'Contexto vivo del Ledger y Radar', 'Proveedor LLM elegido'],
    keyOutputs: ['Planes SOP accionables', 'Textos de apelación bilingües', 'Trazabilidad HITL de herramientas'],
    commonMistakes:
      'Tratar las sugerencias de un modelo como órdenes automáticas sin verificar tasas y saldos en tu banco.',
    proTip:
      'Si buscas privacidad absoluta sin costo por token, conecta Ollama en 127.0.0.1:11434 con Qwen 2.5 o DeepSeek-R1.',
  },
  {
    id: 'agent-studio',
    name: 'Estudio de Agentes Autónomos',
    route: '/agents',
    icon: '🧪',
    category: 'Núcleo IA & Gobernanza',
    tier: 'ai',
    role: 'mcp',
    mobileSupport: 'desktop-only',
    glassStatus: '4-theme-glass',
    badge: 'Fleet · Studio · Ledger',
    tagline: 'Plataforma de 3 pestañas (Flota, Studio Sandbox y Ledger de ejecuciones) para especialistas autónomos.',
    whyItMatters:
      'Permite inspeccionar qué capacidades MCP tiene asignado cada agente (Centinela, Estratega, Riesgo y Disputas), probar sus respuestas en un entorno controlado y auditar el historial de ejecuciones.',
    stepByStep: [
      'En Flota, revisa el estado de los agentes configurados, sus reglas de disparo y canales de alerta.',
      'Pasa a Studio para ejecutar simulaciones aisladas y ajustar sensibilidad o umbrales.',
      'Audita en Ledger cada decisión emitida con su marca temporal y herramienta invocada.',
    ],
    keyInputs: ['Perfiles de agentes', 'Políticas de activación', 'Permisos MCP asignados'],
    keyOutputs: ['Estado operativo de la flota', 'Resultados de sandbox', 'Bitácora auditable'],
    commonMistakes:
      'Habilitar flujos de escritura sin mantener confirmación humana obligatoria.',
    proTip:
      'Combina el Centinela con Telegram Sentinel 2.0 para recibir alertas tempranas de brecha BCV o caída bancaria.',
  },
  {
    id: 'mcp-hub',
    name: 'Centro de Servidores MCP',
    route: '/mcp',
    icon: '🔌',
    category: 'Núcleo IA & Gobernanza',
    tier: 'ai',
    role: 'mcp',
    mobileSupport: 'desktop-only',
    glassStatus: '4-theme-glass',
    badge: '14 Dominios / 72 Tools',
    tagline: 'Control maestro de 14 dominios MCP, 8 presets federados, Streamable HTTP, bóveda DPAPI, OFAC/IMAP y Playground.',
    whyItMatters:
      'Es la columna vertebral de interoperabilidad del sistema. Expone herramientas deterministas a agentes externos (Antigravity, Claude, IDEs) bajo aislamiento estricto de variables de entorno y almacenamiento cifrado en Windows DPAPI.',
    stepByStep: [
      'Verifica el estado de los servidores locales en Servidores y explora los argumentos tipados en Playground.',
      'Conecta servidores externos desde los 8 presets federados (CCXT, CoinGecko, FRED, Docling, DuckDB, Python WASM, Engram, Playwright).',
      'Administra credenciales en la bóveda DPAPI y sincroniza listas OFAC SDN o correo bancario IMAP.',
      'Audita cada invocación JSON-RPC en la pestaña de Auditoría en tiempo real.',
    ],
    keyInputs: ['Contratos Zod de entrada', 'Llaves DPAPI', 'Endpoints stdio / SSE / Streamable HTTP'],
    keyOutputs: ['Respuestas JSON deterministas', 'Telemetría de latencia', 'Snippets de conexión para IDEs'],
    commonMistakes:
      'Confundir el modo navegador (simulación referencial) con la ejecución en vivo del host nativo Electron (SQLite WAL, DPAPI, stdio/HTTP).',
    proTip:
      'Usa el preset DuckDB OLAP para lanzar consultas SQL en milisegundos sobre historiales CSV de Binance sin salir de tu PC.',
  },
];

export const MCP_SERVER_GUIDES: readonly McpServerGuide[] = [
  {
    id: 'p2p-decisor',
    name: 'P2P Decisor: Gateway Maestro',
    category: 'Core Cuantitativo',
    icon: '⚡',
    runtimeScope: 'all',
    purpose: 'Puerta de entrada maestra con cálculo de spreads, evaluación de riesgo, Kill-Switch, Ledger, F360 y conectores empresariales.',
    howItWorks: 'Expone herramientas deterministas de @p2p/core y puentes SQLite/Tron/SAPI con control Human-in-the-Loop en mutaciones.',
    tools: [
      {
        name: 'calculate_spread',
        description: 'Calcula spread bruto, comisiones Maker/Taker deducibles y spread neto verificando la Regla de Oro (>= 0.50%).',
        params: 'buyPrice, sellPrice, makerFeePct, takerFeePct',
        returns: 'unitSpread, grossSpreadPercent, netSpreadPercent, isGoldenSpread, recommendation',
        useCase: 'Validar margen antes de publicar anuncios Maker en Binance P2P.',
      },
      {
        name: 'evaluate_trade_risk',
        description: 'Evalúa la operación contra las 6 barreras institucionales de capital, exposición y score de contraparte.',
        params: 'tradeAmountUsdt, currentCapitalUsdt, counterpartyScore, currentSpreadPct, openOps, dailyLossPct, consecutiveErrors',
        returns: 'decision (ALLOW|PAUSE|DENY), tradeRiskPct, recommendedSizeUsdt, violations',
        useCase: 'Pre-vuelo obligatorio antes de aceptar un ticket grande.',
      },
      {
        name: 'trigger_killswitch',
        description: 'Dispara parada de emergencia global ante caídas bancarias o violaciones de drawdown.',
        params: 'reason, severity',
        returns: 'killswitchActive, lockedAt, recoveryChecklist',
        useCase: 'Congelar la mesa en segundos frente a incidentes bancarios.',
      },
    ],
  },
  {
    id: 'p2p-finance-360',
    name: 'Finanzas 360 & Pyme (Servidor)',
    category: 'Tesorería & Pyme',
    icon: '🏛️',
    runtimeScope: 'desktop-server',
    purpose: 'Dominio dedicado a resumen de bóvedas, capacidad y margen aliado Cashea, inventario Pyme, cotizaciones y Runway.',
    howItWorks: 'Opera en el servidor maestro @p2p/mcp-server sincronizado con la tesorería local y presupuestos comerciales.',
    tools: [
      {
        name: 'f360_get_treasury_summary',
        description: 'Consolida balances por bóveda, liquidez disponible y exposición en bolívares.',
        params: 'scope, currencyView',
        returns: 'totalEquityUsd, vaultsBreakdown, runwayMonths',
        useCase: 'Auditar el corte patrimonial entre Mesa P2P y Bóveda Pyme.',
      },
      {
        name: 'f360_analyze_cashea_capacity',
        description: 'Calcula cupo, cuota inicial y plan de financiamiento en modalidad Cashea.',
        params: 'orderAmountUsd, userLevel, installments',
        returns: 'downPaymentUsd, installmentSchedule, allySettlementNet',
        useCase: 'Simular ventas a cuotas para comercios aliados sin erosionar caja.',
      },
    ],
  },
  {
    id: 'p2p-arbitrage-engine',
    name: 'Motor de Arbitraje Multidivisa (Servidor)',
    category: 'Mercado & Arbitraje',
    icon: '🔺',
    runtimeScope: 'desktop-server',
    purpose: 'Sub-servidor especializado en curvas sintéticas de stablecoins, detección de liquidez distressed, OTC darkpool y brechas.',
    howItWorks: 'Integra lecturas L2 multi-plataforma con cálculo neto de deslizamiento y comisiones por tramo.',
    tools: [
      {
        name: 'scan_synthetic_stable_arbitrage',
        description: 'Detecta distorsiones explotables entre pares de stablecoins y libros P2P locales.',
        params: 'baseCapitalUsdt, includeGasFees',
        returns: 'opportunities, netYieldPct, routeLegs',
        useCase: 'Identificar rutas USDT/USDC/FDUSD rentables en días de baja volatilidad.',
      },
      {
        name: 'query_otc_darkpool_spread',
        description: 'Compara cotizaciones retail de libro abierto contra mesas OTC de efectivo físico.',
        params: 'amountUsd, settlementCity',
        returns: 'retailNetRate, otcRate, spreadDeltaPct',
        useCase: 'Decidir si conviene liquidar volumen alto por taquilla OTC o libro abierto.',
      },
    ],
  },
  {
    id: 'p2p-macro-predictor',
    name: 'Monitor Macro & Dólar Venezuela',
    category: 'Macroeconomía & BCV',
    icon: '🇻🇪',
    runtimeScope: 'all',
    purpose: 'Seguimiento de tasas oficiales BCV (USD/EUR), monitores paralelos, brecha cambiaria y ventanas de intervención.',
    howItWorks: 'Combina fuentes oficiales BCV con respaldo failover y monitores consolidados para alertar descalces.',
    tools: [
      {
        name: 'get_bcv_rates',
        description: 'Obtiene tasas oficiales BCV USD/EUR y fecha de valor efectiva.',
        params: 'none (opcional)',
        returns: 'usdBcv, eurBcv, valueDate, provenance',
        useCase: 'Base diaria para calcular IGTF, menudeo y brecha cambiaria.',
      },
      {
        name: 'check_bcv_intervention_window',
        description: 'Evalúa si el horario activo coincide con ventana de intervención bancaria del BCV (09:00 a 13:00 VET).',
        params: 'timestampIso (opcional)',
        returns: 'isInterventionActive, windowPhase, volatilityRiskLevel',
        useCase: 'Reducir inventario ocioso en bolívares durante mañanas de inyección oficial.',
      },
    ],
  },
  {
    id: 'p2p-multi-exchange',
    name: 'Multi-Exchange P2P & Arbitraje',
    category: 'Mercado & Arbitraje',
    icon: '🌐',
    runtimeScope: 'all',
    purpose: 'Lectura de libro L2 Binance P2P, comparación cruzada (Binance, Bybit, El Dorado), detección de depeg y precios Top 3.',
    howItWorks: 'Analiza desequilibrio Bid/Ask a nivel de microestructura evitando guerras de centavo contra bots.',
    tools: [
      {
        name: 'recommend_competitive_pricing',
        description: 'Calcula precios óptimos para ubicarse en Top 1, Top 2 o Top 3 protegiendo el margen mínimo.',
        params: 'side, targetRank, minNetSpreadPct',
        returns: 'suggestedPrice, projectedSpreadPct, competingVolume',
        useCase: 'Posicionar anuncios competitivos sin sacrificar rentabilidad.',
      },
    ],
  },
  {
    id: 'p2p-bank-sentinel',
    name: 'Conciliación Bancaria & Webhook',
    category: 'Bancos & Pagos',
    icon: '🏦',
    runtimeScope: 'all',
    purpose: 'Verificación de transferencias/Pago Móvil, estado de canales bancarios VE, auditoría OCR y planes BCV multibanco.',
    howItWorks: 'Sondea portales bancarios en lista blanca anti-SSRF y concilia referencias entrantes.',
    tools: [
      {
        name: 'audit_payment_proof_ocr',
        description: 'Audita texto extraído de capturas bancarias cotejando titular, referencia y monto exacto.',
        params: 'ocrText, expectedAmountVes, expectedPayerId',
        returns: 'matchVerdict, discrepancies, confidence',
        useCase: 'Frenar comprobantes alterados antes de liberar criptomonedas.',
      },
      {
        name: 'evaluate_fx_desk_plan',
        description: 'Calcula distribución óptima multibanco para Menudeo BCV, Pacto o Taquilla 0% IGTF.',
        params: 'capitalVes, modality, exitRail',
        returns: 'bankAllocations, expectedNetUsd, roiPct',
        useCase: 'Planificar la ráfaga matutina en la Mesa Cambiaria BCV.',
      },
    ],
  },
  {
    id: 'p2p-aml-forensics',
    name: 'AML & On-Chain Forensics',
    category: 'Seguridad & Forense',
    icon: '🔍',
    runtimeScope: 'all',
    purpose: 'Evaluación de billeteras TRC20/ERC20/BEP20, análisis de taint blockchain, listas negras locales y dictamen AML.',
    howItWorks: 'Consulta TronGrid/EVM en vivo y cruza contrapartes contra registros locales SQLite WAL.',
    tools: [
      {
        name: 'verify_trc20_usdt_tx',
        description: 'Verifica en blockchain TronGrid un hash TRC-20 confirmando monto real, remitente y confirmaciones.',
        params: 'txHash',
        returns: 'confirmed, amountUsdt, fromAddress, toAddress',
        useCase: 'Validar depósitos cripto OTC sin depender de capturas.',
      },
    ],
  },
  {
    id: 'p2p-sudeban-radar',
    name: 'Radar Anti-SUDEBAN & Velocidad',
    category: 'Cumplimiento',
    icon: '🛡️',
    runtimeScope: 'all',
    purpose: 'Control de velocidad transaccional y saturación de cupos por cuenta bancaria venezolana.',
    howItWorks: 'Mide ráfagas y porcentajes de uso diario frente al techo tolerado por banco.',
    tools: [
      {
        name: 'evaluate_account_saturation',
        description: 'Calcula porcentaje de cupo diario consumido y recomienda rotación preventiva de cuenta.',
        params: 'bankCode, dailyVolumeVes, txCountToday',
        returns: 'saturationPct, status, cooldownMinutes',
        useCase: 'Evitar congelamientos preventivos por exceso de Pago Móvil en ráfaga.',
      },
    ],
  },
  {
    id: 'p2p-portfolio-risk',
    name: 'Gestión de Portafolio & Coberturas',
    category: 'Portafolio & Riesgo',
    icon: '💼',
    runtimeScope: 'all',
    purpose: 'Coberturas Delta-Neutral, stress test cambiario, rebalanceo de capital entre operadores y proyección de Runway.',
    howItWorks: 'Modela escenarios adversos sobre el stock fiduciario y cripto para preservar solvencia.',
    tools: [
      {
        name: 'calculate_delta_neutral_hedge',
        description: 'Calcula cobertura corta sintética para neutralizar exposición prolongada en bolívares.',
        params: 'vesExposure, spotRate, hedgeRatio',
        returns: 'hedgeSizeUsdt, marginRequired, residualRisk',
        useCase: 'Proteger inventarios cuando queda saldo en VES fuera de horario.',
      },
    ],
  },
  {
    id: 'p2p-dispute-dossier',
    name: 'Dossier Forense & Apelaciones AI',
    category: 'Legal & Evidencia',
    icon: '⚖️',
    runtimeScope: 'all',
    purpose: 'Compilación de expedientes arbitrales y exportación en Evidence Vault con sellado SHA-256.',
    howItWorks: 'Empaqueta OCR, logs de chat, referencias y hashes criptográficos para disputar apelaciones.',
    tools: [
      {
        name: 'compile_dispute_dossier',
        description: 'Genera expediente probatorio estructurado con sello SHA-256.',
        params: 'orderId, evidenceNotes, receiptHash',
        returns: 'dossierPayload, sha256Digest, readyForAppeal',
        useCase: 'Responder apelaciones en Binance con evidencia técnica trazable.',
      },
    ],
  },
  {
    id: 'p2p-omnichannel',
    name: 'Concierge Omnicanal & OTC',
    category: 'Operaciones & Chat',
    icon: '💬',
    runtimeScope: 'all',
    purpose: 'Despacho de coordenadas bancarias seguras, alertas Telegram/WhatsApp y comandos remotos de voz/texto.',
    howItWorks: 'Conecta con el daemon de Telegram y el Inbound Gateway :3030 mediante colas autenticadas.',
    tools: [
      {
        name: 'route_fintech_payroll_settlement',
        description: 'Calcula liquidación de nóminas remotas internacionales (Deel, Wise, Payoneer) hacia USDT o VES.',
        params: 'platform, grossAmountUsd, payoutRail',
        returns: 'netPayout, feeBreakdown, settlementSteps',
        useCase: 'Atender freelancers y equipos remotos desde Remesas FX.',
      },
    ],
  },
  {
    id: 'p2p-google-workspace',
    name: 'Google Workspace & Cloud Vault',
    category: 'Nube & CRM',
    icon: '☁️',
    runtimeScope: 'all',
    purpose: 'Respaldo de comprobantes en Google Drive, sincronización de trades en Sheets y consultas Supabase CRM.',
    howItWorks: 'Utiliza tokens OAuth o Service Account RS256 almacenados localmente bajo consentimiento.',
    tools: [
      {
        name: 'gdrive_backup_receipt',
        description: 'Sube el comprobante auditado a la carpeta de respaldo en Google Drive.',
        params: 'fileName, mimeType, folderId',
        returns: 'driveFileId, backedUpAt',
        useCase: 'Mantener archivo histórico fuera de línea para auditoría fiscal.',
      },
    ],
  },
  {
    id: 'p2p-counterparty-mesh',
    name: 'Inteligencia ZK & Lista Negra',
    category: 'Seguridad & Forense',
    icon: '🔐',
    runtimeScope: 'all',
    purpose: 'Consultas de reputación y listas negras mediante hashes ciegos (Zero-Knowledge) sin exponer PII en claro.',
    howItWorks: 'Aplica hash criptográfico con dominio salado antes de verificar coincidencias de riesgo.',
    tools: [
      {
        name: 'consult_zk_market_mesh',
        description: 'Consulta coincidencias de fraude sobre identificadores hasheados.',
        params: 'identifierHash',
        returns: 'riskFlag, confidence, reportsCount',
        useCase: 'Validar contrapartes nuevas manteniendo privacidad del dato fuente.',
      },
    ],
  },
  {
    id: 'p2p-ad-automaker',
    name: 'P2P Ad Automaker / Repricer',
    category: 'Mercado & Arbitraje',
    icon: '🚀',
    runtimeScope: 'all',
    purpose: 'Evaluación de repricing anti-spoofing, publicación controlada con Dry-Run y gestión de anuncios Merchant SAPI.',
    howItWorks: 'Aplica guardarraíles anti-fat-finger y bloquea ajustes si el spread cae debajo del mínimo.',
    tools: [
      {
        name: 'evaluate_ad_repricing',
        description: 'Evalúa posición actual en libro y calcula nuevo precio seguro de anuncio.',
        params: 'adId, currentPrice, targetRank, minNetSpreadPct',
        returns: 'recommendedPrice, deltaPct, safetyCheck',
        useCase: 'Mantener anuncios competitivos sin quedar expuesto en volatilidad.',
      },
    ],
  },
];

export const EXTERNAL_CONNECTORS_GUIDE: readonly ExternalConnectorGuide[] = [
  {
    id: 'sqlite-native-bridge',
    name: 'SQLite Native Bridge MCP',
    priority: 'P0',
    transport: 'internal-bridge',
    scope: 'Electron Desktop',
    purpose: 'Lectura y escritura transaccional WAL sobre antigravity_p2p.sqlite.',
    tools: ['sqlite_query_ledger', 'sqlite_audit_summary', 'add_operation_entry'],
  },
  {
    id: 'omnichannel-telegram-whatsapp',
    name: 'Telegram & WhatsApp Bridge MCP',
    priority: 'P0',
    transport: 'http-api',
    scope: 'Electron + Daemons',
    purpose: 'Alertas proactivas a Telegram Sentinel 2.0 y recepción webhook en WhatsApp (:3030).',
    tools: ['send_multichannel_alert', 'omnichannel_inbox_status'],
  },
  {
    id: 'trongrid-usdt-blockchain',
    name: 'TronGrid / EVM Blockchain MCP',
    priority: 'P1',
    transport: 'http-api',
    scope: 'Electron + On-Chain',
    purpose: 'Verificación en vivo de transferencias USDT TRC-20 y redes EVM.',
    tools: ['verify_trc20_usdt_tx', 'inspect_tron_wallet_live', 'verify_evm_stablecoin_tx'],
  },
  {
    id: 'playwright-bank-monitor',
    name: 'VE Bank Portal & Browser Probe MCP',
    priority: 'P1',
    transport: 'http-api',
    scope: 'Electron Desktop',
    purpose: 'Sondeo HTTPS anti-SSRF sobre 7 portales bancarios oficiales de Venezuela.',
    tools: ['probe_ve_bank_portal_live', 'execute_browser_operator_task'],
  },
  {
    id: 'google-workspace-oauth',
    name: 'Google Workspace OAuth / JWT MCP',
    priority: 'P2',
    transport: 'http-api',
    scope: 'Opt-In Nube',
    purpose: 'Respaldo de recibos OCR en Drive y sincronización FIFO en Google Sheets.',
    tools: ['gdrive_backup_receipt', 'gsheets_sync_trade', 'gdrive_sync_db_backup'],
  },
  {
    id: 'supabase-crm-postgres',
    name: 'Supabase / PostgreSQL CRM MCP',
    priority: 'P2',
    transport: 'http-api',
    scope: 'Opt-In Multi-Sede',
    purpose: 'Sincronización opcional CRM y tesorería Agencia Digital 360.',
    tools: ['f360_get_treasury_summary', 'f360_audit_overdue_and_runway', 'supabase_crm_query'],
  },
];

export const MCP_FEDERATION_PRESET_SUMMARY: readonly { name: string; transport: string; role: string }[] = [
  { name: 'CCXT Spot/Perp', transport: 'stdio (npx)', role: 'Orderbooks y funding rates en 100+ exchanges (Read-Only).' },
  { name: 'CoinGecko Macro', transport: 'streamable-http', role: 'Liquidez global y alerta temprana de depeg.' },
  { name: 'FRED St. Louis Fed', transport: 'streamable-http', role: 'Tasas Fed, DXY y CPI sin API Key.' },
  { name: 'Docling PDF/OCR', transport: 'stdio (uvx)', role: 'Extracción local de estados de cuenta PDF y planillas.' },
  { name: 'DuckDB OLAP', transport: 'stdio (uvx)', role: 'Consultas SQL rápidas sobre CSV Binance y Parquet.' },
  { name: 'Python WASM', transport: 'stdio (uvx)', role: 'Sandbox WebAssembly aislado para Monte Carlo e IGTF.' },
  { name: 'Engram Memory', transport: 'stdio (engram)', role: 'Memoria persistente FTS5 compartida con el Copiloto.' },
  { name: 'Playwright Browser', transport: 'stdio (npx)', role: 'Automatización visual bajo demanda en portales.' },
];

export const SWARM_AGENT_GUIDES: readonly SwarmAgentGuide[] = [
  {
    id: 'sentinel',
    theme: 'sentinel',
    avatar: '🛡️',
    roleBadge: 'Vigía 24/7',
    name: 'Agente Centinela',
    quote: '"Monitoreo incansable de la microestructura sin desperdiciar tokens."',
    summary:
      'Vigila los libros de órdenes L2, la brecha cambiaria oficial del BCV y la disponibilidad de la banca venezolana antes de habilitar operaciones.',
    skills: [
      { serverId: 'p2p-macro-predictor', detail: 'Tasas BCV, brecha oficial/paralelo y ventanas de subasta.' },
      { serverId: 'p2p-bank-sentinel', detail: 'Estado de canales bancarios VE y conciliación Pago Móvil.' },
      { serverId: 'p2p-multi-exchange', detail: 'Profundidad L2 y detección temprana de depeg USDT.' },
    ],
  },
  {
    id: 'strategist',
    theme: 'strategist',
    avatar: '🧠',
    roleBadge: 'Estratega Cuántico',
    name: 'Agente Estratega',
    quote: '"Preservación de capital, velocidad de rotación y precios óptimos."',
    summary:
      'Modela rutas de triangulación 3X, calcula precios competitivos en Top 3 con VWAP y proyecta escenarios de crecimiento compuesto y tesorería.',
    skills: [
      { serverId: 'p2p-decisor', detail: 'Cálculo de spread neto, ROI objetivo y rutas fintech.' },
      { serverId: 'p2p-arbitrage-engine', detail: 'Escaneo de curvas sintéticas de stablecoins y brechas OTC.' },
      { serverId: 'p2p-portfolio-risk', detail: 'Proyecciones de Runway e interés compuesto.' },
    ],
  },
  {
    id: 'risk',
    theme: 'risk',
    avatar: '🛑',
    roleBadge: 'Veto Innegociable',
    name: 'Oficial de Riesgo',
    quote: '"Poder de veto unilateral para blindar el patrimonio y las cuentas."',
    summary:
      'Aplica las 6 barreras institucionales y la Regla de Oro (spread neto >= 0.50%). Bloquea órdenes que violen límites SUDEBAN, OFAC o exposición máxima.',
    skills: [
      { serverId: 'p2p-aml-forensics', detail: 'Screening on-chain TRC20/EVM y listas negras locales.' },
      { serverId: 'p2p-portfolio-risk', detail: 'Cobertura Delta-Neutral y pruebas de estrés cambiario.' },
      { serverId: 'p2p-sudeban-radar', detail: 'Control de saturación y enfriamiento de cuentas bancarias.' },
    ],
  },
  {
    id: 'dispute',
    theme: 'dispute',
    avatar: '🔍',
    roleBadge: 'Perito Forense',
    name: 'Auditor de Disputas',
    quote: '"Pruebas técnicas verificables con sellado criptográfico SHA-256."',
    summary:
      'Actúa frente a discordancias de pago. Cruza capturas OCR contra correo IMAP bancario y construye expedientes para apelaciones arbitrales.',
    skills: [
      { serverId: 'p2p-dispute-dossier', detail: 'Compilación de dossier arbitral y Evidence Vault.' },
      { serverId: 'p2p-bank-sentinel', detail: 'Peritaje óptico anti-triangulación.' },
      { serverId: 'p2p-google-workspace', detail: 'Respaldo estructurado de comprobantes en la nube.' },
    ],
  },
];

export const LLM_PROVIDER_GUIDES: readonly LlmProviderGuide[] = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    models: 'Gemini 3.8 Flash · Gemini 4 Argon / Carbon · Flash Lite',
    mode: 'Cloud SSE + Grounding Web',
    strength: 'Multimodalidad nativa para analizar capturas y razonamiento agéntico rápido.',
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    models: 'Claude 3.5 Sonnet (v2)',
    mode: 'Cloud SSE',
    strength: 'Redacción precisa de apelaciones legales, SOPs y auditorías documentales.',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    models: 'GPT-4o Omnimodal',
    mode: 'Cloud SSE',
    strength: 'Uso general equilibrado y compatibilidad directa con llamadas de herramientas.',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    models: 'DeepSeek-V3 · DeepSeek-R1 (Reasoning)',
    mode: 'Cloud SSE',
    strength: 'Cadena de pensamiento profunda para escenarios cuantitativos y arbitraje.',
  },
  {
    id: 'qwen',
    name: 'Alibaba Qwen',
    models: 'Qwen Plus · Qwen Max',
    mode: 'Cloud SSE',
    strength: 'Soporte sólido en análisis numérico y flujos multilingües.',
  },
  {
    id: 'groq',
    name: 'Groq LPU',
    models: 'Llama 3.3 70B Versatile · Llama 3.1 8B Instant',
    mode: 'Cloud LPU Ultra-Rápido',
    strength: 'Latencia mínima para consultas tácticas y clasificación veloz en vivo.',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    models: 'Gateway unificado multi-modelo',
    mode: 'Cloud Proxy SSE',
    strength: 'Conmutación flexible entre modelos frontera desde una sola llave.',
  },
  {
    id: 'ollama',
    name: 'Ollama Local',
    models: 'Llama 3.2 · Qwen 2.5 14B · DeepSeek-R1 14B',
    mode: '100% Local ($0) en 127.0.0.1:11434',
    strength: 'Privacidad absoluta sin enviar prompts fuera de tu PC ni pagar por tokens.',
  },
];

export const HELP_SCENARIOS: readonly InteractiveHelpScenario[] = [
  {
    id: 'pricing',
    question: '¿A qué precio debo publicar mi anuncio para vender rápido sin perder dinero?',
    icon: '🎯',
    toolRoute: '/spread',
    toolName: 'Monitor de Spread L2',
    mcpServer: 'p2p-multi-exchange',
    mcpTool: 'recommend_competitive_pricing',
    solution:
      'Usa el Monitor de Spread junto al cálculo competitivo L2. Analiza las puntas limpias (sin bots) y verifica que el Spread Neto supere el 0.50% antes de publicar en Top 2 o Top 3.',
    steps: [
      'Abre Monitor de Spread o Radar Cuantitativo con Clean Mode activo.',
      'Ingresa tu costo de reposición real (o el VWAP del lote FIFO abierto).',
      'Confirma que el Spread Neto sea >= 0.50% descontando fee Maker (0.25%) y Pago Móvil (0.30%).',
      'Publica la tasa sugerida o empújala al Binance Operator Dock en escritorio.',
    ],
  },
  {
    id: 'fake_receipt',
    question: 'El comprador marcó la orden como "Pagado", pero sospecho del comprobante.',
    icon: '🔍',
    toolRoute: '/receipts',
    toolName: 'Escáner Forense OCR',
    mcpServer: 'p2p-bank-sentinel',
    mcpTool: 'audit_payment_proof_ocr',
    solution:
      'Alerta máxima: nunca liberes criptomonedas basándote solo en una captura. Sube la imagen al Escáner OCR, valida cédula/referencia contra tu correo IMAP o app bancaria y verifica saldo disponible.',
    steps: [
      'Descarga la captura del chat de Binance y súbela a Comprobantes & OCR.',
      'Verifica que la cédula y el titular extraídos coincidan con el perfil verificado en Binance.',
      'Confirma directamente en tu app bancaria o conciliador IMAP que el saldo esté disponible.',
      'Si existe discrepancia o tercero no autorizado, no liberes y genera el expediente de apelación.',
    ],
  },
  {
    id: 'bcv_window',
    question: 'Quiero aprovechar la ventana de Menudeo o Mesa de Cambio BCV en varios bancos.',
    icon: '🏦',
    toolRoute: '/mesa-bcv',
    toolName: 'Mesa Cambiaria BCV',
    mcpServer: 'p2p-bank-sentinel',
    mcpTool: 'evaluate_fx_desk_plan',
    solution:
      'Abre la Mesa Cambiaria BCV para comparar bancos públicos y privados viables, calcular el impacto neto del 0.25% o 0% IGTF y ejecutar la Ráfaga Matutina respetando los cooldowns anti-WAF.',
    steps: [
      'Entra a Mesa Cambiaria BCV y elige la modalidad (Menudeo 0.25%, Pacto o Taquilla OTC).',
      'Filtra los bancos viables según tus cuentas activas y revisa el riel de salida neto.',
      'Ejecuta en orden secuencial la Ráfaga Matutina esperando los temporizadores entre portales.',
      'Asienta los tickets adjudicados directo en el Ledger de liquidación.',
    ],
  },
  {
    id: 'bcv_shock',
    question: 'El dólar paralelo subió de golpe o el BCV intervino la banca hoy.',
    icon: '⚡',
    toolRoute: '/triangulation',
    toolName: 'Triangulación 3X & Macro',
    mcpServer: 'p2p-macro-predictor',
    mcpTool: 'calculate_rate_gap',
    solution:
      'En picos de volatilidad el saldo en bolívares pierde poder de compra rápido. Consulta la brecha oficial/paralelo y acorta la duración de tus ciclos para recomprar USDT de inmediato.',
    steps: [
      'Revisa la brecha cambiaria en Triangulación o Radar antes de publicar anuncios.',
      'Reduce el tamaño de ticket para completar rotaciones cortas de 15 a 30 minutos.',
      'Usa Calculadora 360° para medir la erosión por retención VES antes de fijar precio.',
    ],
  },
  {
    id: 'bank_limit',
    question: 'Muevo mucho volumen y temo que el banco o SUDEBAN me bloquee la cuenta.',
    icon: '🛡️',
    toolRoute: '/risk',
    toolName: 'Reglas de Riesgo & SUDEBAN',
    mcpServer: 'p2p-sudeban-radar',
    mcpTool: 'evaluate_account_saturation',
    solution:
      'Aplica dispersión 40/35/25 entre Banesco, Mercantil y BDV. La pestaña SUDEBAN evalúa velocidad transaccional e indica en qué punto rotar la cuenta antes del umbral crítico.',
    steps: [
      'Distribuye el flujo operativo: 40% Banesco, 35% Mercantil y 25% BDV.',
      'Evita ráfagas continuas mayores a 5 operaciones sin enfriamiento de 15 minutos.',
      'Al llegar al 70% del cupo diario tolerado, desactiva esa cuenta y cambia de riel.',
    ],
  },
  {
    id: 'remesas_client',
    question: 'Un cliente en el exterior quiere enviar una remesa o cobrar nómina internacional.',
    icon: '💸',
    toolRoute: '/remittances',
    toolName: 'Cotizador de Remesas FX',
    mcpServer: 'p2p-omnichannel',
    mcpTool: 'route_fintech_payroll_settlement',
    solution:
      'Abre el Cotizador de Remesas FX. Selecciona el corredor (COP, CLP, EUR, Zelle) o la pestaña Fintech Payroll (Deel, Wise, Payoneer), aplica tu margen comercial y IGTF si corresponde.',
    steps: [
      'Selecciona la moneda origen o plataforma payroll y define cálculo por envío o entrega.',
      'Ajusta tu margen de mesa y verifica si aplica el toggle de IGTF 3%.',
      'Copia el desglose estructurado para WhatsApp y registra el trato en el Ledger AML.',
    ],
  },
  {
    id: 'voice_expense',
    question: 'Necesito registrar rápido por voz un gasto en la calle o pago de nómina Pyme.',
    icon: '🎙️',
    toolRoute: '/finanzas-360',
    toolName: 'Finanzas 360 & Voz 1-Tap',
    mcpServer: 'p2p-finance-360',
    mcpTool: 'f360_get_treasury_summary',
    solution:
      'Toca el botón Dictar en la barra superior (o Alt+V en escritorio) y di el movimiento en lenguaje natural. El motor clasifica Finanzas 360 vs P2P vs Remesas e identifica frases como "sin ticket" o nómina.',
    steps: [
      'Pulsa Dictar en el encabezado móvil o usa el asistente de voz en Finanzas 360.',
      'Di por ejemplo: "Gasté 35 dólares en gasolina por pago móvil sin ticket".',
      'Revisa la vista previa (categoría, bóveda, recargo bancario y bandera Sin-Ticket) y confirma.',
    ],
  },
];

export const SOP_WORKFLOW_STEPS: readonly SopStepItem[] = [
  {
    id: 'sop-1-radar',
    stepNum: 1,
    title: 'Apertura: Macro BCV, Brecha & Radar L2',
    route: '/radar',
    routeLabel: 'Abrir Radar L2',
    summary: 'Verifica ventana de intervención BCV, brecha oficial/paralelo y profundidad limpia sin bots antes de cotizar.',
    verification: 'Spread Neto proyectado >= 0.50% y Clean Mode activado.',
  },
  {
    id: 'sop-2-shield',
    stepNum: 2,
    title: 'Escudo Bancario & Dispersión 40/35/25',
    route: '/risk',
    routeLabel: 'Revisar Riesgo',
    summary: 'Confirma cupos disponibles en Banesco, Mercantil y BDV, y verifica que el Kill-Switch esté armado sin alertas previas.',
    verification: 'Cuentas debajo del 70% de saturación diaria y 6 barreras activas.',
  },
  {
    id: 'sop-3-bcv-desk',
    stepNum: 3,
    title: 'Mesa Cambiaria BCV (Ráfaga Matutina)',
    route: '/mesa-bcv',
    routeLabel: 'Ir a Mesa BCV',
    summary: 'Si operas menudeo o pacto oficial en la mañana, planifica montos y rieles de salida respetando cooldowns anti-WAF.',
    verification: 'Modalidad seleccionada y retorno neto validado tras fees/IGTF.',
  },
  {
    id: 'sop-4-execution',
    stepNum: 4,
    title: 'Ejecución Veloz, Voz & Liquidación FIFO',
    route: '/log',
    routeLabel: 'Abrir Operaciones',
    summary: 'Registra compras/ventas mediante dictado por voz, parser SMS y las 3 ranuras paralelas protegiendo el VWAP + 1%.',
    verification: 'Ninguna venta liquidada por debajo del Break-Even del lote FIFO.',
  },
  {
    id: 'sop-5-forensics',
    stepNum: 5,
    title: 'Peritaje OCR, CRM 3 Burbujas & Anti-Colisión',
    route: '/receipts',
    routeLabel: 'Abrir Escáner OCR',
    summary: 'Valida cédula, referencia y titularidad en OCR/IMAP, confirma saldo disponible en tu banco y factura desde el CRM.',
    verification: 'Cero referencias duplicadas y cero liberaciones por simple captura.',
  },
  {
    id: 'sop-6-sweep',
    stepNum: 6,
    title: 'Cierre de Turno: Profit Sweep & Auditoría',
    route: '/finanzas-360',
    routeLabel: 'Ir a Finanzas 360',
    summary: 'Barre únicamente la ganancia neta positiva hacia la Bóveda Pyme, revisa tu Runway y exporta respaldo cifrado AES-GCM.',
    verification: 'Capital base intacto en mesa y snapshot de seguridad exportado.',
  },
];

export const TACTICAL_HOTKEYS: readonly HotkeySpec[] = [
  {
    id: 'Ctrl+K',
    combo: 'Ctrl+K',
    keys: ['Ctrl', 'K'],
    description: 'Paleta global de comandos para saltar a cualquier módulo o acción al instante.',
    scope: 'Global',
  },
  {
    id: 'Alt+P',
    combo: 'Alt+P',
    keys: ['Alt', 'P'],
    description: 'Modo Privacidad: oculta balances, capital y PnL al operar en espacios compartidos.',
    scope: 'Global',
  },
  {
    id: 'Alt+V',
    combo: 'Alt+V',
    keys: ['Alt', 'V'],
    description: 'Activa o detiene el dictado universal por voz en Operaciones y Finanzas 360.',
    scope: 'Voz',
  },
  {
    id: 'Alt+1',
    combo: 'Alt+1 / 2',
    keys: ['Alt', '1', '2'],
    description: 'Alterna velozmente entre formularios de Compra y Venta sin tocar el ratón.',
    scope: 'Operaciones',
  },
  {
    id: 'Question',
    combo: '?',
    keys: ['?'],
    description: 'Abre la hoja de referencia rápida de atajos institucionales de teclado.',
    scope: 'Global',
  },
  {
    id: 'Esc',
    combo: 'Esc',
    keys: ['Esc'],
    description: 'Cierra modales activos o dispara la detención táctica en paneles compatibles.',
    scope: 'Seguridad',
  },
];

export const MOBILE_FEATURES_GUIDE: readonly MobileFeatureItem[] = [
  {
    title: 'Shell Móvil-Lite de 5 Pestañas',
    badge: 'Android & <= 768px',
    description: 'Barra inferior optimizada para el pulgar: Inicio, Spread, Operar, Remesas y Más (cajón lateral). Se oculta automáticamente cuando escribes en un input.',
  },
  {
    title: '4 Vistas Portrait Dedicadas',
    badge: 'Dashboard · Spread · Remesas · F360',
    description: 'Interfaces verticales construidas específicamente para pantalla estrecha sin desbordes horizontales ni tablas comprimidas.',
  },
  {
    title: 'Dictado Universal 1-Tap & Sin-Ticket',
    badge: 'Voz en Campo',
    description: 'Botón Dictar en cabecera para registrar gastos de calle, pagos de nómina a beneficiarios o trades P2P con enrutamiento automático.',
  },
  {
    title: 'Poda Inteligente de 5 Rutas Desktop-Only',
    badge: 'Seguridad de Campo',
    description: 'Oculta en móvil rutas ligadas a Electron/Windows/FFmpeg (/agencia-360, /mcp, /agents, /copilot, /growth-projector) mientras mantiene la Guía accesible desde el menú móvil.',
  },
  {
    title: 'Autenticación Offline-First + Google Auth',
    badge: 'HTTPS & Sin Llaves Admin',
    description: 'Funciona sin internet por defecto y ofrece sincronización opcional con cuenta Google vía Supabase Auth (con bloqueo estricto de llaves service_role).',
  },
];
