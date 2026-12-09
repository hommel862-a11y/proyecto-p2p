import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { McpService } from '../../core/mcp.service';
import { MCP_MASTER_SERVER_COUNT, MCP_MASTER_TOOL_COUNT } from '../../core/mcp/mcp-constants';
import {
  VoiceDictationService,
  type ParsedFinance360VoiceCommand,
  type ParsedP2pVoiceCommand,
  type VoiceIntentTarget,
} from '../../core/voice-dictation.service';
import {
  ARCHITECTURE_LAYERS,
  DESK_MODULE_DOCS,
  EXTERNAL_CONNECTORS_GUIDE,
  GUIDE_ROLE_OPTIONS,
  GUIDE_TIER_OPTIONS,
  HELP_SCENARIOS,
  LLM_PROVIDER_GUIDES,
  MCP_FEDERATION_PRESET_SUMMARY,
  MCP_SERVER_GUIDES,
  MOBILE_FEATURES_GUIDE,
  PLATFORM_CAPABILITY_MATRIX,
  PROJECT_METRICS_TABLE,
  SOP_WORKFLOW_STEPS,
  SWARM_AGENT_GUIDES,
  TACTICAL_HOTKEYS,
  TECH_STACK_TABLE,
  THEME_SPEC_TABLE,
  type DeskModuleGuide,
  type GuideTab,
  type McpServerGuide,
  type ModuleTier,
} from './guide.data';

export type {
  DeskModuleGuide,
  GuideTab,
  InteractiveHelpScenario,
  McpServerGuide,
  McpToolGuide,
  SwarmAgentGuide,
} from './guide.data';

export interface McpToolView {
  name: string;
  description: string;
  params: string | null;
  returns: string | null;
  useCase: string | null;
  isDocumented: boolean;
}

export interface McpServerView {
  id: string;
  name: string;
  icon: string;
  category: string;
  transport: string;
  status: string;
  runtimeScope: 'all' | 'desktop-server';
  toolCount: number;
  resourceCount: number;
  documentedToolCount: number;
  hasNarrative: boolean;
  purpose: string | null;
  howItWorks: string | null;
  tools: McpToolView[];
}

export interface VoiceSandboxAnalysis {
  intent: VoiceIntentTarget;
  intentLabel: string;
  p2p: ParsedP2pVoiceCommand;
  finance360: ParsedFinance360VoiceCommand;
  badges: string[];
}

export interface GlobalSearchHit {
  id: string;
  kind: 'Módulo' | 'MCP' | 'Agente' | 'Escenario';
  title: string;
  subtitle: string;
  tab: GuideTab;
  targetId: string;
}

function safePositiveNumber(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

@Component({
  selector: 'app-guide',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './guide.html',
  styleUrl: './guide.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Guide {
  readonly mcp = inject(McpService);
  readonly voice = inject(VoiceDictationService);

  readonly activeTab = signal<GuideTab>('intro');
  readonly searchQuery = signal<string>('');
  readonly selectedRole = signal<string>('all');
  readonly selectedTier = signal<'all' | ModuleTier>('all');

  // Static verified catalogs exposed to template
  readonly architectureLayers = ARCHITECTURE_LAYERS;
  readonly projectMetricsTable = PROJECT_METRICS_TABLE;
  readonly techStackTable = TECH_STACK_TABLE;
  readonly platformCapabilityMatrix = PLATFORM_CAPABILITY_MATRIX;
  readonly themeSpecTable = THEME_SPEC_TABLE;
  readonly externalConnectors = EXTERNAL_CONNECTORS_GUIDE;
  readonly federationPresets = MCP_FEDERATION_PRESET_SUMMARY;
  readonly llmProviders = LLM_PROVIDER_GUIDES;
  readonly sopSteps = SOP_WORKFLOW_STEPS;
  readonly tacticalHotkeys = TACTICAL_HOTKEYS;
  readonly mobileFeatures = MOBILE_FEATURES_GUIDE;
  readonly roleOptions = GUIDE_ROLE_OPTIONS;
  readonly tierOptions = GUIDE_TIER_OPTIONS;

  readonly masterMcpToolCount = MCP_MASTER_TOOL_COUNT;
  readonly masterMcpDomainCount = MCP_MASTER_SERVER_COUNT;
  readonly masterCoreModuleCount = 92;
  readonly masterCoreSpecCount = 95;
  readonly masterRouteCount = 19;

  // =========================================================================
  // MASTERY TRACKER (18 Módulos + 6 Pasos SOP = 24 ítems alcanzables -> 100%)
  // =========================================================================
  private readonly MASTERY_STORAGE_KEY = 'p2p.guide.mastery';
  readonly masterySet = signal<Set<string>>(new Set(this.loadMasteryFromStorage()));

  private loadMasteryFromStorage(): string[] {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    try {
      const raw = localStorage.getItem(this.MASTERY_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  }

  private persistMastery(items: Set<string>): void {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        localStorage.setItem(this.MASTERY_STORAGE_KEY, JSON.stringify([...items]));
      }
    } catch {
      /* sin persistencia local */
    }
  }

  toggleMastery(id: string): void {
    const current = new Set(this.masterySet());
    if (current.has(id)) {
      current.delete(id);
    } else {
      current.add(id);
    }
    this.masterySet.set(current);
    this.persistMastery(current);
  }

  resetMastery(): void {
    const empty = new Set<string>();
    this.masterySet.set(empty);
    this.persistMastery(empty);
  }

  isMastered(id: string): boolean {
    return this.masterySet().has(id);
  }

  readonly validMasteryIds = computed(
    () => new Set([...this.deskModules().map((m) => m.id), ...this.sopSteps.map((s) => s.id)]),
  );

  readonly totalMasterableItems = computed(() => this.deskModules().length + this.sopSteps.length);

  readonly masteryCount = computed(() => {
    const valid = this.validMasteryIds();
    let count = 0;
    for (const id of this.masterySet()) {
      if (valid.has(id)) count++;
    }
    return count;
  });

  readonly masteryPercentage = computed(() => {
    const total = this.totalMasterableItems();
    if (total === 0) return 0;
    return Math.min(100, Math.round((this.masteryCount() / total) * 100));
  });

  // =========================================================================
  // ROLE & TIER FILTERS + GLOBAL SEARCH
  // =========================================================================
  setRoleFilter(role: string): void {
    this.selectedRole.set(role);
    if (role !== 'all' && this.activeTab() !== 'tools') {
      this.activeTab.set('tools');
    }
  }

  setTierFilter(tier: 'all' | ModuleTier): void {
    this.selectedTier.set(tier);
    if (this.activeTab() !== 'tools') {
      this.activeTab.set('tools');
    }
  }

  setTab(tab: GuideTab): void {
    this.activeTab.set(tab);
  }

  jumpToSearchHit(hit: GlobalSearchHit): void {
    this.activeTab.set(hit.tab);
    if (hit.kind === 'MCP') {
      this.selectedMcpServerId.set(hit.targetId);
    } else if (hit.kind === 'Escenario') {
      this.selectedScenarioId.set(hit.targetId);
    }
  }

  // =========================================================================
  // SANDBOX 1: DICTADO UNIVERSAL POR VOZ (MOTOR REAL VoiceDictationService)
  // =========================================================================
  readonly sandboxInput = signal<string>(
    'Venta de 450 USDT a 960.50 por Banesco referencia 984512',
  );

  readonly voiceSandboxPresets = [
    {
      label: 'P2P Venta Banesco',
      phrase: 'Venta de 450 USDT a 960.50 por Banesco referencia 984512',
    },
    {
      label: 'P2P Compra Mercantil',
      phrase: 'Compré 500 USDT a 952.20 por Mercantil ref 482190',
    },
    {
      label: 'F360 Gasto Sin-Ticket',
      phrase: 'Gasté 35 dólares en gasolina por pago móvil sin ticket',
    },
    {
      label: 'F360 Nómina a María',
      phrase: 'Pagué nómina a María 200 dólares en efectivo sin recibo',
    },
    {
      label: 'Remesa Express',
      phrase: 'Cotiza una remesa de 200 dólares a bolívares',
    },
  ] as const;

  readonly voiceSandboxAnalysis = computed<VoiceSandboxAnalysis>(() => {
    const raw = this.sandboxInput().trim();
    const intent = this.voice.classifyVoiceIntent(raw);
    const p2p = this.voice.parseP2pCommand(raw);
    const finance360 = this.voice.parseFinance360Command(raw);

    const intentLabel =
      intent === 'p2p'
        ? 'Mesa P2P (/log)'
        : intent === 'remittance'
          ? 'Remesas FX (/remittances)'
          : 'Finanzas 360 (/finanzas-360)';

    const badges =
      intent === 'p2p'
        ? p2p.summaryBadges
        : intent === 'finance360'
          ? finance360.summaryBadges
          : ['Corredor FX', 'Cotización instantánea'];

    return {
      intent,
      intentLabel,
      p2p,
      finance360,
      badges,
    };
  });

  setSandboxPreset(phrase: string): void {
    this.sandboxInput.set(phrase);
  }

  // =========================================================================
  // SANDBOX 2: SIMULADOR INTERACTIVO FIFO & BREAK-EVEN VWAP
  // =========================================================================
  readonly fifoLot1Qty = signal<number>(300);
  readonly fifoLot1Price = signal<number>(948.0);
  readonly fifoLot2Qty = signal<number>(500);
  readonly fifoLot2Price = signal<number>(956.5);

  readonly fifoTotalInventory = computed(
    () => safePositiveNumber(this.fifoLot1Qty()) + safePositiveNumber(this.fifoLot2Qty()),
  );

  readonly fifoTotalCost = computed(
    () =>
      safePositiveNumber(this.fifoLot1Qty()) * safePositiveNumber(this.fifoLot1Price()) +
      safePositiveNumber(this.fifoLot2Qty()) * safePositiveNumber(this.fifoLot2Price()),
  );

  readonly fifoVwap = computed(() => {
    const qty = this.fifoTotalInventory();
    return qty > 0 ? this.fifoTotalCost() / qty : 0;
  });

  readonly fifoSafeBreakEven = computed(() => this.fifoVwap() * 1.01);

  readonly fifoLot1SharePct = computed(() => {
    const total = this.fifoTotalInventory();
    if (total <= 0) return 50;
    return Math.round((safePositiveNumber(this.fifoLot1Qty()) / total) * 100);
  });

  updateFifoLot1Qty(val: unknown): void {
    this.fifoLot1Qty.set(safePositiveNumber(val, 0));
  }

  updateFifoLot1Price(val: unknown): void {
    this.fifoLot1Price.set(safePositiveNumber(val, 0));
  }

  updateFifoLot2Qty(val: unknown): void {
    this.fifoLot2Qty.set(safePositiveNumber(val, 0));
  }

  updateFifoLot2Price(val: unknown): void {
    this.fifoLot2Price.set(safePositiveNumber(val, 0));
  }

  // =========================================================================
  // SANDBOX 3: SIMULADOR DE SPREAD BRUTO VS NETO (+ IGTF 3%)
  // =========================================================================
  readonly calcBuyPrice = signal<number>(950.0);
  readonly calcSellPrice = signal<number>(964.5);
  readonly applyMakerFee = signal<boolean>(true);
  readonly applyBankFee = signal<boolean>(true);
  readonly applyIgtfFee = signal<boolean>(false);

  updateCalcBuyPrice(val: unknown): void {
    this.calcBuyPrice.set(safePositiveNumber(val, 0));
  }

  updateCalcSellPrice(val: unknown): void {
    this.calcSellPrice.set(safePositiveNumber(val, 0));
  }

  readonly calcGrossSpread = computed(() => {
    const buy = safePositiveNumber(this.calcBuyPrice());
    const sell = safePositiveNumber(this.calcSellPrice());
    if (buy <= 0 || sell <= 0) return 0;
    return ((sell - buy) / buy) * 100;
  });

  readonly calcTotalFeePct = computed(() => {
    let fee = 0;
    if (this.applyMakerFee()) fee += 0.25;
    if (this.applyBankFee()) fee += 0.3;
    if (this.applyIgtfFee()) fee += 3.0;
    return fee;
  });

  readonly calcNetSpread = computed(() => this.calcGrossSpread() - this.calcTotalFeePct());

  readonly isGoldenRuleMet = computed(() => this.calcNetSpread() >= 0.5);

  // =========================================================================
  // SANDBOX 4: DECK TÁCTICO DE TECLADO
  // =========================================================================
  readonly simulatedHotkey = signal<string | null>(null);

  triggerHotkeyFeedback(key: string): void {
    this.simulatedHotkey.set(key);
    setTimeout(() => {
      if (this.simulatedHotkey() === key) {
        this.simulatedHotkey.set(null);
      }
    }, 1800);
  }

  // =========================================================================
  // CATÁLOGO COMPLETO DE 18 MÓDULOS OPERATIVOS
  // =========================================================================
  readonly deskModuleDocs: readonly DeskModuleGuide[] = DESK_MODULE_DOCS;

  readonly deskModules = computed<DeskModuleGuide[]>(() =>
    this.deskModuleDocs.map((doc) => {
      if (doc.id !== 'mcp-hub') return doc;
      return {
        ...doc,
        badge: `${this.masterMcpDomainCount} Dominios / ${this.masterMcpToolCount} Tools`,
        tagline: `Control maestro de ${this.masterMcpDomainCount} dominios (${this.masterMcpToolCount} tools en servidor, ${this.mcpLiveToolCount()} en sesión actual), 8 presets federados, DPAPI Vault y Playground JSON-RPC.`,
        stepByStep: doc.stepByStep.map((step, i) =>
          i === 0
            ? `Verifica el estado de los ${this.mcpOnlineServerCount()} servidores activos en sesión y explora argumentos en el Playground.`
            : step,
        ),
      };
    }),
  );

  readonly filteredDeskModules = computed(() => {
    const q = this.searchQuery().trim().toLowerCase();
    const role = this.selectedRole();
    const tier = this.selectedTier();
    let list = this.deskModules();

    if (role !== 'all') {
      list = list.filter((m) => m.role === role);
    }

    if (tier !== 'all') {
      list = list.filter((m) => m.tier === tier);
    }

    if (q) {
      list = list.filter(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          m.route.toLowerCase().includes(q) ||
          m.category.toLowerCase().includes(q) ||
          m.tagline.toLowerCase().includes(q) ||
          m.whyItMatters.toLowerCase().includes(q) ||
          m.proTip.toLowerCase().includes(q),
      );
    }
    return list;
  });

  // =========================================================================
  // ENJAMBRE MULTI-AGENTE & CONTEOS MCP EN VIVO
  // =========================================================================
  readonly swarmAgents = SWARM_AGENT_GUIDES;
  readonly mcpServerGuides: readonly McpServerGuide[] = MCP_SERVER_GUIDES;

  readonly mcpServerViews = computed<McpServerView[]>(() => {
    const catalogServers = this.mcp.servers();
    const byId = new Map(catalogServers.map((s) => [s.id, s]));
    const guidesById = new Map<string, McpServerGuide>(
      this.mcpServerGuides.map((g) => [g.id, g]),
    );

    const orderedIds = [
      ...catalogServers.map((s) => s.id),
      ...this.mcpServerGuides.map((g) => g.id).filter((id) => !byId.has(id)),
    ];

    return orderedIds.map((id) => {
      const cat = byId.get(id);
      const doc = guidesById.get(id);
      const docTools = doc?.tools ?? [];
      const docToolsByName = new Map(docTools.map((t) => [t.name, t]));

      const rawTools = cat?.tools?.length
        ? cat.tools.map((t) => {
            const docTool = docToolsByName.get(t.name);
            return {
              name: t.name,
              description: t.description,
              params: docTool?.params ?? null,
              returns: docTool?.returns ?? null,
              useCase: docTool?.useCase ?? null,
              isDocumented: Boolean(docTool),
            };
          })
        : docTools.map((t) => ({
            name: t.name,
            description: t.description,
            params: t.params,
            returns: t.returns,
            useCase: t.useCase,
            isDocumented: true,
          }));

      return {
        id,
        name: cat?.name || doc?.name || id,
        icon: doc?.icon || '🔌',
        category: doc?.category || cat?.category || 'Servicio MCP',
        transport: cat?.transport || 'stdio',
        status: cat?.status || 'SERVIDOR MCP',
        runtimeScope: doc?.runtimeScope || 'all',
        toolCount: cat?.toolCount || rawTools.length,
        resourceCount: cat?.resourceCount || 0,
        documentedToolCount: docTools.length,
        hasNarrative: Boolean(doc),
        purpose: doc?.purpose ?? 'Servidor de herramientas deterministas para agentes autónomos.',
        howItWorks: doc?.howItWorks ?? 'Expone endpoints JSON-RPC locales en tu equipo.',
        tools: rawTools,
      };
    });
  });

  readonly deskModuleCount = computed(() => this.deskModules().length);
  readonly swarmAgentCount = computed(() => this.swarmAgentViews().length);
  readonly mcpServerCount = computed(() => this.mcpServerViews().length);
  readonly mcpOnlineServerCount = computed(() => this.mcp.onlineCount());
  readonly mcpLiveToolCount = computed(() => this.mcp.totalToolsCount());

  readonly mcpCategoryViews = computed(() => {
    const byCategory = new Map<string, { label: string; count: number }>();
    for (const server of this.mcpServerViews()) {
      const existing = byCategory.get(server.category);
      if (existing) existing.count++;
      else byCategory.set(server.category, { label: server.category, count: 1 });
    }
    return [...byCategory.entries()].map(([id, v]) => ({ id, ...v }));
  });

  readonly mcpCategoryOptions = computed(() => [
    { id: 'all', label: 'Todos', count: this.mcpServerViews().length },
    ...this.mcpCategoryViews(),
  ]);

  readonly selectedMcpCategory = signal<string>('all');
  readonly selectedMcpServerId = signal<string>('p2p-decisor');

  readonly filteredMcpServers = computed(() => {
    const category = this.selectedMcpCategory();
    const all = this.mcpServerViews();
    return category === 'all' ? all : all.filter((s) => s.category === category);
  });

  readonly activeMcpServer = computed<McpServerView | undefined>(() => {
    const views = this.filteredMcpServers();
    return views.find((s) => s.id === this.selectedMcpServerId()) || views[0];
  });

  readonly swarmAgentViews = computed(() => {
    const knownServerIds = new Set(this.mcpServerViews().map((s) => s.id));
    return this.swarmAgents
      .map((agent) => ({
        ...agent,
        skills: agent.skills.filter((s) => knownServerIds.has(s.serverId)),
      }))
      .filter((agent) => agent.skills.length > 0);
  });

  // =========================================================================
  // TESTER INTERACTIVO JSON-RPC MCP
  // =========================================================================
  readonly simulatedToolName = signal<string>('calculate_spread');
  readonly simulatedArgsJson = signal<string>(
    '{\n  "buyPrice": 950.0,\n  "sellPrice": 964.5,\n  "makerFeePct": 0.25,\n  "takerFeePct": 0.0\n}',
  );
  readonly isRunningSim = signal<boolean>(false);
  readonly simulationResult = signal<unknown>(null);

  selectQuickSimTool(
    tool:
      | 'calculate_spread'
      | 'evaluate_trade_risk'
      | 'get_bcv_rates'
      | 'check_bcv_intervention_window',
  ): void {
    this.simulatedToolName.set(tool);
    if (tool === 'calculate_spread') {
      this.simulatedArgsJson.set(
        '{\n  "buyPrice": 950.0,\n  "sellPrice": 964.5,\n  "makerFeePct": 0.25,\n  "takerFeePct": 0.0\n}',
      );
    } else if (tool === 'evaluate_trade_risk') {
      this.simulatedArgsJson.set(
        '{\n  "tradeAmountUsdt": 500,\n  "currentCapitalUsdt": 5000,\n  "counterpartyScore": 92,\n  "currentSpreadPct": 1.45,\n  "openOps": 2,\n  "dailyLossPct": 0,\n  "consecutiveErrors": 0\n}',
      );
    } else {
      this.simulatedArgsJson.set('{}');
    }
    this.simulationResult.set(null);
  }

  async executeSimulatedMcp(): Promise<void> {
    this.isRunningSim.set(true);
    this.simulationResult.set(null);

    let parsedArgs: unknown;
    try {
      parsedArgs = JSON.parse(this.simulatedArgsJson());
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      this.simulationResult.set({
        error: `JSON de argumentos inválido: ${msg}`,
      });
      this.isRunningSim.set(false);
      return;
    }

    try {
      const res = await this.mcp.testTool(this.simulatedToolName(), parsedArgs);
      this.simulationResult.set(res);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.simulationResult.set({
        success: false,
        error: msg,
      });
    } finally {
      this.isRunningSim.set(false);
    }
  }

  // =========================================================================
  // ASISTENTE SITUACIONAL "¿QUÉ HERRAMIENTA NECESITO?"
  // =========================================================================
  readonly helpScenarios = HELP_SCENARIOS;
  readonly selectedScenarioId = signal<string>('pricing');

  readonly activeHelpScenario = computed(() => {
    return (
      this.helpScenarios.find((s) => s.id === this.selectedScenarioId()) ||
      this.helpScenarios[0]
    );
  });

  // =========================================================================
  // BÚSQUEDA GLOBAL CROSS-TAB EN SIDEBAR
  // =========================================================================
  readonly globalSearchHits = computed<GlobalSearchHit[]>(() => {
    const q = this.searchQuery().trim().toLowerCase();
    if (q.length < 2) return [];

    const hits: GlobalSearchHit[] = [];

    for (const mod of this.deskModules()) {
      if (
        mod.name.toLowerCase().includes(q) ||
        mod.route.toLowerCase().includes(q) ||
        mod.tagline.toLowerCase().includes(q)
      ) {
        hits.push({
          id: `mod-${mod.id}`,
          kind: 'Módulo',
          title: mod.name,
          subtitle: mod.route,
          tab: 'tools',
          targetId: mod.id,
        });
      }
    }

    for (const srv of this.mcpServerViews()) {
      const matchedTool = srv.tools.find((t) => t.name.toLowerCase().includes(q));
      if (
        srv.name.toLowerCase().includes(q) ||
        srv.id.toLowerCase().includes(q) ||
        matchedTool
      ) {
        hits.push({
          id: `mcp-${srv.id}`,
          kind: 'MCP',
          title: srv.name,
          subtitle: matchedTool ? `Tool: ${matchedTool.name}` : `${srv.toolCount} tools`,
          tab: 'mcp',
          targetId: srv.id,
        });
      }
    }

    for (const ag of this.swarmAgentViews()) {
      if (ag.name.toLowerCase().includes(q) || ag.summary.toLowerCase().includes(q)) {
        hits.push({
          id: `agent-${ag.id}`,
          kind: 'Agente',
          title: ag.name,
          subtitle: ag.roleBadge,
          tab: 'swarm',
          targetId: ag.id,
        });
      }
    }

    for (const scen of this.helpScenarios) {
      if (scen.question.toLowerCase().includes(q) || scen.toolName.toLowerCase().includes(q)) {
        hits.push({
          id: `scen-${scen.id}`,
          kind: 'Escenario',
          title: scen.toolName,
          subtitle: scen.question,
          tab: 'tools',
          targetId: scen.id,
        });
      }
    }

    return hits.slice(0, 8);
  });

  // =========================================================================
  // PESTAÑAS DE NAVEGACIÓN (9 SECCIONES)
  // =========================================================================
  readonly tabs = computed<{ id: GuideTab; label: string; icon: string; badge: string }[]>(() => [
    { id: 'intro', label: '1. Visión & Arquitectura', icon: '🏛️', badge: 'Proyecto' },
    {
      id: 'tools',
      label: '2. Mapa de 18 Módulos',
      icon: '🗺️',
      badge: `${this.deskModuleCount()} Rutas`,
    },
    { id: 'stats', label: '3. Estadísticas & Stack', icon: '📊', badge: `${this.masterCoreModuleCount} Cores` },
    { id: 'sandboxes', label: '4. Sandboxes en Vivo', icon: '🎙️', badge: '4 Labs' },
    {
      id: 'mcp',
      label: '5. Ecosistema MCP',
      icon: '🔌',
      badge: `${this.mcpServerCount()} / ${this.masterMcpToolCount}`,
    },
    {
      id: 'swarm',
      label: '6. Enjambre & 8 LLMs',
      icon: '🤖',
      badge: `${this.swarmAgentCount()} Agentes`,
    },
    { id: 'security', label: '7. Blindaje SUDEBAN & OCR', icon: '🛡️', badge: 'Antifraude' },
    { id: 'workflow', label: '8. Móvil, Voz & SOP', icon: '📱', badge: `${this.sopSteps.length} Pasos` },
    { id: 'terms', label: '9. Privacidad & Legal', icon: '⚖️', badge: 'Soberano' },
  ]);
}
